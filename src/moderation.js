import { nowSec } from './util.js'

const LINK_RE = /(https?:\/\/|www\.)[^\s<>"']+/gi

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function findLinks(text = '') {
  return [...String(text).matchAll(LINK_RE)].map((m) => m[0])
}

export function linkAllowed(link, allowedDomains = []) {
  if (!allowedDomains.length) return false
  try {
    const url = new URL(/^https?:\/\//i.test(link) ? link : `http://${link}`)
    const host = url.hostname.replace(/^www\./, '').toLowerCase()
    return allowedDomains.some((domain) => {
      const d = String(domain).toLowerCase().replace(/^www\./, '')
      return host === d || host.endsWith(`.${d}`)
    })
  } catch {
    return false
  }
}

export function findBadWords(text = '', badWords = []) {
  const lower = String(text).toLowerCase()
  const hits = []
  for (const raw of badWords) {
    const word = String(raw).toLowerCase().trim()
    if (!word) continue
    const re = new RegExp(`(?<![a-z0-9])${escapeRegExp(word)}(?![a-z0-9])`, 'i')
    if (re.test(lower)) hits.push(word)
  }
  return hits
}

/**
 * Cek aturan berbasis pola untuk satu pesan.
 * @returns {{points: number, reasons: string[], links: string[], badWords: string[]}}
 */
export function ruleCheck(text, rules = {}, badWords = [], allowedLinkDomains = []) {
  const reasons = []
  let points = 0

  const links = findLinks(text).filter((link) => !linkAllowed(link, allowedLinkDomains))
  if (links.length && rules.links) {
    points += Number(rules.links)
    reasons.push(`kirim link (${links[0].slice(0, 60)})`)
  }

  const hits = findBadWords(text, badWords)
  if (hits.length && rules.badWords) {
    points += Number(rules.badWords)
    reasons.push(`kata kasar: ${hits.join(', ')}`)
  }

  return { points, reasons, links, badWords: hits }
}

/** Pelacak freq pesan per member untuk deteksi flood. */
export class FloodTracker {
  constructor({ maxPerMinute = 10, windowMs = 60000 } = {}) {
    this.maxPerMinute = maxPerMinute
    this.windowMs = windowMs
    this.map = new Map()
  }

  hit(key, at = Date.now()) {
    const arr = (this.map.get(key) || []).filter((t) => at - t < this.windowMs)
    arr.push(at)
    this.map.set(key, arr)
    return arr.length
  }

  count(key, at = Date.now()) {
    return (this.map.get(key) || []).filter((t) => at - t < this.windowMs).length
  }

  cleanup(at = Date.now()) {
    for (const [key, arr] of this.map) {
      const alive = arr.filter((t) => at - t < this.windowMs)
      if (alive.length) this.map.set(key, alive)
      else this.map.delete(key)
    }
  }
}

/**
 * Tentukan aksi berdasarkan total poin.
 * @returns {'none'|'warn'|'kick'}
 */
export function decideAction({
  points,
  warnAt,
  kickAt,
  lastWarnAt = 0,
  now = nowSec(),
  warnCooldownSec = 600
}) {
  if (kickAt > 0 && points >= kickAt) return 'kick'
  if (warnAt > 0 && points >= warnAt && now - lastWarnAt >= warnCooldownSec) return 'warn'
  return 'none'
}

export function buildJudgeMessages({ text, senderName, groupName, recent = [] }) {
  const context = recent.map((r) => `${r.name}: ${r.text}`).join('\n').slice(-3000)
  return [
    {
      role: 'system',
      content: [
        'Kamu adalah moderator grup WhatsApp berbahasa Indonesia.',
        'Nilailah HANYA pesan terbaru apakah melanggar aturan grup: spam/flood, promosi/judi/penipuan, ujaran kebencian, pelecehan, ancaman, konten dewasa, atau doxxing.',
        'Jangan menilai kata kasar ringan sebagai pelanggaran berat kalau konteksnya bercanda antar teman; gunakan severity rendah.',
        'Balas HANYA dengan JSON valid, tanpa penjelasan lain:',
        '{"violation": true|false, "severity": 0|1|2|3, "reason": "alasan singkat dalam bahasa Indonesia"}',
        'severity: 0=tidak melanggar, 1=ringan, 2=sedang, 3=berat.'
      ].join('\n')
    },
    {
      role: 'user',
      content: [
        `Grup: ${groupName || '-'}`,
        context ? `Riwayat percakapan terbaru:\n${context}` : '',
        `Pesan terbaru dari ${senderName}:\n"""${String(text).slice(0, 2000)}"""`
      ]
        .filter(Boolean)
        .join('\n\n')
    }
  ]
}

/** Minta penilaian LLM. Mengembalikan null jika LLM tidak tersedia/tidak valid. */
export async function judgeMessage(llm, options) {
  if (!llm?.enabled) return null
  try {
    const data = await llm.chatJSON({
      messages: buildJudgeMessages(options),
      temperature: 0,
      maxTokens: 150,
      usageContext: { chatJid: options.groupJid || 'global', purpose: 'moderation' }
    })
    if (!data || typeof data.violation !== 'boolean') return null
    return {
      violation: data.violation,
      severity: Math.max(0, Math.min(3, Number(data.severity) || 0)),
      reason: String(data.reason || '').slice(0, 200)
    }
  } catch {
    return null
  }
}
