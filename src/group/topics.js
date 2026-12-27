/**
 * Group Topic Manager.
 *
 * Mengelola siklus hidup topik percakapan grup:
 * emerging → active → cooling → completed / superseded, dan reopened bila ada
 * informasi baru. Semua state persisten di SQLite dan terisolasi per chat_jid.
 *
 * Prinsip penting:
 * - Diam beberapa menit TIDAK menyimpulkan topik selesai.
 * - Completion butuh sinyal eksplisit/penutup atau topik benar-benar digantikan.
 * - Topik completed/superseded tidak boleh diangkat lagi tanpa bukti baru.
 */

import { nowSec } from '../util.js'
import {
  cleanText,
  isSensitiveInfo,
  looksLikePromptInjection,
  normalizeTopic,
  textSimilarity,
  topicHints
} from '../social/text.js'
import { parseBoundaryStatement } from '../social/boundaries.js'

export const TOPIC_STATUSES = Object.freeze([
  'emerging',
  'active',
  'cooling',
  'completed',
  'superseded',
  'reopened'
])

const ACTIVE_STATUSES = ['emerging', 'active', 'reopened']
const CLOSED_STATUSES = ['completed', 'superseded']

const CLOSING_RE =
  /\b(?:oke|ok|okay|sip|siap|udah paham|sudah paham|paham|makasih|makasi|thanks|thank you|terima kasih|selesai|clear|cukup|done|gitu aja|udah ya|udah deh)\b/i

const GENERIC_TOPIC_STOP = new Set([
  'yang',
  'dan',
  'di',
  'ke',
  'dari',
  'itu',
  'ini',
  'aku',
  'kamu',
  'gue',
  'gw',
  'sudah',
  'udah',
  'selesai',
  'cukup',
  'done',
  'ya',
  'deh',
  'dong',
  'yuk',
  'aja',
  'sih',
  'nih',
  'dulu',
  'bareng',
  'terus',
  'mau',
  'topik',
  'bahasan',
  'pembahasan'
])

function displayTopic(key) {
  return String(key)
    .split(/[\s_-]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
}

/**
 * Ekstrak topik dari teks: kosakata topik umum + frasa eksplisit
 * ("topik X", "bahas X", "ngomongin X").
 * @returns {{ key: string, name: string }[]}
 */
export function extractTopicsFromText(text = '') {
  const clean = cleanText(text)
  if (!clean || isSensitiveInfo(clean) || looksLikePromptInjection(clean)) return []
  const found = new Map()
  for (const topic of topicHints(clean)) {
    found.set(topic, displayTopic(topic))
  }

  const explicitRe =
    /\b(?:topik(?:nya)?|bahas(?:an)?|ngomongin|obrolin)\s+([\p{L}\p{N}][\p{L}\p{N}\s_-]{1,40})/giu
  for (const match of clean.matchAll(explicitRe)) {
    const raw = cleanText(match[1]).replace(/[.!?,;]+.*$/, '')
    const words = raw
      .toLowerCase()
      .split(/\s+/)
      .filter((word) => word && !GENERIC_TOPIC_STOP.has(word))
      .slice(0, 3)
    if (!words.length) continue
    const key = normalizeTopic(words.join(' '))
    if (!key || key.length < 3 || isSensitiveInfo(key)) continue
    if (!found.has(key)) found.set(key, displayTopic(key))
  }
  return [...found.entries()].map(([key, name]) => ({ key, name }))
}

/**
 * Deteksi sinyal penutup topik dari sebuah pesan.
 * @returns {{ generic: boolean, explicitTopicKey: string|null, explicitTopicName: string|null } | null}
 */
export function detectTopicClosure(text = '') {
  const clean = cleanText(text)
  if (!clean) return null
  const explicit =
    /\b(?:topik|bahasan|pembahasan|soal)\s+(.+?)\s+(?:udah|sudah)?\s*(?:selesai|cukup|done|kelar)\b/i.exec(
      clean
    ) ||
    /\budah\s+(?:bahas|ngomongin|obrolin)\s+(.+?)\s*(?:ya|deh|kok)?$/i.exec(clean) ||
    /\bselesai(?:in)?\s+(?:bahas|topik)\s+(.+)$/i.exec(clean)
  if (explicit) {
    const name = cleanText(explicit[1])
    const key = normalizeTopic(name)
    if (key) return { generic: false, explicitTopicKey: key, explicitTopicName: displayTopic(key) }
  }
  if (clean.length <= 80 && CLOSING_RE.test(clean)) {
    return { generic: true, explicitTopicKey: null, explicitTopicName: null }
  }
  return null
}

function mentionNameInText(text, name) {
  const clean = cleanText(text).toLowerCase()
  const cleanName = cleanText(name).toLowerCase()
  if (!clean || cleanName.length < 2) return false
  const escaped = cleanName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'iu').test(clean)
}

