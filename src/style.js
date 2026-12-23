const SLANG_LEXICON = [
  'wkwk',
  'wkwkwk',
  'haha',
  'jir',
  'njir',
  'anjir',
  'asw',
  'bgt',
  'banget',
  'gue',
  'gw',
  'gua',
  'lo',
  'lu',
  'elu',
  'sih',
  'dong',
  'deh',
  'nih',
  'tuh',
  'gak',
  'ga',
  'nggak',
  'udah',
  'belom',
  'bener',
  'gini',
  'gitu',
  'mantap',
  'gas',
  'otw',
  'santuy',
  'yagesya',
  'cuy',
  'bro',
  'kak',
  'bang',
  'dengerin',
  'parah'
]

const FORMAL_MARKERS = ['anda', 'terima kasih', 'mohon', 'dengan hormat', 'selamat pagi', 'apakah', 'demikian']
const CASUAL_MARKERS = ['wkwk', 'jir', 'anjir', 'bgt', 'gue', 'gw', 'lo', 'lu', 'sih', 'dong', 'deh', 'nih', 'tuh', 'gak', 'nggak']

const EMOJI_RE = /\p{Extended_Pictographic}/gu

function median(values) {
  if (!values.length) return 0
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]
}

/** Fitur satu pesan untuk pembelajaran gaya inkremental. */
export function sampleFeatures(text = '') {
  const clean = String(text ?? '').trim()
  const lower = clean.toLowerCase()
  const slang = SLANG_LEXICON.filter((word) =>
    new RegExp(`(?<![a-z])${word}(?![a-z])`).test(lower)
  )
  return {
    length: clean.length,
    lowercase: Boolean(clean) && !/^[A-Z]/.test(clean),
    emoji: /\p{Extended_Pictographic}/u.test(clean),
    question: clean.includes('?'),
    slang
  }
}

/** Bangun profil gaya dari baris agregat `chat_style` di database. */
export function profileFromRow(row) {
  if (!row || !row.samples) return null
  let lengths = []
  let slangMap = {}
  try {
    lengths = JSON.parse(row.lengths_json || '[]')
  } catch {
    lengths = []
  }
  try {
    slangMap = JSON.parse(row.slang_json || '{}')
  } catch {
    slangMap = {}
  }
  const slang = Object.entries(slangMap)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([word]) => word)
  const lowercaseRatio = row.lowercase_samples / row.samples
  const tone = slang.length >= 2 ? 'santai' : lowercaseRatio < 0.3 && slang.length === 0 ? 'formal' : 'netral'

  return {
    sampleSize: row.samples,
    avgLength: Math.round(row.total_chars / row.samples),
    medianLength: median(lengths),
    lowercaseRatio,
    emojiRate: row.emoji_samples / row.samples,
    questionRate: row.question_samples / row.samples,
    slang,
    tone
  }
}

function countMatches(text, markers) {
  const lower = text.toLowerCase()
  let hits = 0
  for (const marker of markers) {
    if (lower.includes(marker)) hits += 1
  }
  return hits
}

/**
 * Analisis gaya menulis sebuah percakapan agar Celia bisa beradaptasi
 * dengan register chat tersebut (santai, formal, penuh slang, dsb).
 */
