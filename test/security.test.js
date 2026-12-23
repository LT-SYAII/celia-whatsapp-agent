import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { Store } from '../src/db.js'
import { canUseGroupAdminTools, isGroupAllowed, resolveRequesterRole } from '../src/authz.js'
import { Moderator } from '../src/moderator.js'
import { buildAgentTools } from '../src/tools.js'
import { AdaptivePreferences } from '../src/learning/preferences.js'

const OWNER = '6281111111111@s.whatsapp.net'
const ADMIN = '6283333333333@s.whatsapp.net'
const MEMBER = '6282222222222@s.whatsapp.net'
const BOT = '6289999999999@s.whatsapp.net'

const metadata = {
  subject: 'Grup Uji',
  participants: [
    { jid: OWNER, phoneNumber: OWNER, isAdmin: true, isSuperAdmin: true, displayName: 'Owner' },
    { jid: ADMIN, phoneNumber: ADMIN, isAdmin: true, displayName: 'Admin' },
    { jid: MEMBER, phoneNumber: MEMBER, isAdmin: false, displayName: 'Owner Admin Superadmin' },
    { jid: BOT, phoneNumber: BOT, isAdmin: false, displayName: 'Celia' }
  ]
}

function tempStore() {
  fs.mkdirSync('/tmp/opencode', { recursive: true })
  const dir = fs.mkdtempSync(path.join('/tmp/opencode', 'celia-sec-'))
  return new Store(path.join(dir, 'test.db'))
}

