import { jidToPhone, knownMentionJids, normalizeJid, phoneToJid, resolveMentionJids, sameUser } from './util.js'
import { canUseGroupAdminTools, describeRole, resolveRequesterRole } from './authz.js'
import { log } from './log.js'

const SENSITIVE_READ = new Set([
  'daftar_anggota',
  'cek_strike',
  'lihat_profil',
  'lihat_status_teks',
  'info_bisnis',
  'info_akun'
])

const err = (text) => `GAGAL: ${text}`

const str = (description) => ({ type: 'string', description })
const num = (description) => ({ type: 'number', description })
const bool = (description) => ({ type: 'boolean', description })

function schema(name, description, properties = {}, required = []) {
  return {
    type: 'function',
    function: {
      name,
      description,
      parameters: { type: 'object', properties, required }
    }
  }
}

function extractInviteCode(input) {
  const text = String(input ?? '').trim()
  try {
    const url = new URL(text)
    const part = url.pathname.split('/').filter(Boolean).pop()
    if (part) return part
  } catch {
    // bukan URL
  }
  return text
}

function brief(value, max = 600) {
  try {
    const text = typeof value === 'string' ? value : JSON.stringify(value)
    return String(text ?? '').slice(0, max)
  } catch {
    return String(value).slice(0, max)
  }
}

const PRIVACY_SETTINGS = new Set([
  'readReceipts',
  'lastSeen',
  'online',
  'profilePicture',
  'about',
  'groupAdd',
  'callAdd',
  'messages',
  'defenseMode',
  'linkedProfiles',
  'pix'
])

/**
 * Katalog tool agent Celia di atas socket zapo-js.
 * Scope:
 * - selalu: tool percakapan & baca profil
 * - grup: info grup / aksi admin (butuh bot admin; pengaturan grup hanya mode auto)
 * - owner: pengaturan akun pemilik (privasi, profil, chat, buat/gabung/keluar grup)
 */
