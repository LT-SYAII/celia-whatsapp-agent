/**
 * Singkatan chat Indonesia (slang) yang natural untuk gaya menulis Celia.
 *
 * Aturan:
 * - Hanya mengganti kata utuh (tidak menyentuh sebagian kata).
 * - Frasa multi-kata diproses lebih dulu (mis. "ga apa apa" -> "gpp").
 * - Teks yang dilindungi (URL, email, mention @, kode, kutipan) tidak diubah.
 * - Huruf kapital awal dipertahankan bila aslinya kapital.
 */

const RULES = [
  { pattern: '(?:ga|gak|nggak|gk|enggak|tidak)\\s+apa[\\s-]?apa', short: 'gpp' },
  { pattern: 'kenapa', short: 'knp' },
  { pattern: 'aku', short: 'ak' },
  { pattern: 'kamu', short: 'km' },
  { pattern: 'banget', short: 'bgt' },
  { pattern: 'bagaimana', short: 'gmn' },
  { pattern: 'gimana', short: 'gmn' },
  { pattern: 'sudah|udah', short: 'udh' },
  { pattern: 'belum|belom', short: 'blm' },
  { pattern: 'dengan', short: 'dgn' },
  { pattern: 'karena|karna', short: 'krn' },
  { pattern: 'memang|emang', short: 'emg' },
  { pattern: 'nggak|enggak|gk', short: 'gak' },
  { pattern: 'sekarang', short: 'skrg' },
  { pattern: 'dulu', short: 'dlu' },
  { pattern: 'tapi', short: 'tp' },
  { pattern: 'saja', short: 'aja' },
  { pattern: 'yang', short: 'yg' },
  { pattern: 'lagi', short: 'lg' }
]

const COMPILED_RULES = RULES.map(({ pattern, short }) => ({
  regex: new RegExp(`(?<![\\p{L}\\p{N}_])(?:${pattern})(?![\\p{L}\\p{N}_])`, 'giu'),
  short
}))

const PROTECTED =
  /(https?:\/\/[^\s]+|www\.[^\s]+|[\w.+-]+@[\w-]+\.[\w.]+|@[^\s]+|`[^`]*`|"[^"]*")/giu

function matchCase(source, target) {
  if (!source) return target
  const first = source[0]
  if (first === first.toUpperCase() && first !== first.toLowerCase()) {
    if (source === source.toUpperCase()) return target.toUpperCase()
    return target.charAt(0).toUpperCase() + target.slice(1)
  }
  return target
}

function shortenSegment(segment) {
  let output = segment
  for (const { regex, short } of COMPILED_RULES) {
    output = output.replace(regex, (match) => matchCase(match, short))
  }
  return output
}

/**
 * Ganti kosakata panjang menjadi singkatan chat Indonesia.
 * Bila `enabled` false, teks dikembalikan apa adanya.
 */
export function shortenIndonesianSlang(text, { enabled = true } = {}) {
  if (text == null) return ''
  if (!enabled) return String(text)
  const value = String(text)
  let output = ''
  let lastIndex = 0
  for (const match of value.matchAll(PROTECTED)) {
    output += shortenSegment(value.slice(lastIndex, match.index))
    output += match[0]
    lastIndex = match.index + match[0].length
  }
  output += shortenSegment(value.slice(lastIndex))
  return output
}
