/**
 * State fungsional Celia per chat (simulasi keadaan internal, bukan kesadaran).
 *
 * Menyimpan ringkasan terbatas di tabel `kv`:
 * - lawan bicara terakhir dan waktu aktivitas
 * - pertanyaan terakhir yang belum ditanggapi (tanpa info sensitif)
 * - fokus topik dari percakapan
 * - mood, tujuan aktif, dan aksi terakhir Celia
 *
 * Data dipakai untuk menjaga kesinambungan konteks antar-balasan dan antar-tick
 * otonom, serta selalu terisolasi per chat.
 */

import { nowSec } from '../util.js'
import { cleanText, isSensitiveInfo, topicHints } from '../social/text.js'

export const SELF_STATE_PREFIX = 'self_state:'
const MAX_QUESTION_CHARS = 160
const MAX_FOCUS_CHARS = 120

function defaultState(chatJid = '') {
  return {
    chatJid: String(chatJid || ''),
    isGroup: String(chatJid || '').endsWith('@g.us'),
    lastHumanJid: null,
    lastHumanName: null,
    lastHumanAt: 0,
    openQuestion: null,
    agenda: null,
    focusTopic: null,
    lastAction: null,
    lastActionAt: 0,
    mood: null,
    activeGoals: [],
    updatedAt: 0
  }
}

/** Deteksi pertanyaan sederhana untuk state internal. */
export function looksLikeQuestion(text = '') {
  const clean = cleanText(text)
  if (!clean) return false
  if (clean.includes('?')) return true
  return /\b(?:gimana|bagaimana|kenapa|mengapa|siapa|kapan|dimana|di mana)\b/i.test(
    clean
  )
}

export function formatSelfState(state, { maxChars = 800 } = {}) {
  if (!state || !state.chatJid) return ''
  const lines = ['[Keadaan diri Celia saat ini]']
  lines.push(`- Fokus topik: ${state.focusTopic || '-'}`)
  lines.push(`- Lawan bicara terakhir: ${state.lastHumanName || '-'}`)
  lines.push(
    `- Pertanyaan terakhir yang belum ditanggapi: ${
      state.openQuestion ? `"${state.openQuestion}"` : '-'
    }`
  )
  const goals = Array.isArray(state.activeGoals) ? state.activeGoals : []
  lines.push(
    `- Tujuan aktif: ${
      goals.length
        ? goals.map((goal) => `[${goal.type}] ${goal.description}`).join('; ')
        : '-'
    }`
  )
  if (state.mood) {
    lines.push(
      `- Mood: ${state.mood.label || state.mood.level || '-'} (${state.mood.score}/100)`
    )
  }
  lines.push(`- Aksi terakhir Celia: ${state.lastAction || '-'}`)
  const text = lines.join('\n')
  const limit = Number(maxChars) || 0
  return limit > 0 && text.length > limit ? `${text.slice(0, limit - 1)}…` : text
}

export class SelfState {
  constructor({
    store = null,
    config = null,
    mood = null,
    goals = null,
    topics = null,
    now = () => nowSec()
  } = {}) {
    this.store = store
    this.config = config
    this.mood = mood
    this.goals = goals
    this.topics = topics
    this.now = now
    this.memory = new Map()
  }

