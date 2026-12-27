export const NAV_GROUPS = [
  {
    label: 'Utama',
    items: [
      {
        id: 'overview',
        label: 'Beranda',
        icon: 'layout-dashboard',
        description: 'Ringkasan singkat kondisi Celia dan hal yang perlu kamu cek.'
      }
    ]
  },
  {
    label: 'WhatsApp',
    items: [
      {
        id: 'pairing',
        label: 'Sambungkan WhatsApp',
        icon: 'qr-code',
        description: 'Scan QR atau minta kode untuk menautkan WhatsApp Celia.'
      },
      {
        id: 'groups',
        label: 'Grup & Chat',
        icon: 'users',
        description: 'Lihat grup, atur cara Celia menjawab, dan ubah aturan per grup.',
        badgeKey: 'groups'
      },
      {
        id: 'approvals',
        label: 'Perlu Persetujuan',
        icon: 'inbox',
        description: 'Aksi yang menunggu izinmu sebelum dijalankan.',
        badgeKey: 'pending'
      }
    ]
  },
  {
    label: 'Kelola Celia',
    items: [
      {
        id: 'moderation',
        label: 'Moderasi',
        icon: 'shield',
        description: 'Peringatkan, keluarkan, atau atur admin di grup.'
      },
      {
        id: 'messaging',
        label: 'Kirim Pesan',
        icon: 'send',
        description: 'Kirim pesan teks atau stiker sebagai Celia.'
      },
      {
        id: 'persona',
        label: 'Kepribadian Celia',
        icon: 'sparkles',
        description: 'Ubah profil, karakter, contoh obrolan, dan perilaku Celia.'
      }
    ]
  },
  {
    label: 'Lainnya',
    items: [
      {
        id: 'diagnostics',
        label: 'Catatan & Diagnostik',
        icon: 'activity',
        description: 'Lihat topik, tujuan, ingatan, dan aktivitas Celia per chat.'
      },
      {
        id: 'audit',
        label: 'Riwayat Aktivitas',
        icon: 'file-text',
        description: 'Semua aksi yang pernah dilakukan di dashboard dan sistem.'
      },
      {
        id: 'settings',
        label: 'Pengaturan',
        icon: 'settings',
        description: 'Token akses, tema, dan informasi sistem.'
      }
    ]
  }
]

export const VIEW_META = Object.fromEntries(
  NAV_GROUPS.flatMap((group) => group.items).map((item) => [item.id, item])
)

export function getViewMeta(id) {
  return VIEW_META[id] || VIEW_META.overview
}

/**
 * Grup hanya ditampilkan di daftar UI bila metadata penting sudah lengkap:
 * nama grup, jumlah peserta, dan status bot admin. Grup yang hanya berupa ID
 * tanpa info lengkap disembunyikan agar pengguna awam tidak melihat baris kosong.
 */
export function hasCompleteGroupInfo(group) {
  if (!group || typeof group !== 'object') return false
  const subject = String(group.subject || '').trim()
  const participantCount = Number(group.participantCount)
  return (
    Boolean(subject) &&
    Number.isFinite(participantCount) &&
    participantCount > 0 &&
    typeof group.botIsAdmin === 'boolean'
  )
}

export function isChatRowVisible(row) {
  if (!row) return false
  if (!row.isGroup) return true
  return hasCompleteGroupInfo(row.group)
}

export const MODES = [
  {
    value: 'dry-run',
    label: 'Dry-run',
    tone: 'neutral',
    description: 'Celia mencatat keputusan tanpa menjalankan aksi. Aman untuk mencoba.'
  },
  {
    value: 'approve',
    label: 'Perlu approval',
    tone: 'warning',
    description: 'Aksi sensitif menunggu persetujuanmu di halaman Perlu Persetujuan.'
  },
  {
    value: 'auto',
    label: 'Autonomi',
    tone: 'success',
    description: 'Celia menjalankan aksi otomatis sesuai aturan dan izin.'
  }
]

export function modeInfo(mode) {
  return MODES.find((item) => item.value === mode) || MODES[0]
}

export const ADMIN_TOOL_OPTIONS = [
  { value: 'owner+admin', label: 'Pemilik + Admin' },
  { value: 'owner', label: 'Pemilik saja' },
  { value: 'all', label: 'Semua anggota' }
]

