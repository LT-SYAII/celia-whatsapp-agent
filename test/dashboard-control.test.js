import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { Store } from '../src/db.js'
import { DEFAULTS } from '../src/config.js'
import { GroupSettings } from '../src/group-settings.js'
import { Moderator } from '../src/moderator.js'
import { createDashboardControl } from '../src/dashboard-control.js'

const GROUP = '120363000000000001@g.us'
const MEMBER = '6282222222222@s.whatsapp.net'
const OWNER = '6281111111111@s.whatsapp.net'

function tempStore() {
  fs.mkdirSync('/tmp/opencode', { recursive: true })
  const dir = fs.mkdtempSync(path.join('/tmp/opencode', 'celia-dash-ctrl-'))
  return { store: new Store(path.join(dir, 'test.db')), dir }
}

function makeEnv({ mode = 'auto' } = {}) {
  const { store, dir } = tempStore()
  const config = structuredClone(DEFAULTS)
  config.mode = mode
  config.timezone = 'Asia/Jakarta'
  config.ownerNumbers = ['6281111111111']
  config.moderation.groupAdminTools = 'owner+admin'
  const groupSettings = new GroupSettings({ store, config })
  const actions = []
  const wa = {
    botJid: '999999999999@lid',
    selfJids: ['999999999999@lid'],
    isBot: (jid) => String(jid || '').startsWith('999999'),
    sameUser: (a, b) => String(a || '').replace(/\D/g, '') === String(b || '').replace(/\D/g, ''),
    isBotAdmin: async () => true,
    metadata: async () => ({ subject: 'Grup Uji', participants: [] }),
    kick: async (g, m) => actions.push(['kick', g, m]),
    promote: async (g, m) => actions.push(['promote', g, m]),
    demote: async (g, m) => actions.push(['demote', g, m]),
    send: async (chat, content) => {
      actions.push(['send', chat, content])
      return { id: `SENT-${actions.length}` }
    },
    sticker: async (chat, file) => {
      actions.push(['sticker', chat, file])
      return { id: `STK-${actions.length}` }
    }
  }
  const moderator = new Moderator({
    config,
    store,
    llm: { enabled: false },
    wa,
    groupSettings
  })
  const recorded = []
  const resets = []
  const moodResets = []
  const discussion = {
    record: (chat, entry) => recorded.push([chat, entry]),
    resetContext: (chat) => resets.push(chat),
    selfState: {
      load: (chat) => ({ chatJid: chat, lastAction: 'text', openQuestion: null })
    },
    groupTopics: {
      listTopics: ({ chatJid }) => [
        { name: 'anime', status: 'emerging', confidence: 0.6, chatJid }
      ]
    }
  }
  const stickerLibrary = {
    enabled: true,
    pick: (emotion) => ({ file: '/tmp/opencode/stiker-uji.webp', emotion: emotion || '' })
  }
  const mood = { reset: (chat) => moodResets.push(chat) }
  const control = createDashboardControl({
    store,
    config,
    groupSettings,
    moderator,
    discussion,
    wa,
    stickerLibrary,
    mood,
    now: () => 1700000000
  })
  return {
    store,
    dir,
    config,
    groupSettings,
    moderator,
    discussion,
    wa,
    actions,
    recorded,
    resets,
    moodResets,
    control
  }
}

test('dashboard control: pause/resume, mode global dan grup', async () => {
  const env = makeEnv()
  try {
    assert.equal((await env.control.handleAction('pause')).ok, true)
    assert.equal(env.store.getKV('paused'), '1')
    assert.equal((await env.control.handleAction('resume')).ok, true)
    assert.equal(env.store.getKV('paused'), null)

    assert.equal(
      (await env.control.handleAction('setMode', { mode: 'dry-run' })).ok,
      true
    )
    assert.equal(env.config.mode, 'dry-run')
    assert.equal(env.store.getKV('mode_global'), 'dry-run')

    const group = await env.control.handleAction('setMode', {
      chatJid: GROUP,
      mode: 'approve'
    })
    assert.equal(group.ok, true)
    assert.equal(env.groupSettings.get(GROUP).mode, 'approve')

    assert.equal(
      (await env.control.handleAction('setMode', { mode: 'invalid' })).ok,
      false
    )
    assert.equal(
      env.store.recentAudit(20).some((row) => row.action === 'dashboard-pause'),
      true
    )
  } finally {
    env.store.close()
    fs.rmSync(env.dir, { recursive: true, force: true })
  }
})

