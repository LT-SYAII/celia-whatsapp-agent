const dateTimeFormatter = new Intl.DateTimeFormat('id-ID', {
  dateStyle: 'medium',
  timeStyle: 'short'
})

const dateFormatter = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium' })
const timeFormatter = new Intl.DateTimeFormat('id-ID', { timeStyle: 'medium' })
const numberFormatter = new Intl.NumberFormat('id-ID')
const compactFormatter = new Intl.NumberFormat('id-ID', {
  notation: 'compact',
  maximumFractionDigits: 1
})

function validNumber(value) {
  if (value === null || value === undefined || value === '') return null
  const num = Number(value)
  return Number.isFinite(num) ? num : null
}

function asDate(value, unit = 'seconds') {
  const num = validNumber(value)
  if (num === null) return null
  const ms = unit === 'seconds' ? num * 1000 : num
  const date = new Date(ms)
  return Number.isNaN(date.getTime()) ? null : date
}

export function formatNumber(value) {
  const num = validNumber(value)
  return num === null ? '—' : numberFormatter.format(num)
}

export function formatUptime(value) {
  const raw = validNumber(value)
  if (raw === null) return '—'
  const total = Math.max(0, Math.floor(raw))
  const days = Math.floor(total / 86400)
  const hours = Math.floor((total % 86400) / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60
  if (days > 0) return `${days} hari ${hours} jam`
  if (hours > 0) return `${hours} jam ${minutes} mnt`
  if (minutes > 0) return `${minutes} mnt ${seconds} dtk`
  return `${seconds} dtk`
}

export function formatBooleanFlag(value) {
  if (value === null || value === undefined) return '—'
  return value ? 'Ya' : 'Tidak'
}

export function formatCompact(value) {
  const num = validNumber(value)
  return num === null ? '—' : compactFormatter.format(num)
}

export function formatRatio(value, digits = 0) {
  const num = validNumber(value)
  if (num === null) return '—'
  return `${(Math.max(0, Math.min(1, num)) * 100).toFixed(digits)}%`
}

export function clampPercent(value) {
  const num = validNumber(value)
  if (num === null) return 0
  return Math.max(0, Math.min(100, num))
}

export function formatDateTimeUnix(seconds) {
  const date = asDate(seconds, 'seconds')
  return date ? dateTimeFormatter.format(date) : '—'
}

export function formatDateUnix(seconds) {
  const date = asDate(seconds, 'seconds')
  return date ? dateFormatter.format(date) : '—'
}

export function formatTimeUnix(seconds) {
  const date = asDate(seconds, 'seconds')
  return date ? timeFormatter.format(date) : '—'
}

export function formatDateTimeMs(ms) {
  const date = asDate(ms, 'ms')
  return date ? dateTimeFormatter.format(date) : '—'
}

export function formatTimeMs(ms) {
  const date = asDate(ms, 'ms')
  return date ? timeFormatter.format(date) : '—'
}

export function relativeSeconds(value, now = Date.now()) {
  const seconds = validNumber(value)
  if (seconds === null) return '—'
  const delta = Math.max(0, Math.floor(now / 1000 - seconds))
  if (delta < 5) return 'baru saja'
  if (delta < 60) return `${delta} dtk lalu`
  if (delta < 3600) return `${Math.floor(delta / 60)} mnt lalu`
  if (delta < 86400) return `${Math.floor(delta / 3600)} jam lalu`
  if (delta < 86400 * 30) return `${Math.floor(delta / 86400)} hari lalu`
  return formatDateUnix(seconds)
}

export function relativeMs(value, now = Date.now()) {
  const ms = validNumber(value)
  if (ms === null) return '—'
  return relativeSeconds(Math.floor(ms / 1000), now)
}

export function normalizePhone(value) {
  let digits = String(value ?? '').replace(/\D/g, '')
  if (digits.startsWith('0')) digits = `62${digits.slice(1)}`
  else if (digits.startsWith('8')) digits = `62${digits}`
  return digits
}

export function isValidPhone(value) {
  const normalized = normalizePhone(value)
  return /^628\d{6,11}$/.test(normalized)
}

export function isGroupJid(jid) {
  return String(jid || '').endsWith('@g.us')
}

export function resolveMemberJidPreview(value) {
  const raw = String(value || '').trim()
  if (!raw) return ''
  if (raw.includes('@')) return raw
  const digits = raw.replace(/\D/g, '')
  return digits ? `${digits}@s.whatsapp.net` : ''
}

export function jidKindLabel(jid) {
  const raw = String(jid || '')
  if (raw.endsWith('@g.us')) return 'Grup'
  if (raw.endsWith('@s.whatsapp.net')) return 'Kontak'
  if (raw.endsWith('@lid')) return 'Linked ID'
  if (raw.endsWith('@newsletter')) return 'Channel'
  return 'Chat'
}

export function formatChatTitle(jid) {
  const raw = String(jid || '').trim()
  if (!raw) return '—'
  if (raw.endsWith('@g.us')) return `Grup ${raw.replace('@g.us', '')}`
  if (raw.endsWith('@s.whatsapp.net')) return `+${raw.replace('@s.whatsapp.net', '')}`
  if (raw.endsWith('@lid')) return `Kontak ${raw.replace('@lid', '')}`
  return raw
}

export function chatDisplayName(row) {
  if (!row) return '—'
  if (row.isGroup && row.group?.subject) return String(row.group.subject)
  return formatChatTitle(row.chatJid)
}

export function truncateMiddle(value, max = 32) {
  const text = String(value ?? '')
  if (text.length <= max) return text
  const side = Math.max(4, Math.floor((max - 1) / 2))
  return `${text.slice(0, side)}…${text.slice(-side)}`
}

export function prettyJson(value) {
  if (value === null || value === undefined) return '—'
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}

export function auditDetailFailed(detail) {
  return /^gagal\b/i.test(String(detail || '').trim())
}

export function friendlyAuditDetail(detail) {
  const text = String(detail ?? '').trim()
  if (!text) return ''
  return text.replace(/^ok\b/i, 'berhasil')
}

/**
 * Ringkas audit terbaru untuk tampilan awam: satu penolakan dari dashboard
 * menghasilkan dua baris (dashboard-reject-pending + reject-*), cukup tampilkan
 * satu baris; data audit mentah di DB tetap utuh.
 */
export function collapseRecentAudit(rows = [], limit = 5) {
  const list = Array.isArray(rows) ? rows : []
  const out = []
  for (let index = 0; index < list.length && out.length < limit; index += 1) {
    const row = list[index]
    const next = list[index + 1]
    const action = String(row?.action || '')
    const nextAction = String(next?.action || '')
    const sameSecond =
      Math.abs(Number(row?.createdAt || 0) - Number(next?.createdAt || 0)) <= 5
    if (action === 'dashboard-reject-pending' && /^reject-/.test(nextAction) && sameSecond) {
      out.push(row)
      index += 1
      continue
    }
    if (
      /^reject-/.test(action) &&
      String(list[index - 1]?.action || '') === 'dashboard-reject-pending' &&
      Math.abs(Number(row?.createdAt || 0) - Number(list[index - 1]?.createdAt || 0)) <= 5
    ) {
      continue
    }
    out.push(row)
  }
  return out
}

export function makeAuditFilename(now = new Date()) {
  const pad = (value) => String(value).padStart(2, '0')
  return `celia-audit-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(
    now.getHours()
  )}${pad(now.getMinutes())}.json`
}
