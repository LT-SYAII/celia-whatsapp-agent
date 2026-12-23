import test from 'node:test'
import assert from 'node:assert/strict'
import { canUseGroupAdminTools, resolveRequesterRole } from '../src/authz.js'
import { Moderator } from '../src/moderator.js'

const owner = '6281111111111@s.whatsapp.net'
const admin = '6283333333333@s.whatsapp.net'
const member = '6282222222222@s.whatsapp.net'
const bot = '6289999999999@s.whatsapp.net'

const metadata = {
  subject: 'Grup Uji',
  participants: [
    { jid: owner, phoneNumber: owner, isAdmin: true, isSuperAdmin: true },
    { jid: admin, lid: '777@lid', phoneNumber: admin, isAdmin: true },
    { jid: member, phoneNumber: member, isAdmin: false },
    { jid: bot, phoneNumber: bot, isAdmin: false }
  ]
}

function makeModerator({ mode = 'auto', groupAdminTools = 'owner+admin', meta = metadata } = {}) {
  const actions = []
  const audits = []
  const kv = new Map()
  const config = {
    mode,
    ownerNumbers: ['6281111111111'],
    moderation: {
      enabled: true,
      groupAdminTools,
      warnAt: 2,
      kickAt: 5,
      strikeExpiryDays: 7,
      maxActionsPerHour: 5,
      warnCooldownMin: 10,
      llmJudge: 'off',
      rules: { links: 1, badWords: 1, flood: 2, maxMessagesPerMinute: 10 },
      allowedLinkDomains: [],
      badWords: [],
      whitelist: [],
      exemptAdmins: true
    }
  }
  const store = {
    audit: (entry) => audits.push(entry),
    countActionsSince: () => 0,
    getKV: (key) => kv.get(key) ?? null,
    setKV: (key, value) => kv.set(key, value),
    clearStrikes: () => 0,
    purgeExpiredStrikes: () => 0
  }
  const wa = {
    isBot: (jid) => String(jid).startsWith('628999'),
    isBotAdmin: async () => true,
    kick: async (...args) => actions.push(['kick', ...args]),
    promote: async (...args) => actions.push(['promote', ...args]),
    demote: async (...args) => actions.push(['demote', ...args]),
    metadata: async () => meta,
    send: async (...args) => actions.push(['send', ...args])
  }
  return {
    moderator: new Moderator({ config, store, llm: { enabled: false }, wa }),
    actions,
    audits
  }
}

test('resolveRequesterRole mengenali owner, admin (termasuk LID), member, unknown', () => {
  assert.equal(resolveRequesterRole({ metadata, senderJid: owner, ownerNumbers: ['6281111111111'] }), 'owner')
  assert.equal(resolveRequesterRole({ metadata, senderJid: admin, ownerNumbers: ['6281111111111'] }), 'admin')
  assert.equal(resolveRequesterRole({ metadata, senderJid: '777@lid', ownerNumbers: ['6281111111111'] }), 'admin')
  assert.equal(resolveRequesterRole({ metadata, senderJid: member, ownerNumbers: ['6281111111111'] }), 'member')
  assert.equal(resolveRequesterRole({ metadata: null, senderJid: member, ownerNumbers: ['6281111111111'] }), 'member')
  assert.equal(resolveRequesterRole({ metadata, senderJid: null, ownerNumbers: ['6281111111111'] }), 'unknown')
})

test('canUseGroupAdminTools mengikuti pengaturan', () => {
  assert.equal(canUseGroupAdminTools('owner'), true)
  assert.equal(canUseGroupAdminTools('admin'), true)
  assert.equal(canUseGroupAdminTools('member'), false)
  assert.equal(canUseGroupAdminTools('unknown'), false)
  assert.equal(canUseGroupAdminTools('admin', 'owner'), false)
  assert.equal(canUseGroupAdminTools('owner', 'owner'), true)
  assert.equal(canUseGroupAdminTools('member', 'all'), true)
})

test('member biasa ditolak di Moderator (walau LLM memanggil tool)', async () => {
  const { moderator, actions, audits } = makeModerator()
  const result = await moderator.requestAction({
    groupJid: '1203@g.us',
    memberJid: member,
    action: 'kick',
    reason: 'spam',
    requestedBy: '6282222222222@s.whatsapp.net',
    source: 'agent'
  })
  assert.equal(result.ok, false)
  assert.match(result.message, /GAGAL/)
  assert.equal(actions.some((a) => a[0] === 'kick'), false)
  assert.ok(audits.some((a) => a.action === 'denied-kick' && a.actor === member))
})

test('admin grup dan owner boleh meminta aksi', async () => {
  const { moderator, actions } = makeModerator()
  const byAdmin = await moderator.requestAction({
    groupJid: '1203@g.us',
    memberJid: member,
    action: 'kick',
    reason: 'spam',
    requestedBy: admin,
    source: 'agent'
  })
  assert.equal(byAdmin.ok, true)
  assert.equal(actions.filter((a) => a[0] === 'kick').length, 1)

  const byOwner = await moderator.requestAction({
    groupJid: '1203@g.us',
    memberJid: member,
    action: 'promote',
    reason: 'diminta owner',
    requestedBy: owner,
    source: 'agent'
  })
  assert.equal(byOwner.ok, true)
  assert.equal(actions.filter((a) => a[0] === 'promote').length, 1)
})

test('moderasi otomatis (source auto) selalu boleh', async () => {
  const { moderator, actions } = makeModerator()
  const result = await moderator.requestAction({
    groupJid: '1203@g.us',
    memberJid: member,
    action: 'kick',
    reason: 'strike 5/5',
    requestedBy: 'celia',
    source: 'auto'
  })
  assert.equal(result.ok, true)
  assert.equal(actions.filter((a) => a[0] === 'kick').length, 1)
})

test('execute langsung juga memeriksa hak peminta', async () => {
  const { moderator, actions, audits } = makeModerator()
  const denied = await moderator.execute({
    groupJid: '1203@g.us',
    memberJid: member,
    action: 'kick',
    reason: 'spam',
    requestedBy: member,
    source: 'agent'
  })
  assert.equal(denied.ok, false)
  assert.equal(actions.some((a) => a[0] === 'kick'), false)
  assert.ok(audits.some((a) => a.action === 'denied-kick'))

  const allowed = await moderator.execute({
    groupJid: '1203@g.us',
    memberJid: member,
    action: 'kick',
    reason: 'spam',
    requestedBy: admin,
    source: 'agent'
  })
  assert.equal(allowed.ok, true)
  assert.equal(actions.filter((a) => a[0] === 'kick').length, 1)
})

test('groupAdminTools: owner memblokir admin grup di Moderator', async () => {
  const { moderator, actions } = makeModerator({ groupAdminTools: 'owner' })
  const result = await moderator.requestAction({
    groupJid: '1203@g.us',
    memberJid: member,
    action: 'kick',
    reason: 'spam',
    requestedBy: admin,
    source: 'agent'
  })
  assert.equal(result.ok, false)
  assert.equal(actions.some((a) => a[0] === 'kick'), false)
})
