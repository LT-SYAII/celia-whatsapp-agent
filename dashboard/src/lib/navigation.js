export const NAV_GROUPS = [
  {
    label: 'Ikhtisar',
    items: [
      {
        id: 'overview',
        label: 'Overview',
        icon: 'layout-dashboard',
        description: 'Ringkasan kesehatan bot, koneksi, dan anggaran token.'
      }
    ]
  },
  {
    label: 'WhatsApp',
    items: [
      {
        id: 'pairing',
        label: 'Pairing WhatsApp',
        icon: 'qr-code',
        description: 'QR dan pairing code langsung dari website.'
      },
      {
        id: 'groups',
        label: 'Grup & Chat',
        icon: 'users',
        description: 'Kelola mode, otonomi, aturan, dan daftar khusus per grup.',
        badgeKey: 'groups'
      },
      {
        id: 'approvals',
        label: 'Approval',
        icon: 'inbox',
        description: 'Tinjau aksi moderasi yang menunggu persetujuan owner.',
        badgeKey: 'pending'
      }
    ]
  },
  {
    label: 'Operasional',
    items: [
      {
        id: 'moderation',
        label: 'Moderasi',
        icon: 'shield',
        description: 'Warn, kick, promote, dan demote lewat jalur Moderator.'
      },
      {
        id: 'messaging',
        label: 'Kirim Pesan',
        icon: 'send',
        description: 'Kirim pesan teks atau stiker manual sebagai Celia.'
      },
      {
        id: 'diagnostics',
        label: 'Diagnostik',
        icon: 'activity',
        description: 'State diri, topik, goals, strategi, refleksi, dan inisiatif.'
      }
    ]
  },
  {
    label: 'Persona',
    items: [
      {
        id: 'persona',
        label: 'Persona Celia',
        icon: 'sparkles',
        description:
          'Edit profil, karakter, contoh percakapan, dan konfigurasi persona tanpa terminal.'
      }
    ]
  },
  {
    label: 'Sistem',
    items: [
      {
        id: 'audit',
        label: 'Audit Log',
        icon: 'file-text',
        description: 'Jejak aksi owner dan sistem yang sudah diredaksi.'
      },
      {
        id: 'settings',
        label: 'Pengaturan',
        icon: 'settings',
        description: 'Token akses, tema, polling, dan batas keamanan dashboard.'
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

export const MODES = [
  {
    value: 'dry-run',
    label: 'Dry-run',
    tone: 'neutral',
    description: 'Catat keputusan tanpa mengeksekusi aksi.'
  },
  {
    value: 'approve',
    label: 'Perlu approval',
    tone: 'warning',
    description: 'Aksi sensitif masuk antrean approval owner.'
  },
  {
    value: 'auto',
    label: 'Autonomi',
    tone: 'success',
    description: 'Eksekusi otomatis sesuai aturan & otorisasi.'
  }
]

export function modeInfo(mode) {
  return MODES.find((item) => item.value === mode) || MODES[0]
}

export const ADMIN_TOOL_OPTIONS = [
  { value: 'owner+admin', label: 'Owner + Admin' },
  { value: 'owner', label: 'Owner saja' },
  { value: 'all', label: 'Semua anggota' }
]

export const MODERATION_ACTIONS = [
  {
    value: 'warn',
    label: 'Warn',
    tone: 'warning',
    icon: 'alert-triangle',
    description: 'Kirim peringatan ke anggota lewat jalur Moderator.'
  },
  {
    value: 'kick',
    label: 'Kick',
    tone: 'danger',
    icon: 'user-x',
    description: 'Keluarkan anggota dari grup. Wajib konfirmasi ketik YA.'
  },
  {
    value: 'promote',
    label: 'Promote',
    tone: 'success',
    icon: 'user-check',
    description: 'Jadikan anggota sebagai admin grup.'
  },
  {
    value: 'demote',
    label: 'Demote',
    tone: 'warning',
    icon: 'user',
    description: 'Turunkan admin grup menjadi anggota biasa.'
  }
]

export function moderationActionInfo(action) {
  return (
    MODERATION_ACTIONS.find((item) => item.value === action) || {
      value: action || 'unknown',
      label: action || 'Aksi',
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
  { key: 'connected', label: 'Terhubung', trueLabel: 'Ya', falseLabel: 'Tidak' },
  { key: 'registered', label: 'Terdaftar', trueLabel: 'Ya', falseLabel: 'Tidak' },
  { key: 'authenticated', label: 'Terautentikasi', trueLabel: 'Ya', falseLabel: 'Tidak' },
  { key: 'hasCredentials', label: 'Kredensial tersimpan', trueLabel: 'Ya', falseLabel: 'Tidak' },
  { key: 'canLogout', label: 'Bisa logout', trueLabel: 'Ya', falseLabel: 'Tidak' }
]

const ACTION_LABELS = {
  'dashboard-pause': 'Pause Celia',
  'dashboard-resume': 'Resume Celia',
  'dashboard-set-mode-global': 'Ubah mode global',
  'dashboard-set-mode': 'Ubah mode grup',
  'dashboard-set-group-settings': 'Ubah pengaturan grup',
  'dashboard-reset-group-settings': 'Reset pengaturan grup',
  'dashboard-reset-usage': 'Reset pemakaian token',
  'dashboard-approve-pending': 'Setujui approval',
  'dashboard-reject-pending': 'Tolak approval',
  'dashboard-moderation-warn': 'Moderasi: warn',
  'dashboard-moderation-kick': 'Moderasi: kick',
  'dashboard-moderation-promote': 'Moderasi: promote',
  'dashboard-moderation-demote': 'Moderasi: demote',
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
  'moderation-warn': 'Moderasi: warn',
  'moderation-kick': 'Moderasi: kick',
  'moderation-promote': 'Moderasi: promote',
  'moderation-demote': 'Moderasi: demote'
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
  if (
    raw.includes('kick') ||
    raw.includes('logout') ||
    raw.includes('session-reset') ||
    raw.includes('reset-session')
  ) {
    return 'danger'
  }
  if (raw.includes('promote')) return 'success'
  if (
    raw.includes('warn') ||
    raw.includes('reject') ||
    raw.includes('reset') ||
    raw.includes('disconnect') ||
    raw.includes('reconnect')
  ) {
    return 'warning'
  }
  return 'accent'
}
