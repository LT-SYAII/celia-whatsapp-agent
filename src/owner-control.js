/**
 * Kontrol owner lewat bahasa natural. Hanya dipanggil untuk pesan yang
 * pengirimnya sudah diverifikasi sebagai owner (bukan LLM).
 */

const PATTERNS = [
  {
    command: 'pause',
    re: /^(?:celia[\s,]+)?(?:pause|jeda|stop dulu|diam dulu|berhenti dulu)\s*$/i
  },
  {
    command: 'resume',
    re: /^(?:celia[\s,]+)?(?:lanjut|resume|aktif lagi|jalan lagi)\s*$/i
  },
  {
    command: 'mode',
    re: /^(?:celia[\s,]+)?mode\s+(dry-run|approve|auto)\s*$/i
  },
  {
    command: 'forget',
    re: /^(?:celia[\s,]+)?lupakan(?:\s+chat\s+ini)?\s*$/i
  },
  {
    command: 'status',
    re: /^(?:celia[\s,]+)?(?:status|laporin status|cek status)\s*$/i
  },
  {
    command: 'sticker',
    re: /^(?:celia[\s,]+)?stiker\s+(on|off)\s*$/i
  },
  {
    command: 'autonomy',
    re: /^(?:celia[\s,]+)?otonomi\s+(on|off)\s*$/i
  },
  {
    command: 'help',
    re: /^(?:celia[\s,]+)?(?:bantuan|help|perintah)\s*$/i
  }
]

export function parseOwnerCommand(text) {
  const clean = String(text ?? '').trim()
  if (!clean) return null
  for (const { command, re } of PATTERNS) {
    const match = re.exec(clean)
    if (match) return { command, value: (match[1] || '').toLowerCase() }
  }
  return null
}

export function ownerHelpText() {
  return [
    '*Perintah owner (chat natural, khusus nomor owner)*',
    'pause - hentikan sementara semua balasan & moderasi Celia',
    'lanjut - aktifkan lagi',
    'mode dry-run | approve | auto - ubah mode moderasi (grup: untuk grup ini, DM: global)',
    'stiker on | off - kirim stiker setiap balasan',
    'otonomi on | off - ikut obrolan grup secara otonom',
    'lupakan chat ini - hapus memori, ringkasan, profil, dan gaya yang dipelajari untuk chat ini',
    'status - lihat kondisi Celia dan pemakaian token hari ini'
  ].join('\n')
}

/**
 * Jalankan perintah owner.
 * @returns {Promise<string>} teks balasan
 */
export async function runOwnerCommand({
  parsed,
  chatJid,
  isGroup,
  config,
  store,
  moderator,
  discussion,
  groupSettings,
  budget,
  mood = null
}) {
  const { command, value } = parsed
  const settings = groupSettings?.get?.(chatJid) || null

  switch (command) {
    case 'pause':
      store.setKV('paused', '1')
      return 'Oke, Celia aku pause dulu ya. Bilang "lanjut" kalau mau aktif lagi (｡•̀ᴗ-)✧'

    case 'resume':
      store.deleteKV('paused')
      return 'Celia lanjut aktif lagi ya (◕‿◕)'

    case 'mode': {
      if (isGroup && groupSettings) {
        groupSettings.set(chatJid, { mode: value })
        return `Mode moderasi grup ini diubah ke *${value}*.`
      }
      config.mode = value
      store.setKV('mode_global', value)
      return `Mode moderasi global diubah ke *${value}*.`
    }

    case 'sticker': {
      const active = value === 'on'
      if (isGroup && groupSettings) {
        groupSettings.set(chatJid, { stickerOnEveryReply: active })
      } else {
        config.persona.stickerOnEveryReply = active
      }
      return active
        ? 'Oke, mulai sekarang Celia kirim stiker setiap balasan (tetap ada teksnya ya).'
        : 'Oke, celia tidak lagi kirim stiker setiap balasan.'
    }

    case 'autonomy': {
      const active = value === 'on'
      if (isGroup && groupSettings) {
        groupSettings.set(chatJid, { autonomy: { enabled: active } })
      } else {
        config.persona.autonomy.enabled = active
      }
      return active
        ? 'Oke, Celia boleh ikut obrolan grup lagi.'
        : 'Oke, Celia tidak akan ikut obrolan otonom (masih membalas kalau di-mention/dibalas).'
    }

    case 'forget': {
      const result = store.clearChatData?.(chatJid) || {}
      mood?.reset?.(chatJid)
      discussion?.resetContext?.(chatJid)
      const total = Object.values(result).reduce((sum, n) => sum + Number(n || 0), 0)
      return `Oke, aku lupakan chat ini ya. ${total} data (memori, episode, topik grup, laporan admin, relasi sosial, preferensi adaptif, ringkasan, profil, gaya, feedback, pengingat, mood) dihapus.`
    }

    case 'status': {
      const paused = store.getKV('paused') === '1'
      const usage = budget?.usageToday?.() || null
      const mode = isGroup ? settings?.mode || config.mode : config.mode
      const lines = [
        '*Status Celia*',
        `Paused: ${paused ? 'ya' : 'tidak'}`,
        `Mode moderasi${isGroup ? ' grup ini' : ''}: ${mode}`,
        `Persona: ${settings?.conversationEnabled ?? config.persona.enabled ? 'aktif' : 'nonaktif'}`,
        `Otonomi: ${(settings?.autonomy?.enabled ?? config.persona.autonomy.enabled) ? 'aktif' : 'nonaktif'}`,
        `Stiker tiap balasan: ${(settings?.stickerOnEveryReply ?? config.persona.stickerOnEveryReply) ? 'ya' : 'tidak'}`,
        `Timezone: ${config.timezone}`
      ]
      if (usage) {
        lines.push(`Token hari ini: ${usage.total.toLocaleString('id-ID')} (${usage.calls} panggilan LLM)`)
      }
      if (mood?.get) {
        const currentMood = mood.get(chatJid)
        lines.push(`Mood Celia${isGroup ? ' di grup ini' : ''}: ${currentMood.label} (${currentMood.score}/100)`)
      }
      if (groupSettings?.list) {
        const count = groupSettings.list().length
        if (count) lines.push(`Grup dengan pengaturan khusus: ${count}`)
      }
      if (moderator?.store?.listPending) {
        lines.push(`Aksi menunggu persetujuan: ${moderator.store.listPending().length}`)
      }
      return lines.join('\n')
    }

    case 'help':
    default:
      return ownerHelpText()
  }
}
