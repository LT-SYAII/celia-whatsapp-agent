/**
 * Batasan interaksi per anggota.
 *
 * Batasan yang dinyatakan eksplisit selalu menang atas asumsi/pola yang
 * dipelajari sistem. Semua data dikunci pada (chat_jid, member_jid).
 */

import { nowSec } from '../util.js'
import {
  cleanText,
  isSensitiveInfo,
  matchesBoundarySubject,
  normalizeMember,
  normalizeTopic
} from './text.js'

export const BOUNDARY_TYPES = Object.freeze(['topic', 'interaction', 'communication'])
export const BOUNDARY_ACTIONS = Object.freeze(['avoid', 'stop', 'prefer'])

function normalizeBoundaryType(value) {
  const type = cleanText(value).toLowerCase()
  if (!BOUNDARY_TYPES.includes(type)) {
    throw new Error(`boundaryType tidak dikenal: ${value}`)
  }
  return type
}

function normalizeAction(value) {
  const action = cleanText(value).toLowerCase()
  if (!BOUNDARY_ACTIONS.includes(action)) {
    throw new Error(`action tidak dikenal: ${value}`)
  }
  return action
}

function normalizeBoundarySubject(value) {
  const clean = cleanText(value).toLowerCase()
  if (clean.startsWith('panggilan:')) {
    return `panggilan:${normalizeTopic(clean.slice('panggilan:'.length))}`
  }
  return normalizeTopic(clean)
}

function safeDetail(value) {
  const clean = cleanText(value)
  if (!clean || isSensitiveInfo(clean)) return null
  return clean.slice(0, 200)
}

function stripTrailingParticles(value) {
  return cleanText(value)
    .split(/[,.!;]/)[0]
    .replace(/[.!?,;]+$/g, '')
    .replace(/\b(?:ya|yaa|dong|deh|sih|please|plis)\b$/gi, '')
    .trim()
}

/**
 * Parser batasan eksplisit berbahasa Indonesia yang konservatif.
 * Contoh yang dikenali:
 * - "jangan bahas anime", "stop bahas politik"
 * - "jangan bercanda", "stop spam"
 * - "pakai bahasa formal", "jangan terlalu formal"
 * - "jangan panggil aku sayang"
 * - "hapus batasan anime", "boleh bahas anime lagi"
 * @returns {{ boundaryType: string, subject: string, action: string, detail: string, remove?: boolean } | null}
 */
