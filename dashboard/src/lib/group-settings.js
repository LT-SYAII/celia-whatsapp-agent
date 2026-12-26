import { ADMIN_TOOL_OPTIONS, MODES } from './navigation.js'

export function splitList(value) {
  const items = String(value || '')
    .split(/[\n,]+/)
    .map((item) => item.trim())
    .filter(Boolean)
  return [...new Set(items)]
}

/**
 * Bentuk draft editor dari pengaturan efektif yang dikirim backend.
 * Default mengikuti handler dashboard-control.js agar UI dan validasi backend konsisten.
 */
export function buildGroupEdit(effective) {
  if (!effective) return null
  const autonomy = effective.autonomy || {}
  const rules = effective.rules || {}
  return {
    mode: effective.mode || 'dry-run',
    conversationEnabled: effective.conversationEnabled !== false,
    stickerOnEveryReply: effective.stickerOnEveryReply === true,
    stickerReplyToSticker: effective.stickerReplyToSticker !== false,
    groupAdminTools: effective.groupAdminTools || 'owner+admin',
    autonomy: {
      enabled: autonomy.enabled !== false,
      minIntervalSec: Number(autonomy.minIntervalSec ?? 45),
      maxRepliesPerHour: Number(autonomy.maxRepliesPerHour ?? 12),
      mediaChance: Number(autonomy.mediaChance ?? 0.25),
      stickerOnlyChance: Number(autonomy.stickerOnlyChance ?? 0.35)
    },
    rules: {
      links: Number(rules.links ?? 1),
      badWords: Number(rules.badWords ?? 1),
      flood: Number(rules.flood ?? 2),
      maxMessagesPerMinute: Number(rules.maxMessagesPerMinute ?? 10)
    },
    allowedLinkDomains: (effective.allowedLinkDomains || []).join(', '),
    badWords: (effective.badWords || []).join(', '),
    whitelist: (effective.whitelist || []).join(', ')
  }
}

export function buildGroupSettingsPayload(edit) {
  if (!edit) return null
  return {
    mode: edit.mode,
    conversationEnabled: Boolean(edit.conversationEnabled),
    stickerOnEveryReply: Boolean(edit.stickerOnEveryReply),
    stickerReplyToSticker: Boolean(edit.stickerReplyToSticker),
    groupAdminTools: edit.groupAdminTools,
    autonomy: {
      enabled: Boolean(edit.autonomy.enabled),
      minIntervalSec: Number(edit.autonomy.minIntervalSec),
      maxRepliesPerHour: Number(edit.autonomy.maxRepliesPerHour),
      mediaChance: Number(edit.autonomy.mediaChance),
      stickerOnlyChance: Number(edit.autonomy.stickerOnlyChance)
    },
    rules: {
      links: Number(edit.rules.links),
      badWords: Number(edit.rules.badWords),
      flood: Number(edit.rules.flood),
      maxMessagesPerMinute: Number(edit.rules.maxMessagesPerMinute)
    },
    allowedLinkDomains: splitList(edit.allowedLinkDomains),
    badWords: splitList(edit.badWords),
    whitelist: splitList(edit.whitelist)
  }
}

function numericError(label, raw, min, max) {
  if (raw === '' || raw === null || raw === undefined) {
    return `${label} wajib diisi (${min}–${max}).`
  }
  const num = Number(raw)
  if (!Number.isFinite(num) || num < min || num > max) {
    return `${label} harus angka ${min}–${max}.`
  }
  return ''
}

/**
 * Validasi cepat sisi klien agar pengalaman edit lebih jelas.
 * Backend tetap sumber kebenaran dan memvalidasi ulang semua field.
 */
export function validateGroupEdit(edit) {
  if (!edit?.autonomy || !edit?.rules) return 'Data pengaturan grup belum lengkap.'
  if (!MODES.some((item) => item.value === edit.mode)) return 'Mode grup tidak valid.'
  if (!ADMIN_TOOL_OPTIONS.some((item) => item.value === edit.groupAdminTools)) {
    return 'Group admin tools tidak valid.'
  }
  const checks = [
    ['autonomy.minIntervalSec', 'autonomy.minIntervalSec', edit.autonomy.minIntervalSec, 0, 86400],
    [
      'autonomy.maxRepliesPerHour',
      'autonomy.maxRepliesPerHour',
      edit.autonomy.maxRepliesPerHour,
      1,
      1000
    ],
    ['autonomy.mediaChance', 'autonomy.mediaChance', edit.autonomy.mediaChance, 0, 1],
    [
      'autonomy.stickerOnlyChance',
      'autonomy.stickerOnlyChance',
      edit.autonomy.stickerOnlyChance,
      0,
      1
    ],
    ['rules.links', 'rules.links', edit.rules.links, 0, 100],
    ['rules.badWords', 'rules.badWords', edit.rules.badWords, 0, 100],
    ['rules.flood', 'rules.flood', edit.rules.flood, 0, 100],
    [
      'rules.maxMessagesPerMinute',
      'rules.maxMessagesPerMinute',
      edit.rules.maxMessagesPerMinute,
      1,
      1000
    ]
  ]
  for (const [label, , value, min, max] of checks) {
    const error = numericError(label, value, min, max)
    if (error) return error
  }
  const listChecks = [
    ['allowedLinkDomains', edit.allowedLinkDomains, 50],
    ['badWords', edit.badWords, 200],
    ['whitelist', edit.whitelist, 200]
  ]
  for (const [label, value, maxItems] of listChecks) {
    if (splitList(value).length > maxItems) {
      return `${label} maksimal ${maxItems} item.`
    }
  }
  return ''
}
