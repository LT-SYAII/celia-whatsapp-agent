/**
 * Kebijakan akses grup WhatsApp.
 *
 * Memisahkan hak:
 * - menerima & memproses pesan
 * - membalas
 * - memulai interaksi (inisiatif sosial)
 * - memakai tools (tetap butuh otorisasi role/tool di authz.js + tools.js)
 * - mengubah konfigurasi (hanya owner lewat owner-control)
 * - melakukan tindakan administratif (hanya lewat Moderator + approval)
 *
 * Mode:
 * - "invited" (default): Celia boleh menerima & membalas di grup tempat ia
 *   diundang, kecuali chat ada di blockList. Inisiatif tetap dibatasi
 *   SocialInitiativeEngine/rate limit.
 * - "allowlist": hanya grup yang tercantum di allowList (fail-closed, sama
 *   seperti perilaku Phase 2).
 */

import { normalizeJid } from './util.js'

export const GROUP_ACCESS_MODES = Object.freeze(['invited', 'allowlist'])

const deny = (reason, mode = 'denied', extra = {}) => ({
  mode,
  reason,
  explicitAllowlist: false,
  canReceiveMessages: false,
  canReply: false,
  canInitiate: false,
  canUseTools: false,
  canChangeConfig: false,
  canAdmin: false,
  ...extra
})

/**
 * @param {object} options
 * @param {string} options.chatJid
 * @param {boolean} [options.isGroup]
 * @param {'invited'|'allowlist'} [options.accessMode]
 * @param {string[]} [options.allowList]
 * @param {string[]} [options.blockList]
 */
export function evaluateGroupAccess({
  chatJid,
  isGroup = true,
  accessMode = 'invited',
  allowList = [],
  blockList = []
} = {}) {
  const target = normalizeJid(chatJid)
  if (!target) return deny('chat JID tidak valid')
  const blocked = [...(blockList || [])].map(normalizeJid).filter(Boolean)
  if (blocked.includes(target)) return deny('chat ada di blockList')
  const allowed = [...(allowList || [])].map(normalizeJid).filter(Boolean)
  const mode = accessMode === 'allowlist' ? 'allowlist' : 'invited'

  if (!isGroup) {
    return {
      mode: 'dm',
      reason: 'percakapan pribadi',
      explicitAllowlist: false,
      canReceiveMessages: true,
      canReply: true,
      canInitiate: true,
      canUseTools: true,
      canChangeConfig: false,
      canAdmin: false
    }
  }

  if (mode === 'allowlist') {
    if (!allowed.length) return deny('groups.allowList kosong (fail-closed)', mode)
    if (!allowed.includes(target)) return deny('grup tidak ada di groups.allowList', mode)
  }

  const explicitAllowlist = allowed.includes(target)
  return {
    mode,
    reason:
      mode === 'allowlist'
        ? 'tercantum di groups.allowList'
        : 'grup tempat Celia diundang (mode invited)',
    explicitAllowlist,
    canReceiveMessages: true,
    canReply: true,
    canInitiate: true,
    // Hak memakai tool tetap harus melewati buildAgentTools (role) dan handler.
    canUseTools: true,
    canChangeConfig: false,
    canAdmin: false
  }
}
