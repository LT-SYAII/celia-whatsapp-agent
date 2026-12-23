/**
 * Analisis nada sosial percakapan:
 * humor, sarkasme, sindiran/teasing, marah, tidak nyaman, serius, sedih,
 * semangat, sapaan, serta dinamika suasana grup.
 *
 * Ini pemahaman berbasis teks (heuristik deterministik) yang dipakai sebagai
 * konteks untuk Cognitive Engine dan penyusunan balasan, bukan klaim bahwa
 * CI dapat membaca pikiran secara pasti.
 */

import { cleanText, matchesBoundarySubject } from './text.js'

export const SOCIAL_TONES = Object.freeze([
  'humor',
  'sarcasm',
  'teasing',
  'serious',
  'angry',
  'uncomfortable',
  'sad',
  'excited',
  'greeting',
  'neutral'
])

const HUMOR_RE =
  /\b(?:wkwk\w*|haha\w*|hehe\w*|lol|lmao|ngakak|awok\w*|kocak|jokes?|becanda|bercanda)\b|[\u{1F602}\u{1F923}\u{1F606}]/iu
const SARCASM_RE =
  /(?:\b(?:wah|wih|waduh)\b.*\b(?:hebat|jenius|pintar|jago|pro)\b.*\b(?:banget|sekali)\b)|(?:\b(?:iya|ya)\s+(?:iya\s+)?hebat\b)|(?:\bsok\s+(?:banget|tahu|pinter)\b)|(?:\bpaling\s+(?:hebat|pintar|jago)\s+(?:ya|nih|banget)\b)|(?:\/s\b)|(?:\bsarkas\w*\b)|(?:\bsindir\w*\b)|(?:\bwah\s+keren\s+amat\b)/i
const TEASING_RE =
  /\b(?:dasar\s+(?:kamu|lu|lo|elu)|gitu\s+aja\s+(?:gak|ga|nggak)\s+bisa|cupu\w*|norak\w*|geger|baper|noob)\b/i
const ANGRY_RE =
  /\b(?:marah|kesel|bete|emosi|jengkel|benci|dasar\s+(?:goblok|tolol|bangsat|anjing)|goblok|tolol|bangsat|kampret)\b|[!]{2,}/i
const UNCOMFORTABLE_RE =
  /\b(?:gak\s+nyaman|nggak\s+nyaman|tidak\s+nyaman|risih|awkward|jangan\s+(?:bahas|tanya|ganggu|godain|lanjut)|stop|berhenti|jangan\s+lanjut|malu|privasi|gangguin?|diam)\b/i
const SERIOUS_RE =
  /\b(?:serius|penting|darurat|butuh\s+bantuan|tolong|konsultasi|sakit|meninggal|kehilangan|bentrok|ribut|masalah|ujian|keuangan)\b/i
const SAD_RE =
  /\b(?:sedih|nangis|menangis|kecewa|patah\s+hati|putus|gagal|hancur|lelah|capek|sendirian|kesepian|khawatir|cemas)\b/i
const EXCITED_RE =
  /\b(?:seru|mantap|gas|wow|keren|amazing|asik|asyik)\b|[!]{1,}|[\u{1F525}\u{1F680}\u{2728}]/iu