export function buildAgentTools({
  wa,
  moderator,
  store,
  config,
  chatJid,
  senderJid,
  isGroup,
  metadata,
  event = null,
  stickerLibrary = null,
  groupSettings = null,
  state = null
}) {
  const client = wa.client
  const participants = () => metadata?.participants || []
  const isOwner = config.ownerNumbers.some((number) => sameUser(senderJid, number))
  const requesterRole = resolveRequesterRole({
    metadata,
    senderJid,
    ownerNumbers: config.ownerNumbers
  })
  const settings = groupSettings?.get?.(chatJid) || {
    mode: config.mode,
    groupAdminTools: config.moderation.groupAdminTools
  }
  const mode = () => moderator.getMode?.(chatJid) ?? settings.mode

  const tools = []
  const add = (name, description, properties, required, handler) => {
    const wrapped = async (args) => {
      const output = await handler(args)
      if (SENSITIVE_READ.has(name)) {
        log(`[baca] ${name} oleh ${jidToPhone(senderJid)} di ${chatJid}`)
        try {
          store?.audit?.({
            groupJid: isGroup ? chatJid : null,
            actor: senderJid,
            action: `read-${name}`,
            target: args?.nomor ? phoneToJid(args.nomor) : null,
            detail: JSON.stringify(args || {}).slice(0, 200)
          })
        } catch {
          // audit tidak boleh menggagalkan tool
        }
      }
      return output
    }
    tools.push({ schema: schema(name, description, properties, required), handler: wrapped })
  }

  const canManageGroup = () => canUseGroupAdminTools(requesterRole, settings.groupAdminTools)

  const requireGroupManager = () =>
    canManageGroup()
      ? null
      : `hanya owner atau admin grup yang boleh menyuruh aksi admin (peminta: ${describeRole(requesterRole)}).`

  // Tool admin/pengaturan grup: hanya didaftarkan untuk owner/admin dan
  // diperiksa ulang di handler (default-deny di sisi backend).
  const addGroupAdmin = (name, description, properties, required, handler) => {
    if (!canManageGroup()) return
    add(name, description, properties, required, async (args) => {
      const authError = requireGroupManager()
      if (authError) return err(authError)
      return handler(args)
    })
  }

  const variantsOf = (participant) =>
    [participant.phoneNumber, participant.jid, participant.lid].map(normalizeJid).filter(Boolean)

  const resolveMember = (input) => {
    const raw = String(input ?? '').trim()
    if (!raw) return null
    const wanted = raw.includes('@') ? normalizeJid(raw) : phoneToJid(raw)
    if (!wanted) return null
    const wantedLocal = wanted.split('@')[0]
    for (const participant of participants()) {
      const variants = variantsOf(participant)
      if (variants.some((jid) => jid === wanted || jid.split('@')[0] === wantedLocal)) {
        return {
          jid: normalizeJid(participant.phoneNumber) || normalizeJid(participant.jid) || variants[0],
          participant
        }
      }
    }
    if (!raw.includes('@')) return { jid: wanted, participant: null }
    return null
  }

  const guardTarget = (member, { destructive = true } = {}) => {
    const target = member.jid
    if (wa.isBot(target)) return err('tidak bisa menindak akun bot sendiri.')
    if (config.ownerNumbers.some((number) => sameUser(target, number))) return err('target adalah owner bot.')
    if (config.moderation.whitelist.some((number) => sameUser(target, number))) {
      return err('target ada di whitelist moderasi.')
    }
    if (destructive && (member.participant?.isAdmin || member.participant?.isSuperAdmin)) {
      return err('target adalah admin grup, tidak bisa ditindak.')
    }
    return null
  }

  const requireGroup = () => (isGroup ? null : 'tool ini hanya tersedia di grup.')

  const requireBotAdmin = async () => {
    const groupError = requireGroup()
    if (groupError) return groupError
    const admin = await wa.isBotAdmin(chatJid).catch(() => false)
    return admin ? null : 'bot bukan admin di grup ini.'
  }

  const requireAuto = () =>
    mode() === 'auto'
      ? null
      : `mode moderasi sedang "${mode()}", jadi perubahan pengaturan grup tidak dijalankan.`

  const requireOwner = () => (isOwner ? null : 'tool ini khusus owner akun.')

  const targetJid = (input) => {
    const raw = String(input ?? '').trim()
    if (!raw) return normalizeJid(senderJid)
    return raw.includes('@') ? normalizeJid(raw) : phoneToJid(raw)
  }

  // ================= PERCAKAPAN (selalu tersedia) =================

  add(
    'reaksi_emoji',
    'Beri reaksi emoji ke pesan pengguna yang sedang dibalas. Sesekali saja, seperti manusia.',
    { emoji: str('Satu emoji, contoh 👍 atau 😂.') },
    ['emoji'],
    async ({ emoji }) => {
      if (!event?.key) return err('tidak ada pesan untuk direaksi.')
      await wa.react(chatJid, emoji, event.key)
      return `Reaksi ${emoji} terkirim.`
    }
  )

  add(
    'kirim_pesan_singkat',
    'Kirim satu bubble pesan pendek tambahan, contoh "wkwk" atau "btw, nanti aku cek". Maksimal 2 per balasan dan maksimal 300 karakter; jangan berlebihan.',
    { teks: str('Teks pendek, maksimal 300 karakter.') },
    ['teks'],
    async ({ teks }) => {
      const text = String(teks ?? '').trim()
      if (!text) return err('teks kosong.')
      if (text.length > 300) {
        return err('pesan tambahan maksimal 300 karakter; masukkan sisanya ke balasan utama.')
      }
      const key = `extra:${chatJid}:${event?.key?.id ?? '-'}`
      const used = Number(store?.getKV?.(key) || 0)
      if (used >= 2) return err('batas pesan tambahan tercapai.')
      store?.setKV?.(key, String(used + 1))
      await wa.typing(chatJid, Math.min(1500, 300 + text.length * 15))
      await wa.send(chatJid, {
        text,
        mentions: resolveMentionJids(
          text,
          knownMentionJids(metadata, [chatJid, senderJid, ...(wa.selfJids || [])])
        )
      })
      return 'Pesan tambahan terkirim.'
    }
  )

  add(
    'buat_poll',
    'Buat poll di chat ini. Cocok saat grup sedang berdiskusi pilihan.',
    {
      pertanyaan: str('Pertanyaan poll.'),
      opsi: { type: 'array', items: { type: 'string' }, description: '2-12 pilihan jawaban.' }
    },
    ['pertanyaan', 'opsi'],
    async ({ pertanyaan, opsi }) => {
      const options = (Array.isArray(opsi) ? opsi : [])
        .map((option) => String(option).trim())
        .filter(Boolean)
        .slice(0, 12)
      if (options.length < 2) return err('poll butuh minimal 2 opsi.')
      await wa.poll(chatJid, { name: String(pertanyaan ?? '').slice(0, 200), options })
      return 'Poll terkirim.'
    }
  )

  add(
    'kirim_stiker',
    'Kirim stiker anime WhatsApp sebagai ekspresi emosi. Stiker dikirim setelah teks balasanmu; sistem juga punya jalur stiker-saja untuk momen otonom santai yang tidak perlu teks.',
    { emosi: str('Emosi: senang, sedih, marah, kaget, lucu, sayang, bingung, malu, kesal, semangat.') },
    ['emosi'],
    async ({ emosi }) => {
      if (!stickerLibrary?.enabled) return err('stiker belum dikonfigurasi (TELEGRAM_BOT_TOKEN kosong).')
      if (state) {
        state.stickerRequested = true
        state.stickerEmotion = emosi
        return `Stiker ${emosi} akan dikirim setelah teks balasanmu. Pastikan kamu tetap menulis balasan teks.`
      }
      await stickerLibrary.ensureSynced().catch(() => {})
      const sticker = stickerLibrary.pick(emosi)
      if (!sticker) return err('belum ada stiker yang cocok.')
      await wa.sticker(chatJid, sticker.file)
      return `Stiker ${emosi} terkirim.`
    }
  )

  add(
    'tandai_dibaca',
    'Tandai pesan pengguna yang sedang dibalas sebagai sudah dibaca.',
    {},
    [],
    async () => {
      if (!event?.key) return err('tidak ada pesan.')
      await wa.readReceipt(event)
      return 'Pesan ditandai sudah dibaca.'
    }
  )

  add(
    'sematkan_pesan',
    'Sematkan atau lepas sematan pesan pengguna yang sedang dibalas. Berguna untuk info penting di grup.',
    {
      aktif: bool('true untuk menyematkan, false untuk melepas.'),
      durasi_jam: num('Lama sematan dalam jam (default 24).')
    },
    ['aktif'],
    async ({ aktif, durasi_jam }) => {
      if (!event?.key) return err('tidak ada pesan.')
      await client.message.send(chatJid, {
        type: aktif ? 'pin' : 'unpin',
        target: event.key,
        senderTimestampMs: Date.now(),
        ...(aktif ? { durationSecs: Math.max(1, Number(durasi_jam) || 24) * 3600 } : {})
      })
      return aktif ? 'Pesan disematkan.' : 'Sematan dilepas.'
    }
  )

  add(
    'edit_pesan_terakhir',
    'Edit pesan terakhir yang dikirim Celia di chat ini. Gunakan untuk memperbaiki typo atau info yang salah.',
    { teks: str('Teks pengganti.') },
    ['teks'],
    async ({ teks }) => {
      const last = wa.lastSentFor?.(chatJid)
      if (!last) return err('belum ada pesan terkirim yang bisa diedit.')
      await client.message.send(
        chatJid,
        { type: 'text', text: String(teks ?? '') },
        { edit: last.id }
      )
      return 'Pesan terakhir diedit.'
    }
  )

  add(
    'hapus_pesan_terakhir',
    'Hapus (revoke) pesan terakhir yang dikirim Celia di chat ini.',
    {},
    [],
    async () => {
      const last = wa.lastSentFor?.(chatJid)
      if (!last) return err('belum ada pesan terkirim yang bisa dihapus.')
      await wa.revoke(chatJid, { remoteJid: chatJid, id: last.id, fromMe: true })
      return 'Pesan terakhir dihapus.'
    }
  )

  add(
    'atur_mengetik',
    'Tampilkan status mengetik/merekam di chat ini. Contoh: composing saat akan menjawab panjang, paused setelah selesai.',
    {
      state: { type: 'string', enum: ['composing', 'paused', 'recording'], description: 'Status yang ditampilkan.' }
    },
    ['state'],
    async ({ state }) => {
      await client.presence.sendChatstate(chatJid, { state })
      return `Status "${state}" dikirim.`
    }
  )

  add('info_akun', 'Lihat identitas akun yang dipakai bot (JID, LID, push name, status koneksi). Khusus owner.', {}, [], async () => {
    const ownerError = requireOwner()
    if (ownerError) return err(ownerError)
    const credentials = client?.auth?.getCurrentCredentials?.() ?? {}
    const state = client?.getState?.() ?? {}
    return [
      `meJid: ${credentials.meJid ?? '-'}`,
      `meLid: ${credentials.meLid ?? '-'}`,
      `pushName: ${credentials.pushName ?? '-'}`,
      `terhubung: ${state.connected ? 'ya' : 'tidak'}`
    ].join('\n')
  })

  add(
    'lihat_profil',
    'Lihat foto profil, status, dan about seseorang (default: lawan bicara).',
    { nomor: str('Nomor telepon atau JID (opsional).') },
    [],
    async ({ nomor }) => {
      const jid = targetJid(nomor)
      const [picture, status, about] = await Promise.allSettled([
        client.profile.getProfilePicture(jid),
        client.profile.getStatus(jid),
        client.profile.getAboutStatus(jid)
      ])
      const show = (result) =>
        result.status === 'fulfilled' ? brief(result.value, 300) : `(gagal: ${result.reason?.message || '-'})`
      return [
        `Target: ${jid}`,
        `Foto: ${show(picture)}`,
        `Status: ${show(status)}`,
        `About: ${show(about)}`
      ].join('\n')
    }
  )

  add(
    'lihat_status_teks',
    'Lihat status teks/emoji seseorang (default: lawan bicara).',
    { nomor: str('Nomor telepon atau JID (opsional).') },
    [],
    async ({ nomor }) => {
      const rows = await client.profile.getTextStatuses([targetJid(nomor)])
      return brief(rows) || 'Tidak ada status teks.'
    }
  )

  add(
    'info_bisnis',
    'Lihat profil bisnis dan verified name seseorang (default: lawan bicara).',
    { nomor: str('Nomor telepon atau JID (opsional).') },
    [],
    async ({ nomor }) => {
      const jid = targetJid(nomor)
      const [profile, verified] = await Promise.allSettled([
        client.business.getBusinessProfile([jid]),
        client.business.getVerifiedName(jid)
      ])
      return brief({
        profile: profile.status === 'fulfilled' ? profile.value : `gagal: ${profile.reason?.message}`,
        verified: verified.status === 'fulfilled' ? verified.value : `gagal: ${verified.reason?.message}`
      })
    }
  )

  add(
    'lihat_mode_hilang',
    'Lihat pengaturan pesan hilang (disappearing messages) untuk seseorang atau chat ini.',
    { nomor: str('Nomor telepon atau JID (opsional).') },
    [],
    async ({ nomor }) => brief(await client.profile.getDisappearingMode([targetJid(nomor)]))
  )

  add('daftar_grup', 'Daftar grup WhatsApp yang diikuti akun ini.', {}, [], async () => {
    const groups = await client.group.queryAllGroups()
    if (!groups.length) return 'Tidak ada grup.'
    return groups
      .slice(0, 30)
      .map((group, index) => `${index + 1}. ${group.subject} (${group.jid}) - ${group.size ?? group.participants?.length ?? '?'} anggota`)
      .join('\n')
  })

  add(
    'info_undangan_grup',
    'Lihat informasi grup dari link undangan (chat.whatsapp.com/...).',
    { link: str('Link undangan atau kode invite.') },
    ['link'],
    async ({ link }) => brief(await client.group.queryGroupInviteInfo(extractInviteCode(link)))
  )

  // ================= GRUP =================

  if (isGroup) {
    add('info_grup', 'Ambil informasi grup saat ini: subjek, jumlah anggota, daftar admin, dan apakah bot admin.', {}, [], async () => {
      const admins = participants()
        .filter((p) => p.isAdmin || p.isSuperAdmin)
        .slice(0, 15)
        .map((p) => `${p.displayName || p.username || 'admin'} (+${jidToPhone(p.phoneNumber || p.jid)})`)
      return [
        `Subjek: ${metadata?.subject ?? '-'}`,
        `Jumlah anggota: ${participants().length}`,
        `Bot admin: ${(await wa.isBotAdmin(chatJid).catch(() => false)) ? 'ya' : 'tidak'}`,
        `Admin grup: ${admins.join(', ') || '-'}`
      ].join('\n')
    })

    add(
      'daftar_anggota',
      'Cari anggota grup berdasarkan nama atau nomor. Mengembalikan nama, nomor, dan peran.',
      {
        filter: str('Kata kunci nama atau potongan nomor (opsional).'),
        limit: num('Maksimal hasil, 1-50 (default 20).')
      },
      [],
      async ({ filter = '', limit = 20 } = {}) => {
        if (requesterRole === 'member' || requesterRole === 'unknown') {
          return err('hanya owner atau admin grup yang boleh melihat daftar anggota.')
        }
        const needle = String(filter).toLowerCase().trim()
        const max = Math.max(1, Math.min(50, Number(limit) || 20))
        const rows = participants()
          .map((p) => {
            const phone = jidToPhone(p.phoneNumber || p.jid || p.lid)
            const role = p.isSuperAdmin ? 'super admin' : p.isAdmin ? 'admin' : 'peserta'
            return { name: p.displayName || p.username || '-', phone, role }
          })
          .filter((row) => !needle || row.name.toLowerCase().includes(needle) || row.phone.includes(needle))
          .slice(0, max)
        if (!rows.length) return 'Tidak ada anggota yang cocok.'
        return rows.map((row, i) => `${i + 1}. ${row.name} (+${row.phone}) - ${row.role}`).join('\n')
      }
    )

    add(
      'cek_strike',
      'Lihat total poin strike dan riwayat pelanggaran seorang anggota di grup ini.',
      { nomor: str('Nomor telepon anggota, contoh 6281234567890.') },
      ['nomor'],
      async ({ nomor }) => {
        const member = resolveMember(nomor)
        if (!member) return err('anggota tidak ditemukan.')
        if (
          requesterRole !== 'owner' &&
          requesterRole !== 'admin' &&
          !sameUser(member.jid, senderJid)
        ) {
          return err('kamu hanya bisa melihat strike sendiri.')
        }
        const total = store.activeStrikePoints(chatJid, member.jid)
        const list = store.listStrikes(chatJid, member.jid).slice(0, 5)
        if (!list.length) return `+${jidToPhone(member.jid)} tidak punya strike aktif.`
        return [
          `+${jidToPhone(member.jid)}: ${total} poin aktif`,
          ...list.map((strike) => `- ${strike.points} poin: ${strike.reason}`)
        ].join('\n')
      }
    )

    for (const [action, name, description, destructive] of [
      ['promote', 'jadikan_admin', 'Jadikan anggota sebagai admin grup. Ikuti mode moderasi untuk eksekusi.', false],
      ['demote', 'cabut_admin', 'Cabut status admin seorang anggota. Ikuti mode moderasi untuk eksekusi.', true],
      ['kick', 'keluarkan_member', 'Keluarkan anggota dari grup karena melanggar aturan. Ikuti mode moderasi untuk eksekusi.', true]
    ]) {
      addGroupAdmin(
        name,
        description,
        {
          nomor: str('Nomor telepon anggota, contoh 6281234567890.'),
          alasan: str('Alasan singkat tindakan ini.')
        },
        ['nomor', 'alasan'],
        async ({ nomor, alasan }) => {
          const member = resolveMember(nomor)
          if (!member) return err('anggota tidak ditemukan.')
          const guard = guardTarget(member, { destructive })
          if (guard) return guard

          const isAdmin = Boolean(member.participant?.isAdmin || member.participant?.isSuperAdmin)
          if (action === 'promote' && isAdmin) return 'Anggota tersebut sudah admin.'
          if (action === 'demote' && !isAdmin) return err('target bukan admin.')
          if (action === 'demote' && member.participant?.isSuperAdmin) {
            return err('tidak bisa mencabut status pembuat grup (super admin).')
          }

          const result = await moderator.requestAction({
            groupJid: chatJid,
            memberJid: member.jid,
            action,
            reason: String(alasan || `diminta lewat percakapan oleh ${jidToPhone(senderJid)}`).slice(0, 200),
            requestedBy: senderJid,
            source: 'agent'
          })
          return result.message || (result.ok ? 'Aksi dijalankan.' : 'Aksi gagal.')
        }
      )
    }

    addGroupAdmin(
      'tambah_member',
      'Tambahkan anggota baru ke grup ini (butuh bot admin, mode auto).',
      { nomor: str('Nomor telepon, contoh 6281234567890.') },
      ['nomor'],
      async ({ nomor }) => {
        const adminError = await requireBotAdmin()
        if (adminError) return err(adminError)
        const autoError = requireAuto()
        if (autoError) return err(autoError)
        const target = targetJid(nomor)
        if (!target) return err('nomor tidak valid.')
        if (participants().some((p) => variantsOf(p).includes(target))) return err('orang itu sudah di grup.')
        const result = await client.group.addParticipants(chatJid, [target])
        return brief(result) || 'Permintaan tambah anggota dikirim.'
      }
    )

    addGroupAdmin(
      'link_undangan_grup',
      'Ambil link undangan grup ini (butuh bot admin).',
      {},
      [],
      async () => {
        const adminError = await requireBotAdmin()
        if (adminError) return err(adminError)
        const code = await client.group.queryInviteCode(chatJid)
        return `https://chat.whatsapp.com/${code}`
      }
    )

    addGroupAdmin(
      'cabut_link_undangan',
      'Cabut link undangan grup yang lama (butuh bot admin, mode auto).',
      {},
      [],
      async () => {
        const adminError = await requireBotAdmin()
        if (adminError) return err(adminError)
        const autoError = requireAuto()
        if (autoError) return err(autoError)
        return brief(await client.group.revokeInvite(chatJid)) || 'Link undangan dicabut.'
      }
    )

    addGroupAdmin(
      'permintaan_gabung',
      'Lihat permintaan bergabung yang menunggu persetujuan admin (butuh bot admin).',
      {},
      [],
      async () => {
        const adminError = await requireBotAdmin()
        if (adminError) return err(adminError)
        const requests = await client.group.queryMembershipApprovalRequests(chatJid)
        if (!requests.length) return 'Tidak ada permintaan bergabung.'
        return requests.slice(0, 20).map((request, i) => `${i + 1}. ${brief(request, 200)}`).join('\n')
      }
    )

    for (const [name, description, approve] of [
      ['setujui_gabung', 'Setujui permintaan bergabung (butuh bot admin, mode auto).', true],
      ['tolak_gabung', 'Tolak permintaan bergabung (butuh bot admin, mode auto).', false]
    ]) {
      addGroupAdmin(
        name,
        description,
        { nomor: str('Nomor/JID pemohon, contoh 6281234567890.') },
        ['nomor'],
        async ({ nomor }) => {
          const adminError = await requireBotAdmin()
          if (adminError) return err(adminError)
          const autoError = requireAuto()
          if (autoError) return err(autoError)
          const target = targetJid(nomor)
          if (!target) return err('nomor tidak valid.')
          if (approve) await client.group.approveMembershipRequests(chatJid, [target])
          else await client.group.rejectMembershipRequests(chatJid, [target])
          return approve ? 'Permintaan disetujui.' : 'Permintaan ditolak.'
        }
      )
    }

    addGroupAdmin(
      'ubah_subjek_grup',
      'Ubah nama/subjek grup (butuh bot admin, mode auto).',
      { subjek: str('Subjek baru, maksimal 100 karakter.') },
      ['subjek'],
      async ({ subjek }) => {
        const adminError = await requireBotAdmin()
        if (adminError) return err(adminError)
        const autoError = requireAuto()
        if (autoError) return err(autoError)
        await client.group.setSubject(chatJid, String(subjek ?? '').slice(0, 100))
        return 'Subjek grup diubah.'
      }
    )

    addGroupAdmin(
      'ubah_deskripsi_grup',
      'Ubah atau hapus deskripsi grup (butuh bot admin, mode auto).',
      { deskripsi: str('Deskripsi baru; kosongkan untuk menghapus.') },
      [],
      async ({ deskripsi } = {}) => {
        const adminError = await requireBotAdmin()
        if (adminError) return err(adminError)
        const autoError = requireAuto()
        if (autoError) return err(autoError)
        await client.group.setDescription(chatJid, deskripsi ? String(deskripsi).slice(0, 500) : null)
        return 'Deskripsi grup diubah.'
      }
    )

    addGroupAdmin(
      'kunci_grup',
      'Kunci grup agar hanya admin yang bisa mengirim pesan (butuh bot admin, mode auto).',
      { aktif: bool('true = hanya admin yang bisa kirim.') },
      ['aktif'],
      async ({ aktif }) => {
        const adminError = await requireBotAdmin()
        if (adminError) return err(adminError)
        const autoError = requireAuto()
        if (autoError) return err(autoError)
        await client.group.setSetting(chatJid, 'announcement', Boolean(aktif))
        return aktif ? 'Grup dikunci (hanya admin).' : 'Grup dibuka untuk semua anggota.'
      }
    )

    addGroupAdmin(
      'batasi_info_grup',
      'Batasi hak mengubah info grup hanya untuk admin (butuh bot admin, mode auto).',
      { aktif: bool('true = hanya admin yang bisa ubah info.') },
      ['aktif'],
      async ({ aktif }) => {
        const adminError = await requireBotAdmin()
        if (adminError) return err(adminError)
        const autoError = requireAuto()
        if (autoError) return err(autoError)
        await client.group.setSetting(chatJid, 'restrict', Boolean(aktif))
        return aktif ? 'Info grup dibatasi ke admin.' : 'Semua anggota bisa mengubah info grup.'
      }
    )

    addGroupAdmin(
      'atur_pesan_hilang_grup',
      'Atur pesan hilang otomatis di grup (butuh bot admin, mode auto).',
      { detik: num('Durasi dalam detik (0 untuk menonaktifkan). Contoh: 86400 = 24 jam.') },
      ['detik'],
      async ({ detik }) => {
        const adminError = await requireBotAdmin()
        if (adminError) return err(adminError)
        const autoError = requireAuto()
        if (autoError) return err(autoError)
        const seconds = Math.max(0, Number(detik) || 0)
        if (seconds === 0) await client.group.setSetting(chatJid, 'ephemeral', false)
        else await client.group.setEphemeralDuration(chatJid, seconds)
        return seconds === 0 ? 'Pesan hilang dinonaktifkan.' : `Pesan hilang diatur ke ${seconds} detik.`
      }
    )
  }

  // ================= OWNER =================

  if (isOwner) {
    add(
      'ubah_nama_bot',
      'Ubah push name (nama tampilan) akun bot.',
      { nama: str('Nama tampilan baru.') },
      ['nama'],
      async ({ nama }) => {
        const ownerError = requireOwner()
        if (ownerError) return err(ownerError)
        await client.profile.setPushName(String(nama ?? '').slice(0, 25))
        return 'Nama tampilan diubah.'
      }
    )

    add(
      'ubah_status_teks',
      'Ubah status teks/emoji profil akun bot.',
      { teks: str('Status baru, maksimal 139 karakter.') },
      ['teks'],
      async ({ teks }) => {
        const ownerError = requireOwner()
        if (ownerError) return err(ownerError)
        await client.profile.setTextStatus({ text: String(teks ?? '').slice(0, 139) })
        return 'Status teks diubah.'
      }
    )

    add('lihat_username', 'Lihat username WhatsApp milik akun ini.', {}, [], async () => {
      const ownerError = requireOwner()
      if (ownerError) return err(ownerError)
      return brief(await client.profile.getOwnUsername())
    })

    add(
      'cek_username',
      'Cek ketersediaan username WhatsApp.',
      { username: str('Username tanpa @.') },
      ['username'],
      async ({ username }) => {
        const ownerError = requireOwner()
        if (ownerError) return err(ownerError)
        return brief(await client.profile.checkUsernameAvailability(String(username)))
      }
    )

    add(
      'pasang_username',
      'Pasang username WhatsApp untuk akun ini.',
      { username: str('Username tanpa @.') },
      ['username'],
      async ({ username }) => {
        const ownerError = requireOwner()
        if (ownerError) return err(ownerError)
        const ok = await client.profile.setUsername({ username: String(username), source: 'USER_INPUT' })
        return ok ? 'Username dipasang.' : 'Gagal memasang username.'
      }
    )

    add('hapus_username', 'Hapus username WhatsApp akun ini.', {}, [], async () => {
      const ownerError = requireOwner()
      if (ownerError) return err(ownerError)
      const ok = await client.profile.deleteUsername()
      return ok ? 'Username dihapus.' : 'Gagal menghapus username.'
    })

    add(
      'atur_mode_hilang',
      'Atur pesan hilang default akun (detik, 0 untuk menonaktifkan).',
      { detik: num('Durasi dalam detik.') },
      ['detik'],
      async ({ detik }) => {
        const ownerError = requireOwner()
        if (ownerError) return err(ownerError)
        await client.profile.setDisappearingMode(Math.max(0, Number(detik) || 0))
        return `Mode pesan hilang diatur ke ${Math.max(0, Number(detik) || 0)} detik.`
      }
    )

    add('lihat_privasi', 'Lihat semua pengaturan privasi akun.', {}, [], async () => {
      const ownerError = requireOwner()
      if (ownerError) return err(ownerError)
      return brief(await client.privacy.getPrivacySettings(), 1200)
    })

    add(
      'atur_privasi',
      'Ubah satu pengaturan privasi akun.',
      {
        setting: {
          type: 'string',
          enum: [...PRIVACY_SETTINGS],
          description: 'Nama pengaturan privasi.'
        },
        nilai: str('Nilai, contoh "contacts", "all", "none", "on_standard".')
      },
      ['setting', 'nilai'],
      async ({ setting, nilai }) => {
        const ownerError = requireOwner()
        if (ownerError) return err(ownerError)
        if (!PRIVACY_SETTINGS.has(setting)) return err(`pengaturan tidak dikenal: ${setting}`)
        await client.privacy.setPrivacySetting(setting, nilai)
        return `Privasi ${setting} diatur ke ${nilai}.`
      }
    )

    add('lihat_daftar_blokir', 'Lihat daftar kontak yang diblokir.', {}, [], async () => {
      const ownerError = requireOwner()
      if (ownerError) return err(ownerError)
      const result = await client.privacy.getBlocklist()
      return result.jids?.length ? result.jids.map((jid) => `+${jidToPhone(jid)}`).join(', ') : 'Tidak ada kontak diblokir.'
    })

    for (const [name, description, block] of [
      ['blokir_kontak', 'Blokir kontak.', true],
      ['buka_blokir_kontak', 'Buka blokir kontak.', false]
    ]) {
      add(
        name,
        description,
        { nomor: str('Nomor telepon, contoh 6281234567890.') },
        ['nomor'],
        async ({ nomor }) => {
          const ownerError = requireOwner()
          if (ownerError) return err(ownerError)
          const jid = targetJid(nomor)
          if (!jid) return err('nomor tidak valid.')
          if (block) await client.privacy.blockUser(jid)
          else await client.privacy.unblockUser(jid)
          return block ? `+${jidToPhone(jid)} diblokir.` : `+${jidToPhone(jid)} dibuka blokirnya.`
        }
      )
    }

    add(
      'atur_chat',
      'Atur chat ini: arsip, pin, mute, tanda dibaca, atau kunci. Khusus owner.',
      {
        aksi: {
          type: 'string',
          enum: ['arsip', 'pin', 'mute', 'dibaca', 'kunci'],
          description: 'Jenis pengaturan.'
        },
        aktif: bool('Aktifkan atau matikan.'),
        durasi_jam: num('Khusus mute: lama mute dalam jam (default 8).')
      },
      ['aksi', 'aktif'],
      async ({ aksi, aktif, durasi_jam }) => {
        const ownerError = requireOwner()
        if (ownerError) return err(ownerError)
        if (aksi === 'arsip') await client.chat.setChatArchive(chatJid, Boolean(aktif))
        else if (aksi === 'pin') await client.chat.setChatPin(chatJid, Boolean(aktif))
        else if (aksi === 'dibaca') await client.chat.setChatRead(chatJid, Boolean(aktif))
        else if (aksi === 'kunci') await client.chat.setChatLock(chatJid, Boolean(aktif))
        else if (aksi === 'mute') {
          await client.chat.setChatMute(
            chatJid,
            Boolean(aktif),
            aktif ? Date.now() + Math.max(1, Number(durasi_jam) || 8) * 3600000 : undefined
          )
        } else return err('aksi tidak dikenal.')
        return `Chat: ${aksi} ${aktif ? 'diaktifkan' : 'dimatikan'}.`
      }
    )

    add(
      'buat_grup',
      'Buat grup WhatsApp baru. Khusus owner.',
      {
        subjek: str('Nama grup.'),
        anggota: { type: 'array', items: { type: 'string' }, description: 'Nomor telepon anggota awal.' },
        deskripsi: str('Deskripsi grup (opsional).')
      },
      ['subjek', 'anggota'],
      async ({ subjek, anggota, deskripsi }) => {
        const ownerError = requireOwner()
        if (ownerError) return err(ownerError)
        const jids = (Array.isArray(anggota) ? anggota : []).map(phoneToJid).filter(Boolean)
        if (!jids.length) return err('butuh minimal 1 anggota.')
        const created = await client.group.createGroup(String(subjek).slice(0, 100), jids, {
          ...(deskripsi ? { description: String(deskripsi) } : {})
        })
        return `Grup dibuat: ${created.subject} (${created.jid})`
      }
    )

    add(
      'gabung_grup',
      'Gabung ke grup lewat link undangan. Khusus owner.',
      { link: str('Link undangan atau kode invite.') },
      ['link'],
      async ({ link }) => {
        const ownerError = requireOwner()
        if (ownerError) return err(ownerError)
        const result = await client.group.joinGroupViaLink(extractInviteCode(link))
        return `Status: ${result.status}, grup: ${result.groupJid}`
      }
    )

    add(
      'tinggalkan_grup',
      'Keluar dari grup ini. Khusus owner dan wajib konfirmasi. Gunakan hanya jika owner memintanya.',
      { konfirmasi: str('Isi persis: TINGGALKAN') },
      ['konfirmasi'],
      async ({ konfirmasi }) => {
        const ownerError = requireOwner()
        if (ownerError) return err(ownerError)
        if (!isGroup) return err('bukan grup.')
        if (String(konfirmasi) !== 'TINGGALKAN') return err('konfirmasi tidak cocok. Isi "TINGGALKAN".')
        await client.group.leaveGroup([chatJid])
        return 'Bot keluar dari grup.'
      }
    )
  }

  return tools
}
