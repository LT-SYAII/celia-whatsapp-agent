/**
 * Pola interaksi per anggota per chat.
 *
 * Semua data dikunci oleh (chat_jid, member_jid) sehingga pola satu anggota
 * atau satu grup tidak pernah tercampur dengan yang lain. Sebuah kejadian
 * tunggal hanya disimpan sebagai hitungan, tetapi tidak ditampilkan sebagai
 * "pola" sampai muncul lebih dari sekali.
 */

import { nowSec } from '../util.js'
import { sampleFeatures } from '../style.js'
import { scoreImportance } from '../memory/importance.js'
import {
  cleanText,
  isSensitiveInfo,
  normalizeMember,
  normalizePatternType,
  normalizeTopic,
  topicHints
} from './text.js'

export const PATTERN_MIN_COUNT = 2

const FORMAL_RE =
  /\b(anda|mohon|terima kasih|dengan hormat|apakah|selamat (pagi|siang|sore|malam))\b/i
const HUMOR_RE =
  /\b(wkwk\w*|haha\w*|hehe\w*|lol|lmao|ngakak|garing|jokes?|becanda|bercanda)\b|[\u{1F602}\u{1F923}\u{1F606}]/iu
const QUESTION_START_RE =
  /^(?:apa|apakah|kapan|siapa|mana|bagaimana|gimana|kenapa|mengapa|berapa|where|what|when|who|why|how)\b/i

/** Klasifikasi pola komunikasi sederhana dan deterministik dari satu pesan. */
export function classifyMessagePatterns(text = '') {
  const clean = cleanText(text)
  if (!clean) return []
  const features = sampleFeatures(clean)
  const patterns = []

  if (HUMOR_RE.test(clean)) patterns.push({ patternType: 'humor', description: 'memakai nada bercanda' })
  if (features.emoji) patterns.push({ patternType: 'emoji', description: 'memakai emoji' })
  if (features.question || QUESTION_START_RE.test(clean)) {
    patterns.push({ patternType: 'bertanya', description: 'sering bertanya' })
  }
  if (clean.length <= 20) patterns.push({ patternType: 'singkat', description: 'pesan pendek' })
  if (clean.length >= 120) patterns.push({ patternType: 'panjang', description: 'pesan panjang' })
  if (FORMAL_RE.test(clean)) patterns.push({ patternType: 'formal', description: 'nada formal' })
  if (features.slang.length) patterns.push({ patternType: 'santai', description: 'memakai bahasa santai' })

  return patterns
}

export class InteractionMemory {
  constructor({ store, now = () => nowSec() } = {}) {
    if (!store) throw new Error('InteractionMemory membutuhkan Store')
    this.store = store
    this.now = now
  }

  /**
   * Catat satu kemunculan pola.
   * @returns {object|null} baris tersimpan; null bila informasi sensitif.
   */
  record({
    chatJid,
    memberJid,
    patternType,
    topic = '',
    description = null,
    confidence = null,
    at = this.now()
  } = {}) {
    const chat = cleanText(chatJid)
    if (!chat) throw new Error('chatJid wajib diisi')
    const member = normalizeMember(memberJid)
    if (!member) throw new Error('memberJid wajib diisi')
    const type = normalizePatternType(patternType)
    if (!type) throw new Error('patternType wajib diisi')
    const cleanTopic = type === 'topic' ? normalizeTopic(topic) : ''
    if (type === 'topic' && !cleanTopic) throw new Error('topic wajib diisi untuk pola topik')
    const desc = description == null ? null : cleanText(description).slice(0, 200) || null
    if (type === 'topic' && isSensitiveInfo(cleanTopic)) return null
    if (desc && isSensitiveInfo(desc)) return null

    const existing = this.store.getInteractionPattern(chat, member, type, cleanTopic)
    const count = (existing?.count || 0) + 1
    const importanceResult = scoreImportance({
      text: `${cleanTopic} ${desc || ''}`,
      explicit: false,
      relevance: 0.5,
      frequency: count,
      consistency: existing ? 0.7 : 0.5,
      memberRelated: true
    })
    const confidenceValue =
      confidence == null ? Math.min(0.85, 0.35 + 0.05 * count) : Number(confidence)

    return this.store.saveInteractionPattern({
      chatJid: chat,
      memberJid: member,
      patternType: type,
      topic: cleanTopic,
      description: desc ?? existing?.description ?? null,
      count,
      confidence: confidenceValue,
      importance: importanceResult.score,
      firstSeenAt: existing?.first_seen_at || at,
      lastSeenAt: at,
      updatedAt: at
    })
  }

