import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  auditDetailFailed,
  clampPercent,
  formatNumber,
  formatRatio,
  isGroupJid,
  isValidPhone,
  jidKindLabel,
  makeAuditFilename,
  normalizePhone,
  resolveMemberJidPreview,
  relativeMs,
  relativeSeconds
} from '../dashboard/src/lib/format.js'
import {
  MODERATION_ACTIONS,
  MODES,
  NAV_GROUPS,
  PAIRING_STATUS,
  VIEW_META,
  actionCategory,
  actionLabel,
  actionTone,
  getViewMeta,
  modeInfo,
  moderationActionInfo,
  pairingInfo
} from '../dashboard/src/lib/navigation.js'
import {
  buildGroupEdit,
  buildGroupSettingsPayload,
  splitList,
  validateGroupEdit
} from '../dashboard/src/lib/group-settings.js'
import { ICONS } from '../dashboard/src/lib/icons.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dashboard', 'src', 'lib')

function svelteFiles(dir) {
  const out = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...svelteFiles(full))
    else if (entry.name.endsWith('.svelte')) out.push(full)
  }
  return out
}

test('format helper dashboard: nomor, JID, angka, waktu, audit', () => {
  assert.equal(normalizePhone('0812-3456-789'), '628123456789')
  assert.equal(normalizePhone('+62 812 3456 789'), '628123456789')
  assert.equal(normalizePhone('8123456789'), '628123456789')
  assert.equal(isValidPhone('08123456789'), true)
  assert.equal(isValidPhone('628123456789'), true)
  assert.equal(isValidPhone('12345'), false)
  assert.equal(isValidPhone(''), false)

  assert.equal(isGroupJid('120363000000000001@g.us'), true)
  assert.equal(isGroupJid('628123@s.whatsapp.net'), false)
  assert.equal(jidKindLabel('120363000000000001@g.us'), 'Grup')
  assert.equal(jidKindLabel('628123@s.whatsapp.net'), 'Kontak')
  assert.equal(jidKindLabel('12345@lid'), 'Linked ID')
  assert.equal(resolveMemberJidPreview('628123456789'), '628123456789@s.whatsapp.net')
  assert.equal(resolveMemberJidPreview('628123456789@lid'), '628123456789@lid')
  assert.equal(resolveMemberJidPreview(''), '')

  assert.equal(formatNumber(1500), '1.500')
  assert.equal(formatNumber(null), '—')
  assert.equal(formatRatio(0.6), '60%')
  assert.equal(formatRatio(1.5), '100%')
  assert.equal(formatRatio(null), '—')
  assert.equal(clampPercent(-5), 0)
  assert.equal(clampPercent(150), 100)
  assert.equal(clampPercent('x'), 0)

  assert.equal(relativeSeconds(997, 1_000_000), 'baru saja')
  assert.equal(relativeSeconds(900, 1_000_000), '1 mnt lalu')
  assert.equal(relativeMs(0, 120_000), '2 mnt lalu')
  assert.equal(relativeMs(null), '—')
  assert.equal(auditDetailFailed('gagal: koneksi'), true)
  assert.equal(auditDetailFailed('berhasil'), false)
  assert.equal(makeAuditFilename(new Date(2026, 11, 26, 9, 5)), 'celia-audit-20261226-0905.json')
})

test('navigation metadata dashboard lengkap dan aman fallback', () => {
  const navIds = NAV_GROUPS.flatMap((group) => group.items.map((item) => item.id))
  assert.deepEqual(navIds, Object.keys(VIEW_META))
  assert.equal(getViewMeta('tidak-ada').id, 'overview')
  assert.equal(getViewMeta('audit').id, 'audit')
  assert.deepEqual(MODES.map((item) => item.value), ['dry-run', 'approve', 'auto'])
  assert.equal(modeInfo('auto').label, 'Autonomi')
  assert.equal(modeInfo('aneh').value, 'dry-run')

  assert.equal(actionLabel('dashboard-set-group-settings'), 'Ubah pengaturan grup')
  assert.equal(actionLabel('dashboard-aksi-baru'), 'Aksi baru')
  assert.equal(actionLabel(''), '—')
  assert.equal(actionCategory('dashboard-pause'), 'dashboard')
  assert.equal(actionCategory('moderation-kick'), 'moderation')
  assert.equal(actionCategory('warn'), 'moderation')
  assert.equal(actionCategory('other-event'), 'other')
  assert.equal(actionTone('dashboard-moderation-kick'), 'danger')
  assert.equal(actionTone('moderation-warn', 'gagal: x'), 'danger')
  assert.equal(actionTone('dashboard-pause'), 'accent')
  assert.equal(moderationActionInfo('tidak-ada').value, 'tidak-ada')
  assert.equal(pairingInfo('connected').tone, 'success')
  assert.equal(pairingInfo('tidak-ada').tone, 'neutral')
})

