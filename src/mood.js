/**
 * Mood Celia: skor 0-100 yang naik/turun sesuai cara lawan bicara
 * memperlakukannya, meluncur kembali ke titik netral seiring waktu.
 */

export const MOOD_BASELINE = 55
export const MOOD_MIN = 0
export const MOOD_MAX = 100
export const DRIFT_INTERVAL_MS = 20 * 60 * 1000

const PRAISE_RE =
  /\b(?:cantik\w*|manis\w*|gemes\w*|gemoy\w*|imut\w*|pinter\w*|pintar\w*|cerdas\w*|bijak\w*|keren\w*|hebat\w*|jago\w*|mantul\w*|lucu\w*|asik\w*|asyik\w*|sayang(?:ku|kamu|sama\s+kamu)?\b|kangen\w*|rindu\w*|syg|best\w*|top\s+banget|perhatian\w*|sabar\w*|pengertian\w*|nyambung\w*|ceria\w*|suportif\w*|supportif\w*)\b/
const THANKS_RE =
  /\b(?:makasih\w*|makasi\w*|mksh|terima\s*kasih|trims|trimakasih|thanks?(?:\s+you)?|thx|tq|tengkyu)\b/
const APOLOGY_RE = /\b(?:maaf\w*|maap\w*|sorry|sori|sory|minta\s+maaf)\b/
const CARE_RE =
  /\b(?:kamu\s+(?:sehat|baik|gimana|gmn|udah\s+makan|udah\s+mandi|udah\s+tidur|lagi\s+apa)|lu\s+(?:sehat|baik|gimana|gmn|udah\s+makan|lagi\s+apa)|jangan\s+lupa\s+(?:makan|istirahat|tidur|minum)|istirahat\s+(?:ya|dulu)|semangat\s+(?:ya|terus)|hati-hati\s+(?:ya|di\s+jalan)|sehat-sehat\s+(?:ya|selalu))\b/

const ABUSE_RE =
  /\b(?:goblok\w*|goblog\w*|tolol\w*|bodoh\w*|bego\b|bangsat\w*|bajingan\w*|kampret\w*|keparat\w*|babi(?:nya)?\b|memek\b|kontol\w*|ngentot\w*|jancok\w*|jancuk\w*|bacot\w*|sampah\w*|tai\b|tahi\b)\b/
const ANJING_RE = /\b(?:dasar\s+anjing|anjing\s+(?:lu|lo|kamu|kau|bot|celia)|bangsat\s+anjing)\b/
const INSULT_RE =
  /\b(?:(?:kamu|lu|lo|elo|elu|kau)\s+(?:ini\s+)?(?:bot|robot|ai)\b|bot\s+(?:ya|yaa|kah|kan|doang|banget|bang|sampah|goblok|tolol|ga\s+guna)|chatbot\w*|kayak\s+bot|kaya\s+bot|pake\s+bot|pakai\s+bot|ai\s+doang|gak\s+guna|ga\s+guna|nggak\s+guna|gak\s+jelas|ga\s+jelas|nggak\s+jelas|gajelas|nyebelin\w*|jelek\w*|burik\w*|norak\w*|alay\w*|sok\s+(?:tahu|tau|asik|asyik|pintar|bijak|keren)|bukan\s+manusia|program\s+(?:jelek|murahan)|dasar\s+(?:bot|ai|program|chatbot))\b/
const DISMISSIVE_RE =
  /\b(?:skip(?:\s+(?:aja|aj|deh))?|(?:kamu|lu|lo|elu|kau)\s+(?:diem|diam)\b|(?:diem|diam)\s+(?:aja|aj|deh|lu|lo|kamu|sana|situ)\b|^(?:diem|diam)\b|jangan\s+(?:ikut|nimbrung|nyampah|jawab)\b|ngapain\s+(?:ikut|nimbrung)\b|(?:ga|nggak|gak)\s+usah\s+jawab\b|mending\s+(?:diem|diam|pergi)\b|pergi\s+(?:deh|sana)\b|sana\s+(?:pergi|deh)\b|ngeselin\w*|nyampah\w*)\b/

const LEVELS = [
  { min: 80, level: 'ceria', label: 'ceria banget' },
  { min: 66, level: 'senang', label: 'senang' },
  { min: 45, level: 'netral', label: 'biasa aja' },
  { min: 26, level: 'jengkel', label: 'jengkel' },
  { min: 0, level: 'kesal', label: 'kesal' }
]

export function moodLevelFor(score) {
  const value = Number(score)
  const found = LEVELS.find((entry) => value >= entry.min) || LEVELS.at(-1)
  return { level: found.level, label: found.label }
}