export const MODERATION_ACTIONS = [
  {
    value: 'warn',
    label: 'Peringatkan',
    submitLabel: 'Kirim peringatan',
    tone: 'warning',
    icon: 'alert-triangle',
    description: 'Kirim peringatan ke anggota lewat jalur moderasi.'
  },
  {
    value: 'kick',
    label: 'Keluarkan',
    submitLabel: 'Keluarkan anggota',
    tone: 'danger',
    icon: 'user-x',
    description: 'Keluarkan anggota dari grup. Wajib ketik YA.'
  },
  {
    value: 'promote',
    label: 'Jadikan admin',
    submitLabel: 'Jadikan admin',
    tone: 'success',
    icon: 'user-check',
    description: 'Jadikan anggota sebagai admin grup.'
  },
  {
    value: 'demote',
    label: 'Turunkan admin',
    submitLabel: 'Turunkan admin',
    tone: 'warning',
    icon: 'user',
    description: 'Jadikan admin kembali menjadi anggota biasa.'
  }
]

export function moderationActionInfo(action) {
  return (
    MODERATION_ACTIONS.find((item) => item.value === action) || {
      value: action || 'unknown',
      label: action || 'Aksi',
      submitLabel: action || 'Aksi',
      tone: 'neutral',
      icon: 'shield',
      description: ''
    }
  )
}

export const STICKER_EMOTIONS = [
  'senang',
  'lucu',
  'sedih',
  'marah',
  'kaget',
  'kasih sayang',
  'netral'
]

export const PAIRING_STATUS = {
  connected: {
    label: 'Terhubung',
    tone: 'success',
    icon: 'wifi',
    description: 'WhatsApp terhubung dan siap menerima pesan.'
  },
  starting: {
    label: 'Menyiapkan koneksi',
    tone: 'info',
    icon: 'refresh-cw',
    description: 'Koneksi WhatsApp sedang disiapkan. QR akan muncul otomatis.'
  },
  waiting_scan: {
    label: 'Menunggu scan QR',
    tone: 'accent',
    icon: 'qr-code',
    description: 'Scan QR yang tampil di panel QR dari WhatsApp > Perangkat tertaut.'
  },
  waiting_pairing_code: {
    label: 'Menunggu pairing code',
    tone: 'warning',
    icon: 'key',
    description:
      'Masukkan kode pairing 8 digit di WhatsApp > Perangkat tertaut > Tautkan dengan nomor telepon.'
  },
  paired: {
    label: 'Perangkat tertaut',
    tone: 'info',
    icon: 'check-circle',
    description: 'Perangkat tertaut; menunggu sinkronisasi koneksi.'
  },
  disconnected: {
    label: 'Terputus',
    tone: 'warning',
    icon: 'wifi-off',
    description: 'Koneksi WhatsApp terputus sementara. Dashboard akan memperbarui otomatis.'
  },
  logged_out: {
    label: 'Logout',
    tone: 'danger',
    icon: 'alert-triangle',
    description: 'Sesi WhatsApp keluar. Hapus sesi lalu lakukan pairing ulang.'
  }
}

export function pairingInfo(status) {
  return (
    PAIRING_STATUS[status] || {
      label: status || 'Tidak diketahui',
      tone: 'neutral',
      icon: 'circle',
      description: 'Status pairing belum tersedia.'
    }
  )
}

export const PARTICIPANT_ROLES = {
  superadmin: {
    label: 'Superadmin',
    tone: 'danger',
    icon: 'shield-check',
    description: 'Pemilik grup; bisa mengatur admin dan pengaturan grup.'
  },
  admin: {
    label: 'Admin',
    tone: 'warning',
    icon: 'shield',
    description: 'Admin grup; bisa membantu moderasi.'
  },
  member: {
    label: 'Anggota',
    tone: 'neutral',
    icon: 'user',
    description: 'Anggota biasa grup.'
  }
}

export function participantRoleInfo(role) {
  return (
    PARTICIPANT_ROLES[role] || {
      label: role || 'Anggota',
      tone: 'neutral',
      icon: 'user',
      description: 'Peran peserta grup.'
    }
  )
}

