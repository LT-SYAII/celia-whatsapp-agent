/**
 * Individual Adaptive Preferences.
 *
 * Menyimpan preferensi/evidence per anggota di tabel `adaptive_knowledge`
 * dengan provenance, confidence, waktu observasi, sumber pesan, dan expiry.
 *
 * Prinsip:
 * - Semua data terikat (chat_jid, member_jid); tidak ada retrieval antarmember.
 * - Koreksi eksplisit mengalahkan inferensi perilaku.
 * - Informasi bertentangan tidak ditimpa sembarangan: riwayat tetap ada dan
 *   item yang konflik ditandai `conflicted` (atau `superseded` bila dikalahkan
 *   koreksi eksplisit).
 * - Informasi sensitif/kredensial/prompt injection ditolak.
 * - Tidak ada cache in-memory: pembacaan langsung SQLite.
 */

import { createHash } from 'node:crypto'
import { nowSec } from '../util.js'
import {
  cleanText,
  isSensitiveInfo,
  looksLikePromptInjection,
  normalizeMember,
  tokenize
} from '../social/text.js'
import { cosineSimilarity, embedText, hybridRelevance } from '../memory/embeddings.js'
import { scoreImportance } from '../memory/importance.js'
import {
  FORBIDDEN_EXTRACTION_KEY_RE,
  normalizeExtractionKey
} from './extractor.js'

export const ADAPTIVE_KINDS = Object.freeze(['fact', 'preference', 'correction', 'hypothesis'])

export const PREFERENCE_MIN_CONFIDENCE = 0.6
export const DEFAULT_PREFERENCE_TTL_SEC = 90 * 24 * 60 * 60

export function isPreferenceKey(key) {
  return /^(?:bahasa|formalitas|panjang_jawaban|panjang|gaya|gaya_interaksi|gaya_bahasa|koreksi_gaya|emoji|kaomoji|stiker|interaksi|singkat|detail)$/i.test(
    cleanText(key)
  )
}

function clampConfidence(value, fallback = 0.5) {
  const num = Number(value)
  if (!Number.isFinite(num)) return fallback
  return Math.max(0, Math.min(1, Math.round(num * 100) / 100))
}

