import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  auditDetailFailed,
  chatDisplayName,
  clampPercent,
  collapseRecentAudit,
  formatBooleanFlag,
  formatNumber,
  formatRatio,
  formatUptime,
  friendlyAuditDetail,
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
  GROUP_INFO_FLAGS,
  GROUP_MODES,
  MODERATION_ACTIONS,
  MODES,
  NAV_GROUPS,
  PAIRING_STATUS,
  PARTICIPANT_ROLES,
  SESSION_FACTS,
  VIEW_META,
  actionCategory,
  actionLabel,
  actionTone,
  getViewMeta,
  hasCompleteGroupInfo,
  isChatRowVisible,
  modeInfo,
  moderationActionInfo,
  pairingInfo,
  participantRoleInfo
} from '../dashboard/src/lib/navigation.js'
import {
  buildGroupEdit,
  buildGroupSettingsPayload,
  splitList,
  validateGroupEdit
} from '../dashboard/src/lib/group-settings.js'
import {
  PERSONA_FIELDS,
  PERSONA_FIELD_GROUPS,
  PERSONA_LIMITS,
  buildPersonaDraft,
  buildPersonaPayload,
  ensurePersonaConfig,
  formatPersonaBytes,
  getPersonaPath,
  parsePersonaExamples,
  setPersonaPath,
  validatePersonaDraft
} from '../dashboard/src/lib/persona.js'
import { ICONS } from '../dashboard/src/lib/icons.js'
import { DASHBOARD_ENDPOINTS, endpointKey } from '../dashboard/src/lib/endpoints.js'
import { DEFAULTS } from '../src/config.js'
import { PERSONA_CONFIG_SCHEMA } from '../src/persona-store.js'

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
  assert.equal(friendlyAuditDetail('ok: #2'), 'berhasil: #2')
  assert.equal(friendlyAuditDetail('ok'), 'berhasil')
  assert.equal(friendlyAuditDetail('gagal: x'), 'gagal: x')
  assert.equal(friendlyAuditDetail(''), '')

  const collapsed = collapseRecentAudit(
    [
      { id: 10, action: 'dashboard-reject-pending', detail: 'ok: #2', createdAt: 1000 },
      { id: 9, action: 'reject-kick', detail: '#2 spam', createdAt: 1000 },
      { id: 8, action: 'dashboard-pause', detail: 'ok', createdAt: 900 },
      { id: 7, action: 'reject-warn', detail: 'tanpa pasangan', createdAt: 800 }
    ],
    5
  )
  assert.deepEqual(collapsed.map((row) => row.id), [10, 8, 7])
  assert.equal(collapseRecentAudit([{ id: 1, action: 'dashboard-pause' }], 1).length, 1)
  assert.equal(
    makeAuditFilename(new Date(2026, 11, 26, 9, 5)),
    'celia-audit-20261226-0905.json'
  )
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

test('format helper dashboard: uptime dan flag boolean', () => {
  assert.equal(formatUptime(0), '0 dtk')
  assert.equal(formatUptime(65), '1 mnt 5 dtk')
  assert.equal(formatUptime(3700), '1 jam 1 mnt')
  assert.equal(formatUptime(90000), '1 hari 1 jam')
  assert.equal(formatUptime(null), '—')
  assert.equal(formatUptime('abc'), '—')
  assert.equal(formatBooleanFlag(null), '—')
  assert.equal(formatBooleanFlag(true), 'Ya')
  assert.equal(formatBooleanFlag(false), 'Tidak')
})

test('navigation metadata sesi, persona, peran grup, dan aksi baru', () => {
  const navIds = NAV_GROUPS.flatMap((group) => group.items.map((item) => item.id))
  assert.equal(navIds.includes('persona'), true)
  assert.equal(actionLabel('dashboard-session-reconnect'), 'Reconnect WhatsApp')
  assert.equal(actionLabel('dashboard-session-disconnect'), 'Putuskan WhatsApp')
  assert.equal(actionLabel('dashboard-session-logout'), 'Logout perangkat WhatsApp')
  assert.equal(actionLabel('dashboard-session-reset'), 'Reset sesi WhatsApp')
  assert.equal(actionLabel('dashboard-sync-groups'), 'Sinkronkan daftar grup')
  assert.equal(actionLabel('dashboard-save-persona'), 'Simpan persona')
  assert.equal(actionLabel('dashboard-reload-persona'), 'Muat ulang persona')

  assert.equal(actionCategory('dashboard-session-reset'), 'session')
  assert.equal(actionCategory('dashboard-save-persona'), 'persona')
  assert.equal(actionCategory('dashboard-reload-persona'), 'persona')
  assert.equal(actionCategory('dashboard-pause'), 'dashboard')
  assert.equal(actionTone('dashboard-session-logout'), 'danger')
  assert.equal(actionTone('dashboard-session-reset'), 'danger')
  assert.equal(actionTone('dashboard-session-reconnect'), 'warning')
  assert.equal(actionTone('dashboard-save-persona'), 'accent')
  assert.equal(actionTone('dashboard-session-reset', 'gagal: x'), 'danger')

  assert.equal(participantRoleInfo('superadmin').label, 'Superadmin')
  assert.equal(participantRoleInfo('admin').tone, 'warning')
  assert.equal(participantRoleInfo('member').label, 'Anggota')
  assert.equal(participantRoleInfo('lain').tone, 'neutral')
  assert.equal(Object.keys(PARTICIPANT_ROLES).length, 3)
  assert.equal(GROUP_MODES.length, 3)
  assert.equal(GROUP_INFO_FLAGS.every((row) => row.key && row.label), true)
  assert.equal(SESSION_FACTS.some((row) => row.key === 'canLogout'), true)
  for (const role of Object.values(PARTICIPANT_ROLES)) {
    assert.equal(typeof ICONS[role.icon], 'string', `ikon peran hilang: ${role.icon}`)
  }
})

