/**
 * Relationship memory antaranggota dalam satu chat.
 *
 * Prinsip:
 * - Semua data terikat pada chat_jid (tidak ada kebocoran antargrup).
 * - Pasangan anggota disimpan terurut agar tidak duplikat.
 * - Informasi eksplisit dan observasi dipisah; observasi butuh bukti cukup
 *   sebelum dianggap pola.
 * - Relasi yang bertentangan disimpan semuanya dan ditandai `conflict`,
 *   tidak disimpulkan sepihak.
 */

import { nowSec } from '../util.js'
import { scoreImportance } from '../memory/importance.js'
import {
  cleanText,
  isSensitiveInfo,
  normalizeMember,
  normalizeRelationType
} from './text.js'

export const EXPLICIT_RELATION_CONFIDENCE = 0.7
export const OBSERVED_RELATION_BASE_CONFIDENCE = 0.35
export const OBSERVED_RELATION_MIN_EVIDENCE = 2
const OBSERVED_RELATION_TYPE = 'sering_berinteraksi'

const OPPOSITES = [
  ['teman', 'musuh'],
  ['sahabat', 'musuh'],
  ['keluarga', 'bukan_keluarga'],
  ['dekat', 'jauh'],
  ['suka', 'tidak_suka'],
  ['pacaran', 'putus'],
  ['menikah', 'cerai']
]

/** Apakah dua tipe relasi saling bertentangan. */
export function relationsConflict(a, b) {
  const left = normalizeRelationType(a)
  const right = normalizeRelationType(b)
  if (!left || !right || left === right) return false
  if (left === `bukan_${right}` || right === `bukan_${left}`) return true
  if (left === `tidak_${right}` || right === `tidak_${left}`) return true
  return OPPOSITES.some(
    ([x, y]) => (left === x && right === y) || (left === y && right === x)
  )
}

const PRONOUNS = new Set([
  'aku',
  'saya',
  'gue',
  'gw',
  'kamu',
  'kau',
  'lo',
  'lu',
  'dia',
  'mereka',
  'kita',
  'kami',
  'semua',
  'orang'
])

function normalizeParty(value) {
  return cleanText(value).replace(/^[,.\-]+|[,.\-]+$/g, '').slice(0, 120)
}

function resolveKnownMember(raw, knownMembers = []) {
  const wanted = cleanText(raw).toLowerCase()
  if (!wanted) return null
  for (const member of knownMembers || []) {
    if (!member) continue
    const candidates = [
      member.jid,
      member.senderJid,
      member.phoneNumber,
      member.lid,
      member.name,
      member.displayName
    ]
      .map((value) => cleanText(value).toLowerCase())
      .filter(Boolean)
    if (candidates.includes(wanted)) {
      return (
        normalizeParty(member.jid || member.senderJid || member.phoneNumber || member.lid) ||
        normalizeParty(member.name || member.displayName)
      )
    }
  }
  return null
}

/**
 * Parser pernyataan relasi eksplisit berbahasa Indonesia.
 * Konservatif: hanya pola jelas seperti "aku sama Budi teman" atau "Budi itu temanku".
 * @returns {{ other: string, relationType: string, description: string } | null}
 */
export function parseRelationshipStatement(text) {
  const clean = cleanText(text)
  if (!clean || clean.length > 500) return null

  const patterns = [
    {
      type: 'negated',
      re: /(?:aku|saya|gue|gw)\s+(?:sama|dengan|dan)\s+([\p{L}\p{N}_.@-]+(?:\s+[\p{L}\p{N}_.@-]+)?)\s+(?:itu\s+)?(?:bukan|tidak|nggak|gak)\s+(teman|sahabat|keluarga|pacar|saudara|rekan(?:\s+kerja)?)/iu
    },
    {
      type: 'positive',
      re: /(?:aku|saya|gue|gw)\s+(?:sama|dengan|dan)\s+([\p{L}\p{N}_.@-]+(?:\s+[\p{L}\p{N}_.@-]+)?)\s+(?:itu\s+|adalah\s+)?(teman|sahabat|kakak|adik|kembar|sepupu|pacar|mantan|musuh|saudara|keluarga|suami|istri|rekan(?:\s+kerja)?)/iu
    },
    {
      type: 'reverse',
      re: /([\p{L}\p{N}_.@-]+(?:\s+[\p{L}\p{N}_.@-]+)?)\s+(?:itu\s+)?(teman|sahabat|kakak|adik|sepupu|pacar|musuh|saudara|keluarga)\s*(?:ku|aku|saya)\b/iu
    },
    {
      type: 'positive',
      re: /(?:aku|saya|gue|gw)\s+(?:itu\s+)?(?:berteman|bersahabat)\s+(?:sama|dengan)\s+([\p{L}\p{N}_.@-]+(?:\s+[\p{L}\p{N}_.@-]+)?)/iu,
      invert: true
    }
  ]

  for (const pattern of patterns) {
    const match = pattern.re.exec(clean)
    if (!match) continue
    const other = normalizeParty(match[1].replace(/\s+(?:itu|adalah)$/i, ''))
    const rawType = pattern.invert ? 'teman' : match[2]
    if (!other || PRONOUNS.has(other.toLowerCase())) continue
    let relationType = normalizeRelationType(rawType)
    if (pattern.type === 'negated') relationType = `bukan_${relationType}`
    if (!relationType) continue
    return {
      other,
      relationType,
      description: cleanText(match[0]).slice(0, 200)
    }
  }
  return null
}

