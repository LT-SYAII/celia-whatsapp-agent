/**
 * Retrieval memori deterministik (tanpa embedding/vector search).
 * Seluruh query selalu dibatasi oleh chatJid agar memori tidak bocor
 * antar-chat maupun antaranggota.
 */

import { formatDateKey } from '../timezone.js'
import { isTextBlockedByBoundaries } from '../social/boundaries.js'
import { cosineSimilarity, embedText, hybridRelevance } from './embeddings.js'

const STOPWORDS = new Set([
  'yang', 'dan', 'di', 'ke', 'dari', 'itu', 'ini', 'aku', 'kamu', 'gue', 'lo',
  'ya', 'aja', 'sih', 'deh', 'atau', 'untuk', 'dengan', 'soal', 'tentang',
  'apa', 'apakah', 'ada', 'dengan', 'the', 'a', 'an', 'is', 'are'
])

function cleanText(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim()
}

function tokenize(value) {
  return cleanText(value)
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => token.length >= 2 && !STOPWORDS.has(token))
}

function toSeconds(value, field) {
  if (value == null) return null
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) throw new Error(`${field} tidak valid`)
    return Math.floor(value.getTime() / 1000)
  }
  const num = Number(value)
  if (!Number.isFinite(num) || num < 0) throw new Error(`${field} tidak valid`)
  return Math.floor(num)
}

function clampLimit(value, fallback, max = 50) {
  if (value == null) return fallback
  const num = Number(value)
  if (!Number.isFinite(num)) return fallback
  if (num <= 0) return 0
  return Math.min(max, Math.floor(num))
}

export class MemoryRetrieval {
  constructor({
    workingMemory = null,
    episodic = null,
    relationships = null,
    interactions = null,
    boundaries = null,
    continuity = null,
    preferences = null,
    now = () => Date.now()
  } = {}) {
    if (!workingMemory && !episodic) {
      throw new Error('MemoryRetrieval membutuhkan workingMemory atau episodic')
    }
    this.workingMemory = workingMemory
    this.episodic = episodic
    this.relationships = relationships
    this.interactions = interactions
    this.boundaries = boundaries
    this.continuity = continuity
    this.preferences = preferences
    this.now = now
  }

  /**
   * Pesan terbaru dari working memory untuk satu chat.
   * @returns {object[]} berurutan kronologis
   */
  recentMessages(chatJid, limit = 10) {
    const jid = cleanText(chatJid)
    if (!jid) throw new Error('chatJid wajib diisi untuk retrieval')
    if (!this.workingMemory) return []
    const n = Math.max(0, Math.floor(Number(limit) || 0))
    if (n === 0) return []
    return this.workingMemory.recent(jid, n)
  }