export function parseBoundaryStatement(text) {
  const clean = cleanText(text)
  if (!clean || clean.length > 500) return null

  // Hapus batasan yang sudah ada.
  let match = /^(?:celia[,\s]+)?(?:hapus|lupakan|abaikan)\s+(?:batasan|larangan)\s+(.+)$/i.exec(clean)
  if (match) {
    return {
      boundaryType: 'topic',
      subject: normalizeBoundarySubject(stripTrailingParticles(match[1])),
      action: 'avoid',
      detail: safeDetail(clean),
      remove: true
    }
  }
  match = /^(?:celia[,\s]+)?boleh\s+(?:bahas|bicarain|omongin)\s+(.+?)\s+lagi$/i.exec(clean)
  if (match) {
    return {
      boundaryType: 'topic',
      subject: normalizeBoundarySubject(stripTrailingParticles(match[1])),
      action: 'avoid',
      detail: safeDetail(clean),
      remove: true
    }
  }
  match =
    /^(?:celia[,\s]+)?(?:boleh|boleh\s+lagi|silakan)\s+(?:hubungi|chat|kirim\s+pesan|ngobrol)\s+(?:aku|saya|gue|gw)\b/i.exec(
      clean
    )
  if (match) {
    return {
      boundaryType: 'interaction',
      subject: 'jangan_hubungi',
      action: 'avoid',
      detail: safeDetail(clean),
      remove: true
    }
  }

  // Permintaan berhenti dihubungi / diganggu.
  match =
    /(?:jangan|stop|enggak usah|gak usah|tidak usah|berhenti)\s+(?:hubungi|menghubungi|chat|kirim\s+pesan|pesan|ganggu|mengganggu)\b/i.exec(
      clean
    )
  if (match) {
    return {
      boundaryType: 'interaction',
      subject: 'jangan_hubungi',
      action: 'stop',
      detail: safeDetail(clean)
    }
  }

  // Panggilan / sapaan.
  match =
    /(?:jangan|tidak usah|gak usah|nggak usah|enggak usah)\s+(?:mention|tag|di-?mention|di-?tag)\b/i.exec(
      clean
    )
  if (match) {
    return {
      boundaryType: 'communication',
      subject: 'jangan_mention',
      action: 'avoid',
      detail: safeDetail(clean)
    }
  }
  match =
    /(?:jangan|tidak usah|gak usah|nggak usah|enggak usah)\s+(?:panggil|memanggil|sebut)\s+(?:aku|saya|gue|gw)\s+(.+)$/i.exec(
      clean
    )
  if (match) {
    return {
      boundaryType: 'communication',
      subject: normalizeBoundarySubject(`panggilan:${stripTrailingParticles(match[1])}`),
      action: 'avoid',
      detail: safeDetail(clean)
    }
  }

  // Topik yang tidak ingin dibahas.
  match =
    /(?:jangan|stop|enggak usah|gak usah|tidak usah)\s+(?:ajak(?:\s+(?:aku|saya|gue|gw))?\s+)?(?:bahas|bicarakan|bicarain|omongin)\s+(?:topik\s+|soal\s+|tentang\s+)?(.+)$/i.exec(
      clean
    )
  if (match) {
    const subject = normalizeBoundarySubject(stripTrailingParticles(match[1]))
    if (subject) {
      return {
        boundaryType: 'topic',
        subject,
        action: 'avoid',
        detail: safeDetail(clean)
      }
    }
  }
  match =
    /^(?:aku|saya|gue|gw)\s+(?:gak|nggak|tidak|enggak)\s+(?:mau|ingin|pengen)\s+(?:bahas|membahas|bicara(?:n)?\s+soal)\s+(.+)$/i.exec(
      clean
    )
  if (match) {
    return {
      boundaryType: 'topic',
      subject: normalizeBoundarySubject(stripTrailingParticles(match[1])),
      action: 'avoid',
      detail: safeDetail(clean)
    }
  }

  // Preferensi / larangan gaya komunikasi.
  match = /(?:jangan|stop)\s+(?:pakai|pake|gunakan)\s+(emoji|kaomoji|stiker)\b/i.exec(clean)
  if (!match) {
    match = /(?:tanpa|jangan|enggak usah|gak usah|tidak usah)\s+(emoji|kaomoji|stiker)\b/i.exec(clean)
  }
  if (match) {
    return {
      boundaryType: 'communication',
      subject: normalizeBoundarySubject(match[1]),
      action: 'avoid',
      detail: safeDetail(clean)
    }
  }
  match = /(?:pakai|pake|gunakan)\s+(?:banyak\s+)?(emoji|kaomoji|stiker)\b/i.exec(clean)
  if (match) {
    return {
      boundaryType: 'communication',
      subject: normalizeBoundarySubject(match[1]),
      action: 'prefer',
      detail: safeDetail(clean)
    }
  }
  if (/(?:jawab(?:nya)?\s+(?:lebih\s+)?singkat|lebih singkat|singkat aja|pendek aja)/i.test(clean)) {
    return {
      boundaryType: 'communication',
      subject: 'singkat',
      action: 'prefer',
      detail: safeDetail(clean)
    }
  }
  if (/(?:jawab(?:nya)?\s+(?:yang\s+)?(?:panjang|detail|lengkap)|panjang aja|detail aja)/i.test(clean)) {
    return {
      boundaryType: 'communication',
      subject: 'detail',
      action: 'prefer',
      detail: safeDetail(clean)
    }
  }
  match = /(?:pakai|gunakan|pake)\s+bahasa\s+(formal|santai|baku|indonesia|inggris)\b/i.exec(clean)
  if (match) {
    return {
      boundaryType: 'communication',
      subject: normalizeBoundarySubject(`bahasa ${match[1]}`),
      action: 'prefer',
      detail: safeDetail(clean)
    }
  }
  match = /(?:jangan|stop)\s+(?:terlalu\s+)?(formal|kaku|panjang|banyak\s+emoji)\b/i.exec(clean)
  if (match) {
    return {
      boundaryType: 'communication',
      subject: normalizeBoundarySubject(match[1]),
      action: 'avoid',
      detail: safeDetail(clean)
    }
  }

  // Kebiasaan interaksi yang harus dihentikan.
  match =
    /(?:jangan|stop|kurangi|enggak usah|gak usah|tidak usah)\s+(bercanda|becanda|jokes?|melucu|garing|spam)\b/i.exec(
      clean
    )
  if (match) {
    const raw = match[1].toLowerCase()
    const subject = raw.startsWith('joke') ? 'bercanda' : normalizeBoundarySubject(raw)
    return {
      boundaryType: 'interaction',
      subject,
      action: 'stop',
      detail: safeDetail(clean)
    }
  }
  if (/(?:jangan|stop)\s+(?:kirim\s+)?(?:banyak\s+)?pesan\s+(?:terus|terus-terusan|berlebihan)/i.test(clean)) {
    return {
      boundaryType: 'interaction',
      subject: 'spam',
      action: 'stop',
      detail: safeDetail(clean)
    }
  }

  return null
}