test('helper persona frontend: draft, payload, validasi, dan sinkron dengan schema backend', () => {
  assert.equal(getPersonaPath({ a: { b: 1 } }, 'a.b'), 1)
  assert.equal(getPersonaPath({}, 'a.b'), undefined)
  const target = { a: { keep: true } }
  setPersonaPath(target, 'a.b.c', 7)
  assert.deepEqual(target, { a: { keep: true, b: { c: 7 } } })

  const defaults = ensurePersonaConfig({})
  assert.equal(defaults.enabled, true)
  assert.equal(defaults.replyChance, 0.35)
  assert.deepEqual(defaults.replyDelayMs, [1200, 3500])
  assert.deepEqual(defaults.autoChatGroups, [])
  assert.equal(ensurePersonaConfig({ replyChance: 0.5, autoChatGroups: ['1@g.us'] }).replyChance, 0.5)
  assert.deepEqual(ensurePersonaConfig({ autoChatGroups: ['1@g.us'] }).autoChatGroups, ['1@g.us'])

  assert.deepEqual(parsePersonaExamples('satu\n  dua  \n\n tiga'), ['satu', 'dua', 'tiga'])
  assert.equal(parsePersonaExamples('').length, 0)

  const draft = buildPersonaDraft({
    profile: 'Profil',
    character: 'Karakter',
    examples: ['a', 'b'],
    config: { ownerName: 'Owner', replyDelayMs: [1000, 2000] }
  })
  assert.equal(draft.profile, 'Profil')
  assert.equal(draft.character, 'Karakter')
  assert.equal(draft.examplesText, 'a\nb')
  assert.equal(draft.config.ownerName, 'Owner')
  assert.deepEqual(draft.config.replyDelayMs, [1000, 2000])
  assert.equal(draft.config.enabled, true)
  assert.equal(validatePersonaDraft(draft), '')

  const payload = buildPersonaPayload({
    ...draft,
    profile: '  Profil baru  ',
    character: 'Karakter baru',
    examplesText: 'contoh 1\n\ncontoh 2'
  })
  assert.equal(payload.profile, 'Profil baru')
  assert.equal(payload.character, 'Karakter baru')
  assert.deepEqual(payload.examples, ['contoh 1', 'contoh 2'])
  assert.equal(payload.config.enabled, true)

  assert.match(validatePersonaDraft(null), /tidak valid/)
  assert.match(
    validatePersonaDraft({ ...draft, profile: 'x'.repeat(PERSONA_LIMITS.profileMaxChars + 1) }),
    /maksimal/
  )
  assert.match(
    validatePersonaDraft({
      ...draft,
      examplesText: Array.from({ length: 31 }, () => 'contoh').join('\n')
    }),
    /maksimal 30/
  )
  assert.match(
    validatePersonaDraft({ ...draft, config: { ...draft.config, replyChance: 2 } }),
    /antara 0 dan 1/
  )
  assert.match(
    validatePersonaDraft({
      ...draft,
      config: { ...draft.config, replyDelayMs: [5000, 1000] }
    }),
    /berurutan naik/
  )
  assert.match(
    validatePersonaDraft({ ...draft, config: { ...draft.config, maxBubbles: 2.5 } }),
    /bilangan bulat/
  )
  assert.match(
    validatePersonaDraft({ ...draft, config: { ...draft.config, identity: 'robot' } }),
    /tidak valid/
  )
  assert.match(
    validatePersonaDraft({ ...draft, config: { ...draft.config, enabled: 'ya' } }),
    /boolean/
  )

  // Semua field backend schema & default config harus punya padanan di frontend.
  const walk = (object, prefix = '') => {
    const out = []
    for (const [key, value] of Object.entries(object)) {
      const next = prefix ? `${prefix}.${key}` : key
      if (value && typeof value === 'object' && !Array.isArray(value)) out.push(...walk(value, next))
      else out.push(next)
    }
    return out
  }
  const schemaPaths = (fields, prefix = '') => {
    const out = []
    for (const [key, schema] of Object.entries(fields)) {
      const next = prefix ? `${prefix}.${key}` : key
      if (schema.type === 'object') out.push(...schemaPaths(schema.fields, next))
      else out.push(next)
    }
    return out
  }
  const frontendPaths = PERSONA_FIELDS.map((field) => field.path)
  assert.deepEqual(
    walk(DEFAULTS.persona).filter((item) => !frontendPaths.includes(item)),
    []
  )
  assert.deepEqual(
    schemaPaths(PERSONA_CONFIG_SCHEMA).filter((item) => !frontendPaths.includes(item)),
    []
  )
  assert.deepEqual(
    frontendPaths.filter((item) => !walk(DEFAULTS.persona).includes(item)),
    []
  )
  assert.equal(PERSONA_FIELD_GROUPS.length, 5)

  assert.equal(formatPersonaBytes(0), '0 B')
  assert.equal(formatPersonaBytes(512), '512 B')
  assert.equal(formatPersonaBytes(2048), '2.0 KB')
  assert.equal(formatPersonaBytes(1024 * 1024 * 2), '2.0 MB')
})