export function analyzeStyle(entries = []) {
  const texts = entries
    .map((entry) => String(entry?.text ?? '').trim())
    .filter((text) => text && !/^\[[a-z ]+\]$/i.test(text))

  if (!texts.length) {
    return {
      sampleSize: 0,
      avgLength: 0,
      medianLength: 0,
      lowercaseRatio: 0,
      emojiRate: 0,
      questionRate: 0,
      slang: [],
      tone: 'netral'
    }
  }

  const lengths = texts.map((t) => t.length).sort((a, b) => a - b)
  const avgLength = Math.round(texts.reduce((sum, t) => sum + t.length, 0) / texts.length)
  const medianLength = lengths[Math.floor(lengths.length / 2)]

  const lowercaseRatio =
    texts.filter((t) => !/^[A-Z]/.test(t)).length / texts.length
  const emojiRate = texts.filter((t) => EMOJI_RE.test(t)).length / texts.length
  const questionRate = texts.filter((t) => t.includes('?')).length / texts.length

  const slangCounts = new Map()
  for (const text of texts) {
    const lower = text.toLowerCase()
    for (const word of SLANG_LEXICON) {
      if (new RegExp(`(?<![a-z])${word}(?![a-z])`).test(lower)) {
        slangCounts.set(word, (slangCounts.get(word) || 0) + 1)
      }
    }
  }
  const slang = [...slangCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([word]) => word)

  let formal = 0
  let casual = 0
  for (const text of texts) {
    formal += countMatches(text, FORMAL_MARKERS)
    casual += countMatches(text, CASUAL_MARKERS)
  }
  const tone = formal > casual ? 'formal' : casual > formal ? 'santai' : 'netral'

  return {
    sampleSize: texts.length,
    avgLength,
    medianLength,
    lowercaseRatio,
    emojiRate,
    questionRate,
    slang,
    tone
  }
}

/** Ambil beberapa contoh pesan pendek member untuk ditiru panjang & nadanya. */
export function pickStyleExamples(entries = [], limit = 5) {
  const seen = new Set()
  const out = []
  for (const entry of entries) {
    const text = String(entry?.text ?? '').trim()
    if (!text || text.startsWith('[')) continue
    if (text.length > 120) continue
    const key = text.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(text)
    if (out.length >= limit) break
  }
  return out
}

/** Ubah hasil analisis menjadi instruksi singkat untuk prompt LLM. */
export function formatStyleHint(profile, examples = [], notes = '') {
  if (!profile || profile.sampleSize < 2) {
    return '[Gaya chat] Belum banyak sampel. Ikuti nada lawan bicara, tetap santai dan singkat.'
  }

  const lengthHint =
    profile.medianLength <= 20
      ? 'sangat pendek, kayak chat buru-buru'
      : profile.medianLength <= 60
        ? 'pendek-sedang'
        : 'cukup panjang, kadang menjelaskan'

  const lines = [
    '[Gaya chat di percakapan ini - tiru register-nya, bukan isinya]',
    `- Panjang pesan khas: ~${profile.medianLength} karakter (${lengthHint})`,
    `- Huruf: ${profile.lowercaseRatio > 0.6 ? 'banyak huruf kecil, jarang kapital formal' : 'kapital dan tanda baca normal'}`,
    `- Slang yang dipakai: ${profile.slang.length ? profile.slang.join(', ') : 'tidak ada'}`,
    `- Emoji: ${profile.emojiRate > 0.4 ? 'sering' : profile.emojiRate > 0.15 ? 'sesekali' : 'jarang'}`,
    `- Nada: ${profile.tone}`,
    `- ${Math.round(profile.questionRate * 100)}% pesan berupa pertanyaan`,
    `- Panjang balasanmu: ${
      profile.medianLength <= 25
        ? 'maksimal satu kalimat pendek'
        : profile.medianLength <= 60
          ? 'maksimal dua kalimat pendek'
          : 'boleh dua-tiga kalimat'
    }`
  ]

  if (examples.length) {
    lines.push(
      `- Contoh pesan member (tiru panjang & nadanya, jangan salin isinya): ${examples
        .map((example) => `"${example}"`)
        .join('  ')}`
    )
  }

  if (notes) {
    lines.push(`- Catatan yang sudah kamu pelajari tentang grup ini: ${String(notes).replace(/\s+/g, ' ').slice(0, 400)}`)
  }

  if (profile.emojiRate < 0.15) {
    lines.push('- Chat ini jarang memakai emoji: hindari emoji dan kaomoji.')
  }
  if (profile.tone === 'formal') {
    lines.push('- Chat ini formal: kurangi slang, emoji, kaomoji, dan stiker.')
  } else if (profile.tone === 'santai') {
    lines.push('- Chat ini santai: boleh slang ringan, jangan kaku.')
  }

  return lines.join('\n')
}