  #scoreEpisode(episode, queryTokens, nowSec, queryEmbedding = null) {
    const haystackText = [
      episode.event_type,
      episode.topic,
      episode.description,
      ...(episode.participants || [])
    ].join(' ')
    const haystack = tokenize(haystackText)
    const uniqueHaystack = new Set(haystack)
    let overlap = 0
    for (const token of queryTokens) {
      if (uniqueHaystack.has(token)) overlap += 1
    }
    const lexical = queryTokens.length ? overlap / queryTokens.length : 0
    const semantic = queryEmbedding
      ? cosineSimilarity(queryEmbedding, embedText(haystackText))
      : 0
    const relevance = hybridRelevance(lexical, semantic)
    const ageSec = Math.max(0, nowSec - Number(episode.occurred_at || 0))
    const recency = 1 / (1 + ageSec / (30 * 86400))
    const importance = Number(episode.importance || 0)
    const confidence = Number(episode.confidence || 0)
    // Bobot tetap: relevansi teks hybrid dominan, lalu waktu, kepentingan, keyakinan.
    return relevance * 10 + recency * 1.5 + importance + confidence * 0.5
  }

  /**
   * Cari episode relevan untuk satu chat.
   * @param {object} options
   * @param {string} options.chatJid
   * @param {string} [options.query]
   * @param {string[]} [options.participants] filter peserta (salah satu harus ada)
   * @param {string|string[]} [options.eventType]
   * @param {string[]} [options.eventTypes]
   * @param {number|Date} [options.from] batas waktu awal (unix detik / Date)
   * @param {number|Date} [options.to] batas waktu akhir
   * @param {number} [options.minConfidence]
   * @param {number} [options.limit]
   */
  relevantEpisodes({
    chatJid,
    query = '',
    participants = [],
    eventType = null,
    eventTypes = null,
    from = null,
    to = null,
    minConfidence = null,
    limit = 5
  } = {}) {
    const jid = cleanText(chatJid)
    if (!jid) throw new Error('chatJid wajib diisi untuk retrieval')
    if (!this.episodic) return []

    const participantList = participants == null
      ? []
      : (Array.isArray(participants) ? participants : [participants])
          .map((value) => cleanText(value))
          .filter(Boolean)
    const types = []
    if (Array.isArray(eventType)) {
      for (const type of eventType) {
        const clean = cleanText(type)
        if (clean) types.push(clean)
      }
    } else if (eventType) {
      types.push(cleanText(eventType))
    }
    if (Array.isArray(eventTypes)) {
      for (const type of eventTypes) {
        const clean = cleanText(type)
        if (clean) types.push(clean)
      }
    }

    const fromSec = toSeconds(from, 'from')
    const toSec = toSeconds(to, 'to')
    if (fromSec != null && toSec != null && fromSec > toSec) {
      throw new Error('from tidak boleh lebih besar dari to')
    }

    let minConf = null
    if (minConfidence != null) {
      minConf = Number(minConfidence)
      if (!Number.isFinite(minConf) || minConf < 0 || minConf > 1) {
        throw new Error('minConfidence harus angka antara 0 dan 1')
      }
    }

    const candidates = this.episodic.list({
      chatJid: jid,
      participants: participantList,
      eventTypes: types.length ? types : null,
      from: fromSec,
      to: toSec,
      limit: 1000
    })
    const filtered = minConf == null
      ? candidates
      : candidates.filter((episode) => Number(episode.confidence) >= minConf)

    const queryTokens = [...new Set(tokenize(query))]
    const queryEmbedding = queryTokens.length ? embedText(query) : null
    const nowSec = Math.floor(this.now() / 1000)
    const ranked = filtered
      .map((episode) => ({
        episode,
        score:
          Math.round(this.#scoreEpisode(episode, queryTokens, nowSec, queryEmbedding) * 1e6) /
          1e6
      }))
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score
        if (b.episode.occurred_at !== a.episode.occurred_at) {
          return b.episode.occurred_at - a.episode.occurred_at
        }
        return b.episode.id - a.episode.id
      })

    const max = clampLimit(limit, 5)
    return ranked.slice(0, max).map((item) => item.episode)
  }

  /**
   * Ambil konteks siap pakai: pesan terbaru + episode relevan untuk satu chat.
   * @returns {{ chatJid: string, messages: object[], episodes: object[] }}
   */
  retrieve({
    chatJid,
    messageLimit = 10,
    episodeLimit = 5,
    query = '',
    participants = [],
    eventType = null,
    eventTypes = null,
    from = null,
    to = null,
    minConfidence = null
  } = {}) {
    const jid = cleanText(chatJid)
    if (!jid) throw new Error('chatJid wajib diisi untuk retrieval')
    return {
      chatJid: jid,
      messages: this.recentMessages(jid, messageLimit),
      episodes: this.relevantEpisodes({
        chatJid: jid,
        query,
        participants,
        eventType,
        eventTypes,
        from,
        to,
        minConfidence,
        limit: episodeLimit
      })
    }
  }

  /**
   * Retrieval yang sadar-konteks sosial untuk satu anggota yang sedang bicara.
   * - Relasi dibatasi pada chat & anggota tersebut.
   * - Pola interaksi dibatasi pada chat & anggota tersebut.
   * - Batasan eksplisit memfilter episode yang tidak boleh dibahas.
   * - Kesinambungan percakapan memakai state chat+anggota yang sama.
   * Tidak pernah menarik konteks dari chat atau anggota lain.
   */
  retrieveForMember({
    chatJid,
    memberJid = null,
    memberName = null,
    query = '',
    quotedText = '',
    messageLimit = 10,
    episodeLimit = 3,
    maxItems = 5,
    groupMemoryLimit = 4,
    avoidEpisodeIds = []
  } = {}) {
    const jid = cleanText(chatJid)
    if (!jid) throw new Error('chatJid wajib diisi untuk retrieval')
    const member = cleanText(memberJid) || null
    const avoidSet = new Set(
      (Array.isArray(avoidEpisodeIds) ? avoidEpisodeIds : [])
        .map((id) => Number(id))
        .filter(Number.isInteger)
    )
    const name = cleanText(memberName) || null
    const aliases = [...new Set([member, name].filter(Boolean))]

    const boundaries = []
    const seenBoundaryIds = new Set()
    if (this.boundaries && aliases.length) {
      for (const identity of aliases) {
        for (const row of this.boundaries.effective({ chatJid: jid, memberJid: identity })) {
          if (!seenBoundaryIds.has(row.id)) {
            seenBoundaryIds.add(row.id)
            boundaries.push(row)
          }
        }
      }
    }

    const relationships = this.relationships && aliases.length
      ? this.relationships.relevantFor({
          chatJid: jid,
          member: member,
          memberName: name,
          limit: maxItems
        })
      : []

    const interactionIdentity = member || name
    const rawInteractions =
      this.interactions && interactionIdentity
        ? this.interactions.summarize({
            chatJid: jid,
            memberJid: interactionIdentity,
            limit: maxItems
          })
        : {
            patterns: [],
            topics: [],
            changes: { newPatterns: [], droppedPatterns: [], checkedAt: null }
          }
    // Batasan eksplisit mengalahkan pola: topik/pola yang dilarang tidak
    // ditampilkan ke prompt.
    const interactions = {
      ...rawInteractions,
      patterns: (rawInteractions.patterns || []).filter(
        (row) =>
          !isTextBlockedByBoundaries(`${row.pattern_type || ''} ${row.description || ''}`, boundaries)
      ),
      topics: (rawInteractions.topics || []).filter(
        (row) => !isTextBlockedByBoundaries(row.topic || '', boundaries)
      )
    }

    const episodes = this.relevantEpisodes({
      chatJid: jid,
      query,
      participants: aliases,
      limit: episodeLimit
    }).filter(
      (episode) =>
        !avoidSet.has(Number(episode.id)) &&
        !isTextBlockedByBoundaries(`${episode.topic || ''} ${episode.description || ''}`, boundaries)
    )

    const continuity = this.continuity
      ? this.continuity.analyze({
          chatJid: jid,
          senderJid: member,
          senderName: name,
          text: query,
          quotedText,
          episodes,
          limit: Math.max(1, Number(messageLimit) || 20)
        })
      : null
    const preferenceIdentity = member || name
    const preferences =
      this.preferences && preferenceIdentity
        ? this.preferences.effectiveFor({
            chatJid: jid,
            memberJid: preferenceIdentity,
            limit: maxItems,
            at: Math.floor(this.now() / 1000)
          })
        : []

    // Group-aware retrieval: fakta/preferensi anggota lain di chat yang sama
    // (tidak pernah lintas chat). Batasan tiap anggota sumber dihormati.
    let groupMemories = []
    if (this.preferences?.searchKnowledge) {
      const atSec = Math.floor(this.now() / 1000)
      const rawGroupMemories = this.preferences.searchKnowledge({
        chatJid: jid,
        query,
        limit: Math.max(1, Number(groupMemoryLimit) || 4),
        at: atSec
      })
      groupMemories = rawGroupMemories.filter((row) => {
        const rowBoundaries = this.boundaries
          ? this.boundaries.effective({
              chatJid: jid,
              memberJid: row.member_jid,
              at: atSec
            })
          : []
        const text = `${row.key || ''} ${row.value || ''} ${(row.evidence_quotes || []).join(' ')}`
        return (
          !isTextBlockedByBoundaries(text, boundaries) &&
          !isTextBlockedByBoundaries(text, rowBoundaries)
        )
      })
    }
    if (continuity && boundaries.length) {
      continuity.ongoingTopics = (continuity.ongoingTopics || []).filter(        (item) => !isTextBlockedByBoundaries(item.topic, boundaries)
      )
      continuity.currentTopics = (continuity.currentTopics || []).filter(
        (topic) => !isTextBlockedByBoundaries(topic, boundaries)
      )
      for (const field of ['activeTopic', 'lastTopic', 'previousTopic']) {
        if (continuity[field] && isTextBlockedByBoundaries(continuity[field], boundaries)) {
          continuity[field] = null
        }
      }
      if (!continuity.lastTopic || !continuity.previousTopic) continuity.topicSwitched = false
    }

    return {
      chatJid: jid,
      memberJid: member,
      memberName: name,
      messages: messageLimit > 0 ? this.recentMessages(jid, messageLimit) : [],
      episodes,
      relationships,
      interactions,
      boundaries,
      continuity,
      preferences,
      groupMemories
    }
  }
}

