import { createHash } from 'node:crypto'
import { nowSec } from '../util.js'

function text(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim()
}

function numberInUnitRange(value, field, fallback = 0.5) {
  if (value == null) return fallback
  const num = Number(value)
  if (!Number.isFinite(num) || num < 0 || num > 1) {
    throw new Error(`${field} harus angka antara 0 dan 1`)
  }
  return num
}

function toUnixSeconds(value, field) {
  if (value == null) return null
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) throw new Error(`${field} tidak valid`)
    return Math.floor(value.getTime() / 1000)
  }
  const num = Number(value)
  if (!Number.isFinite(num) || num < 0) throw new Error(`${field} tidak valid`)
  return Math.floor(num)
}

export class EpisodicMemory {
  constructor({ store, now = () => nowSec() } = {}) {
    if (!store) throw new Error('EpisodicMemory membutuhkan Store')
    this.store = store
    this.now = now
  }

  #normalize(input) {
    if (!input || typeof input !== 'object') {
      throw new Error('Data episode harus berupa objek')
    }
    const chatJid = text(input.chatJid ?? input.chat_jid)
    if (!chatJid) throw new Error('chatJid wajib diisi')

    const eventType = text(input.eventType ?? input.event_type)
    if (!eventType) throw new Error('eventType wajib diisi')

    const rawTopic = input.topic
    const topic = rawTopic == null ? null : text(rawTopic).slice(0, 200) || null

    const description = text(input.description)
    if (!description) throw new Error('description wajib diisi')
    if (description.length > 4000) throw new Error('description maksimal 4000 karakter')

    if (!Array.isArray(input.participants)) {
      throw new Error('participants harus berupa array')
    }
    const participants = [
      ...new Set(input.participants.map((value) => text(value)).filter(Boolean))
    ]
    if (!participants.length) throw new Error('participants minimal berisi satu peserta')

    const importance = numberInUnitRange(input.importance, 'importance')
    const confidence = numberInUnitRange(input.confidence, 'confidence')

    const occurredRaw = input.occurredAt ?? input.occurred_at
    const occurredAt =
      occurredRaw == null ? this.now() : toUnixSeconds(occurredRaw, 'occurred_at')

    const rawSources = input.sourceMemoryIds ?? input.source_memory_ids
    if (!Array.isArray(rawSources) || !rawSources.length) {
      throw new Error('sourceMemoryIds minimal berisi satu id memori')
    }
    const sourceMemoryIds = [...new Set(rawSources.map((value) => {
      const id = Number(value)
      if (!Number.isInteger(id) || id <= 0) {
        throw new Error('sourceMemoryIds harus berisi id memori bulat positif')
      }
      return id
    }))]

    const rows = this.store.getMemoriesByIds?.(sourceMemoryIds) || []
    const found = new Map(rows.map((row) => [Number(row.id), row]))
    for (const id of sourceMemoryIds) {
      const row = found.get(id)
      if (!row) throw new Error(`Sumber memori ${id} tidak ditemukan`)
      if (row.chat_jid !== chatJid) {
        throw new Error(`Sumber memori ${id} bukan milik chat ${chatJid}`)
      }
    }

    const dedupePayload = {
      chatJid,
      eventType: eventType.toLowerCase(),
      topic: (topic || '').toLowerCase(),
      description: description.toLowerCase(),
      participants: [...participants].sort(),
      occurredAt
    }
    const dedupeKey = createHash('sha256').update(JSON.stringify(dedupePayload)).digest('hex')

    return {
      chatJid,
      eventType,
      topic,
      description,
      participants,
      importance,
      confidence,
      occurredAt,
      sourceMemoryIds,
      dedupeKey
    }
  }

  #create(input) {
    const data = this.#normalize(input)
    const existing = this.store.findEpisodeByDedupeKey(data.dedupeKey)
    if (existing) {
      const merged = [...new Set([...existing.source_memory_ids, ...data.sourceMemoryIds])].sort(
        (a, b) => a - b
      )
      const episode =
        merged.length > existing.source_memory_ids.length
          ? this.store.addEpisodeSources(existing.id, merged)
          : existing
      return { episode, created: false }
    }
    const episode = this.store.insertEpisode({
      ...data,
      createdAt: this.now()
    })
    return { episode, created: true }
  }

  /**
   * Simpan episode baru atau kembalikan episode yang sudah ada (dedupe).
   * @returns {object} episode
   */
  create(input) {
    return this.#create(input).episode
  }

  /**
   * Seperti create(), tetapi melaporkan apakah episode baru dibuat.
   * @returns {{ episode: object, created: boolean }}
   */
  record(input) {
    const { episode, created } = this.#create(input)
    return { episode, created }
  }

  get(id) {
    const episodeId = Number(id)
    if (!Number.isInteger(episodeId) || episodeId <= 0) return undefined
    return this.store.getEpisode(episodeId)
  }

  /** Ambil episode dengan filter (selalu terikat pada satu chat). */
  list(filters = {}) {
    const chatJid = text(filters.chatJid ?? filters.chat_jid)
    if (!chatJid) throw new Error('chatJid wajib diisi untuk mencari episode')
    const participants = filters.participants ?? (filters.participant ? [filters.participant] : [])
    if (!Array.isArray(participants)) throw new Error('participants harus berupa array')
    const eventType = filters.eventType ?? filters.event_type ?? null
    const eventTypes = filters.eventTypes ?? filters.event_types ?? null
    const from = filters.from == null ? null : toUnixSeconds(filters.from, 'from')
    const to = filters.to == null ? null : toUnixSeconds(filters.to, 'to')
    if (from != null && to != null && from > to) {
      throw new Error('from tidak boleh lebih besar dari to')
    }
    return this.store.listEpisodes({
      chatJid,
      participants: participants.map((value) => text(value)).filter(Boolean),
      eventType: eventType ? text(eventType) : null,
      eventTypes: Array.isArray(eventTypes)
        ? eventTypes.map((value) => text(value)).filter(Boolean)
        : null,
      from,
      to,
      limit: filters.limit,
      offset: filters.offset
    })
  }

  remove(id) {
    const episodeId = Number(id)
    if (!Number.isInteger(episodeId) || episodeId <= 0) return 0
    return this.store.deleteEpisode(episodeId)
  }

  removeForChat(chatJid) {
    const jid = text(chatJid)
    if (!jid) throw new Error('chatJid wajib diisi')
    return this.store.deleteEpisodesForChat(jid)
  }

  count(chatJid) {
    const jid = text(chatJid)
    if (!jid) throw new Error('chatJid wajib diisi')
    return this.store.countEpisodes(jid)
  }
}
