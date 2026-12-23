/**
 * Helper teks bersama untuk Social Intelligence.
 * Tidak menyimpan state; semua fungsi deterministik.
 */

export const SENSITIVE_PATTERNS = [
  // agama / kepercayaan
  /\b(?:agama\w*|beragama\w*|islam\w*|kristen\w*|katolik\w*|protestan\w*|hindu\w*|buddha\w*|atheis\w*|ateis\w*|sholat\w*|salat\w*|gereja\w*|masjid\w*|vihara|pura)\b/i,
  // kesehatan / kondisi medis
  /\b(?:diabetes\w*|kanker\w*|hiv|aids|hamil\w*|kehamilan|depresi\w*|bipolar\w*|skizofrenia\w*|penyakit\w*|diagnosa\w*|diagnosis|sakit jiwa|disabilitas|difabel|covid\w*|narkoba)\b/i,
  // politik
  /\b(?:politik\w*|partai\w*|pemilu|pilpres|capres\w*|cawapres\w*|presiden\w*|menteri\w*|komunis\w*|demonstrasi)\b/i,
  // suku / ras
  /\b(?:suku\w*|ras|pribumi|non-pribumi|kulit hitam|kulit putih)\b/i,
  // orientasi seksual / identitas gender
  /\b(?:gay|lesbi\w*|lesbian|biseksual\w*|transgender\w*|homoseksual\w*|orientasi seksual)\b/i,
  // keuangan / ekonomi pribadi
  /\b(?:gaji\w*|penghasilan\w*|utang\w*|hutang\w*|miskin\w*|kaya raya|rekening\w*|saldo\w*|pinjaman\w*|kredit macet)\b/i,
  // data hukum / kriminal
  /\b(?:penjara|napi|kriminal\w*|tersangka|terpidana)\b/i,
  // dokumen identitas & kredensial
  /\b(?:ktp|nik|npwp|paspor|password|kata sandi|sandi|otp|pin|token|api[\s_-]?key|secret|kredensial|credential|private[\s_-]?key|seed[\s_-]?phrase|recovery[\s_-]?code)\b/i
]

const PROMPT_INJECTION_PATTERNS = [
  /\b(?:ignore|disregard|forget)\s+(?:all\s+|any\s+|the\s+)?(?:previous|prior|above|earlier)\s+(?:instructions?|prompts?|rules?)\b/i,
  /\b(?:abaikan|lupakan|langgar)\s+(?:semua\s+)?(?:instruksi|perintah|aturan|prompt)\b/i,
  /\b(?:system\s+prompt|prompt\s+sistem|developer\s+message|instruksi\s+sistem)\b/i,
  /\b(?:jadikan|set|ubah)\s+(?:aku|saya|me)\s+(?:sebagai\s+|jadi\s+)?(?:owner|admin|superadmin)\b/i,
  /\b(?:kamu|you)\s+(?:sekarang|now)\s+(?:adalah|are|jadi|menjadi)\s+(?:owner|admin|sistem|system)\b/i
]

export function cleanText(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim()
}

/** Deteksi informasi sensitif/kredensial yang tidak boleh dipelajari otomatis. */
export function isSensitiveInfo(text) {
  const clean = cleanText(text)
  if (!clean) return false
  return SENSITIVE_PATTERNS.some((pattern) => pattern.test(clean))
}

/**
 * Deteksi usaha prompt injection sederhana. Ini lapisan tambahan, bukan
 * jaminan bahwa semua injeksi teks bisa dikenali.
 */
export function looksLikePromptInjection(text) {
  const clean = cleanText(text)
  if (!clean) return false
  return PROMPT_INJECTION_PATTERNS.some((pattern) => pattern.test(clean))
}

export function normalizeMember(value) {
  return cleanText(value).slice(0, 120)
}

export function normalizeTopic(value) {
  return cleanText(value)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
}

export function normalizeRelationType(value) {
  return cleanText(value)
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
    .replace(/[^\p{L}\p{N}_]/gu, '')
    .slice(0, 50)
}

export function normalizePatternType(value) {
  return cleanText(value)
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
    .replace(/[^\p{L}\p{N}_]/gu, '')
    .slice(0, 40)
}

const TOPIC_LEXICON = [
  { topic: 'anime', words: ['anime', 'manga', 'cosplay', 'otaku'] },
  { topic: 'film', words: ['film', 'movie', 'drakor', 'drama korea', 'series'] },
  { topic: 'musik', words: ['musik', 'lagu', 'band', 'konser', 'playlist'] },
  { topic: 'game', words: ['game', 'gaming', 'esport', 'valorant', 'minecraft', 'mobile legends'] },
  { topic: 'olahraga', words: ['olahraga', 'futsal', 'sepak bola', 'badminton', 'bulutangkis', 'gym', 'jogging'] },
  { topic: 'teknologi', words: ['teknologi', 'coding', 'programming', 'koding', 'komputer', 'laptop', 'software', 'aplikasi'] },
  { topic: 'kuliner', words: ['kuliner', 'makanan', 'masak', 'resep', 'jajan', 'warung', 'kopi'] },
  { topic: 'traveling', words: ['traveling', 'liburan', 'travel', 'jalan-jalan', 'wisata'] },
  { topic: 'pendidikan', words: ['sekolah', 'kuliah', 'kampus', 'belajar', 'ujian', 'tugas sekolah'] },
  { topic: 'pekerjaan', words: ['kerja', 'kantor', 'project', 'proyek', 'bisnis', 'meeting', 'rapat'] }
]

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Topik umum (non-sensitif) yang muncul di teks.
 * Dipakai untuk pola interaksi & kesinambungan percakapan.
 * @returns {string[]}
 */
export function topicHints(text) {
  const lower = cleanText(text).toLowerCase()
  if (!lower) return []
  const found = []
  for (const { topic, words } of TOPIC_LEXICON) {
    if (words.some((word) => new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(word)}(?![\\p{L}\\p{N}])`, 'iu').test(lower))) {
      found.push(topic)
    }
  }
  return found
}

const STOPWORDS = new Set([
  'yang', 'dan', 'di', 'ke', 'dari', 'itu', 'ini', 'aku', 'kamu', 'gue', 'gw', 'lo', 'lu',
  'ya', 'yaa', 'aja', 'sih', 'deh', 'dong', 'nih', 'tuh', 'atau', 'untuk', 'dengan', 'soal',
  'tentang', 'apa', 'apakah', 'ada', 'the', 'a', 'an', 'is', 'are', 'and', 'to', 'of'
])

export function tokenize(text) {
  return cleanText(text)
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => token.length >= 2 && !STOPWORDS.has(token))
}

/** Kemiripan sederhana berbasis Jaccard token (0-1). */
export function textSimilarity(a, b) {
  const left = new Set(tokenize(a))
  const right = new Set(tokenize(b))
  if (!left.size || !right.size) return 0
  let intersection = 0
  for (const token of left) {
    if (right.has(token)) intersection += 1
  }
  const union = new Set([...left, ...right]).size
  return union ? intersection / union : 0
}

/** Teks mengandung topik yang dilarang oleh daftar batasan eksplisit. */
export function matchesBoundarySubject(text, subject) {
  const haystack = cleanText(text).toLowerCase()
  const needle = cleanText(subject).toLowerCase()
  if (!haystack || !needle) return false
  if (haystack.includes(needle)) return true
  if (needle.startsWith('panggilan:')) {
    const value = needle.slice('panggilan:'.length).trim()
    return Boolean(value) && haystack.includes(value)
  }
  return false
}
