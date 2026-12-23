import { normalizeJid, sameUser } from './util.js'

/**
 * Peran peminta yang ditentukan dari event/socket, bukan dari keputusan LLM.
 * @returns {'owner'|'admin'|'member'|'unknown'}
 */
export function resolveRequesterRole({ metadata = null, senderJid = null, ownerNumbers = [] } = {}) {
  if (!senderJid) return 'unknown'
  if (ownerNumbers.some((number) => sameUser(senderJid, number))) return 'owner'

  const target = normalizeJid(senderJid)
  if (!target) return 'unknown'

  for (const participant of metadata?.participants || []) {
    const variants = [participant.phoneNumber, participant.jid, participant.lid]
      .map(normalizeJid)
      .filter(Boolean)
    if (
      variants.includes(target) &&
      (participant.isAdmin || participant.isSuperAdmin)
    ) {
      return 'admin'
    }
  }
  return 'member'
}

/**
 * Apakah peran ini boleh memakai tool admin/pengaturan grup.
 * Diatur oleh config moderation.groupAdminTools:
 * - "owner+admin" (default): owner dan admin grup
 * - "owner": hanya owner
 * - "all": siapa saja (tidak disarankan)
 */
export function canUseGroupAdminTools(role, setting = 'owner+admin') {
  if (setting === 'all') return true
  if (setting === 'owner') return role === 'owner'
  return role === 'owner' || role === 'admin'
}

/**
 * Group allowlist bersifat fail-closed: grup hanya diproses jika JID-nya
 * tercantum eksplisit di allowList. Daftar kosong berarti tidak ada grup
 * yang diizinkan (bukan "semua grup").
 * @param {string} chatJid
 * @param {Iterable<string>} allowList
 * @returns {boolean}
 */
export function isGroupAllowed(chatJid, allowList = []) {
  const target = normalizeJid(chatJid)
  if (!target) return false
  const allowed = [...(allowList || [])].map((jid) => normalizeJid(jid)).filter(Boolean)
  if (!allowed.length) return false
  return allowed.includes(target)
}

export function describeRole(role) {
  if (role === 'owner') return 'owner'
  if (role === 'admin') return 'admin grup'
  if (role === 'member') return 'member biasa'
  return 'tidak dikenal'
}