/**
 * Format episode untuk dimasukkan ke prompt LLM.
 * Episode diperlakukan sebagai catatan yang bisa kurang pasti (ada confidence).
 * @param {object[]} episodes
 * @param {{ maxItems?: number, timezone?: string }} options
 * @returns {string}
 */
export function formatEpisodePrompt(episodes = [], { maxItems = 3, timezone = 'UTC' } = {}) {
  const list = Array.isArray(episodes) ? episodes.slice(0, Math.max(0, maxItems)) : []
  if (!list.length) return ''
  const lines = ['[Memori kejadian relevan di chat ini]']
  for (const episode of list) {
    const parts = []
    if (episode.event_type) parts.push(`(${episode.event_type})`)
    if (episode.topic) parts.push(episode.topic)
    const description = cleanText(episode.description)
    const head = parts.join(' ').trim()
    const date = episode.occurred_at
      ? formatDateKey(new Date(Number(episode.occurred_at) * 1000), timezone)
      : ''
    const confidence = Number(
      Math.max(0, Math.min(1, Number(episode.confidence ?? 0.5)))
    )
    const confidenceLabel = `${Math.round(confidence * 100)}%`
    const line = [head ? `${head}:` : '', description]
      .filter(Boolean)
      .join(' ')
    lines.push(
      `- ${line}${date ? ` [tanggal ${date}]` : ''} [keyakinan ${confidenceLabel}]`
    )
  }
  lines.push(
    'Catatan: memori ini catatan episode sebelumnya, bukan kepastian. Jangan mengarang detail yang tidak tertulis, dan jangan sebut sebagai fakta pasti kalau keyakinannya rendah.'
  )
  return lines.join('\n')
}