  /**
   * Pelajari pola komunikasi & topik umum dari satu pesan member.
   * Teks yang mengandung informasi sensitif tidak dipelajari otomatis.
   */
  recordMessage({ chatJid, memberJid, text, at = this.now() } = {}) {
    const clean = cleanText(text)
    if (!clean || isSensitiveInfo(clean)) return { patterns: [], topics: [] }

    const patterns = []
    for (const pattern of classifyMessagePatterns(clean)) {
      const row = this.record({
        chatJid,
        memberJid,
        patternType: pattern.patternType,
        topic: '',
        description: pattern.description,
        at
      })
      if (row) patterns.push(row)
    }

    const topics = []
    for (const hint of topicHints(clean)) {
      const row = this.record({
        chatJid,
        memberJid,
        patternType: 'topic',
        topic: hint,
        description: 'disebut dalam percakapan',
        at
      })
      if (row) topics.push(row)
    }
    return { patterns, topics }
  }

  /** Catat topik yang sering dibicarakan anggota (non-sensitif). */
  recordTopic({ chatJid, memberJid, topic, at = this.now() } = {}) {
    const cleanTopic = normalizeTopic(topic)
    if (!cleanTopic || isSensitiveInfo(cleanTopic)) return null
    return this.record({
      chatJid,
      memberJid,
      patternType: 'topic',
      topic: cleanTopic,
      description: 'disebut dalam percakapan',
      at
    })
  }

  list({
    chatJid,
    memberJid = null,
    patternType = null,
    topic = null,
    minCount = 1,
    limit = 100
  } = {}) {
    const chat = cleanText(chatJid)
    if (!chat) throw new Error('chatJid wajib diisi')
    return this.store.listInteractionPatterns({
      chatJid: chat,
      memberJid: memberJid ? normalizeMember(memberJid) : null,
      patternType: patternType ? normalizePatternType(patternType) : null,
      topic: topic == null ? null : normalizeTopic(topic),
      minCount,
      limit
    })
  }

  /**
   * Ringkasan aman untuk prompt: hanya pola yang muncul minimal 2 kali.
   */
  summarize({ chatJid, memberJid, limit = 5, since = null } = {}) {
    const rows = this.list({ chatJid, memberJid, limit: 200 })
    const patterns = rows
      .filter((row) => row.pattern_type !== 'topic' && row.count >= PATTERN_MIN_COUNT)
      .slice(0, Math.max(0, Number(limit) || 5))
    const topics = rows
      .filter((row) => row.pattern_type === 'topic' && row.count >= PATTERN_MIN_COUNT)
      .slice(0, Math.max(0, Number(limit) || 5))
    const changes =
      since == null
        ? { newPatterns: [], droppedPatterns: [] }
        : this.detectChanges({ chatJid, memberJid, since })
    return { patterns, topics, changes }
  }

  /**
   * Deteksi perubahan pola: pola yang baru muncul sejak `since` dan pola
   * yang sudah tidak muncul sejak `since`.
   */
  detectChanges({ chatJid, memberJid, since, now = this.now() } = {}) {
    const cutoff = Number(since)
    if (!Number.isFinite(cutoff)) throw new Error('since wajib berupa unix detik')
    const rows = this.list({ chatJid, memberJid, minCount: PATTERN_MIN_COUNT, limit: 500 })
    const describe = (row) =>
      row.pattern_type === 'topic' ? `topic:${row.topic}` : row.pattern_type
    return {
      newPatterns: rows.filter((row) => Number(row.first_seen_at) >= cutoff).map(describe),
      droppedPatterns: rows.filter((row) => Number(row.last_seen_at) < cutoff).map(describe),
      checkedAt: Number(now)
    }
  }

  remove(id) {
    return this.store.deleteInteractionPattern(id)
  }

  removeForMember(chatJid, memberJid) {
    return this.store.deleteInteractionPatternsForMember(chatJid, memberJid)
  }

  removeForChat(chatJid) {
    return this.store.deleteInteractionPatternsForChat(chatJid)
  }
}