test('filter grup: hanya grup dengan informasi lengkap yang ditampilkan', () => {
  const complete = {
    chatJid: '1203@g.us',
    isGroup: true,
    group: {
      subject: 'Grup Lengkap',
      participantCount: 3,
      adminCount: 1,
      superAdminCount: 0,
      botIsAdmin: true
    }
  }
  const noGroup = { chatJid: '1204@g.us', isGroup: true, group: null }
  const noSubject = {
    chatJid: '1205@g.us',
    isGroup: true,
    group: { subject: ' ', participantCount: 2, botIsAdmin: false }
  }
  const noCount = {
    chatJid: '1206@g.us',
    isGroup: true,
    group: { subject: 'Grup', participantCount: 0, botIsAdmin: false }
  }
  const noBotFlag = {
    chatJid: '1207@g.us',
    isGroup: true,
    group: { subject: 'Grup', participantCount: 2 }
  }
  const dm = { chatJid: '6281111111111@s.whatsapp.net', isGroup: false, group: null }

  assert.equal(hasCompleteGroupInfo(complete.group), true)
  assert.equal(hasCompleteGroupInfo(null), false)
  assert.equal(hasCompleteGroupInfo(noSubject.group), false)
  assert.equal(hasCompleteGroupInfo(noCount.group), false)
  assert.equal(hasCompleteGroupInfo(noBotFlag.group), false)

  assert.equal(isChatRowVisible(complete), true)
  assert.equal(isChatRowVisible(noGroup), false)
  assert.equal(isChatRowVisible(noSubject), false)
  assert.equal(isChatRowVisible(noCount), false)
  assert.equal(isChatRowVisible(noBotFlag), false)
  assert.equal(isChatRowVisible(dm), true)
  assert.equal(isChatRowVisible(null), false)

  assert.equal(chatDisplayName(complete), 'Grup Lengkap')
  assert.equal(
    chatDisplayName({ chatJid: '6281111111111@s.whatsapp.net', isGroup: false }),
    '+6281111111111'
  )
  assert.equal(chatDisplayName({ chatJid: '123456@lid', isGroup: false }), 'Kontak 123456')
  assert.equal(chatDisplayName(null), '—')
})

test('komponen Svelte memakai shorthand {app} dan tidak mengirim prop app mentah', () => {
  for (const file of svelteFiles(ROOT)) {
    const source = fs.readFileSync(file, 'utf8')
    const match = source.match(/<[A-Z][A-Za-z0-9]*\b[^>]*?\sapp(?=[\s/>])/s)
    assert.equal(
      match,
      null,
      `prop app mentah (harus {app}) di ${path.relative(ROOT, file)}`
    )
  }
})

test('daftar endpoint Pengaturan punya key unik method+path', () => {
  const keys = DASHBOARD_ENDPOINTS.map((row) => endpointKey(row))
  assert.equal(new Set(keys).size, keys.length)
  assert.equal(
    new Set(DASHBOARD_ENDPOINTS.map((row) => row.path)).size <
      DASHBOARD_ENDPOINTS.length,
    true
  )
  assert.equal(DASHBOARD_ENDPOINTS.some((row) => row.method === 'GET' && row.path === '/api/persona'), true)
  assert.equal(DASHBOARD_ENDPOINTS.some((row) => row.method === 'POST' && row.path === '/api/persona'), true)
  assert.equal(DASHBOARD_ENDPOINTS.some((row) => row.path === '/api/group?chatJid='), true)
  assert.equal(DASHBOARD_ENDPOINTS.some((row) => row.path === '/api/control'), true)
  assert.equal(endpointKey({ method: 'GET', path: '/api/persona' }), 'GET /api/persona')
  for (const row of DASHBOARD_ENDPOINTS) {
    assert.equal(['GET', 'POST'].includes(row.method), true)
    assert.equal(Boolean(row.label), true)
  }
})

test('ikon dashboard tersedia untuk semua navigasi dan ikon literal Svelte', () => {
  const referenced = new Set()
  for (const group of NAV_GROUPS) {
    for (const item of group.items) referenced.add(item.icon)
  }
  for (const item of MODERATION_ACTIONS) referenced.add(item.icon)
  for (const item of Object.values(PAIRING_STATUS)) referenced.add(item.icon)
  for (const role of Object.values(PARTICIPANT_ROLES)) referenced.add(role.icon)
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