/** Apakah teks melanggar salah satu batasan (topik/interaksi yang harus dihindari). */
export function isTextBlockedByBoundaries(text, boundaries = []) {
  const clean = cleanText(text)
  if (!clean || !Array.isArray(boundaries)) return false
  return boundaries.some((boundary) => {
    if (boundary.action === 'prefer') return false
    if (!['topic', 'interaction'].includes(boundary.boundary_type)) return false
    return matchesBoundarySubject(clean, boundary.subject)
  })
}

export class BoundaryMemory {
  constructor({ store, now = () => nowSec() } = {}) {
    if (!store) throw new Error('BoundaryMemory membutuhkan Store')
    this.store = store
    this.now = now
  }

  set({
    chatJid,
    memberJid,
    boundaryType = 'topic',
    subject,
    action = 'avoid',
    detail = null,
    confidence = null,
    provenance = null,
    sourceMessageId = null,
    evidenceCount = null,
    expiresAt = null,
    at = this.now()
  } = {}) {
    const chat = cleanText(chatJid)
    if (!chat) throw new Error('chatJid wajib diisi')
    const member = normalizeMember(memberJid)
    if (!member) throw new Error('memberJid wajib diisi')
    const type = normalizeBoundaryType(boundaryType)
    const cleanSubject = normalizeBoundarySubject(subject)
    if (!cleanSubject) throw new Error('subject wajib diisi')
    const cleanAction = normalizeAction(action)
    const cleanDetail = detail == null ? null : cleanText(detail).slice(0, 300) || null
    const cleanConfidence =
      confidence == null
        ? Number(1)
        : Math.max(0, Math.min(1, Number(confidence)))

    const existing = this.store.getBoundary(chat, member, type, cleanSubject)
    return this.store.saveBoundary({
      chatJid: chat,
      memberJid: member,
      boundaryType: type,
      subject: cleanSubject,
      action: cleanAction,
      detail: cleanDetail,
      source: 'explicit',
      confidence: cleanConfidence,
      provenance: provenance || existing?.provenance || 'explicit_statement',
      sourceMessageId: sourceMessageId ?? existing?.source_message_id ?? null,
      evidenceCount:
        evidenceCount == null
          ? (Number(existing?.evidence_count) || 0) + 1
          : Math.max(1, Number(evidenceCount)),
      lastSeenAt: at,
      expiresAt: expiresAt ?? existing?.expires_at ?? null,
      createdAt: existing?.created_at || at,
      updatedAt: at
    })
  }

  add(input) {
    return this.set(input)
  }

  get({ chatJid, memberJid, boundaryType = 'topic', subject } = {}) {
    const chat = cleanText(chatJid)
    if (!chat) throw new Error('chatJid wajib diisi')
    return this.store.getBoundary(
      chat,
      normalizeMember(memberJid),
      normalizeBoundaryType(boundaryType),
      normalizeBoundarySubject(subject)
    )
  }

