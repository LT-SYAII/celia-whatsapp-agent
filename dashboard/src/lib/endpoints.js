/**
 * Daftar endpoint API lokal dashboard untuk ditampilkan di halaman Pengaturan.
 * Key unik setiap baris adalah `${method} ${path}`; jangan pernah memakai path
 * saja karena GET dan POST bisa berbagi path yang sama (mis. /api/persona).
 */
export const DASHBOARD_ENDPOINTS = Object.freeze([
  { method: 'GET', path: '/api/status', label: 'Status bot, sesi, persona, operasional' },
  { method: 'GET', path: '/api/pairing', label: 'QR/pairing code (UI-only)' },
  { method: 'POST', path: '/api/pairing/request-code', label: 'Minta pairing code' },
  { method: 'GET', path: '/api/group?chatJid=', label: 'Metadata grup lengkap' },
  { method: 'GET', path: '/api/persona', label: 'Baca persona & config.persona' },
  { method: 'POST', path: '/api/persona', label: 'Simpan persona (JSON + token header)' },
  { method: 'POST', path: '/api/control', label: 'Aksi kontrol + kontrol sesi' },
  { method: 'GET', path: '/api/pending', label: 'Antrean approval' },
  { method: 'GET', path: '/api/diagnostics?chatJid=', label: 'Diagnostik per chat' },
  { method: 'GET', path: '/api/audit?limit=', label: 'Audit log 1–200 baris' }
])

export function endpointKey(row) {
  return `${row?.method || ''} ${row?.path || ''}`
}