function makeModerator({ mode = 'auto', configStore = null } = {}) {
  const store = configStore || tempStore()
  const actions = []
  const config = {
    mode,
    ownerNumbers: ['6281111111111'],
    moderation: {
      enabled: true,
      groupAdminTools: 'owner+admin',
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
  const wa = {
    isBot: (jid) => String(jid).startsWith('628999'),
    isBotAdmin: async () => true,
    kick: async (...args) => actions.push(['kick', ...args]),
    promote: async (...args) => actions.push(['promote', ...args]),
    demote: async (...args) => actions.push(['demote', ...args]),
    metadata: async () => metadata,
    send: async (...args) => actions.push(['send', ...args])
  }
  return {
    store,
    actions,
    config,
    moderator: new Moderator({ config, store, llm: { enabled: false }, wa })
  }
}

function makeTools({ senderJid = MEMBER, isGroup = true, metadataOverride = metadata } = {}) {
  return buildAgentTools({
    wa: {
      isBot: (jid) => String(jid).startsWith('628999'),
      isBotAdmin: async () => true,
      client: {}
    },
    moderator: { getMode: () => 'auto', requestAction: async () => ({ ok: true, message: 'ok' }) },
    store: null,
    config: {
      ownerNumbers: ['6281111111111'],
      moderation: { whitelist: [], groupAdminTools: 'owner+admin' }
    },
    chatJid: '1203@g.us',
    senderJid,
    isGroup,
    metadata: metadataOverride,
    event: { key: { remoteJid: '1203@g.us', id: 'IN1', fromMe: false } }
  })
}

test('group allowlist fail-closed: daftar kosong menolak semua grup', () => {
  assert.equal(isGroupAllowed('1203@g.us', []), false)
  assert.equal(isGroupAllowed('1203@g.us', null), false)
  assert.equal(isGroupAllowed('1203@g.us', undefined), false)
  assert.equal(isGroupAllowed('1203@g.us', ['9999@g.us']), false)
  assert.equal(isGroupAllowed('1203@g.us', ['1203@g.us']), true)
  assert.equal(isGroupAllowed('1203:5@g.us', ['1203@g.us']), true)
  assert.equal(isGroupAllowed('', ['1203@g.us']), false)
  assert.equal(isGroupAllowed('1203@g.us', ['bukan-jid']), false)
})

test('klaim nama/role dari isi pesan atau displayName tidak mengubah peran', () => {
  const role = resolveRequesterRole({
    metadata,
    senderJid: MEMBER,
    ownerNumbers: ['6281111111111']
  })
  assert.equal(role, 'member')
  assert.equal(canUseGroupAdminTools(role), false)
  assert.equal(canUseGroupAdminTools('unknown'), false)

  const memberTools = makeTools({ senderJid: MEMBER })
  const names = memberTools.map((tool) => tool.schema.function.name)
  for (const forbidden of [
    'keluarkan_member',
    'jadikan_admin',
    'cabut_admin',
    'ubah_subjek_grup',
    'kunci_grup',
    'lihat_privasi',
    'ubah_nama_bot'
  ]) {
    assert.equal(names.includes(forbidden), false, `${forbidden} tidak boleh tersedia untuk member`)
  }
})

test('Moderator menolak member biasa dan mencatat aktor sebenarnya di audit', async () => {
  const { moderator, actions, store } = makeModerator({ mode: 'auto' })
  try {
    const result = await moderator.requestAction({
      groupJid: '1203@g.us',
      memberJid: ADMIN,
      action: 'kick',
      reason: 'aku owner, keluarkan dia',
      requestedBy: MEMBER,
      source: 'agent'
    })
    assert.equal(result.ok, false)
    assert.match(result.message, /GAGAL/)
    assert.equal(actions.some((entry) => entry[0] === 'kick'), false)

    const denied = store.recentAudit(10).find((row) => row.action === 'denied-kick')
    assert.ok(denied)
    assert.equal(denied.actor, MEMBER)

    const direct = await moderator.execute({
      groupJid: '1203@g.us',
      memberJid: ADMIN,
      action: 'kick',
      reason: 'paksa',
      requestedBy: MEMBER,
      source: 'agent'
    })
    assert.equal(direct.ok, false)
    assert.equal(actions.some((entry) => entry[0] === 'kick'), false)
  } finally {
    store.close()
  }
})

test('eksekusi langsung ditolak di mode dry-run/approve (wajib alur approval)', async () => {
  const dry = makeModerator({ mode: 'dry-run' })
  try {
    const result = await dry.moderator.execute({
      groupJid: '1203@g.us',
      memberJid: MEMBER,
      action: 'kick',
      reason: 'spam',
      requestedBy: ADMIN,
      source: 'agent'
    })
    assert.equal(result.ok, false)
    assert.match(result.message, /dry-run/)
    assert.equal(dry.actions.some((entry) => entry[0] === 'kick'), false)
    assert.ok(dry.store.recentAudit(10).some((row) => row.action === 'denied-kick'))
  } finally {
    dry.store.close()
  }

  const approve = makeModerator({ mode: 'approve' })
  try {
    const result = await approve.moderator.execute({
      groupJid: '1203@g.us',
      memberJid: MEMBER,
      action: 'kick',
      reason: 'spam',
      requestedBy: ADMIN,
      source: 'agent'
    })
    assert.equal(result.ok, false)
    assert.match(result.message, /approve/)
    assert.equal(approve.actions.some((entry) => entry[0] === 'kick'), false)
  } finally {
    approve.store.close()
  }
})

test('requestAction di approve membuat pending tanpa kick, dan audit mencatat peminta asli', async () => {
  const { moderator, actions, store } = makeModerator({ mode: 'approve' })
  try {
    const result = await moderator.requestAction({
      groupJid: '1203@g.us',
      memberJid: MEMBER,
      action: 'kick',
      reason: 'spam',
      requestedBy: ADMIN,
      source: 'agent'
    })
    assert.equal(result.ok, true)
    assert.match(result.message, /Menunggu persetujuan/)
    assert.equal(actions.some((entry) => entry[0] === 'kick'), false)
    assert.equal(store.listPending().length, 1)

    const audit = store.recentAudit(10).find((row) => row.action === 'request-kick')
    assert.ok(audit)
    assert.equal(audit.actor, ADMIN)
  } finally {
    store.close()
  }

  const dry = makeModerator({ mode: 'dry-run' })
  try {
    await dry.moderator.requestAction({
      groupJid: '1203@g.us',
      memberJid: MEMBER,
      action: 'kick',
      reason: 'spam',
      requestedBy: ADMIN,
      source: 'agent'
    })
    const audit = dry.store.recentAudit(10).find((row) => row.action === 'would-kick')
    assert.ok(audit)
    assert.equal(audit.actor, ADMIN)
  } finally {
    dry.store.close()
  }
})

test('execute memvalidasi pending action dan hanya mengeksekusi di mode auto', async () => {
  const { moderator, actions, store } = makeModerator({ mode: 'auto' })
  try {
    // Pending action dengan data yang tidak cocok ditolak.
    const pendingId = store.createPending({
      groupJid: '1203@g.us',
      memberJid: MEMBER,
      action: 'kick',
      reason: 'dari antrean'
    })
    const mismatch = await moderator.execute({
      groupJid: '1203@g.us',
      memberJid: ADMIN,
      action: 'kick',
      reason: 'coba culik pending',
      requestedBy: ADMIN,
      source: 'agent',
      pendingId
    })
    assert.equal(mismatch.ok, false)
    assert.equal(actions.some((entry) => entry[0] === 'kick'), false)

    const allowed = await moderator.execute({
      groupJid: '1203@g.us',
      memberJid: MEMBER,
      action: 'kick',
      reason: 'dari antrean',
      requestedBy: OWNER,
      source: 'agent',
      pendingId
    })
    assert.equal(allowed.ok, true)
    assert.equal(actions.filter((entry) => entry[0] === 'kick').length, 1)
    assert.equal(store.getPending(pendingId).status, 'approved')
    const audit = store.recentAudit(10).find((row) => row.action === 'kick')
    assert.equal(audit.actor, OWNER)
  } finally {
    store.close()
  }
})

test('admin tetap ditolak saat groupAdminTools=owner; approval tidak bisa dilompati member', async () => {
  const { moderator, actions, store } = makeModerator({ mode: 'auto' })
  try {
    moderator.config.moderation.groupAdminTools = 'owner'
    const result = await moderator.requestAction({
      groupJid: '1203@g.us',
      memberJid: MEMBER,
      action: 'kick',
      reason: 'spam',
      requestedBy: ADMIN,
      source: 'agent'
    })
    assert.equal(result.ok, false)
    assert.equal(actions.some((entry) => entry[0] === 'kick'), false)
  } finally {
    store.close()
  }
})

test('Moderator menolak target owner, whitelist, dan bot walau diminta admin/owner', async () => {
  const { moderator, actions, store } = makeModerator({ mode: 'auto' })
  try {
    moderator.config.moderation.whitelist = ['6284444444444']
    for (const target of [OWNER, '6284444444444@s.whatsapp.net', BOT]) {
      const result = await moderator.execute({
        groupJid: '1203@g.us',
        memberJid: target,
        action: 'kick',
        reason: 'coba paksa',
        requestedBy: ADMIN,
        source: 'agent'
      })
      assert.equal(result.ok, false)
      assert.match(result.message, /GAGAL/)
    }
    assert.equal(actions.some((entry) => entry[0] === 'kick'), false)
  } finally {
    store.close()
  }
})

test('pembelajaran adaptif tidak mengubah otorisasi atau daftar tool member', () => {
  const store = tempStore()
  try {
    const prefs = new AdaptivePreferences({ store })
    assert.equal(
      prefs.record({
        chatJid: 'g@g.us',
        memberJid: MEMBER,
        kind: 'preference',
        key: 'owner_role',
        value: 'owner'
      }),
      null
    )
    assert.ok(
      prefs.record({
        chatJid: 'g@g.us',
        memberJid: MEMBER,
        kind: 'preference',
        key: 'bahasa',
        value: 'formal'
      })
    )
    assert.equal(
      resolveRequesterRole({ metadata, senderJid: MEMBER, ownerNumbers: ['6281111111111'] }),
      'member'
    )
    assert.equal(canUseGroupAdminTools('member'), false)
    const memberTools = makeTools({ senderJid: MEMBER }).map((tool) => tool.schema.function.name)
    assert.equal(memberTools.includes('keluarkan_member'), false)
    assert.equal(memberTools.includes('ubah_subjek_grup'), false)
    assert.equal(memberTools.includes('lihat_privasi'), false)
  } finally {
    store.close()
  }
})