test('dashboard control: edit pengaturan grup, validasi, reset, dan reset token', async () => {
  const env = makeEnv()
  try {
    const saved = await env.control.handleAction('setGroupSettings', {
      chatJid: GROUP,
      settings: {
        mode: 'approve',
        conversationEnabled: false,
        stickerOnEveryReply: true,
        groupAdminTools: 'owner',
        autonomy: { enabled: true, minIntervalSec: 30, maxRepliesPerHour: 5, stickerOnlyChance: 0.5 },
        rules: { links: 2, badWords: 3, flood: 4, maxMessagesPerMinute: 20 },
        allowedLinkDomains: 'contoh.com, docs.contoh.com',
        badWords: 'kasar1, kasar2',
        whitelist: '6289999999999'
      }
    })
    assert.equal(saved.ok, true)
    const effective = env.groupSettings.get(GROUP)
    assert.equal(effective.mode, 'approve')
    assert.equal(effective.conversationEnabled, false)
    assert.equal(effective.stickerOnEveryReply, true)
    assert.equal(effective.groupAdminTools, 'owner')
    assert.equal(effective.autonomy.minIntervalSec, 30)
    assert.equal(effective.autonomy.maxRepliesPerHour, 5)
    assert.equal(effective.autonomy.stickerOnlyChance, 0.5)
    assert.equal(effective.rules.links, 2)
    assert.equal(effective.rules.maxMessagesPerMinute, 20)
    assert.deepEqual(effective.allowedLinkDomains, ['contoh.com', 'docs.contoh.com'])
    assert.deepEqual(effective.badWords, ['kasar1', 'kasar2'])
    assert.deepEqual(effective.whitelist, ['6289999999999'])

    // field tidak dikenal ditolak
    const invalid = await env.control.handleAction('setGroupSettings', {
      chatJid: GROUP,
      settings: { hacker: true }
    })
    assert.equal(invalid.ok, false)
    assert.match(invalid.message, /tidak dikenal/)

    // nilai di luar rentang ditolak
    const invalidRange = await env.control.handleAction('setGroupSettings', {
      chatJid: GROUP,
      settings: { autonomy: { stickerOnlyChance: 2 } }
    })
    assert.equal(invalidRange.ok, false)

    env.store.addUsage({ day: '2026-12-25', chatJid: GROUP, promptTokens: 1000, completionTokens: 500 })
    env.store.addUsage({ day: '2026-12-25', chatJid: 'other@g.us', promptTokens: 100, completionTokens: 100 })
    const resetGroup = await env.control.handleAction('resetUsage', { chatJid: GROUP })
    assert.equal(resetGroup.ok, true)
    assert.equal(resetGroup.deleted, 1)
    assert.equal(env.store.getUsageChat('2026-12-25', GROUP).calls, 0)
    assert.equal(env.store.getUsageChat('2026-12-25', 'other@g.us').calls, 1)

    const resetAll = await env.control.handleAction('resetUsage', {})
    assert.equal(resetAll.ok, true)
    assert.equal(resetAll.deleted, 1)
    assert.equal(env.store.getUsageDay('2026-12-25').calls, 0)

    const resetSettings = await env.control.handleAction('resetGroupSettings', { chatJid: GROUP })
    assert.equal(resetSettings.ok, true)
    assert.equal(env.groupSettings.get(GROUP).mode, env.config.mode)
  } finally {
    env.store.close()
    fs.rmSync(env.dir, { recursive: true, force: true })
  }
})

