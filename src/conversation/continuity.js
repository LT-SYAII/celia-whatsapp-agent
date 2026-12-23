/**
 * Kesinambungan percakapan.
 *
 * Mengaitkan pesan saat ini dengan konteks sebelumnya di chat yang sama dan
 * anggota yang sama:
 * - topik yang sedang berlangsung
 * - pergantian topik
 * - pertanyaan serupa yang sudah dijawab (per anggota)
 * - episode relevan yang terkait
 *
 * State dipersistensikan per (chat_jid, member_jid), jadi konteks satu grup
 * atau satu anggota tidak pernah tercampur.
 */

import { nowSec } from '../util.js'
import {
  cleanText,
  isSensitiveInfo,
  normalizeMember,
  textSimilarity,
  topicHints
} from '../social/text.js'

const QUESTION_RE =
  /\?|^(?:apa|apakah|kapan|siapa|mana|bagaimana|gimana|kenapa|mengapa|berapa)\b/i
const ANSWER_SIMILARITY = 0.6

export function isQuestionText(text) {
  return QUESTION_RE.test(cleanText(text))
}

/**
 * Cari pertanyaan sebelumnya dari anggota yang sama yang sudah dijawab bot.
 * Pertanyaan/anggota lain tidak pernah dicocokkan.
 */
export function findAnsweredQuestion({
  entries = [],
  senderJid = null,
  senderName = null,
  text = '',
  botName = 'Celia'
} = {}) {
  const current = cleanText(text)
  if (!current || !isQuestionText(current)) return null

  const history = [...entries]
  const last = history.at(-1)
  if (
    last &&
    cleanText(last.text) === current &&
    ((senderJid && last.senderJid === senderJid) ||
      (!last.senderJid && senderName && last.name === senderName))
  ) {
    history.pop()
  }

  const isBotEntry = (entry) => entry?.role === 'assistant' || entry?.name === botName
  const isSameSender = (entry) => {
    if (senderJid && entry?.senderJid) return entry.senderJid === senderJid
    if (senderName && entry?.name) return entry.name === senderName
    return false
  }

  let found = null
  for (let i = 0; i < history.length; i += 1) {
    const entry = history[i]
    if (isBotEntry(entry) || !isSameSender(entry) || !isQuestionText(entry.text)) continue
    const answer = history.slice(i + 1).find((next) => isBotEntry(next) && cleanText(next.text))
    if (!answer) continue
    const similar =
      cleanText(entry.text).toLowerCase() === current.toLowerCase() ||
      textSimilarity(entry.text, current) >= ANSWER_SIMILARITY
    if (similar) {
      found = {
        question: cleanText(entry.text).slice(0, 300),
        answer: cleanText(answer.text).slice(0, 300),
        answeredAt: answer.at || null
      }
    }
  }
  return found
}

/** Topik non-sensitif yang sedang berlangsung di kumpulan pesan terbaru. */
export function extractOngoingTopics(entries = [], { limit = 5 } = {}) {
  const counts = new Map()
  for (const entry of entries.slice(-20)) {
    if (!entry?.text) continue
    for (const topic of topicHints(entry.text)) {
      counts.set(topic, (counts.get(topic) || 0) + 1)
    }
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, Math.max(0, Number(limit) || 5))
    .map(([topic, count]) => ({ topic, count }))
}

export class ConversationContinuity {
  constructor({
    store,
    workingMemory = null,
    episodic = null,
    retrieval = null,
    botName = 'Celia',
    now = () => nowSec()
  } = {}) {
    if (!store) throw new Error('ConversationContinuity membutuhkan Store')
    this.store = store
    this.workingMemory = workingMemory
    this.episodic = episodic
    this.retrieval = retrieval
    this.botName = botName
    this.now = now
  }

  getState({ chatJid, memberJid } = {}) {
    const chat = cleanText(chatJid)
    if (!chat) throw new Error('chatJid wajib diisi')
    const member = normalizeMember(memberJid)
    if (!member) throw new Error('memberJid wajib diisi')
    return this.store.getContinuity(chat, member)
  }

