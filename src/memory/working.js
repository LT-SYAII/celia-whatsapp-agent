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

function normalizeEntry(entry, fallbackAt) {
  const text = String(entry?.text ?? entry?.content ?? '')
  return {
    ...entry,
    name: entry?.name ?? null,
    text,
    senderJid: cleanSender(entry),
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
    at: Number(row.created_at || 0) * 1000
  }
}

function messageChars(entries) {
  return entries.reduce((total, entry) => total + entry.text.length, 0)
}

export class WorkingMemory {
  constructor({
    store = null,
    maxMessages = DEFAULT_MAX_MESSAGES,
    maxChars = DEFAULT_MAX_CHARS,
    botName = 'Celia',
    keep = DEFAULT_KEEP,
    now = () => Date.now()
  } = {}) {
    this.store = store
    this.maxMessages = Math.max(1, Number(maxMessages) || DEFAULT_MAX_MESSAGES)
    this.maxChars = Math.max(1, Number(maxChars) || DEFAULT_MAX_CHARS)
    this.botName = botName
    this.keep = Math.max(1, Number(keep) || DEFAULT_KEEP)
    this.now = now
    this.contexts = new Map()
    this.loaded = new Set()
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

  /**
   * Tambahkan pesan ke konteks chat dan persistensikan ke Store bila ada.
   * @returns {object} entri yang dinormalisasi
   */
  append(chatJid, entry) {
    const jid = cleanJid(chatJid)
    this.hydrate(jid)
    const normalized = normalizeEntry(entry, this.now())
    const entries = this.contexts.get(jid) || []

    const last = entries.at(-1)
    const duplicate =
      last &&
      last.role === normalized.role &&
      last.text === normalized.text &&
      (last.senderJid ?? null) === (normalized.senderJid ?? null)
    if (duplicate) return normalized

    entries.push(normalized)
    this.contexts.set(jid, entries)
    this.#trim(jid)

    if (this.store?.appendMemory && normalized.text) {
      this.store.appendMemory({
        chatJid: jid,
        role: normalized.role || 'user',
        name: normalized.name,
        content: normalized.text,
        senderJid: normalized.senderJid,
        keep: this.keep
      })
    }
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