function hasRelevantNewInfo(text, topicKey, topicName = topicKey) {
  const clean = cleanText(text).toLowerCase()
  if (!clean) return false
  const stripped = clean
    .replaceAll(String(topicKey || '').toLowerCase(), '')
    .replaceAll(String(topicName || '').toLowerCase(), '')
    .replace(/[^\p{L}\p{N}]+/gu, '')
    .trim()
  return stripped.length >= 2
}

export class GroupTopicManager {
  constructor({ store, config = null, now = () => nowSec() } = {}) {
    if (!store) throw new Error('GroupTopicManager membutuhkan Store')
    this.store = store
    this.config = config
    this.now = now
  }

  get coolingAfterSec() {
    const settings = this.config?.persona?.groupTopics || {}
    return Math.max(60, Number(settings.coolingAfterSec) || 300)
  }

  get supersedeAfterSec() {
    const settings = this.config?.persona?.groupTopics || {}
    return Math.max(0, Number(settings.supersedeAfterSec) || 0)
  }

  #decorate(row, { includeSources = false, includeParticipants = true } = {}) {
    if (!row) return null
    const participants = includeParticipants
      ? this.store.listGroupTopicParticipants(row.id)
      : []
    const sources = includeSources ? this.store.listGroupTopicSources(row.id, 10) : []
    return {
      ...row,
      participants,
      ...(includeSources ? { sources } : {})
    }
  }

  listTopics({
    chatJid,
    statuses = null,
    memberJid = null,
    limit = 50,
    includeSources = false
  } = {}) {
    const rows = this.store.listGroupTopics({
      chatJid,
      statuses,
      memberJid,
      limit
    })
    return rows.map((row) => this.#decorate(row, { includeSources }))
  }

  getTopic({ chatJid, topicKey } = {}) {
    const row = this.store.getGroupTopicByKey(
      cleanText(chatJid),
      normalizeTopic(topicKey)
    )
    return row ? this.#decorate(row) : null
  }

  /**
   * Proses satu pesan grup dan perbarui lifecycle topik.
   */
  processMessage({
    chatJid,
    memberJid = null,
    memberName = null,
    text = '',
    memoryId = null,
    messageId = null,
    at = this.now()
  } = {}) {
    const chat = cleanText(chatJid)
    if (!chat) throw new Error('chatJid wajib diisi')
    const clean = cleanText(text)
    if (!clean) return { topics: [], closed: [], cooling: [], superseded: [] }

    this.sweep({ chatJid: chat, at })

    // Perintah batasan topik bukan bahan pembicaraan.
    const boundary = parseBoundaryStatement(clean)
    if (boundary && boundary.subject) {
      if (boundary.remove) {
        const existing = this.store.getGroupTopicByKey(chat, boundary.subject)
        if (existing) {
          this.store.updateGroupTopic(existing.id, {
            status: 'reopened',
            closed_at: null,
            status_reason: 'anggota mengizinkan topik dibahas lagi',
            last_seen_at: at,
            updated_at: at,
            confidence: Math.min(1, Number(existing.confidence || 0.5) + 0.05)
          })
          return {
            topics: [this.#decorate(this.store.getGroupTopic(existing.id))],
            closed: [],
            cooling: [],
            superseded: []
          }
        }
      } else if (boundary.boundaryType === 'topic' && boundary.action !== 'prefer') {
        const existing = this.store.getGroupTopicByKey(chat, boundary.subject)
        if (existing) {
          this.store.updateGroupTopic(existing.id, {
            status: 'completed',
            closed_at: at,
            status_reason: 'anggota meminta untuk tidak membahas topik ini',
            updated_at: at
          })
          return {
            topics: [],
            closed: [this.#decorate(this.store.getGroupTopic(existing.id))],
            cooling: [],
            superseded: []
          }
        }
        return { topics: [], closed: [], cooling: [], superseded: [] }
      }
    }

    const detected = extractTopicsFromText(clean)
    const closure = detectTopicClosure(clean)
    const closed = []
    const cooling = []
    const superseded = []

    // Penutupan eksplisit untuk topik tertentu.
    if (closure && closure.explicitTopicKey) {
      const existing = this.store.getGroupTopicByKey(chat, closure.explicitTopicKey)
      if (existing) {
        this.store.updateGroupTopic(existing.id, {
          status: 'completed',
          closed_at: at,
          status_reason: `anggota menyatakan topik selesai: "${clean.slice(0, 120)}"`,
          last_seen_at: at,
          updated_at: at
        })
        if (memberJid) {
          this.store.addGroupTopicParticipant({
            topicId: existing.id,
            memberJid,
            memberName,
            at
          })
        }
        if (memoryId != null) {
          this.store.addGroupTopicSource({
            topicId: existing.id,
            memoryId,
            messageId,
            at
          })
        }
        closed.push(this.#decorate(this.store.getGroupTopic(existing.id), { includeSources: true }))
      }
      return { topics: [], closed, cooling, superseded }
    }

    // Tidak ada topik baru di pesan ini: mungkin penutup generik ("oke, makasih").
    if (!detected.length) {
      if (closure?.generic) {
        const active = this.store.listGroupTopics({
          chatJid: chat,
          statuses: ACTIVE_STATUSES,
          limit: 10
        })
        for (const topic of active) {
          this.store.updateGroupTopic(topic.id, {
            status: 'completed',
            closed_at: at,
            status_reason: `anggota memberi penutup/konfirmasi: "${clean.slice(0, 120)}"`,
            updated_at: at
          })
          if (memberJid) {
            this.store.addGroupTopicParticipant({
              topicId: topic.id,
              memberJid,
              memberName,
              at
            })
          }
          closed.push(this.#decorate(this.store.getGroupTopic(topic.id)))
        }
      }
      return { topics: [], closed, cooling, superseded }
    }

    const updated = []
    const detectedKeys = new Set(detected.map((topic) => topic.key))
    for (const topic of detected) {
      const existing = this.store.getGroupTopicByKey(chat, topic.key)
      let row
      if (!existing) {
        row = this.store.insertGroupTopic({
          chatJid: chat,
          topicKey: topic.key,
          name: topic.name,
          summary: clean.slice(0, 180),
          status: 'emerging',
          confidence: 0.5,
          firstSeenAt: at,
          lastSeenAt: at,
          statusReason: 'topik baru muncul',
          at
        })
      } else {
        let nextStatus = existing.status
        let reason = existing.status_reason
        let confidence = Number(existing.confidence || 0.5)
        let closedAt = existing.closed_at
        if (CLOSED_STATUSES.includes(existing.status)) {
          if (hasRelevantNewInfo(clean, topic.key, topic.name)) {
            nextStatus = 'reopened'
            closedAt = null
            reason = 'topik disebut lagi dengan informasi baru'
            confidence = Math.min(1, confidence + 0.05)
          } else {
            nextStatus = existing.status
          }
        } else if (existing.status === 'cooling') {
          nextStatus = 'active'
          reason = 'aktivitas baru muncul kembali'
          confidence = Math.min(1, confidence + 0.05)
        } else if (existing.status === 'emerging') {
          nextStatus = 'active'
          reason = 'dibahas lagi oleh anggota'
          confidence = Math.min(1, confidence + 0.05)
        } else if (existing.status === 'reopened') {
          nextStatus = 'active'
          reason = 'pembahasan berlanjut'
          confidence = Math.min(1, confidence + 0.05)
        } else {
          nextStatus = 'active'
          reason = reason || 'pembahasan berlanjut'
          confidence = Math.min(0.95, confidence + 0.05)
        }
        this.store.updateGroupTopic(existing.id, {
          status: nextStatus,
          summary: clean.slice(0, 180),
          confidence,
          last_seen_at: at,
          closed_at: closedAt,
          status_reason: reason,
          updated_at: at
        })
        row = this.store.getGroupTopic(existing.id)
      }

      if (memberJid) {
        this.store.addGroupTopicParticipant({
          topicId: row.id,
          memberJid,
          memberName,
          at
        })
      }
      if (memoryId != null) {
        this.store.addGroupTopicSource({
          topicId: row.id,
          memoryId,
          messageId,
          at
        })
      }
      updated.push(this.#decorate(row, { includeSources: true }))
    }

    // Topic lain yang sedang aktif tapi tidak dibahas di pesan ini.
    const others = this.store
      .listGroupTopics({ chatJid: chat, statuses: ['emerging', 'active', 'reopened', 'cooling'], limit: 20 })
      .filter((row) => !detectedKeys.has(row.topic_key))
    for (const topic of others) {
      if (ACTIVE_STATUSES.includes(topic.status)) {
        this.store.updateGroupTopic(topic.id, {
          status: 'cooling',
          status_reason: `percakapan beralih ke topik lain: ${[...detectedKeys].join(', ')}`,
          updated_at: at
        })
        cooling.push(this.#decorate(this.store.getGroupTopic(topic.id)))
      } else if (
        topic.status === 'cooling' &&
        topic.last_seen_at <= at - this.supersedeAfterSec
      ) {
        this.store.updateGroupTopic(topic.id, {
          status: 'superseded',
          closed_at: at,
          status_reason: `digantikan topik baru: ${[...detectedKeys].join(', ')}`,
          updated_at: at
        })
        superseded.push(this.#decorate(this.store.getGroupTopic(topic.id)))
      }
    }

    return {
      topics: updated,
      closed,
      cooling,
      superseded
    }
  }

  /**
   * Tandai topik aktif yang sudah lama tidak aktif menjadi cooling.
   * Tidak pernah mengubah status menjadi completed karena diam.
   */
  sweep({ chatJid, at = this.now() } = {}) {
    const chat = cleanText(chatJid)
    if (!chat) throw new Error('chatJid wajib diisi')
    const rows = this.store.listGroupTopics({
      chatJid: chat,
      statuses: ACTIVE_STATUSES,
      limit: 100
    })
    let changed = 0
    for (const row of rows) {
      if (Number(row.last_seen_at) <= at - this.coolingAfterSec) {
        this.store.updateGroupTopic(row.id, {
          status: 'cooling',
          status_reason: 'tidak ada aktivitas lanjutan (cooling, belum tentu selesai)',
          updated_at: at
        })
        changed += 1
      }
    }
    return changed
  }

  /**
   * Konteks siklus topik untuk menyusun balasan dan anti-repetition.
   */
  analyzeForReply({ chatJid, text = '', at = this.now() } = {}) {
    const chat = cleanText(chatJid)
    if (!chat) throw new Error('chatJid wajib diisi')
    this.sweep({ chatJid: chat, at })
    const currentTopics = extractTopicsFromText(text)
    const currentKeys = new Set(currentTopics.map((topic) => topic.key))
    const activeTopics = this.listTopics({
      chatJid: chat,
      statuses: ACTIVE_STATUSES,
      limit: 5
    })
    const coolingTopics = this.listTopics({
      chatJid: chat,
      statuses: ['cooling'],
      limit: 3
    })
    const closedTopics = this.listTopics({
      chatJid: chat,
      statuses: CLOSED_STATUSES,
      limit: 8
    })
    const blockedTopics = closedTopics.filter((topic) => !currentKeys.has(topic.topic_key))
    return {
      currentTopics,
      activeTopics,
      coolingTopics,
      completedTopics: closedTopics.filter((topic) => topic.status === 'completed'),
      supersededTopics: closedTopics.filter((topic) => topic.status === 'superseded'),
      blockedTopics
    }
  }

  /**
   * Cek apakah balasan membawa kembali topik yang sudah selesai/ditinggalkan
   * atau mengulang pertanyaan yang sama persis dengan balasan bot sebelumnya.
   */
  checkReplyRepetition({
    chatJid,
    reply = '',
    currentText = '',
    at = this.now()
  } = {}) {
    const chat = cleanText(chatJid)
    const cleanReply = cleanText(reply)
    if (!chat || !cleanReply) return { repeated: false, topic: null, reason: null }
    const currentKeys = new Set(extractTopicsFromText(currentText).map((topic) => topic.key))
    const replyTopics = extractTopicsFromText(cleanReply)
    for (const topic of replyTopics) {
      if (currentKeys.has(topic.key)) continue
      const existing = this.store.getGroupTopicByKey(chat, topic.key)
      if (existing && CLOSED_STATUSES.includes(existing.status)) {
        // Jawaban teratribusi tentang anggota yang sedang disebut pengirim
        // (mis. ditanya hobi Andi lalu menjawab anime) bukan mengangkat ulang
        // topik closed tanpa alasan.
        const participants = this.store.listGroupTopicParticipants?.(existing.id) || []
        const attributedAnswer = participants.some(
          (participant) =>
            mentionNameInText(currentText, participant.member_name) &&
            mentionNameInText(cleanReply, participant.member_name)
        )
        if (attributedAnswer) continue
        return {
          repeated: true,
          topic: existing.name,
          topicKey: existing.topic_key,
          status: existing.status,
          reason: `topik "${existing.name}" sudah ${existing.status}`
        }
      }
    }

    if (cleanReply.includes('?')) {
      const recentBot = this.store
        .recentMemory(chat, 30)
        .filter((row) => row.role === 'assistant')
        .slice(-5)
      const similar = recentBot.find((row) => textSimilarity(row.content, cleanReply) >= 0.8)
      if (similar) {
        return {
          repeated: true,
          topic: null,
          topicKey: null,
          reason: 'pertanyaan mirip sudah pernah dikirim Celia',
          previousReply: String(similar.content).slice(0, 160)
        }
      }
    }
    return { repeated: false, topic: null, reason: null }
  }

  /**
   * Simpan topik hasil ekstraksi semantik (LLM) dengan bukti sumber.
   * Tidak dipakai untuk menutup topik; status tetap mengikuti siklus hidup.
   */
  upsertExtractedTopic({
    chatJid,
    name,
    summary = null,
    memberJid = null,
    memberName = null,
    memoryId = null,
    messageId = null,
    at = this.now()
  } = {}) {
    const chat = cleanText(chatJid)
    const key = normalizeTopic(name)
    if (!chat || !key) return null
    const cleanSummary = cleanText(summary).slice(0, 180) || displayTopic(key)
    const existing = this.store.getGroupTopicByKey(chat, key)
    let row
    if (!existing) {
      row = this.store.insertGroupTopic({
        chatJid: chat,
        topicKey: key,
        name: cleanText(name).slice(0, 80) || displayTopic(key),
        summary: cleanSummary,
        status: 'emerging',
        confidence: 0.6,
        firstSeenAt: at,
        lastSeenAt: at,
        statusReason: 'topik ditemukan dari pemahaman percakapan',
        at
      })
    } else {
      const nextStatus = CLOSED_STATUSES.includes(existing.status)
        ? 'reopened'
        : existing.status === 'cooling'
          ? 'active'
          : existing.status
      this.store.updateGroupTopic(existing.id, {
        status: nextStatus,
        summary: cleanSummary,
        confidence: Math.min(1, Number(existing.confidence || 0.5) + 0.05),
        last_seen_at: at,
        closed_at: nextStatus === 'reopened' ? null : existing.closed_at,
        status_reason:
          nextStatus === 'reopened'
            ? 'topik ditemukan lagi lewat pemahaman percakapan'
            : existing.status_reason,
        updated_at: at
      })
      row = this.store.getGroupTopic(existing.id)
    }
    if (!row) return null
    if (memberJid) {
      this.store.addGroupTopicParticipant({
        topicId: row.id,
        memberJid,
        memberName,
        at
      })
    }
    if (memoryId != null) {
      this.store.addGroupTopicSource({
        topicId: row.id,
        memoryId,
        messageId,
        at
      })
    }
    return this.#decorate(this.store.getGroupTopic(row.id))
  }

  removeForChat(chatJid) {
    return this.store.deleteGroupTopicsForChat(chatJid)
  }

  /**
   * Sinkronkan hasil ekstraksi semantik: topik yang disebut di fakta anggota
   * dapat dicatat sebagai participant/topic involvement tanpa membuat topik baru
   * yang tidak didukung pesan sumber.
   */
  linkKnowledge({ chatJid, memberJid, items = [], at = this.now() } = {}) {
    const chat = cleanText(chatJid)
    if (!chat || !memberJid || !Array.isArray(items)) return 0
    let linked = 0
    for (const item of items) {
      const topicText = `${item?.key || ''} ${item?.value || ''}`
      for (const topic of extractTopicsFromText(topicText)) {
        let existing = this.store.getGroupTopicByKey(chat, topic.key)
        if (!existing) continue
        this.store.addGroupTopicParticipant({
          topicId: existing.id,
          memberJid,
          memberName: null,
          at
        })
        for (const memoryId of item.sourceMessageIds || []) {
          this.store.addGroupTopicSource({
            topicId: existing.id,
            memoryId,
            messageId: item.sourceMessageRefs?.[0] || null,
            at
          })
        }
        linked += 1
      }
    }
    return linked
  }
}