  list({ chatJid, memberJid = null, boundaryType = null, limit = 100 } = {}) {
    const chat = cleanText(chatJid)
    if (!chat) throw new Error('chatJid wajib diisi')
    return this.store.listBoundaries({
      chatJid: chat,
      memberJid: memberJid ? normalizeMember(memberJid) : null,
      boundaryType: boundaryType ? normalizeBoundaryType(boundaryType) : null,
      limit
    })
  }

  /**
   * Batasan efektif untuk satu anggota: sumber eksplisit mengalahkan sumber lain
   * pada (boundary_type, subject) yang sama. Batasan yang sudah kedaluwarsa
   * tidak dikembalikan.
   */
  effective({ chatJid, memberJid, at = this.now() } = {}) {
    const rows = this.list({ chatJid, memberJid, limit: 500 }).filter(
      (row) => row.expires_at == null || Number(row.expires_at) > Number(at)
    )
    const chosen = new Map()
    for (const row of rows) {
      const key = `${row.boundary_type}:${row.subject}`
      const current = chosen.get(key)
      if (!current) {
        chosen.set(key, row)
        continue
      }
      if (current.source !== 'explicit' && row.source === 'explicit') {
        chosen.set(key, row)
      }
    }
    return [...chosen.values()].sort((a, b) => {
      const ax = a.source === 'explicit' ? 0 : 1
      const bx = b.source === 'explicit' ? 0 : 1
      if (ax !== bx) return ax - bx
      if (a.action !== b.action) return a.action === 'prefer' ? 1 : -1
      return b.id - a.id
    })
  }

  /**
   * Pelajari batasan eksplisit dari pesan.
   * @returns {object|null}
   */
  noteStatement({
    chatJid,
    memberJid,
    text,
    sourceMessageId = null,
    at = this.now()
  } = {}) {
    const parsed = parseBoundaryStatement(text)
    if (!parsed) return null
    if (parsed.remove) {
      const removed = this.removeBySubject({
        chatJid,
        memberJid,
        subject: parsed.subject
      })
      return { removed, ...parsed }
    }
    return this.set({
      chatJid,
      memberJid,
      boundaryType: parsed.boundaryType,
      subject: parsed.subject,
      action: parsed.action,
      detail: parsed.detail,
      provenance: 'explicit_statement',
      sourceMessageId,
      at
    })
  }

  violations({ chatJid, memberJid, text } = {}) {
    const boundaries = this.effective({ chatJid, memberJid })
    return boundaries.filter(
      (boundary) =>
        boundary.action !== 'prefer' &&
        ['topic', 'interaction'].includes(boundary.boundary_type) &&
        matchesBoundarySubject(text, boundary.subject)
    )
  }

  blocksText({ chatJid, memberJid, text } = {}) {
    return this.violations({ chatJid, memberJid, text }).length > 0
  }

  remove(id) {
    return this.store.deleteBoundary(id)
  }

  removeBy({ chatJid, memberJid, boundaryType = 'topic', subject } = {}) {
    const chat = cleanText(chatJid)
    if (!chat) throw new Error('chatJid wajib diisi')
    return this.store.deleteBoundaryBy({
      chatJid: chat,
      memberJid: normalizeMember(memberJid),
      boundaryType: normalizeBoundaryType(boundaryType),
      subject: normalizeBoundarySubject(subject)
    })
  }

  removeBySubject({ chatJid, memberJid, subject } = {}) {
    const chat = cleanText(chatJid)
    if (!chat) throw new Error('chatJid wajib diisi')
    const member = normalizeMember(memberJid)
    if (!member) throw new Error('memberJid wajib diisi')
    const cleanSubject = normalizeBoundarySubject(subject)
    if (!cleanSubject) throw new Error('subject wajib diisi')
    return this.store.deleteBoundaryBySubject(chat, member, cleanSubject)
  }

  removeForMember(chatJid, memberJid) {
    return this.store.deleteBoundariesForMember(chatJid, normalizeMember(memberJid))
  }

  removeForChat(chatJid) {
    return this.store.deleteBoundariesForChat(chatJid)
  }
}