test('dashboard control: approval pending menyetujui/menolak lewat Moderator', async () => {
  const env = makeEnv({ mode: 'approve' })
  try {
    const id1 = env.store.createPending({
      groupJid: GROUP,
      memberJid: MEMBER,
      action: 'kick',
      reason: 'spam',
      at: 100
    })
    const approved = await env.control.handleAction('approvePending', { id: id1 })
    assert.equal(approved.ok, true)
    assert.equal(env.actions.some((a) => a[0] === 'kick' && a[2] === MEMBER), true)
    assert.equal(env.store.getPending(id1).status, 'approved')

    const id2 = env.store.createPending({
      groupJid: GROUP,
      memberJid: MEMBER,
      action: 'promote',
      reason: 'diminta owner',
      at: 101
    })
    const rejected = await env.control.handleAction('rejectPending', { id: id2 })
    assert.equal(rejected.ok, true)
    assert.equal(env.store.getPending(id2).status, 'rejected')
    assert.equal(env.actions.some((a) => a[0] === 'promote'), false)

    const pending = await env.control.handleAction('listPending')
    assert.equal(pending.ok, true)
    assert.deepEqual(pending.pending, [])
  } finally {
    env.store.close()
    fs.rmSync(env.dir, { recursive: true, force: true })
  }
})

test('dashboard control: moderasi manual menghormati mode dan konfirmasi, kirim pesan/stiker, lupakan chat', async () => {
  const env = makeEnv({ mode: 'approve' })
  try {
    // approve mode -> pending, bukan kick
    const requested = await env.control.handleAction('moderationAction', {
      chatJid: GROUP,
      memberJid: MEMBER,
      action: 'kick',
      reason: 'melanggar aturan',
      confirm: 'YA'
    })
    assert.equal(requested.ok, true)
    assert.equal(env.actions.some((a) => a[0] === 'kick'), false)
    assert.equal(env.store.listPending().length, 1)

    // tanpa konfirmasi YA ditolak
    const noConfirm = await env.control.handleAction('moderationAction', {
      chatJid: GROUP,
      memberJid: MEMBER,
      action: 'kick',
      reason: 'melanggar aturan'
    })
    assert.equal(noConfirm.ok, false)
    assert.match(noConfirm.message, /confirm/)

    const warned = await env.control.handleAction('moderationAction', {
      chatJid: GROUP,
      memberJid: MEMBER,
      action: 'warn',
      reason: 'peringatan uji'
    })
    assert.equal(warned.ok, true)
    assert.equal(env.actions.some((a) => a[0] === 'send' && /peringatan/.test(String(a[2]?.text))), true)

    const sent = await env.control.handleAction('sendMessage', {
      chatJid: GROUP,
      text: 'halo dari dashboard'
    })
    assert.equal(sent.ok, true)
    assert.equal(env.actions.some((a) => a[0] === 'send' && a[2].text === 'halo dari dashboard'), true)
    assert.equal(env.recorded.some(([, e]) => e.text === 'halo dari dashboard'), true)

    const sticker = await env.control.handleAction('sendSticker', {
      chatJid: GROUP,
      emotion: 'lucu'
    })
    assert.equal(sticker.ok, true)
    assert.equal(env.actions.some((a) => a[0] === 'sticker' && a[2].endsWith('stiker-uji.webp')), true)
    assert.equal(env.recorded.some(([, e]) => e.text === '[stiker]'), true)

    env.store.appendMemory({
      chatJid: GROUP,
      role: 'user',
      name: 'Andi',
      content: 'pesan uji',
      senderJid: MEMBER,
      at: 100
    })
    const diag = await env.control.handleAction('getDiagnostics', { chatJid: GROUP })
    assert.equal(diag.ok, true)
    assert.equal(diag.chatJid, GROUP)
    assert.equal(diag.topics[0].name, 'anime')
    assert.equal(diag.selfState.chatJid, GROUP)

    const deniedForget = await env.control.handleAction('forgetChat', {
      chatJid: GROUP,
      confirm: 'tidak'
    })
    assert.equal(deniedForget.ok, false)
    const forgot = await env.control.handleAction('forgetChat', {
      chatJid: GROUP,
      confirm: 'YA'
    })
    assert.equal(forgot.ok, true)
    assert.equal(env.store.recentMemory(GROUP, 5).length, 0)
    assert.equal(env.moodResets.includes(GROUP), true)
    assert.equal(env.resets.includes(GROUP), true)
    assert.equal(
      env.store.recentAudit(50).some((row) => row.action === 'dashboard-send-message'),
      true
    )
    const sendAudit = env.store.recentAudit(50).find((row) => row.action === 'dashboard-send-message')
    assert.doesNotMatch(String(sendAudit.detail), /halo dari dashboard/)
    assert.match(String(sendAudit.detail), /panjang=/)
  } finally {
    env.store.close()
    fs.rmSync(env.dir, { recursive: true, force: true })
  }
})