export const GROUP_INFO_FLAGS = [
  { key: 'announce', label: 'Hanya admin bisa kirim', trueLabel: 'Aktif', falseLabel: 'Nonaktif' },
  { key: 'restrict', label: 'Hanya admin bisa ubah info', trueLabel: 'Aktif', falseLabel: 'Nonaktif' },
  { key: 'membershipApprovalEnabled', label: 'Persetujuan anggota', trueLabel: 'Aktif', falseLabel: 'Nonaktif' },
  { key: 'noFrequentlyForwarded', label: 'Sembunyikan pesan diteruskan', trueLabel: 'Aktif', falseLabel: 'Nonaktif' },
  { key: 'allowAdminReports', label: 'Laporan admin', trueLabel: 'Aktif', falseLabel: 'Nonaktif' },
  { key: 'autoAddDisabled', label: 'Auto-add dinonaktifkan', trueLabel: 'Ya', falseLabel: 'Tidak' },
  { key: 'groupHistory', label: 'Group history', trueLabel: 'Aktif', falseLabel: 'Nonaktif' },
  { key: 'groupSafetyCheck', label: 'Group safety check', trueLabel: 'Aktif', falseLabel: 'Nonaktif' },
  { key: 'participantLabelEnabled', label: 'Label peserta', trueLabel: 'Aktif', falseLabel: 'Nonaktif' },
  { key: 'limitSharingEnabled', label: 'Batas berbagi', trueLabel: 'Aktif', falseLabel: 'Nonaktif' },
  { key: 'incognito', label: 'Incognito', trueLabel: 'Aktif', falseLabel: 'Nonaktif' },
  { key: 'capi', label: 'CAPI', trueLabel: 'Aktif', falseLabel: 'Nonaktif' },
  { key: 'support', label: 'Grup support', trueLabel: 'Ya', falseLabel: 'Tidak' },
  { key: 'suspended', label: 'Ditangguhkan', trueLabel: 'Ya', falseLabel: 'Tidak' },
  { key: 'isParentGroup', label: 'Grup induk', trueLabel: 'Ya', falseLabel: 'Tidak' },
  { key: 'isClosedCommunity', label: 'Komunitas tertutup', trueLabel: 'Ya', falseLabel: 'Tidak' },
  { key: 'defaultSubgroup', label: 'Subgrup default', trueLabel: 'Ya', falseLabel: 'Tidak' },
  { key: 'generalSubgroup', label: 'Subgrup umum', trueLabel: 'Ya', falseLabel: 'Tidak' },
  { key: 'hiddenSubgroup', label: 'Subgrup tersembunyi', trueLabel: 'Ya', falseLabel: 'Tidak' },
  { key: 'allowNonAdminSubGroupCreation', label: 'Subgrup oleh non-admin', trueLabel: 'Boleh', falseLabel: 'Tidak' }
]

export const GROUP_MODES = [
  { key: 'memberAddMode', label: 'Tambah anggota' },
  { key: 'memberLinkMode', label: 'Tautkan anggota' },
  { key: 'memberShareGroupHistoryMode', label: 'Bagikan group history' }
]

export const SESSION_FACTS = [
  { key: 'connected', label: 'WhatsApp tersambung', trueLabel: 'Ya', falseLabel: 'Tidak' },
  { key: 'registered', label: 'Sudah terdaftar', trueLabel: 'Ya', falseLabel: 'Tidak' },
  { key: 'authenticated', label: 'Sudah login', trueLabel: 'Ya', falseLabel: 'Tidak' },
  { key: 'hasCredentials', label: 'Sesi tersimpan', trueLabel: 'Ya', falseLabel: 'Tidak' },
  { key: 'canLogout', label: 'Bisa logout', trueLabel: 'Ya', falseLabel: 'Tidak' }
]

