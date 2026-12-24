export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export function digitsOnly(value = '') {
  return String(value).replace(/\D/g, '')
}

/** Normalisasi nomor ke format internasional tanpa '+', default kode Indonesia. */
export function normalizePhone(input = '') {
  let d = digitsOnly(input)
  if (!d) return ''
  if (d.startsWith('0')) d = `62${d.slice(1)}`
  return d
}

export function phoneToJid(phone) {
  const p = normalizePhone(phone)
  return p ? `${p}@s.whatsapp.net` : ''
}

export function jidToPhone(jid = '') {
  return digitsOnly(String(jid).split('@')[0].split(':')[0])
}

/**
 * Normalisasi JID WhatsApp: buang suffix device (`:12`), server default
 * `c.us` -> `s.whatsapp.net`.
 * @returns {string | null}
 */
export function normalizeJid(value) {
  if (typeof value !== 'string' || !value.includes('@')) return null
  const [rawLocal, rawServer] = value.trim().split('@')
  const local = rawLocal.split(':')[0]
  let server = String(rawServer || '').toLowerCase()
  if (!local || !server) return null
  if (server === 'c.us') server = 's.whatsapp.net'
  return `${local}@${server}`
}

/**
 * Semua varian JID pengirim dari sebuah event (PN dan LID bila tersedia).
 * @returns {string[]}
 */
export function collectSenderJids(event) {
  const key = event?.key || {}
  const candidates = key.isGroup
    ? [key.participant, key.participantAlt]
    : [key.remoteJid, key.remoteJidAlt]
  candidates.push(key.participant, key.participantAlt)

  const seen = new Set()
  const result = []
  for (const candidate of candidates) {
    const jid = normalizeJid(candidate)
    if (!jid || seen.has(jid)) continue
    seen.add(jid)
    result.push(jid)
  }
  return result
}

export function sameUser(a, b) {
  if (!a || !b) return false
  return jidToPhone(a) === normalizePhone(b)
}

export function rand(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min
}

export function pick(list) {
  return list[Math.floor(Math.random() * list.length)]
}

export function nowSec() {
  return Math.floor(Date.now() / 1000)
}

/**
 * Umur pesan incoming (detik) dari `timestampSeconds` stanza WhatsApp.
 * Mengembalikan null bila timestamp tidak tersedia.
 */
export function messageAgeSec(timestampSeconds, now = nowSec()) {
  const sentAt = Number(timestampSeconds)
  if (!Number.isFinite(sentAt) || sentAt <= 0) return null
  return Math.max(0, Math.floor(now) - Math.floor(sentAt))
}

/**
 * Pesan terlalu lama (mis. backlog offline saat bot baru connect) sehingga
 * tidak boleh memicu balasan/aksi baru walau tetap boleh disimpan ke konteks.
 */
export function isStaleMessage(
  timestampSeconds,
  { maxAgeSec = 0, now = nowSec() } = {}
) {
  const limit = Number(maxAgeSec)
  if (!Number.isFinite(limit) || limit <= 0) return false
  const age = messageAgeSec(timestampSeconds, now)
  if (age === null) return false
  return age > limit
}

/** Buka pembungkus pesan Baileys (ephemeral, view once, dsb). */
export function unwrapMessage(message) {
  let m = message
  for (let i = 0; i < 5 && m; i += 1) {
    const next =
      m.ephemeralMessage?.message ||
      m.viewOnceMessage?.message ||
      m.viewOnceMessageV2?.message ||
      m.viewOnceMessageV2Extension?.message ||
      m.documentWithCaptionMessage?.message
    if (!next) break
    m = next
  }
  return m
}

export function extractText(message) {
  const m = unwrapMessage(message)
  if (!m) return ''
  return (
    m.conversation ||
    m.extendedTextMessage?.text ||
    m.imageMessage?.caption ||
    m.videoMessage?.caption ||
    m.documentMessage?.caption ||
    ''
  )
}

/**
 * Apakah pesan ini membalas pesan milik bot? Khusus grup: di DM tidak perlu
 * deteksi karena semua pesan memang dibalas.
 * @param {{ isGroup: boolean, contextInfo?: object, isBot: (jid: string) => boolean, isBotSent: (id: string) => boolean }} input
 */
export function detectReplyToBot({ isGroup, contextInfo, isBot, isBotSent }) {
  if (!isGroup || !contextInfo) return false
  const participant = normalizeJid(contextInfo.participant)
  if (participant && isBot(participant)) return true
  if (contextInfo.stanzaId && isBotSent(contextInfo.stanzaId)) return true
  return false
}

