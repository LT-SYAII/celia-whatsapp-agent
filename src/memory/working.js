/**
 * Working memory: konteks percakapan aktif per chat.
 *
 * Data disimpan di memori proses dan, bila Store tersedia, dipersistensikan
 * lewat `appendMemory()` / `recentMemory()` agar tetap ada setelah restart.
 * Konteks selalu terisolasi per `chatJid` dan mempertahankan identitas
 * pengirim (`senderJid`) supaya pesan bot dan member tidak tercampur.
 */

const DEFAULT_MAX_MESSAGES = 40
const DEFAULT_MAX_CHARS = 12000
const DEFAULT_KEEP = 200

function cleanJid(value) {
  const jid = String(value ?? '').trim()
  if (!jid) throw new Error('chatJid wajib diisi untuk working memory')
  return jid
}

function cleanSender(entry) {
  const raw = entry?.senderJid ?? entry?.sender_jid ?? null
  return raw == null || raw === '' ? null : String(raw)
}

/**
 * ID pesan WhatsApp (bukan ID baris database).
 * Menerima `messageId`, `message_id`, atau `id` (format entri Discussion.record).
 */
function cleanMessageId(entry) {
  const raw = entry?.messageId ?? entry?.message_id ?? entry?.id ?? null
  return raw == null || raw === '' ? null : String(raw)
}

function normalizeEntry(entry, fallbackAt) {
  const text = String(entry?.text ?? entry?.content ?? '')
  return {
    ...entry,
    name: entry?.name ?? null,
    text,
    senderJid: cleanSender(entry),
    messageId: cleanMessageId(entry),
    role: entry?.role ?? null,
    at: Number.isFinite(entry?.at) ? entry.at : fallbackAt
  }
}

function entryFromRow(row, { botName }) {
  const role = row.role || null
  return {
    memoryId: Number(row.id),
    role,
    name: row.name || (role === 'assistant' ? botName : 'pengguna'),
    text: String(row.content ?? ''),
    senderJid: row.sender_jid == null ? null : String(row.sender_jid),
    messageId: row.message_id == null ? null : String(row.message_id),
    at: Number(row.created_at || 0) * 1000
  }
}

function messageChars(entries) {
  return entries.reduce((total, entry) => total + entry.text.length, 0)
}

export class WorkingMemory {
  constructor({
    store = null,
    config = null,
    maxMessages = DEFAULT_MAX_MESSAGES,
    maxChars = DEFAULT_MAX_CHARS,
    botName = 'Celia',
    keep = DEFAULT_KEEP,
    now = () => Date.now()
  } = {}) {
    this.store = store
    this.config = config
    this.defaultMaxMessages = Math.max(1, Number(maxMessages) || DEFAULT_MAX_MESSAGES)
    this.defaultMaxChars = Math.max(1, Number(maxChars) || DEFAULT_MAX_CHARS)
    this.botName = botName
    this.keep = Math.max(1, Number(keep) || DEFAULT_KEEP)
    this.now = now
    this.contexts = new Map()
    this.loaded = new Set()
  }

  get maxMessages() {
    const live = Number(this.config?.persona?.maxContextMessages)
    if (Number.isFinite(live) && live >= 1) return Math.floor(live)
    return this.defaultMaxMessages
  }

  get maxChars() {
    const live = Number(this.config?.persona?.maxContextChars)
    if (Number.isFinite(live) && live >= 1) return Math.floor(live)
    return this.defaultMaxChars
  }

  #trim(chatJid) {
    const entries = this.contexts.get(chatJid) || []
    while (entries.length > this.maxMessages) entries.shift()
    // Pesan terbaru selalu dipertahankan walau satu pesan melebihi maxChars.
    while (entries.length > 1 && messageChars(entries) > this.maxChars) entries.shift()
    if (entries.length) this.contexts.set(chatJid, entries)
    return entries
  }

  /** Muat riwayat chat dari Store sekali saja (idempoten). */
  hydrate(chatJid) {
    const jid = cleanJid(chatJid)
    if (this.loaded.has(jid)) return this.contexts.get(jid) || []
    this.loaded.add(jid)
    if (typeof this.store?.recentMemory !== 'function') return []
    const rows = this.store.recentMemory(jid, this.maxMessages) || []
    if (!rows.length) return []
    const entries = rows.map((row) => entryFromRow(row, { botName: this.botName }))
    this.contexts.set(jid, entries)
    return this.#trim(jid)
  }

  /** Apakah ID pesan WhatsApp ini sudah ada di konteks atau database chat. */
  hasMessage(chatJid, messageId) {
    if (messageId == null || messageId === '') return false
    const jid = cleanJid(chatJid)
    const id = String(messageId)
    this.hydrate(jid)
    const entries = this.contexts.get(jid) || []
    if (entries.some((entry) => entry.messageId === id)) return true
    return Boolean(this.store?.hasMemoryMessageId?.(jid, id))
  }

  /**
   * Tambahkan pesan ke konteks chat dan persistensikan ke Store bila ada.
   * Deduplikasi hanya berdasarkan ID pesan WhatsApp; tanpa ID pesan identik
   * tetap disimpan sebagai pesan baru.
   * @returns {object} entri yang dinormalisasi
   */
  append(chatJid, entry) {
    const jid = cleanJid(chatJid)
    this.hydrate(jid)
    const normalized = normalizeEntry(entry, this.now())
    const entries = this.contexts.get(jid) || []

    if (normalized.messageId) {
      const existing = entries.find((item) => item.messageId === normalized.messageId)
      if (existing) return existing
      if (this.store?.hasMemoryMessageId?.(jid, normalized.messageId)) return normalized
    }

    if (this.store?.appendMemory && normalized.text) {
      const saved = this.store.appendMemory({
        chatJid: jid,
        role: normalized.role || 'user',
        name: normalized.name,
        content: normalized.text,
        senderJid: normalized.senderJid,
        messageId: normalized.messageId,
        keep: this.keep
      })
      if (saved === false) return normalized
    }

    entries.push(normalized)
    this.contexts.set(jid, entries)
    this.#trim(jid)
    return normalized
  }

  /** Pesan terbaru berurutan kronologis (lama → baru). */
  recent(chatJid, limit = 10) {
    const jid = cleanJid(chatJid)
    this.hydrate(jid)
    const entries = this.contexts.get(jid) || []
    const n = Math.max(0, Math.floor(Number(limit) || 0))
    if (n === 0) return []
    return entries.slice(-n)
  }

  /** Seluruh konteks aktif chat (salinan array). */
  entries(chatJid) {
    const jid = cleanJid(chatJid)
    this.hydrate(jid)
    return [...(this.contexts.get(jid) || [])]
  }

  size(chatJid) {
    return this.entries(chatJid).length
  }

  chars(chatJid) {
    return messageChars(this.entries(chatJid))
  }

  reset(chatJid) {
    const jid = cleanJid(chatJid)
    this.contexts.delete(jid)
    this.loaded.delete(jid)
  }

  clear() {
    this.contexts.clear()
    this.loaded.clear()
  }
}
