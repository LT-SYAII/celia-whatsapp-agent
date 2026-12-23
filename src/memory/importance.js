/**
 * Penilaian kepentingan informasi sebelum disimpan.
 *
 * Skor 0-1 dari beberapa faktor, bukan hanya frekuensi:
 * - pernyataan eksplisit
 * - relevansi untuk percakapan berikutnya
 * - frekuensi kemunculan (bobot kecil dan dibatasi)
 * - konsistensi informasi
 * - keterkaitan dengan anggota tertentu
 * - batas waktu / kesegaran informasi
 *
 * Informasi sensitif tidak pernah dianggap layak disimpan otomatis.
 */

import { isSensitiveInfo } from '../social/text.js'

export const DEFAULT_IMPORTANCE_THRESHOLD = 0.35

export const IMPORTANCE_WEIGHTS = Object.freeze({
  explicit: 0.3,
  relevance: 0.3,
  frequency: 0.15,
  consistency: 0.15,
  member: 0.05
})

function clamp01(value) {
  const num = Number(value)
  if (!Number.isFinite(num)) return 0
  return Math.max(0, Math.min(1, num))
}

/**
 * @param {object} input
 * @param {string} [input.text] teks informasi (dicek sensitivitasnya)
 * @param {boolean} [input.explicit] dinyatakan langsung oleh anggota
 * @param {number} [input.relevance] 0-1 relevansi untuk percakapan berikutnya
 * @param {number} [input.frequency] berapa kali muncul (>=1)
 * @param {number} [input.consistency] 0-1 konsistensi dengan bukti lain
 * @param {boolean} [input.memberRelated] terhubung ke anggota tertentu
 * @param {boolean} [input.timeBound] info punya batas waktu
 * @param {number} [input.occurredAt] unix detik kapan info terjadi
 * @param {number} [input.ttlSec] umur relevansi (detik) untuk info time-bound
 * @param {number} [input.now] unix detik sekarang
 * @param {number} [input.threshold] ambang batas allowed
 */
export function scoreImportance({
  text = '',
  explicit = false,
  relevance = 0.5,
  frequency = 1,
  consistency = 1,
  memberRelated = false,
  timeBound = false,
  occurredAt = null,
  ttlSec = null,
  now = Math.floor(Date.now() / 1000),
  threshold = DEFAULT_IMPORTANCE_THRESHOLD
} = {}) {
  const sensitive = isSensitiveInfo(text)
  const cleanup = Math.max(1, Number(frequency) || 1)
  // Frekuensi jenuh cepat dan kontribusinya paling kecil (maks 0.15).
  const frequencyFactor = Math.min(1, Math.log2(cleanup) / 4)
  const relevanceFactor = clamp01(relevance)
  const consistencyFactor = clamp01(consistency)
  const explicitFactor = explicit ? 1 : 0
  const memberFactor = memberRelated ? 1 : 0

  let staleness = 1
  if (timeBound) {
    if (ttlSec != null && occurredAt != null) {
      const age = Math.max(0, Number(now) - Number(occurredAt))
      const ttl = Number(ttlSec)
      staleness = ttl > 0 ? clamp01(1 - age / ttl) : 0
    } else {
      staleness = 0.5
    }
  }

  const raw =
    IMPORTANCE_WEIGHTS.explicit * explicitFactor +
    IMPORTANCE_WEIGHTS.relevance * relevanceFactor +
    IMPORTANCE_WEIGHTS.frequency * frequencyFactor +
    IMPORTANCE_WEIGHTS.consistency * consistencyFactor +
    IMPORTANCE_WEIGHTS.member * memberFactor
  const score = Math.round(clamp01(raw * staleness) * 10000) / 10000
  const allowed = !sensitive && score >= Number(threshold)

  return {
    score,
    allowed,
    sensitive,
    factors: {
      explicit: explicitFactor,
      relevance: relevanceFactor,
      frequency: frequencyFactor,
      consistency: consistencyFactor,
      member: memberFactor,
      staleness
    },
    reason: sensitive
      ? 'informasi sensitif tidak disimpan otomatis'
      : allowed
        ? 'ok'
        : 'kepentingan di bawah ambang'
  }
}

export function shouldStoreInfo(input = {}, options = {}) {
  return scoreImportance({ ...input, ...options }).allowed
}