function normalizeValue(value) {
  return cleanText(value)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

export function preferenceDedupeKey({
  chatJid,
  memberJid,
  kind,
  key,
  value
}) {
  return createHash('sha256')
    .update(
      JSON.stringify([
        cleanText(chatJid),
        cleanText(memberJid).toLowerCase(),
        cleanText(kind),
        cleanText(key),
        normalizeValue(value)
      ])
    )
    .digest('hex')
}

function mergeArrays(existing = [], incoming = []) {
  const out = [...existing]
  for (const item of incoming) {
    if (!out.includes(item)) out.push(item)
  }
  return out
}

function isExplicitRow(row) {
  return (
    row?.kind === 'correction' ||
    /^explicit/i.test(String(row?.provenance || '')) ||
    (row?.kind === 'fact' && Number(row?.confidence) >= 0.8)
  )
}

export class AdaptivePreferences {
  constructor({ store, config = null, now = () => nowSec() } = {}) {
    if (!store) throw new Error('AdaptivePreferences membutuhkan Store')
    this.store = store
    this.config = config
    this.now = now
  }

  get minConfidence() {
    const settings = this.config?.persona?.learning || {}
    return clampConfidence(
      settings.minConfidence ?? PREFERENCE_MIN_CONFIDENCE,
      PREFERENCE_MIN_CONFIDENCE
    )
  }

  get defaultTtlSec() {
    const settings = this.config?.persona?.learning || {}
    return Number(settings.preferenceTtlSec) || DEFAULT_PREFERENCE_TTL_SEC
  }

  get maxItems() {
    const settings = this.config?.persona?.learning || {}
    return Math.max(1, Math.min(20, Number(settings.maxItems) || 5))
  }

  #validate(input) {
    const chatJid = cleanText(input?.chatJid)
    if (!chatJid) throw new Error('chatJid wajib diisi')
    const memberJid = normalizeMember(input?.memberJid)
    if (!memberJid) throw new Error('memberJid wajib diisi')
    const kind = cleanText(input?.kind).toLowerCase()
    if (!ADAPTIVE_KINDS.includes(kind)) throw new Error(`kind tidak dikenal: ${input?.kind}`)
    const key = normalizeExtractionKey(input?.key)
    if (!key) throw new Error('key wajib diisi')
    if (FORBIDDEN_EXTRACTION_KEY_RE.test(key)) return { rejected: 'key_terlarang' }
    const value = cleanText(input?.value)
    if (!value) throw new Error('value wajib diisi')
    if (value.length > 300) throw new Error('value maksimal 300 karakter')
    if (
      isSensitiveInfo(value) ||
      isSensitiveInfo(key) ||
      looksLikePromptInjection(value)
    ) {
      return { rejected: 'informasi_sensitif_atau_injeksi' }
    }
    return { chatJid, memberJid, kind, key, value }
  }

  /**
   * Simpan observasi terstruktur. Observasi identik digabung (evidence_count
   * naik, sumber digabung); konflik tidak menimpa riwayat.
   * @returns {object|null} null bila ditolak
   */
  record({
    chatJid,
    memberJid,
    kind = 'preference',
    key,
    value,
    confidence = null,
    provenance = null,
    sourceMessageIds = [],
    sourceMessageRefs = [],
    evidenceQuotes = [],
    observedAt = null,
    expiresAt = null,
    importance = null
  } = {}) {
    const valid = this.#validate({ chatJid, memberJid, kind, key, value })
    if (valid.rejected) return null

    const at = Number(observedAt ?? this.now())
    const cleanConfidence = clampConfidence(
      confidence ??
        (valid.kind === 'correction'
          ? 0.9
          : valid.kind === 'fact'
            ? 0.7
            : valid.kind === 'preference'
              ? 0.6
              : 0.3),
      0.5
    )
    const provenanceValue =
      cleanText(provenance) ||
      (valid.kind === 'correction'
        ? 'explicit_correction'
        : valid.kind === 'fact'
          ? 'stated_in_chat'
          : valid.kind === 'preference'
            ? 'stated_preference'
            : 'llm_hypothesis')
    const expires =
      expiresAt == null ? at + Math.max(1, this.defaultTtlSec) : Math.floor(Number(expiresAt))
    const dedupeKey = preferenceDedupeKey({
      chatJid: valid.chatJid,
      memberJid: valid.memberJid,
      kind: valid.kind,
      key: valid.key,
      value: valid.value
    })
    const existingExact = this.store.getAdaptiveKnowledgeByDedupe(valid.chatJid, dedupeKey)
    const existingForKey = this.store
      .listAdaptiveKnowledge({
        chatJid: valid.chatJid,
        memberJid: valid.memberJid,
        key: valid.key,
        statuses: ['active', 'conflicted'],
        includeExpired: true,
        now: 0,
        limit: 200
      })
      .filter((row) => row.id !== existingExact?.id)

    const explicitCorrection =
      valid.kind === 'correction' || /^explicit/i.test(provenanceValue)
    const explicitRows = existingForKey.filter(isExplicitRow)
    let newStatus = 'active'
    const supersedeIds = []
    const conflictIds = []

    if (existingForKey.length) {
      if (explicitCorrection) {
        newStatus = 'active'
        supersedeIds.push(...existingForKey.map((row) => row.id))
      } else if (explicitRows.length) {
        // Inferensi tidak boleh menimpa informasi eksplisit; simpan sebagai konflik.
        newStatus = 'conflicted'
      } else {
        newStatus = 'conflicted'
        conflictIds.push(...existingForKey.map((row) => row.id))
      }
    }

    const previousEvidence = existingExact?.evidence_count || 0
    const evidenceCount = previousEvidence + 1
    const mergedIds = mergeArrays(existingExact?.source_message_ids || [], sourceMessageIds)
    const mergedRefs = mergeArrays(existingExact?.source_message_refs || [], sourceMessageRefs)
    const mergedQuotes = mergeArrays(existingExact?.evidence_quotes || [], evidenceQuotes)
    const finalConfidence = Math.max(Number(existingExact?.confidence || 0), cleanConfidence)
    const evaluation = scoreImportance({
      text: `${valid.key} ${valid.value}`,
      explicit: valid.kind !== 'hypothesis',
      relevance: valid.kind === 'hypothesis' ? 0.4 : 0.8,
      frequency: evidenceCount,
      consistency: finalConfidence,
      memberRelated: true
    })
    const importanceValue = importance == null ? evaluation.score : clampConfidence(importance)

    let saved
    if (existingExact) {
      this.store.updateAdaptiveKnowledge(existingExact.id, {
        value: existingExact.value,
        confidence: finalConfidence,
        importance: importanceValue,
        status: existingExact.status === 'active' ? newStatus : existingExact.status,
        provenance: existingExact.provenance || provenanceValue,
        source_message_ids: mergedIds,
        source_message_refs: mergedRefs,
        evidence_quotes: mergedQuotes,
        evidence_count: evidenceCount,
        observed_at: at,
        updated_at: at,
        expires_at: expires
      })
      saved = this.store.getAdaptiveKnowledge(existingExact.id)
    } else {
      saved = this.store.insertAdaptiveKnowledge({
        chatJid: valid.chatJid,
        memberJid: valid.memberJid,
        kind: valid.kind,
        key: valid.key,
        value: valid.value,
        confidence: finalConfidence,
        importance: importanceValue,
        status: newStatus,
        provenance: provenanceValue,
        sourceMessageIds: mergedIds,
        sourceMessageRefs: mergedRefs,
        evidenceQuotes: mergedQuotes,
        evidenceCount,
        observedAt: at,
        createdAt: at,
        updatedAt: at,
        expiresAt: expires,
        supersededBy: null,
        dedupeKey
      })
    }

    for (const id of supersedeIds) {
      this.store.updateAdaptiveKnowledge(id, {
        status: 'superseded',
        superseded_by: saved.id,
        updated_at: at
      })
    }
    for (const id of conflictIds) {
      this.store.updateAdaptiveKnowledge(id, { status: 'conflicted', updated_at: at })
    }

    return saved
  }

  /** Catat koreksi eksplisit anggota terhadap perilaku Celia. */
  recordCorrection({
    chatJid,
    memberJid,
    key = 'koreksi_gaya',
    value,
    confidence = 0.9,
    ...rest
  } = {}) {
    return this.record({
      chatJid,
      memberJid,
      kind: 'correction',
      key,
      value,
      confidence,
      provenance: 'explicit_correction',
      ...rest
    })
  }

  /**
   * Preferensi aktif yang layak dipakai untuk adaptasi balasan anggota ini.
   * Hanya kind preference/correction dengan confidence >= minConfidence.
   */
  effectiveFor({ chatJid, memberJid, limit = null, at = this.now() } = {}) {
    const chat = cleanText(chatJid)
    if (!chat) throw new Error('chatJid wajib diisi')
    const member = normalizeMember(memberJid)
    if (!member) return []
    this.store.expireAdaptiveKnowledge?.(at)
    const rows = this.store.listAdaptiveKnowledge({
      chatJid: chat,
      memberJid: member,
      kinds: ['preference', 'correction'],
      statuses: ['active'],
      includeExpired: false,
      now: at,
      limit: 500
    })
    const filtered = rows.filter((row) => Number(row.confidence) >= this.minConfidence)
    filtered.sort((a, b) => {
      const ax = a.kind === 'correction' ? 0 : 1
      const bx = b.kind === 'correction' ? 0 : 1
      if (ax !== bx) return ax - bx
      if (Number(b.confidence) !== Number(a.confidence)) {
        return Number(b.confidence) - Number(a.confidence)
      }
      if (Number(b.evidence_count) !== Number(a.evidence_count)) {
        return Number(b.evidence_count) - Number(a.evidence_count)
      }
      if (Number(b.updated_at) !== Number(a.updated_at)) {
        return Number(b.updated_at) - Number(a.updated_at)
      }
      return Number(a.id) - Number(b.id)
    })
    const max = Math.max(1, Number(limit) || this.maxItems)
    return filtered.slice(0, max)
  }

  /**
   * Cari pengetahuan aktif (fact/preference) satu chat, bisa lintas anggota.
   * Dipakai untuk group-aware retrieval dengan atribusi pemilik sumber.
   * Selalu dibatasi chat_jid; DM dan grup berbeda tidak pernah tercampur.
   */
  searchKnowledge({
    chatJid,
    query = '',
    memberJid = null,
    memberName = null,
    limit = 5,
    minConfidence = null,
    at = this.now()
  } = {}) {
    const chat = cleanText(chatJid)
    if (!chat) throw new Error('chatJid wajib diisi')
    this.store.expireAdaptiveKnowledge?.(at)
    const rows = this.store.listAdaptiveKnowledge({
      chatJid: chat,
      memberJid: memberJid ? normalizeMember(memberJid) : null,
      kinds: ['fact', 'preference', 'correction'],
      statuses: ['active'],
      includeExpired: false,
      now: at,
      limit: 500
    })
    const threshold =
      minConfidence == null
        ? this.minConfidence
        : clampConfidence(minConfidence, this.minConfidence)
    const filtered = rows.filter(
      (row) =>
        Number(row.confidence) >= threshold &&
        !(row.kind === 'correction' && isPreferenceKey(row.key))
    )
    const queryTokens = [...new Set(tokenize(query))]
    const queryEmbedding = queryTokens.length ? embedText(query) : null
    const aliasTokens = memberName ? [...new Set(tokenize(memberName))] : []
    const nowSec = Number(at)

    const scored = filtered.map((row) => {
      const haystack = `${row.key} ${row.value} ${(row.evidence_quotes || []).join(' ')} ${row.member_jid || ''}`
      const hayTokens = new Set(tokenize(haystack))
      const hits = queryTokens.filter((token) => hayTokens.has(token)).length
      const lexical = queryTokens.length ? hits / queryTokens.length : 0
      const semantic = queryEmbedding
        ? cosineSimilarity(queryEmbedding, embedText(haystack))
        : 0
      const relevance = hybridRelevance(lexical, semantic)
      const aliasHit =
        aliasTokens.length > 0 &&
        aliasTokens.every((token) => haystack.toLowerCase().includes(token))
          ? 1
          : 0
      const ageSec = Math.max(0, nowSec - Number(row.observed_at || 0))
      const recency = 1 / (1 + ageSec / (30 * 86400))
      const score =
        Math.round(
          (relevance * 10 +
            aliasHit * 3 +
            Number(row.confidence || 0) * 2 +
            Number(row.importance || 0) +
            recency) *
            10000
        ) / 10000
      return { row, score }
    })

    scored.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score
      if (Number(b.row.updated_at) !== Number(a.row.updated_at)) {
        return Number(b.row.updated_at) - Number(a.row.updated_at)
      }
      return Number(a.row.id) - Number(b.row.id)
    })
    const max = Math.max(1, Math.min(50, Number(limit) || 5))
    return scored.slice(0, max).map((entry) => entry.row)
  }

  list({
    chatJid,
    memberJid = null,
    kind = null,
    kinds = null,
    statuses = null,
    includeExpired = false,
    limit = 100
  } = {}) {
    const chat = cleanText(chatJid)
    if (!chat) throw new Error('chatJid wajib diisi')
    return this.store.listAdaptiveKnowledge({
      chatJid: chat,
      memberJid: memberJid ? normalizeMember(memberJid) : null,
      kind,
      kinds,
      statuses,
      includeExpired,
      now: this.now(),
      limit
    })
  }

  conflictsFor({ chatJid, memberJid = null, limit = 50 } = {}) {
    return this.list({
      chatJid,
      memberJid,
      statuses: ['conflicted'],
      limit
    })
  }

  expireDue(at = this.now()) {
    return this.store.expireAdaptiveKnowledge(at)
  }

  remove(id) {
    return this.store.deleteAdaptiveKnowledge(id)
  }

  removeForMember(chatJid, memberJid) {
    return this.store.deleteAdaptiveKnowledgeForMember(chatJid, normalizeMember(memberJid))
  }

  removeForChat(chatJid) {
    return this.store.deleteAdaptiveKnowledgeForChat(chatJid)
  }
}

/** Format preferensi personal (dengan provenance ringkas) untuk prompt/status. */
export function formatPreferencesForPrompt(preferences = [], { maxItems = 5 } = {}) {
  const list = Array.isArray(preferences)
    ? preferences.slice(0, Math.max(0, Number(maxItems) || 5))
    : []
  if (!list.length) return ''
  const lines = ['[Preferensi personal anggota ini (berbasis bukti percakapan)]']
  for (const preference of list) {
    const label = preference.kind === 'correction' ? 'koreksi eksplisit' : 'preferensi'
    const confidence = Math.round(Number(preference.confidence || 0) * 100)
    const refs = [
      ...(preference.source_message_refs || []),
      ...(preference.source_message_ids || []).map((id) => `#${id}`)
    ]
    const provenance = preference.provenance || 'tidak diketahui'
    lines.push(
      `- ${preference.value} [${label}; keyakinan ${confidence}%; bukti ${preference.evidence_count}x; sumber ${refs[0] || '-'}; provenance ${provenance}]`
    )
  }
  return lines.join('\n')
}
