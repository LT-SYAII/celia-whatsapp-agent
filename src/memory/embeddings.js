/**
 * Embedding lokal deterministik untuk pencarian hibrida.
 *
 * Bukan model bahasa besar: setiap teks diubah menjadi vektor hashed dari
 * kata + bigram kata + trigram karakter, lalu dinormalisasi L2.
 * Tujuannya menangkap kemiripan bentuk kata/parafrase ringan (mis.
 * "kucing" ↔ "kucingnya", "anime" ↔ "animenya") tanpa dependensi eksternal.
 * Bila embedding tidak tersedia, retrieval tetap memakai kemiripan kata exact.
 */

export const EMBEDDING_DIMENSIONS = 256

const STOPWORDS = new Set([
  'yang',
  'dan',
  'di',
  'ke',
  'dari',
  'itu',
  'ini',
  'aku',
  'kamu',
  'gue',
  'gw',
  'lo',
  'lu',
  'ya',
  'aja',
  'sih',
  'deh',
  'atau',
  'untuk',
  'dengan',
  'soal',
  'tentang',
  'apa',
  'apakah',
  'ada',
  'the',
  'a',
  'an',
  'is',
  'are'
])

function hashFeature(feature) {
  // FNV-1a 32-bit deterministik.
  let hash = 0x811c9dc5
  for (let i = 0; i < feature.length; i += 1) {
    hash ^= feature.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}

function normalizeText(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

/** Token kata bermakna dari teks. */
export function embeddingTokens(text = '') {
  return normalizeText(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => token.length >= 2 && !STOPWORDS.has(token))
}

/**
 * Vektor embedding lokal ternormalisasi untuk teks.
 * @returns {number[]} panjanginga `dimensions`
 */
export function embedText(text, { dimensions = EMBEDDING_DIMENSIONS } = {}) {
  const size = Math.max(16, Math.min(2048, Math.floor(Number(dimensions) || EMBEDDING_DIMENSIONS)))
  const vector = new Array(size).fill(0)
  const tokens = embeddingTokens(text)
  const features = []
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]
    features.push({ feature: `w:${token}`, weight: 1 })
    if (token.length >= 4) {
      for (let start = 0; start <= token.length - 3; start += 1) {
        features.push({ feature: `c:${token.slice(start, start + 3)}`, weight: 0.35 })
      }
    }
    if (index + 1 < tokens.length) {
      features.push({ feature: `b:${token}_${tokens[index + 1]}`, weight: 0.5 })
    }
  }
  if (!features.length) {
    // Teks pendek/tanpa token: pakai karakter sebagai fallback.
    const compact = normalizeText(text).replace(/\s+/g, '')
    for (let start = 0; start < compact.length; start += 1) {
      features.push({ feature: `s:${compact[start]}`, weight: 1 })
    }
  }
  for (const { feature, weight } of features) {
    const hash = hashFeature(feature)
    const index = hash % size
    const sign = hash & 0x80000000 ? -1 : 1
    vector[index] += sign * weight
  }
  let norm = 0
  for (const value of vector) norm += value * value
  norm = Math.sqrt(norm)
  if (norm > 0) {
    for (let index = 0; index < size; index += 1) vector[index] /= norm
  }
  return vector
}

/** Cosine similarity dua vektor; 0 bila salah satu kosong/tidak valid. */
export function cosineSimilarity(left, right) {
  if (!Array.isArray(left) || !Array.isArray(right) || !left.length || left.length !== right.length) {
    return 0
  }
  let dot = 0
  for (let index = 0; index < left.length; index += 1) {
    dot += Number(left[index] || 0) * Number(right[index] || 0)
  }
  if (!Number.isFinite(dot)) return 0
  return Math.max(0, Math.min(1, dot))
}

/** Kemiripan semantik lokal antara dua teks (0..1). */
export function semanticSimilarity(leftText, rightText) {
  if (!normalizeText(leftText) || !normalizeText(rightText)) return 0
  return cosineSimilarity(embedText(leftText), embedText(rightText))
}

/**
 * Gabungkan relevansi leksikal exact dengan kemiripan semantik lokal.
 * Relevansi leksikal tidak pernah diturunkan agar ranking lama stabil.
 */
export function hybridRelevance(lexical = 0, semantic = 0) {
  const lex = Math.max(0, Math.min(1, Number(lexical) || 0))
  const sem = Math.max(0, Math.min(1, Number(semantic) || 0))
  if (lex <= 0 && sem <= 0) return 0
  return Math.max(lex, lex * 0.6 + sem * 0.4)
}