const GREETING_RE =
  /^(?:halo|hai|hi|hello|pagi|siang|sore|malam|assalamualaikum|assalamu'alaikum|permisi)\b/i
const QUESTION_RE = /\?|^(?:apa|apakah|kapan|siapa|mana|bagaimana|gimana|kenapa|mengapa|berapa)\b/i
const NO_CONTACT_RE =
  /\b(?:jangan\s+(?:balas|kirim|chat|hubungi|ganggu|pesan)|stop\s+(?:chat|kirim|hubungi|pesan)|jangan\s+diganggu)\b/i

function detectSignals(text) {
  const clean = cleanText(text)
  if (!clean) return {}
  return {
    humor: HUMOR_RE.test(clean),
    sarcasm: SARCASM_RE.test(clean),
    teasing: TEASING_RE.test(clean),
    angry: ANGRY_RE.test(clean),
    uncomfortable: UNCOMFORTABLE_RE.test(clean),
    serious: SERIOUS_RE.test(clean),
    sad: SAD_RE.test(clean),
    excited: EXCITED_RE.test(clean),
    greeting: GREETING_RE.test(clean) && clean.length <= 40,
    noContact: NO_CONTACT_RE.test(clean)
  }
}

function pickPrimary(flags) {
  if (flags.uncomfortable) return 'uncomfortable'
  if (flags.angry) return 'angry'
  if (flags.sad) return 'sad'
  if (flags.sarcasm) return 'sarcasm'
  if (flags.teasing) return 'teasing'
  if (flags.serious) return 'serious'
  if (flags.humor) return 'humor'
  if (flags.excited) return 'excited'
  if (flags.greeting) return 'greeting'
  return 'neutral'
}

function atmosphereFrom(entries = [], currentFlags = {}) {
  const recent = entries.slice(-10).map((entry) => detectSignals(entry?.text))
  const counts = {
    humor: 0,
    angry: 0,
    uncomfortable: 0,
    sad: 0,
    serious: 0
  }
  for (const flags of recent) {
    for (const key of Object.keys(counts)) {
      if (flags[key]) counts[key] += 1
    }
  }
  if (currentFlags.angry || currentFlags.uncomfortable || counts.angry >= 1 || counts.uncomfortable >= 1) {
    return 'tegang'
  }
  if (currentFlags.sad || counts.sad >= 1) return 'sedih'
  if (currentFlags.serious) return 'diskusi serius'
  if (counts.humor >= 2 || (currentFlags.humor && recent.length >= 2)) return 'akrab/bercanda'
  if (counts.serious >= 2) return 'diskusi serius'
  if (!recent.length) return 'sepi'
  return 'tenang'
}

/**
 * @param {object} input
 * @param {string} [input.text] pesan terbaru / fokus
 * @param {object[]} [input.entries] pesan terbaru berurutan kronologis
 * @param {boolean} [input.isGroup]
 * @param {object[]} [input.boundaries] batasan anggota
 */
export function analyzeSocialTone({
  text = '',
  entries = [],
  isGroup = false,
  boundaries = []
} = {}) {
  const clean = cleanText(text)
  const flags = detectSignals(clean)
  const signals = Object.entries(flags)
    .filter(([key, value]) => value && key !== 'noContact')
    .map(([key]) => key)
  const boundaryLimited = (boundaries || []).some(
    (boundary) =>
      boundary &&
      boundary.action !== 'prefer' &&
      ['topic', 'interaction'].includes(boundary.boundary_type) &&
      matchesBoundarySubject(clean, boundary.subject)
  )
  if (boundaryLimited) signals.push('boundary_limited')

  const primary = pickPrimary(flags)
  const atmosphere = atmosphereFrom(entries, flags)
  const isQuestion = QUESTION_RE.test(clean)
  const isJoke = Boolean(flags.humor || flags.teasing || flags.sarcasm)
  const recommendations = []
  if (flags.uncomfortable) {
    recommendations.push('Anggota tampak tidak nyaman: hentikan topik ini, minta maaf singkat jika perlu.')
  }
  if (flags.angry) {
    recommendations.push('Nada marah/tegang: turunkan nada, jawab singkat, jangan membela diri panjang.')
  }
  if (flags.sad) {
    recommendations.push('Anggota sedang sedih/berat: dengarkan dan hargai dulu, jangan langsung memberi solusi.')
  }
  if (flags.sarcasm) {
    recommendations.push('Ada sindiran/sarkasme: tanggapi ringan, jangan agresif dan jangan ceramah.')
  }
  if (flags.teasing) {
    recommendations.push('Ada candaan yang menyindir: jangan tersinggung, balas santai.')
  }
  if (flags.humor) recommendations.push('Ada humor: tanggapi ringan dan natural, jangan terlalu formal.')
  if (flags.serious) {
    recommendations.push('Topik serius: jawab lengkap, kurangi emoji/stiker, jangan mengumbar candaan.')
  }
  if (flags.greeting) recommendations.push('Balas sapaan singkat dan hangat, jangan panjang.')
  if (boundaryLimited) {
    recommendations.push('Pesan menyentuh batasan eksplisit: hindari membahas detail topik yang dilarang.')
  }
  if (!recommendations.length) {
    recommendations.push('Ikuti energi percakapan; jangan memperlakukan semua pesan sebagai pertanyaan serius.')
  }

  const intensity = Math.min(
    1,
    Math.round((0.25 + signals.length * 0.15 + (flags.angry ? 0.15 : 0)) * 100) / 100
  )

  return {
    primary,
    signals,
    flags,
    intensity,
    atmosphere,
    isQuestion,
    isJoke,
    shouldNotOverAnswer: Boolean(isJoke || flags.greeting || flags.uncomfortable),
    wantsNoContact: Boolean(flags.noContact),
    boundaryLimited,
    recommendations: [...new Set(recommendations)].slice(0, 4),
    isGroup: Boolean(isGroup),
    chatType: isGroup ? 'grup' : 'pribadi'
  }
}

/** Format ringkas untuk prompt LLM. */
export function formatTonePrompt(tone, { isGroup = false } = {}) {
  if (!tone) return ''
  const lines = [
    '[Keadaan sosial saat ini]',
    `- Jenis chat: ${isGroup ? 'grup' : 'pribadi'}`,
    `- Nada dominan: ${tone.primary} (intensitas ${tone.intensity})`,
    `- Suasana chat: ${tone.atmosphere}`,
    `- Sinyal: ${tone.signals.length ? tone.signals.join(', ') : 'netral'}`,
    ...tone.recommendations.map((note) => `- ${note}`)
  ]
  if (tone.shouldNotOverAnswer) {
    lines.push('- Jangan berikan jawaban panjang seperti chatbot; tanggapi natural dan singkat.')
  }
  if (tone.wantsNoContact) {
    lines.push('- Anggota meminta tidak dihubungi/dibalas; hormati permintaan itu.')
  }
  return lines.join('\n')
}
