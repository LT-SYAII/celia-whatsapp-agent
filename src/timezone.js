/**
 * Kode negara → timezone default. Indonesia (+62) punya 3 zona:
 * Asia/Jakarta (WIB), Asia/Makassar (WITA), Asia/Jayapura (WIT).
 * +62 dipetakan ke WIB; pengguna bisa override lewat config.timezone.
 */
const COUNTRY_TIMEZONES = {
  1: 'America/New_York',
  7: 'Europe/Moscow',
  20: 'Africa/Cairo',
  27: 'Africa/Johannesburg',
  31: 'Europe/Amsterdam',
  33: 'Europe/Paris',
  34: 'Europe/Madrid',
  39: 'Europe/Rome',
  44: 'Europe/London',
  48: 'Europe/Warsaw',
  49: 'Europe/Berlin',
  52: 'America/Mexico_City',
  54: 'America/Argentina/Buenos_Aires',
  55: 'America/Sao_Paulo',
  56: 'America/Santiago',
  57: 'America/Bogota',
  60: 'Asia/Kuala_Lumpur',
  61: 'Australia/Sydney',
  62: 'Asia/Jakarta',
  63: 'Asia/Manila',
  64: 'Pacific/Auckland',
  65: 'Asia/Singapore',
  66: 'Asia/Bangkok',
  81: 'Asia/Tokyo',
  82: 'Asia/Seoul',
  84: 'Asia/Ho_Chi_Minh',
  86: 'Asia/Shanghai',
  90: 'Europe/Istanbul',
  91: 'Asia/Kolkata',
  92: 'Asia/Karachi',
  95: 'Asia/Yangon',
  98: 'Asia/Tehran',
  212: 'Africa/Casablanca',
  234: 'Africa/Lagos',
  351: 'Europe/Lisbon',
  370: 'Europe/Vilnius',
  380: 'Europe/Kyiv',
  420: 'Europe/Prague',
  880: 'Asia/Dhaka',
  966: 'Asia/Riyadh',
  971: 'Asia/Dubai',
  998: 'Asia/Tashkent'
}

const SORTED_CODES = Object.keys(COUNTRY_TIMEZONES).sort((a, b) => b.length - a.length)

export function isValidTimezone(zone) {
  if (!zone || typeof zone !== 'string') return false
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone })
    return true
  } catch {
    return false
  }
}

/** Kode negara terpanjang yang cocok dengan awal nomor telepon. */
export function countryCodeFromPhone(phone) {
  const digits = String(phone ?? '').replace(/\D/g, '')
  if (!digits) return null
  for (const code of SORTED_CODES) {
    if (digits.startsWith(code)) return code
  }
  return null
}

export function systemTimezone() {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  return isValidTimezone(zone) ? zone : 'UTC'
}

/**
 * Tentukan timezone: explicit (config) > kode negara nomor bot > timezone sistem.
 */
export function resolveTimezone({ explicit = '', phone = '', fallback = null } = {}) {
  if (isValidTimezone(explicit)) return explicit
  const code = countryCodeFromPhone(phone)
  if (code) return COUNTRY_TIMEZONES[code]
  return fallback && isValidTimezone(fallback) ? fallback : systemTimezone()
}

/** Format waktu sekarang dalam bahasa Indonesia untuk prompt LLM. */
export function formatNow(timezone, date = new Date()) {
  const zone = isValidTimezone(timezone) ? timezone : systemTimezone()
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: zone,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'short'
  }).format(date)
}

export { COUNTRY_TIMEZONES }
