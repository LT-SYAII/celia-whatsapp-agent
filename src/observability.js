import { randomBytes } from 'node:crypto'

/**
 * Utilitas observabilitas minimum yang aman untuk log terminal:
 * - correlation ID pendek per interaksi
 * - redaksi token/kredensial sebelum teks masuk log
 * - format durasi konsisten
 */
export function newCorrelationId(bytes = 6) {
  const size = Math.max(4, Math.min(16, Number(bytes) || 6))
  return randomBytes(size).toString('hex')
}

export function cidTag(correlationId) {
  return correlationId ? `[cid=${correlationId}]` : ''
}

const SECRET_PATTERNS = [
  { pattern: /Bearer\s+[A-Za-z0-9._~+/=-]+/gi, mask: () => '[REDACTED]' },
  {
    pattern: /\b(?:sk|pk|rk|ghp|github_pat)_?[A-Za-z0-9_-]{8,}\b/gi,
    mask: () => '[REDACTED]'
  },
  {
    pattern:
      /\b(api[_-]?key|token|secret|password|kata\s+sandi|authorization)(\s*[:=]\s*)[^\s,;]+/gi,
    mask: (_match, key, separator) => `${key}${separator}[REDACTED]`
  },
  { pattern: /\b\d{5,15}:[A-Za-z0-9_-]{20,}\b/g, mask: () => '[REDACTED]' },
  {
    pattern: /\b[A-Za-z0-9_-]{24,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\b/g,
    mask: () => '[REDACTED]'
  }
]

/** Bersihkan rahasia dan pangkas teks agar aman dicetak ke log. */
export function redactSecrets(value, maxLength = 300) {
  let text = String(value ?? '')
  for (const { pattern, mask } of SECRET_PATTERNS) {
    text = text.replace(pattern, mask)
  }
  text = text.replace(/\s+/g, ' ').trim()
  const limit = Math.max(0, Number(maxLength) || 0)
  if (limit > 0 && text.length > limit) text = `${text.slice(0, limit)}…`
  return text
}

export function durationMs(startedAt) {
  return Math.max(0, Date.now() - Number(startedAt || Date.now()))
}

export function safeError(error, maxLength = 200) {
  return redactSecrets(error?.message || error || 'unknown', maxLength)
}