const ACTION_LABELS = {
  'dashboard-pause': 'Celia dijeda',
  'dashboard-resume': 'Celia dilanjutkan',
  'dashboard-set-mode-global': 'Mode global diubah',
  'dashboard-set-mode': 'Mode grup diubah',
  'dashboard-set-group-settings': 'Ubah pengaturan grup',
  'dashboard-reset-group-settings': 'Reset pengaturan grup',
  'dashboard-reset-usage': 'Reset pemakaian token',
  'dashboard-approve-pending': 'Setujui permintaan',
  'dashboard-reject-pending': 'Tolak permintaan',
  'dashboard-moderation-warn': 'Moderasi: peringatkan',
  'dashboard-moderation-kick': 'Moderasi: keluarkan anggota',
  'dashboard-moderation-promote': 'Moderasi: jadikan admin',
  'dashboard-moderation-demote': 'Moderasi: turunkan admin',
  'dashboard-send-message': 'Kirim pesan manual',
  'dashboard-send-sticker': 'Kirim stiker manual',
  'dashboard-forget-chat': 'Lupakan chat',
  'dashboard-session-reconnect': 'Reconnect WhatsApp',
  'dashboard-session-disconnect': 'Putuskan WhatsApp',
  'dashboard-session-logout': 'Logout perangkat WhatsApp',
  'dashboard-session-reset': 'Reset sesi WhatsApp',
  'dashboard-sync-groups': 'Sinkronkan daftar grup',
  'dashboard-save-persona': 'Simpan persona',
  'dashboard-reload-persona': 'Muat ulang persona',
  'moderation-warn': 'Moderasi: peringatkan',
  'moderation-kick': 'Moderasi: keluarkan anggota',
  'moderation-promote': 'Moderasi: jadikan admin',
  'moderation-demote': 'Moderasi: turunkan admin',
  warn: 'Peringatan dikirim',
  kick: 'Anggota dikeluarkan',
  promote: 'Dijadikan admin',
  demote: 'Admin diturunkan',
  'request-warn': 'Minta persetujuan peringatan',
  'request-kick': 'Minta persetujuan pengeluaran anggota',
  'request-promote': 'Minta persetujuan jadikan admin',
  'request-demote': 'Minta persetujuan turunkan admin',
  'would-warn': 'Rencana peringatan (dry-run)',
  'would-kick': 'Rencana keluarkan anggota (dry-run)',
  'would-promote': 'Rencana jadikan admin (dry-run)',
  'would-demote': 'Rencana turunkan admin (dry-run)',
  'approve-warn': 'Setujui peringatan',
  'approve-kick': 'Setujui pengeluaran anggota',
  'approve-promote': 'Setujui jadikan admin',
  'approve-demote': 'Setujui turunkan admin',
  'reject-warn': 'Tolak peringatan',
  'reject-kick': 'Tolak pengeluaran anggota',
  'reject-promote': 'Tolak jadikan admin',
  'reject-demote': 'Tolak turunkan admin',
  'denied-warn': 'Ditolak: peringatan',
  'denied-kick': 'Ditolak: keluarkan anggota',
  'denied-promote': 'Ditolak: jadikan admin',
  'denied-demote': 'Ditolak: turunkan admin',
  'security-signal': 'Sinyal keamanan',
  'read-daftar_anggota': 'Baca daftar anggota',
  'read-cek_strike': 'Cek peringatan anggota',
  'read-info_akun': 'Lihat info akun'
}

export function actionLabel(action) {
  const raw = String(action || '').trim()
  if (!raw) return '—'
  if (ACTION_LABELS[raw]) return ACTION_LABELS[raw]
  const cleaned = raw.replace(/^dashboard-/, '').replace(/[_-]+/g, ' ').trim()
  return cleaned ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1) : '—'
}

export function actionCategory(action) {
  const raw = String(action || '').toLowerCase()
  if (raw.startsWith('dashboard-session-')) return 'session'
  if (raw.includes('persona')) return 'persona'
  if (raw.startsWith('dashboard-')) return 'dashboard'
  if (raw.includes('moderation') || /^(warn|kick|promote|demote)\b/.test(raw)) {
    return 'moderation'
  }
  return 'other'
}

export function actionTone(action, detail = '') {
  if (/^gagal\b/i.test(String(detail || '').trim())) return 'danger'
  const raw = String(action || '')
  if (raw.startsWith('would-')) return 'neutral'
  if (raw.startsWith('denied-')) return 'danger'
  if (
    raw.includes('kick') ||
    raw.includes('logout') ||
    raw.includes('session-reset') ||
    raw.includes('reset-session')
  ) {
    return 'danger'
  }
  if (raw.includes('promote') || raw.includes('approve')) return 'success'
  if (
    raw.includes('warn') ||
    raw.includes('reject') ||
    raw.includes('request') ||
    raw.includes('reset') ||
    raw.includes('disconnect') ||
    raw.includes('reconnect')
  ) {
    return 'warning'
  }
  return 'accent'
}