  /**
   * Perbarui state kesinambungan dari pesan anggota.
   * @returns {{ topicSwitched: boolean, previousTopic: string|null, currentTopic: string|null, state: object|null } | null}
   */
  noteMessage({ chatJid, senderJid, text, at = this.now() } = {}) {
    const chat = cleanText(chatJid)
    if (!chat) throw new Error('chatJid wajib diisi')
    const member = normalizeMember(senderJid)
    if (!member) return null
    const clean = cleanText(text)
    if (!clean || isSensitiveInfo(clean)) return null

    const currentTopic = topicHints(clean)[0] || null
    const existing = this.store.getContinuity(chat, member)
    if (!existing) {
      const state = this.store.saveContinuity({
        chatJid: chat,
        memberJid: member,
        lastTopic: currentTopic,
        previousTopic: null,
        lastTopicAt: currentTopic ? at : null,
        lastMessageAt: at,
        updatedAt: at
      })
      return {
        topicSwitched: false,
        previousTopic: null,
        currentTopic,
        state
      }
    }

    let previousTopic = existing.previous_topic || null
    let lastTopic = existing.last_topic || null
    let lastTopicAt = existing.last_topic_at || null
    let topicSwitched = false

    if (currentTopic && currentTopic !== lastTopic) {
      previousTopic = lastTopic
      lastTopic = currentTopic
      lastTopicAt = at
      topicSwitched = Boolean(existing.last_topic)
    } else if (currentTopic && !lastTopic) {
      lastTopic = currentTopic
      lastTopicAt = at
    }

    const state = this.store.saveContinuity({
      chatJid: chat,
      memberJid: member,
      lastTopic,
      previousTopic,
      lastTopicAt,
      lastMessageAt: at,
      updatedAt: at
    })
    return { topicSwitched, previousTopic, currentTopic: lastTopic, state }
  }

  /**
   * Konteks kesinambungan siap pakai untuk menyusun balasan.
   */
  analyze({
    chatJid,
    senderJid = null,
    senderName = null,
    text = '',
    quotedText = '',
    episodes = [],
    limit = 20
  } = {}) {
    const chat = cleanText(chatJid)
    if (!chat) throw new Error('chatJid wajib diisi')
    const entries = this.workingMemory?.entries(chat) || []
    const state = senderJid ? this.store.getContinuity(chat, normalizeMember(senderJid)) : undefined
    const currentTopics = topicHints(`${cleanText(text)} ${cleanText(quotedText)}`)
    const ongoingTopics = extractOngoingTopics(entries.slice(-Math.max(1, Number(limit) || 20)), {
      limit: 5
    })
    const alreadyAnswered = findAnsweredQuestion({
      entries,
      senderJid,
      senderName,
      text,
      botName: this.botName
    })

    const lastTopic = state?.last_topic || null
    const previousTopic = state?.previous_topic || null
    const topicSwitched =
      Boolean(previousTopic && lastTopic && previousTopic !== lastTopic) ||
      Boolean(currentTopics[0] && lastTopic && currentTopics[0] !== lastTopic)

    const history = [...entries]
    const last = history.at(-1)
    if (last && cleanText(last.text) === cleanText(text) && last.senderJid === senderJid) {
      history.pop()
    }
    const previousHuman = [...history]
      .reverse()
      .find((entry) => entry.role !== 'assistant' && entry.name !== this.botName)
    const speakerChanged = Boolean(
      previousHuman?.senderJid && senderJid && previousHuman.senderJid !== senderJid
    )

    return {
      chatJid: chat,
      memberJid: senderJid || null,
      ongoingTopics,
      currentTopics,
      activeTopic: currentTopics[0] || lastTopic,
      lastTopic,
      previousTopic,
      topicSwitched,
      alreadyAnswered,
      episodes: (episodes || []).map((episode) => ({
        id: episode.id,
        topic: episode.topic || null,
        event_type: episode.event_type || null
      })),
      speakerChanged,
      hasPreviousState: Boolean(state)
    }
  }

  removeForMember(chatJid, memberJid) {
    const chat = cleanText(chatJid)
    if (!chat) throw new Error('chatJid wajib diisi')
    return this.store.deleteContinuity(chat, normalizeMember(memberJid))
  }

  removeForChat(chatJid) {
    const chat = cleanText(chatJid)
    if (!chat) throw new Error('chatJid wajib diisi')
    return this.store.deleteContinuityForChat(chat)
  }
}
