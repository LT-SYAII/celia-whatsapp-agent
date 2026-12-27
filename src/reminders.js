import { localParts, zonedTimeToEpoch } from './timezone.js'

const RELATIVE_UNITS = {
  detik: 1000,
  menit: 60 * 1000,
  jam: 60 * 60 * 1000,
  hari: 24 * 60 * 60 * 1000
}

/**
 * Parse permintaan pengingat berbahasa Indonesia.
 * Contoh: "ingetin aku jam 19.30 buat kerja", "ingatkan aku 10 menit lagi minum obat",
 * "remind me 2 jam lagi rapat".
 * @returns {{ remindAt: number, note: string } | null}
 */
export function parseReminder(text, { timezone = 'UTC', now = Date.now() } = {}) {
  const clean = String(text ?? '').trim()
  const intro = /^(?:celia[\s,]+)?(?:ingetin|ingatkan|remind(?:\s+me)?)\b[\s,]*(?:aku|saya|me|gue|gw)?\s*(.*)$/i.exec(
    clean
  )
  if (!intro) return null
  const rest = intro[1].trim()
  if (!rest) return null

  const relative = /^(\d+)\s*(detik|menit|jam|hari)\s+lagi\b\s*(.*)$/i.exec(rest)
  if (relative) {
    const amount = Number(relative[1])
    const unit = RELATIVE_UNITS[relative[2].toLowerCase()]
    if (!amount || !unit) return null
    const note = relative[3].trim() || 'pengingat'
    return { remindAt: now + amount * unit, note }
  }

  const clock = /(?:jam|pukul)\s*(\d{1,2})(?:[.:](\d{2}))?\b\s*(.*)$/i.exec(rest)
  if (clock) {
    const hour = Number(clock[1])
    const minute = Number(clock[2] || 0)
    if (hour > 23 || minute > 59) return null

    const before = rest.slice(0, clock.index).trim()
    const after = clock[3].trim()
    const note = [before, after].filter(Boolean).join(' ') || 'pengingat'

    const parts = localParts(now, timezone)
    let target = zonedTimeToEpoch(
      { year: parts.year, month: parts.month, day: parts.day, hour, minute },
      timezone
    )
    if (target <= now) {
      // Besok (tanggal dihitung ulang lewat objek Date lokal + 1 hari)
      const next = new Date(target + 24 * 60 * 60 * 1000)
      const nextParts = localParts(next.getTime(), timezone)
      target = zonedTimeToEpoch(
        { year: nextParts.year, month: nextParts.month, day: nextParts.day, hour, minute },
        timezone
      )
    }
    return { remindAt: target, note }
  }

  return null
}

export function formatReminderTime(epochMs, timezone = 'UTC') {
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: timezone,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'short'
  }).format(new Date(epochMs))
}

export class ReminderService {
  constructor({ store, config, wa, timezone = 'UTC', discussion = null, onSent = null }) {
    this.store = store
    this.config = config
    this.wa = wa
    this.timezone = timezone
    this.discussion = discussion
    this.onSent = onSent
  }

  get maxPerChatPerDay() {
    return this.config?.persona?.reminderMaxPerDay ?? 5
  }

  /**
   * Coba buat pengingat dari pesan. Mengembalikan teks konfirmasi atau null.
   */
  async maybeCreate({ chatJid, senderJid, text, now = Date.now() }) {
    const parsed = parseReminder(text, { timezone: this.timezone, now })
    if (!parsed) return null

    const MIN_AHEAD = 60 * 1000
    const MAX_AHEAD = 30 * 24 * 60 * 60 * 1000
    if (parsed.remindAt - now < MIN_AHEAD) {
      return 'Waduh waktunya udah lewat atau kurang dari 1 menit, coba jam yang lebih nanti ya (｡•́︿•̀｡)'
    }
    if (parsed.remindAt - now > MAX_AHEAD) {
      return 'Maksimal 30 hari dari sekarang ya pengingatnya.'
    }

    const todayCount = this.store?.countReminders?.(chatJid, Math.floor(now / 1000) - 86400) ?? 0
    if (todayCount >= this.maxPerChatPerDay) {
      return `Pengingat di chat ini sudah ${todayCount} dalam 24 jam terakhir, batasnya ${this.maxPerChatPerDay}.`
    }

    const dueAt = Math.floor(parsed.remindAt / 1000)
    const id = this.store?.createReminder?.({
      chatJid,
      senderJid,
      note: parsed.note.slice(0, 200),
      remindAt: dueAt
    })
    return `Oke, nanti aku ingetin ya: "${parsed.note.slice(0, 200)}" pada ${formatReminderTime(parsed.remindAt, this.timezone)} ⏰ (id #${id})`
  }

  /**
   * Kirim pengingat yang sudah jatuh tempo.
   * @returns {Promise<number>} jumlah pengingat yang dikirim
   */
  async tick(nowSec = Math.floor(Date.now() / 1000)) {
    const due = this.store?.dueReminders?.(nowSec, 10) ?? []
    let sent = 0

    for (const reminder of due) {
      try {
        const text = `⏰ eh udah jamnya nih, kamu minta diingetin: ${reminder.note}`
        await this.wa.send(reminder.chat_jid, { text })
        this.discussion?.record?.(reminder.chat_jid, {
          name: this.config.botName,
          text,
          senderJid: this.wa.botJid
        })
        this.store?.markReminder?.(reminder.id, 'sent', nowSec)
        this.onSent?.(reminder)
        sent += 1
      } catch (e) {
        this.onSent?.(reminder, e)
      }
    }
    return sent
  }
}