test('editor pengaturan grup: bentuk draft, payload, validasi', () => {
  assert.equal(validateGroupEdit(null), 'Data pengaturan grup belum lengkap.')

  const defaults = buildGroupEdit({})
  assert.equal(defaults.mode, 'dry-run')
  assert.equal(defaults.conversationEnabled, true)
  assert.equal(defaults.stickerOnEveryReply, false)
  assert.equal(defaults.stickerReplyToSticker, true)
  assert.equal(defaults.groupAdminTools, 'owner+admin')
  assert.deepEqual(defaults.autonomy, {
    enabled: true,
    minIntervalSec: 45,
    maxRepliesPerHour: 12,
    mediaChance: 0.25,
    stickerOnlyChance: 0.35
  })
  assert.deepEqual(defaults.rules, {
    links: 1,
    badWords: 1,
    flood: 2,
    maxMessagesPerMinute: 10
  })
  assert.equal(validateGroupEdit(defaults), '')

  const edit = buildGroupEdit({
    mode: 'approve',
    conversationEnabled: false,
    stickerOnEveryReply: true,
    stickerReplyToSticker: false,
    groupAdminTools: 'owner',
    autonomy: {
      enabled: false,
      minIntervalSec: 0,
      maxRepliesPerHour: 1,
      mediaChance: 0,
      stickerOnlyChance: 1
    },
    rules: { links: 0, badWords: 10, flood: 2, maxMessagesPerMinute: 5 },
    allowedLinkDomains: ['a.com', 'b.com'],
    badWords: ['kata'],
    whitelist: ['628123']
  })
  assert.equal(edit.allowedLinkDomains, 'a.com, b.com')
  assert.equal(edit.badWords, 'kata')
  assert.equal(edit.whitelist, '628123')
  assert.equal(validateGroupEdit(edit), '')

  const payload = buildGroupSettingsPayload({
    ...edit,
    allowedLinkDomains: 'a.com, b.com\nb.com',
    badWords: 'satu, dua'
  })
  assert.deepEqual(payload.allowedLinkDomains, ['a.com', 'b.com'])
  assert.deepEqual(payload.badWords, ['satu', 'dua'])
  assert.equal(payload.conversationEnabled, false)
  assert.equal(payload.autonomy.mediaChance, 0)
  assert.equal(payload.rules.maxMessagesPerMinute, 5)
  assert.equal(typeof payload.rules.links, 'number')
  assert.deepEqual(splitList('a, b\n\na'), ['a', 'b'])

  assert.match(validateGroupEdit({ ...edit, mode: 'aneh' }), /Mode grup/)
  assert.match(validateGroupEdit({ ...edit, groupAdminTools: 'admin' }), /Group admin tools/)
  assert.match(
    validateGroupEdit({
      ...edit,
      autonomy: { ...edit.autonomy, minIntervalSec: -1 }
    }),
    /autonomy\.minIntervalSec/
  )
  assert.match(
    validateGroupEdit({ ...edit, autonomy: { ...edit.autonomy, mediaChance: 1.5 } }),
    /autonomy\.mediaChance/
  )
  assert.match(
    validateGroupEdit({ ...edit, autonomy: { ...edit.autonomy, maxRepliesPerHour: '' } }),
    /autonomy\.maxRepliesPerHour/
  )
  assert.match(
    validateGroupEdit({ ...edit, rules: { ...edit.rules, maxMessagesPerMinute: 0 } }),
    /rules\.maxMessagesPerMinute/
  )
  assert.match(
    validateGroupEdit({
      ...edit,
      badWords: Array.from({ length: 201 }, (_, index) => `k${index}`).join(',')
    }),
    /badWords maksimal 200/
  )
  assert.match(
    validateGroupEdit({
      ...edit,
      allowedLinkDomains: Array.from({ length: 51 }, (_, index) => `d${index}.com`).join(',')
    }),
    /allowedLinkDomains maksimal 50/
  )
})

test('ikon dashboard tersedia untuk semua navigasi dan ikon literal Svelte', () => {
  const referenced = new Set()
  for (const group of NAV_GROUPS) {
    for (const item of group.items) referenced.add(item.icon)
  }
  for (const item of MODERATION_ACTIONS) referenced.add(item.icon)
  for (const item of Object.values(PAIRING_STATUS)) referenced.add(item.icon)
  for (const icon of referenced) {
    assert.equal(typeof ICONS[icon], 'string', `ikon navigasi hilang: ${icon}`)
  }

  for (const file of svelteFiles(ROOT)) {
    const source = fs.readFileSync(file, 'utf8')
    for (const match of source.matchAll(/\b(?:name|icon)="([a-z0-9-]+)"/g)) {
      assert.equal(
        typeof ICONS[match[1]],
        'string',
        `ikon literal ${match[1]} di ${path.relative(ROOT, file)} tidak ada di icons.js`
      )
    }
  }
})
