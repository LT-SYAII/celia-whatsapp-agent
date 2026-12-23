import { localParts } from './timezone.js'

export function timeOfDayLabel(hour) {
  if (hour >= 4 && hour <= 10) return 'pagi'
  if (hour >= 11 && hour <= 14) return 'siang'
  if (hour >= 15 && hour <= 17) return 'sore'
  if (hour >= 18 && hour <= 23) return 'malam'
  return 'dini hari'
}

/**
 * Ringkasan kondisi percakapan saat ini agar Celia peka situasi.
 * Semua berbasis data yang memang ada (tidak mengarang).
 */
export function analyzeSituation({
  recent = [],
  ambient = '',
  timezone = 'UTC',
  now = new Date(),
  botName = 'Celia',
  hasQuoted = false,
  hasMedia = false,
  isReplyToBot = false
} = {}) {
  const nowMs = now.getTime()
  const parts = localParts(nowMs, timezone)
  const timeLabel = timeOfDayLabel(parts.hour)

  const humanMessages = recent.filter((entry) => entry?.name !== botName)
  const last10 = recent.filter((entry) => nowMs - (entry.at || 0) <= 10 * 60 * 1000)
  const last2 = humanMessages.filter((entry) => nowMs - (entry.at || 0) <= 2 * 60 * 1000)

  const lastEntry = recent.at(-1) || null
  const lastHuman = [...humanMessages].reverse().find((entry) => entry.text)
  const lastText = String(lastHuman?.text || '')
  const isQuestion = lastText.includes('?')

  // Pertanyaan terakhir belum dibalas bot setelah pesan itu
  const indexLastHuman = recent.lastIndexOf(lastHuman)
  const botAnsweredAfter =
    indexLastHuman >= 0 && recent.slice(indexLastHuman + 1).some((entry) => entry.name === botName)
  const unansweredQuestion = isQuestion && !botAnsweredAfter

  const lengths = humanMessages.slice(-10).map((entry) => String(entry.text || '').length)
  const avgLength = lengths.length
    ? Math.round(lengths.reduce((sum, n) => sum + n, 0) / lengths.length)
    : 0
  const exclaimRatio = humanMessages.length
    ? humanMessages.slice(-10).filter((entry) => /[!]/.test(String(entry.text || ''))).length /
      Math.min(10, humanMessages.length)
    : 0
  const emojiCount = humanMessages
    .slice(-10)
    .filter((entry) => /\p{Extended_Pictographic}/u.test(String(entry.text || ''))).length
  const upperRatio = humanMessages.length
    ? humanMessages
        .slice(-10)
        .filter((entry) => {
          const t = String(entry.text || '')
          return t.length >= 4 && t === t.toUpperCase() && /[A-Z]/.test(t)
        }).length / Math.min(10, humanMessages.length)
    : 0

  let mood = 'biasa'
  if (!last10.length) mood = 'sepi'
  else if (exclaimRatio >= 0.3 || upperRatio >= 0.3) mood = 'ramai/bercanda'
  else if (avgLength >= 120) mood = 'diskusi serius'
  else if (emojiCount >= 2) mood = 'akrab'

  const sameSenderBurst = last2.filter((entry) => entry.name === lastHuman?.name).length >= 3

  return {
    timeLabel,
    hour: parts.hour,
    activeLast10Min: last10.length,
    mood,
    avgLength,
    lastSenderName: lastHuman?.name || null,
    lastBot: lastEntry?.name === botName,
    unansweredQuestion,
    sameSenderBurst,
    hasQuoted,
    hasMedia,
    isReplyToBot,
    ambient
  }
}

export function formatSituation(situation) {
  if (!situation) return ''
  const lines = []
  lines.push(
    `- Waktu lokal: ${situation.timeLabel} (sekitar jam ${String(situation.hour).padStart(2, '0')})`
  )
  lines.push(`- Aktivitas 10 menit terakhir: ${situation.activeLast10Min} pesan`)
  lines.push(`- Suasana: ${situation.mood}`)
  if (situation.avgLength) lines.push(`- Panjang pesan khas member terakhir: ~${situation.avgLength} karakter`)
  if (situation.sameSenderBurst) lines.push('- Pengirim yang sama mengirim beberapa pesan beruntun')
  if (situation.unansweredQuestion) lines.push('- Ada pertanyaan terakhir yang belum dijawab')
  if (situation.hasQuoted) lines.push('- Pesan ini membalas/mengutip pesan lain')
  if (situation.hasMedia) lines.push('- Pesan ini berisi media')
  if (situation.isReplyToBot) lines.push('- Pesan ini membalas pesan Celia')
  if (situation.ambient) lines.push(situation.ambient)
  return lines.join('\n')
}