/** Parse JSON yang mungkin dibungkus markdown atau teks lain dari LLM. */
export function parseJsonLoose(text) {
  if (!text) return null
  const cleaned = String(text).replace(/```(?:json)?/gi, '').trim()
  try {
    return JSON.parse(cleaned)
  } catch {
    // coba ambil objek pertama
  }
  const start = cleaned.indexOf('{')
  const end = cleaned.lastIndexOf('}')
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(cleaned.slice(start, end + 1))
    } catch {
      return null
    }
  }
  return null
}

export function mentionTag(jid) {
  return `@${jidToPhone(jid)}`
}

/** Cari target mention di teks: @6281... atau @6281...@s.whatsapp.net */
export function extractMentionTargets(text = '') {
  const seen = new Set()
  const out = []
  for (const match of String(text).matchAll(/@(\d{5,20})(?:@([a-z.]+))?/gi)) {
    const number = match[1]
    const server = match[2] || null
    const key = `${number}@${server || ''}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ number, server })
  }
  return out
}

/** Kumpulan JID yang dikenal untuk resolusi mention (varian PN/LID + chat). */
export function knownMentionJids(metadata, extra = []) {
  return [
    ...(metadata?.participants || []).flatMap((p) => [p.phoneNumber, p.jid, p.lid]),
    ...extra
  ]
    .map(normalizeJid)
    .filter(Boolean)
}

/**
 * Terjemahkan @<nomor> di teks menjadi daftar JID untuk opsi `mentions`.
 * Semua varian JID (PN/LID) dari nomor yang sama ikut disertakan.
 */
export function resolveMentionJids(text, knownJids = []) {
  const known = knownJids.map(normalizeJid).filter(Boolean)
  const result = new Set()

  for (const { number, server } of extractMentionTargets(text)) {
    if (server) {
      const jid = normalizeJid(`${number}@${server}`)
      if (jid) result.add(jid)
      continue
    }
    const variants = known.filter((jid) => jid.split('@')[0] === number)
    if (variants.length) for (const jid of variants) result.add(jid)
    else result.add(`${number}@s.whatsapp.net`)
  }

  return [...result]
}

/**
 * Seperti resolveMentionJids, tetapi hanya mengembalikan JID yang benar-benar
 * ada di daftar `knownJids` (tidak pernah mengarang JID dari nomor asing).
 * Dipakai untuk payload mention grup agar hanya anggota valid yang di-mention.
 */
export function resolveKnownMentionJids(text, knownJids = []) {
  const known = knownJids.map(normalizeJid).filter(Boolean)
  const result = new Set()
  for (const { number, server } of extractMentionTargets(text)) {
    if (server) {
      const jid = normalizeJid(`${number}@${server}`)
      if (jid && known.includes(jid)) result.add(jid)
      continue
    }
    for (const jid of known) {
      if (jid.split('@')[0] === number) result.add(jid)
    }
  }
  return [...result]
}

/**
 * Batasi sebuah promise dengan timeout. Timer di-unref agar tidak menahan proses.
 * @template T
 * @param {Promise<T>|T} promise
 * @param {number} ms
 * @param {string} label
 * @returns {Promise<T>}
 */
export function withTimeout(promise, ms, label = 'operasi') {
  const timeout = Number(ms)
  if (!Number.isFinite(timeout) || timeout <= 0) return Promise.resolve(promise)
  return new Promise((resolve, reject) => {
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      const error = new Error(`${label} timeout setelah ${timeout}ms`)
      error.name = 'TimeoutError'
      reject(error)
    }, timeout)
    timer.unref?.()
    Promise.resolve(promise).then(
      (value) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve(value)
      },
      (error) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        reject(error)
      }
    )
  })
}

/** Pesan terlihat seperti koreksi/ralat dari pesan sebelumnya. */
export function looksLikeCorrection(text = '') {
  return /^(eh+|maksud(ku|nya)?|ralat|koreksi|salah|bukan itu|typo|edit)\b/i.test(String(text).trim())
}

/**
 * Pecah balasan panjang menjadi beberapa bubble pendek ala manusia.
 * @returns {string[]}
 */
export function splitBubbles(text, maxBubbles = 2, softLimit = 160) {
  const clean = String(text ?? '').trim()
  if (!clean) return []
  const max = Math.max(1, Number(maxBubbles) || 1)
  if (max === 1 || clean.length <= softLimit) return [clean]

  const sentences = clean.match(/[^.!?\n]+[.!?]*\s*/g) || [clean]
  const bubbles = []
  let current = ''
  for (const sentence of sentences) {
    if (current && (current + sentence).length > softLimit && bubbles.length < max - 1) {
      bubbles.push(current.trim())
      current = sentence
    } else {
      current += sentence
    }
  }
  if (current.trim()) bubbles.push(current.trim())
  return bubbles.slice(0, max)
}
