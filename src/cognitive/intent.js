/**
 * Context Understanding: inferensi intent heuristik sebagai fallback dan
 * normalisasi output terstruktur dari LLM.
 *
 * LLM hanya mengusulkan; hasilnya selalu divalidasi di sini.
 */

import { cleanText } from '../social/text.js'

export const INTENTS = Object.freeze([
  'question',
  'statement',
  'joke',
  'request',
  'instruction',
  'greeting',
  'unknown'
])

const GREETING_RE =
  /^(?:halo|hai|hi|hello|pagi|siang|sore|malam|assalamualaikum|assalamu'alaikum|permisi)\b/i
const JOKE_RE = /\b(?:wkwk\w*|haha\w*|hehe\w*|lol|lmao|ngakak|becanda|bercanda|jokes?)\b|[\u{1F602}\u{1F923}\u{1F606}]/iu
const REQUEST_RE =
  /^(?:tolong|minta|bantu|bikinin|buatkan|carikan|ingetin|ingatkan|remind|kirim|tampilkan|cek|lihat)\b/i
const INSTRUCTION_RE =
  /^(?:celia[,\s]+)?(?:pause|lanjut|resume|mode|stiker|otonomi|lupakan|status|bantuan|help|jangan|stop|keluarkan|kick|jadikan|promote|demote|kunci|buka|ubah|atur)\b/i
const QUESTION_RE =
  /^(?:apa|apakah|kapan|siapa|mana|bagaimana|gimana|kenapa|mengapa|berapa|bisakah|boleh)\b/i

function clampConfidence(value, fallback = 0.5) {
  const num = Number(value)
  if (!Number.isFinite(num)) return fallback
  return Math.max(0, Math.min(1, Math.round(num * 100) / 100))
}

function detectAmbiguity(clean) {
  const lower = clean.toLowerCase()
  if (!clean) return { ambiguous: true, ambiguityReason: 'pesan kosong' }
  if (clean.length <= 3) return { ambiguous: true, ambiguityReason: 'pesan terlalu pendek' }
  if (/^(?:ini|itu|yang tadi|maksudnya|gimana|kok|terus)\??$/i.test(lower)) {
    return { ambiguous: true, ambiguityReason: 'rujukan tidak jelas' }
  }
  if (/^(?:itu|ini)\s+(?:apa|gimana|kenapa)\??$/i.test(lower)) {
    return { ambiguous: true, ambiguityReason: 'subjek tidak jelas' }
  }
  return { ambiguous: false, ambiguityReason: null }
}

/**
 * Inferensi intent murni (tanpa LLM). Dipakai sebagai fallback saat LLM mati,
 * timeout, atau output tidak valid.
 */
export function inferIntent({
  text = '',
  quotedText = '',
  hasMedia = false,
  quoted = false
} = {}) {
  const clean = cleanText(text)
  const lower = clean.toLowerCase()
  const ambiguity = detectAmbiguity(clean)

  if (!clean && hasMedia) {
    return {
      intent: 'statement',
      confidence: 0.5,
      ambiguous: true,
      ambiguityReason: 'hanya media tanpa teks',
      needsClarification: true,
      summary: 'media tanpa teks',
      source: 'heuristic'
    }
  }
  if (!clean) {
    return {
      intent: 'unknown',
      confidence: 0.2,
      ambiguous: true,
      ambiguityReason: 'tidak ada teks',
      needsClarification: true,
      summary: 'tidak ada teks',
      source: 'heuristic'
    }
  }

  let intent = 'statement'
  let confidence = 0.55

  if (GREETING_RE.test(clean) && clean.length <= 30) {
    intent = 'greeting'
    confidence = 0.8
  } else if (JOKE_RE.test(clean)) {
    intent = clean.includes('?') ? 'question' : 'joke'
    confidence = 0.65
  } else if (REQUEST_RE.test(clean)) {
    intent = 'request'
    confidence = 0.75
  } else if (INSTRUCTION_RE.test(clean)) {
    intent = 'instruction'
    confidence = 0.75
  } else if (clean.includes('?') || QUESTION_RE.test(clean)) {
    intent = 'question'
    confidence = 0.75
  } else if (clean.length <= 12 && /^(ok|oke|sip|siap|mantap|wkwk|haha)\b/i.test(clean)) {
    intent = 'statement'
    confidence = 0.6
  }

  const needsClarification = ambiguity.ambiguous && intent !== 'greeting'
  return {
    intent,
    confidence,
    ambiguous: ambiguity.ambiguous,
    ambiguityReason: ambiguity.ambiguityReason,
    needsClarification,
    summary: clean.slice(0, 120),
    source: 'heuristic'
  }
}

/**
 * Validasi dan normalisasi output intent dari LLM.
 * Field yang tidak valid jatuh ke fallback deterministik.
 */
export function normalizeIntentResult(raw, fallback) {
  const base = fallback || inferIntent({})
  if (!raw || typeof raw !== 'object') return { ...base, source: 'heuristic' }
  const intent = INTENTS.includes(raw.intent) ? raw.intent : base.intent
  const confidence =
    raw.confidence == null ? base.confidence : clampConfidence(raw.confidence, base.confidence)
  const ambiguous = typeof raw.ambiguous === 'boolean' ? raw.ambiguous : base.ambiguous
  const needsClarification =
    typeof raw.needsClarification === 'boolean'
      ? raw.needsClarification
      : typeof raw.needs_clarification === 'boolean'
        ? raw.needs_clarification
        : ambiguous && intent !== 'greeting'
  const summary = cleanText(raw.summary || base.summary || '').slice(0, 160)
  const ambiguityReason =
    cleanText(raw.ambiguityReason ?? raw.ambiguity_reason ?? base.ambiguityReason ?? '') || null
  return {
    intent,
    confidence,
    ambiguous,
    ambiguityReason,
    needsClarification,
    summary,
    source: 'llm'
  }
}