/**
 * Nilai perlakuan lawan bicara dari teksnya.
 * deteksi sengaja konservatif: hanya kata yang jelas memuji/berterima kasih
 * atau jelas menghina/meremehkan.
 * @returns {{ delta: number, reason: string } | null}
 */
export function assessTreatment(text, { directedAtBot = true } = {}) {
  if (!directedAtBot) return null
  const clean = String(text ?? '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
  if (!clean) return null

  const positives = []
  const negatives = []

  if (PRAISE_RE.test(clean)) positives.push({ delta: 11, reason: 'dipuji' })
  if (THANKS_RE.test(clean)) positives.push({ delta: 6, reason: 'berterima kasih' })
  if (APOLOGY_RE.test(clean)) positives.push({ delta: 7, reason: 'minta maaf' })
  if (CARE_RE.test(clean)) positives.push({ delta: 4, reason: 'diperhatikan' })

  if (ABUSE_RE.test(clean) || ANJING_RE.test(clean)) {
    negatives.push({ delta: -14, reason: 'dihina' })
  }
  if (INSULT_RE.test(clean)) negatives.push({ delta: -10, reason: 'diremehkan' })
  if (DISMISSIVE_RE.test(clean)) {
    negatives.push({ delta: -7, reason: 'disuruh diam/diabaikan' })
  }

  if (!positives.length && !negatives.length) return null

  const raw =
    positives.reduce((sum, item) => sum + item.delta, 0) +
    negatives.reduce((sum, item) => sum + item.delta, 0)
  if (raw === 0) return null

  if (raw > 0) {
    const top = [...positives].sort((a, b) => b.delta - a.delta)[0]
    return { delta: Math.min(raw, 12), reason: top.reason }
  }
  const worst = [...negatives].sort((a, b) => a.delta - b.delta)[0]
  return { delta: Math.max(raw, -20), reason: worst.reason }
}

export function moodToneGuide(level) {
  switch (level) {
    case 'ceria':
      return 'Kamu sedang ceria banget. Bicaralah hangat, antusias, dan ekspresif; boleh pakai satu emoji atau kaomoji, lebih banyak inisiatif bercanda atau menggali cerita. Tetap natural, jangan berlebihan seperti customer service.'
    case 'senang':
      return 'Kamu sedang senang. Nada ramah, hangat, dan santai; lebih terbuka untuk bercanda. Emoji/kaomoji sesekali boleh, stiker boleh kalau pas.'
    case 'netral':
      return 'Kamu sedang biasa aja. Nada santai dan natural, tidak terlalu manis dan tidak jutek. Ikuti energi lawan bicara.'
    case 'jengkel':
      return 'Kamu sedang jengkel karena diperlakukan kurang menyenangkan. Jawab lebih pendek, nada agak datar atau jutek, jangan pakai kaomoji/emoji/stiker, dan jangan terlalu ramah atau sok perhatian. Sindiran halus boleh, tapi jangan kasar atau menghina.'
    default:
      return 'Kamu sedang kesal. Balas seperlunya dengan nada dingin dan singkat, jangan pakai emoji/kaomoji/stiker, jangan mengajak bercanda atau menggali cerita. Tunjukkan sikap tidak senang secara wajar, bukan balas menghina atau kotor. Kalau lawan bicara minta maaf atau bersikap baik, kamu boleh melunak pelan-pelan.'
  }
}

export function formatMoodPrompt(state) {
  if (!state) return ''
  const reason = state.reason ? ` Alasan terakhir: ${state.reason}.` : ''
  return [
    `Skor mood: ${state.score}/100 (${state.label}).${reason}`,
    moodToneGuide(state.level),
    'Mood memengaruhi nada, panjang balasan, dan pemakaian emoji/kaomoji/stiker. Jangan menyebut skor mood atau kata "mood" secara meta; tunjukkan lewat cara bicara.',
    'Mood tidak membatalkan aturan keamanan atau fakta. Tetap sopan, jangan balas menghina atau kotor.'
  ].join('\n')
}

export class MoodEngine {
  constructor({ store = null, now = () => Date.now() } = {}) {
    this.store = store
    this.now = now
    this.memory = new Map()
  }

  #read(chatJid) {
    if (this.store?.getMood) {
      const row = this.store.getMood(chatJid)
      if (!row) return null
      return {
        score: Number(row.score),
        reason: row.last_reason || null,
        updatedAt: Number(row.updated_at || 0) * 1000
      }
    }
    const row = this.memory.get(chatJid)
    return row ? { ...row } : null
  }

  #write(chatJid, state) {
    if (this.store?.setMood) {
      this.store.setMood({
        chatJid,
        score: Math.round(state.score),
        reason: state.reason || null,
        at: Math.floor(state.updatedAt / 1000)
      })
      return
    }
    this.memory.set(chatJid, { ...state })
  }

  #drift(score, updatedAt, at) {
    if (!updatedAt) return score
    const steps = Math.floor(Math.max(0, at - updatedAt) / DRIFT_INTERVAL_MS)
    if (steps <= 0) return score
    if (score > MOOD_BASELINE) return Math.max(MOOD_BASELINE, score - steps)
    if (score < MOOD_BASELINE) return Math.min(MOOD_BASELINE, score + steps)
    return score
  }

  get(chatJid, at = this.now()) {
    const raw = this.#read(chatJid)
    const drifted = raw ? this.#drift(raw.score, raw.updatedAt, at) : MOOD_BASELINE
    const score = Math.max(MOOD_MIN, Math.min(MOOD_MAX, Math.round(drifted)))
    const { level, label } = moodLevelFor(score)
    // Alasan lama tidak relevan lagi setelah mood meluncur balik ke netral.
    const settled =
      raw?.updatedAt && at - raw.updatedAt >= DRIFT_INTERVAL_MS && score === MOOD_BASELINE
    return {
      chatJid,
      score,
      level,
      label,
      baseline: MOOD_BASELINE,
      reason: settled ? null : raw?.reason || null,
      updatedAt: raw?.updatedAt || null
    }
  }

  #apply(chatJid, delta, reason, at) {
    const current = this.get(chatJid, at)
    const score = Math.max(MOOD_MIN, Math.min(MOOD_MAX, current.score + delta))
    const changed = score !== current.score
    if (changed) {
      this.#write(chatJid, { score, reason, updatedAt: at })
      return { state: this.get(chatJid, at), changed: true, delta: score - current.score, reason }
    }
    return { state: current, changed: false, delta: 0, reason }
  }

  noteTreatment({ chatJid, text, directedAtBot = true, at = this.now() } = {}) {
    const event = assessTreatment(text, { directedAtBot })
    if (!event) {
      return { state: this.get(chatJid, at), changed: false, delta: 0, reason: null }
    }
    return this.#apply(chatJid, event.delta, event.reason, at)
  }

  noteReaction({ chatJid, positive, emoji = '', at = this.now() } = {}) {
    const reason = `${positive ? 'reaksi positif' : 'reaksi negatif'}${emoji ? ` ${emoji}` : ''}`
    return this.#apply(chatJid, positive ? 6 : -11, reason, at)
  }

  /**
   * Perbarui keadaan emosional dari evaluasi/refleksi kognitif.
   * Hanya kesalahan terverifikasi atau keberhasilan komunikasi yang menggerakkan mood;
   * kegagalan provider dan feedback negatif yang belum terverifikasi tidak dihitung
   * sebagai bukti Celia salah.
   */
  noteExperience({ chatJid, evaluation, at = this.now() } = {}) {
    if (!chatJid || !evaluation) {
      return { state: this.get(chatJid, at), changed: false, delta: 0, reason: null }
    }
    const issues = Array.isArray(evaluation.issues) ? evaluation.issues : []
    if (issues.includes('provider_error')) {
      return { state: this.get(chatJid, at), changed: false, delta: 0, reason: 'provider_error' }
    }
    if (issues.includes('boundary_violation') || issues.includes('character_violation')) {
      return this.#apply(chatJid, -5, 'melanggar batas komunikasi', at)
    }
    const verifiedIssues = issues.filter((issue) =>
      [
        'intent_mismatch',
        'context_irrelevant',
        'style_mismatch',
        'correction_unaddressed',
        'tool_failed',
        'action_failed',
        'no_reply',
        'runtime_error'
      ].includes(issue)
    )
    if (verifiedIssues.length) {
      return this.#apply(chatJid, -3, 'interaksi kurang nyambung', at)
    }
    if (evaluation.feedback?.signal === 'negative') {
      return {
        state: this.get(chatJid, at),
        changed: false,
        delta: 0,
        reason: 'feedback_negatif_belum_terverifikasi'
      }
    }
    if (evaluation.answeredNeed && evaluation.actionSucceeded) {
      return this.#apply(chatJid, 2, 'interaksi berjalan baik', at)
    }
    return { state: this.get(chatJid, at), changed: false, delta: 0, reason: null }
  }

  allowsSticker(chatJid, at = this.now()) {
    return this.get(chatJid, at).score >= 45
  }

  allowsAutonomy(chatJid, at = this.now()) {
    return this.get(chatJid, at).score >= 45
  }

  formatPrompt(chatJid, at = this.now()) {
    return formatMoodPrompt(this.get(chatJid, at))
  }

  reset(chatJid) {
    this.memory.delete(chatJid)
    if (this.store?.clearMood) this.store.clearMood(chatJid)
  }
}
