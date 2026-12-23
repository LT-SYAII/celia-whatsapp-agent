/**
 * Policy konstan untuk cognitive engine.
 * Daftar tool berisiko tinggi dipakai sebagai lapisan konservatif tambahan;
 * otorisasi sebenarnya tetap dilakukan di authz.js, tools.js, dan Moderator.
 */

export const HIGH_RISK_TOOLS = Object.freeze(
  new Set([
    'keluarkan_member',
    'jadikan_admin',
    'cabut_admin',
    'tambah_member',
    'cabut_link_undangan',
    'setujui_gabung',
    'tolak_gabung',
    'ubah_subjek_grup',
    'ubah_deskripsi_grup',
    'kunci_grup',
    'batasi_info_grup',
    'atur_pesan_hilang_grup',
    'ubah_nama_bot',
    'ubah_status_teks',
    'pasang_username',
    'hapus_username',
    'atur_mode_hilang',
    'atur_privasi',
    'blokir_kontak',
    'buka_blokir_kontak',
    'atur_chat',
    'buat_grup',
    'gabung_grup',
    'tinggalkan_grup'
  ])
)

export const READ_INFO_TOOLS = Object.freeze(
  new Set([
    'info_grup',
    'daftar_anggota',
    'cek_strike',
    'lihat_profil',
    'lihat_status_teks',
    'info_bisnis',
    'lihat_mode_hilang',
    'daftar_grup',
    'info_undangan_grup',
    'info_akun'
  ])
)

export function isHighRiskTool(toolName) {
  return HIGH_RISK_TOOLS.has(String(toolName ?? ''))
}

export function isReadInfoTool(toolName) {
  return READ_INFO_TOOLS.has(String(toolName ?? ''))
}

export const FORBIDDEN_ARG_KEYS = Object.freeze(['__proto__', 'constructor', 'prototype'])