  #key(chatJid) {
    return `${SELF_STATE_PREFIX}${chatJid}`
  }

  load(chatJid) {
    const chat = cleanText(chatJid)
    if (!chat) return defaultState('')
    let parsed = null
    try {
      const raw = this.store?.getKV ? this.store.getKV(this.#key(chat)) : null
      if (raw) parsed = JSON.parse(raw)
      else if (this.memory.has(chat)) parsed = this.memory.get(chat)
    } catch {
      parsed = null
    }
    const base = defaultState(chat)
    if (!parsed || typeof parsed !== 'object') return base
    return {
      ...base,
      ...parsed,
      chatJid: chat,
      mood: parsed.mood && typeof parsed.mood === 'object' ? parsed.mood : null,
      activeGoals: Array.isArray(parsed.activeGoals) ? parsed.activeGoals.slice(0, 5) : []
    }
  }

  save(chatJid, state) {
    const chat = cleanText(chatJid)
    if (!chat) return null
    const next = { ...defaultState(chat), ...(state || {}), chatJid: chat }
    try {
      if (this.store?.setKV) this.store.setKV(this.#key(chat), JSON.stringify(next))
      else this.memory.set(chat, next)
    } catch {
      this.memory.set(chat, next)
    }
    return next
  }

  /**
   * Catat observasi pesan manusia terbaru.
   */
  observe({
    chatJid,
    senderJid = null,
    senderName = null,
    text = '',
    isGroup = null,
    at = this.now()
  } = {}) {
    const chat = cleanText(chatJid)
    if (!chat) return null
    const state = this.load(chat)
    const timestamp = Number(at) || this.now()
    state.isGroup = isGroup == null ? state.isGroup : Boolean(isGroup)
    if (senderJid) state.lastHumanJid = String(senderJid)
    const name = cleanText(senderName).slice(0, 80)
    if (name) state.lastHumanName = name
    state.lastHumanAt = timestamp
    const clean = cleanText(text)
    if (clean) {
      const hints = topicHints(clean)
      if (hints.length) state.focusTopic = cleanText(hints[0]).slice(0, MAX_FOCUS_CHARS)
      if (looksLikeQuestion(clean)) {
        if (isSensitiveInfo(clean)) {
          state.openQuestion = null
          state.agenda = null
        } else {
          const question = clean.slice(0, MAX_QUESTION_CHARS)
          state.openQuestion = question
          state.agenda = {
            kind: 'answer_open_question',
            question,
            topic: state.focusTopic || null,
            memberJid: state.lastHumanJid,
            memberName: state.lastHumanName,
            at: timestamp
          }
        }
      }
    }
    state.updatedAt = timestamp
    return this.save(chat, state)
  }

  /**
   * Sinkronkan state dengan mood, tujuan aktif, dan topik grup terkini.
   */
  refresh({
    chatJid,
    at = this.now(),
    mood = this.mood,
    goals = this.goals,
    topics = this.topics
  } = {}) {
    const chat = cleanText(chatJid)
    if (!chat) return null
    const state = this.load(chat)
    if (!state.openQuestion) state.agenda = null
    const currentMood = mood?.get?.(chat)
    if (currentMood && typeof currentMood === 'object') {
      state.mood = {
        score: Number(currentMood.score) || 0,
        level: currentMood.level || null,
        label: currentMood.label || currentMood.level || null
      }
    }
    const activeGoals = goals?.activeFor?.({ chatJid: chat, at, limit: 3 })
    if (Array.isArray(activeGoals)) {
      state.activeGoals = activeGoals.slice(0, 3).map((goal) => ({
        id: goal?.id != null ? Number(goal.id) : null,
        type: goal?.goal_type || 'conversation',
        description: cleanText(goal?.description).slice(0, 120)
      }))
    }
    if (!state.focusTopic && topics?.listTopics) {
      const rows =
        topics.listTopics({
          chatJid: chat,
          statuses: ['emerging', 'active', 'reopened'],
          limit: 1
        }) || []
      if (rows[0]?.name) state.focusTopic = cleanText(rows[0].name).slice(0, MAX_FOCUS_CHARS)
    }
    state.updatedAt = Number(at) || this.now()
    return this.save(chat, state)
  }

  /**
   * Catat aksi terakhir Celia; balasan teks menutup pertanyaan terbuka.
   */
  noteAction({ chatJid, kind = 'text', at = this.now() } = {}) {
    const chat = cleanText(chatJid)
    if (!chat) return null
    const state = this.load(chat)
    const timestamp = Number(at) || this.now()
    state.lastAction = String(kind || 'text')
    state.lastActionAt = timestamp
    if (state.lastAction === 'text') {
      state.openQuestion = null
      state.agenda = null
    }
    state.updatedAt = timestamp
    return this.save(chat, state)
  }

  /**
   * Agenda otonom persisten dari pertanyaan grup yang belum ditanggapi.
   * Dikembalikan null bila sudah kedaluwarsa atau tidak ada.
   */
  agendaFor({ chatJid, at = this.now(), maxAgeSec = 6 * 3600 } = {}) {
    const state = this.load(chatJid)
    if (!state.openQuestion) return null
    const agenda = state.agenda && typeof state.agenda === 'object'
      ? state.agenda
      : {
          kind: 'answer_open_question',
          question: state.openQuestion,
          topic: state.focusTopic || null,
          memberJid: state.lastHumanJid,
          memberName: state.lastHumanName,
          at: state.lastHumanAt
        }
    const age = Number(at) - Number(agenda.at || state.lastHumanAt || 0)
    if (!Number.isFinite(age) || age > Number(maxAgeSec || 0)) return null
    return agenda
  }

  formatPrompt({ chatJid, at = this.now(), maxChars = 800 } = {}) {
    const state = this.refresh({ chatJid, at })
    return formatSelfState(state, { maxChars })
  }

  clear(chatJid) {
    const chat = cleanText(chatJid)
    if (!chat) return 0
    this.memory.delete(chat)
    try {
      this.store?.deleteKV?.(this.#key(chat))
    } catch {
      // abaikan error pembersihan
    }
    return 1
  }
}