export class RelationshipMemory {
  constructor({ store, now = () => nowSec() } = {}) {
    if (!store) throw new Error('RelationshipMemory membutuhkan Store')
    this.store = store
    this.now = now
  }

  #pair(memberA, memberB) {
    const a = normalizeMember(memberA)
    const b = normalizeMember(memberB)
    if (!a || !b) throw new Error('memberA dan memberB wajib diisi')
    if (a.toLowerCase() === b.toLowerCase()) {
      throw new Error('Relasi tidak bisa dibuat dengan diri sendiri')
    }
    return a.toLowerCase() <= b.toLowerCase() ? [a, b] : [b, a]
  }

  #pairRows(chatJid, a, b) {
    const rows = this.store.listRelationships({
      chatJid,
      members: [a, b],
      includeObserved: true,
      minEvidence: 1,
      limit: 500
    })
    const left = a.toLowerCase()
    const right = b.toLowerCase()
    return rows.filter((row) => {
      const x = String(row.member_a).toLowerCase()
      const y = String(row.member_b).toLowerCase()
      return (x === left && y === right) || (x === right && y === left)
    })
  }

  #decorate(row, pairRows) {
    if (!row) return row
    const conflicting = pairRows
      .filter((other) => other.id !== row.id && relationsConflict(row.relation_type, other.relation_type))
      .map((other) => ({
        id: other.id,
        relation_type: other.relation_type,
        source: other.source,
        description: other.description
      }))
    return { ...row, conflict: conflicting.length > 0, conflicting }
  }

  /**
   * Simpan atau perbarui relasi antar dua anggota.
   * Mengembalikan null bila informasi sensitif tidak boleh disimpan otomatis.
   */
  upsert({
    chatJid,
    memberA,
    memberB,
    relationType,
    description = null,
    source = 'explicit',
    confidence = null,
    at = this.now()
  }) {
    const chat = cleanText(chatJid)
    if (!chat) throw new Error('chatJid wajib diisi')
    const type = normalizeRelationType(relationType)
    if (!type) throw new Error('relationType wajib diisi')
    const [a, b] = this.#pair(memberA, memberB)
    const desc = description == null ? null : cleanText(description).slice(0, 300) || null
    if (isSensitiveInfo(desc || '') || isSensitiveInfo(type)) return null

    const existing = this.store.getRelationship(chat, a, b, type)
    const evidenceCount = (existing?.evidence_count || 0) + 1
    const cleanSource = existing?.source === 'explicit' ? 'explicit' : source === 'observed' ? 'observed' : 'explicit'
    const confidenceValue =
      cleanSource === 'explicit'
        ? Math.min(
            1,
            Math.max(
              Number(existing?.confidence || 0),
              confidence == null ? EXPLICIT_RELATION_CONFIDENCE : Number(confidence)
            )
          )
        : Math.min(0.8, OBSERVED_RELATION_BASE_CONFIDENCE + 0.1 * evidenceCount)
    const importanceResult = scoreImportance({
      text: desc || type,
      explicit: cleanSource === 'explicit',
      relevance: cleanSource === 'explicit' ? 0.7 : 0.5,
      frequency: evidenceCount,
      consistency: cleanSource === 'explicit' ? 0.9 : 0.5,
      memberRelated: true
    })
    const finalDescription =
      cleanSource === 'observed' && existing?.source === 'explicit'
        ? existing.description
        : desc ?? existing?.description ?? null

    const row = this.store.saveRelationship({
      chatJid: chat,
      memberA: a,
      memberB: b,
      relationType: type,
      description: finalDescription,
      source: cleanSource,
      evidenceCount,
      confidence: confidenceValue,
      importance: importanceResult.score,
      firstSeenAt: existing?.first_seen_at || at,
      lastSeenAt: at,
      updatedAt: at
    })
    return this.#decorate(row, this.#pairRows(chat, a, b))
  }

  /** Catat kemunculan bersama dua anggota dalam percakapan (observasi). */
  observe({ chatJid, memberA, memberB, at = this.now() } = {}) {
    const row = this.upsert({
      chatJid,
      memberA,
      memberB,
      relationType: OBSERVED_RELATION_TYPE,
      description: 'sering muncul bersama dalam percakapan',
      source: 'observed',
      at
    })
    if (!row) return null
    return { ...row, established: row.evidence_count >= OBSERVED_RELATION_MIN_EVIDENCE }
  }

  /**
   * Pelajari pernyataan relasi eksplisit dari pesan anggota.
   * @returns {object|null} relasi tersimpan, atau null bila tidak ada pola jelas.
   */
  noteStatement({
    chatJid,
    speaker,
    speakerName = null,
    text,
    knownMembers = [],
    at = this.now()
  } = {}) {
    const speakerMember = normalizeMember(speaker || speakerName)
    if (!speakerMember) return null
    const parsed = parseRelationshipStatement(text)
    if (!parsed) return null

    const resolved = resolveKnownMember(parsed.other, knownMembers)
    const other = resolved || normalizeMember(parsed.other)
    if (!other || other.toLowerCase() === speakerMember.toLowerCase()) return null
    return this.upsert({
      chatJid,
      memberA: speakerMember,
      memberB: other,
      relationType: parsed.relationType,
      description: parsed.description,
      source: 'explicit',
      at
    })
  }

  /** Semua relasi antara dua anggota (termasuk yang bertentangan). */
  getBetween(chatJid, memberA, memberB) {
    const chat = cleanText(chatJid)
    if (!chat) throw new Error('chatJid wajib diisi')
    const [a, b] = this.#pair(memberA, memberB)
    const rows = this.#pairRows(chat, a, b)
    return rows.map((row) => this.#decorate(row, rows))
  }

  /**
   * Daftar relasi di satu chat, opsional dibatasi ke anggota tertentu.
   */
  list({
    chatJid,
    member = null,
    memberName = null,
    includeObserved = true,
    minEvidence = 1,
    limit = 50
  } = {}) {
    const chat = cleanText(chatJid)
    if (!chat) throw new Error('chatJid wajib diisi')
    const members = [member, memberName].filter(Boolean)
    const rows = this.store.listRelationships({
      chatJid: chat,
      members,
      includeObserved,
      minEvidence,
      limit
    })
    return rows.map((row) => this.#decorate(row, this.#pairRows(chat, row.member_a, row.member_b)))
  }

  /**
   * Relasi yang relevan untuk anggota yang sedang berbicara.
   * Observasi hanya dipakai bila buktinya cukup (>= 2 kejadian).
   */
  relevantFor({ chatJid, member = null, memberName = null, limit = 5 } = {}) {
    const rows = this.list({
      chatJid,
      member,
      memberName,
      includeObserved: true,
      minEvidence: 1,
      limit: 200
    }).filter(
      (row) => row.source === 'explicit' || row.evidence_count >= OBSERVED_RELATION_MIN_EVIDENCE
    )
    const max = Math.max(1, Number(limit) || 5)
    return rows.slice(0, max)
  }

  /** Hubungkan episode memori dengan anggota terkait. */
  linkEpisode({ chatJid, episodeId, memberJids = [], at = this.now() } = {}) {
    const chat = cleanText(chatJid)
    if (!chat) throw new Error('chatJid wajib diisi')
    const id = Number(episodeId)
    if (!Number.isInteger(id) || id <= 0) throw new Error('episodeId tidak valid')
    const episode = this.store.getEpisode(id)
    if (!episode) throw new Error(`Episode ${id} tidak ditemukan`)
    if (episode.chat_jid !== chat) throw new Error(`Episode ${id} bukan milik chat ${chat}`)
    const members = [
      ...new Set((memberJids.length ? memberJids : episode.participants).map(normalizeMember).filter(Boolean))
    ]
    let linked = 0
    for (const memberJid of members) {
      linked += this.store.addEpisodeMember({ episodeId: id, chatJid: chat, memberJid, at })
    }
    return { episodeId: id, linked, members }
  }

  /** Episode yang terhubung dengan anggota tertentu di chat tertentu. */
  episodesForMember(chatJid, memberJid, limit = 10) {
    const chat = cleanText(chatJid)
    if (!chat) throw new Error('chatJid wajib diisi')
    const member = normalizeMember(memberJid)
    if (!member) throw new Error('memberJid wajib diisi')
    const ids = this.store.listEpisodesForMember(chat, member, limit)
    return ids.map((id) => this.store.getEpisode(id)).filter(Boolean)
  }

  remove(id) {
    return this.store.deleteRelationship(id)
  }

  removeForMember(chatJid, memberJid) {
    this.store.deleteEpisodeMembersForMember?.(chatJid, memberJid)
    return this.store.deleteRelationshipsForMember(chatJid, memberJid)
  }

  removeForChat(chatJid) {
    this.store.deleteEpisodeMembersForChat?.(chatJid)
    return this.store.deleteRelationshipsForChat(chatJid)
  }
}
