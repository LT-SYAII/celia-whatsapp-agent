import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { Store } from '../src/db.js'
import { DEFAULTS } from '../src/config.js'
import { GroupSettings } from '../src/group-settings.js'
import { Moderator } from '../src/moderator.js'
import { createPersonaManager } from '../src/persona-store.js'
import { createDashboardControl } from '../src/dashboard-control.js'

const GROUP = '120363000000000001@g.us'
const MEMBER = '6282222222222@s.whatsapp.net'
const OWNER = '6281111111111@s.whatsapp.net'

function tempStore() {
  fs.mkdirSync('/tmp/opencode', { recursive: true })
  const dir = fs.mkdtempSync(path.join('/tmp/opencode', 'celia-dash-ctrl-'))
  return { store: new Store(path.join(dir, 'test.db')), dir }
}

function makeEnv({ mode = 'auto', session = null, personaManager = null, waOverrides = {} } = {}) {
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
    },
    ...waOverrides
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
    session,
    personaManager,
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
      moderationType: 'kick',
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
      moderationType: 'kick',
      reason: 'melanggar aturan'
    })
    assert.equal(noConfirm.ok, false)
    assert.match(noConfirm.message, /confirm/)

    const warned = await env.control.handleAction('moderationAction', {
      chatJid: GROUP,
      memberJid: MEMBER,
      moderationType: 'warn',
      reason: 'peringatan uji'
    })
    assert.equal(warned.ok, true)
    assert.equal(env.store.listPending().length, 2)
    assert.equal(env.actions.some((a) => a[0] === 'send' && /peringatan/.test(String(a[2]?.text))), false)

    const warnPending = env.store.listPending().find((row) => row.action === 'warn')
    assert.ok(warnPending)
    const approvedWarn = await env.control.handleAction('approvePending', { id: warnPending.id })
    assert.equal(approvedWarn.ok, true)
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

test('dashboard control: aksi sesi WhatsApp butuh konfirmasi YA, memanggil controller, dan tercatat di audit', async () => {
  const calls = []
  let logoutError = null
  const session = {
    reconnect: async () => calls.push('reconnect'),
    disconnect: async () => calls.push('disconnect'),
    logout: async () => {
      if (logoutError) throw new Error(logoutError)
      calls.push('logout')
    },
    resetSession: async () => calls.push('resetSession')
  }
  const env = makeEnv({ session })
  try {
    assert.equal((await env.control.handleAction('sessionReconnect')).ok, true)
    assert.equal((await env.control.handleAction('sessionDisconnect')).ok, true)

    const logoutDenied = await env.control.handleAction('sessionLogout', {})
    assert.equal(logoutDenied.ok, false)
    assert.match(logoutDenied.message, /confirm "YA"/)
    assert.equal(calls.includes('logout'), false)

    const resetDenied = await env.control.handleAction('sessionReset', { confirm: 'ya' })
    assert.equal(resetDenied.ok, false)
    assert.equal(calls.includes('resetSession'), false)

    assert.equal((await env.control.handleAction('sessionLogout', { confirm: 'YA' })).ok, true)
    assert.equal((await env.control.handleAction('sessionReset', { confirm: 'YA' })).ok, true)
    assert.deepEqual(calls, ['reconnect', 'disconnect', 'logout', 'resetSession'])

    logoutError = 'server menolak logout'
    const logoutFailed = await env.control.handleAction('sessionLogout', { confirm: 'YA' })
    assert.equal(logoutFailed.ok, false)
    assert.match(logoutFailed.message, /server menolak logout/)

    const audit = env.store.recentAudit(50)
    for (const action of [
      'dashboard-session-reconnect',
      'dashboard-session-disconnect',
      'dashboard-session-logout',
      'dashboard-session-reset'
    ]) {
      assert.equal(audit.some((row) => row.action === action), true, action)
    }
    const failed = audit.find((row) => row.action === 'dashboard-session-logout')
    assert.match(String(failed.detail), /^gagal: server menolak logout/)
  } finally {
    env.store.close()
    fs.rmSync(env.dir, { recursive: true, force: true })
  }
})

test('dashboard control: aksi sesi gagal rapi bila controller sesi tidak tersedia', async () => {
  const env = makeEnv()
  try {
    for (const action of ['sessionReconnect', 'sessionDisconnect']) {
      const result = await env.control.handleAction(action)
      assert.equal(result.ok, false)
      assert.match(result.message, /belum tersedia/)
    }
    assert.match(
      (await env.control.handleAction('sessionLogout', { confirm: 'YA' })).message,
      /belum tersedia/
    )
    assert.match(
      (await env.control.handleAction('sessionReset', { confirm: 'YA' })).message,
      /belum tersedia/
    )
    assert.equal(
      env.store.recentAudit(20).some((row) => row.action.startsWith('dashboard-session-')),
      false
    )
  } finally {
    env.store.close()
    fs.rmSync(env.dir, { recursive: true, force: true })
  }
})

test('dashboard control: detail grup lengkap, fresh, fallback metadata, dan validasi', async () => {
  const env = makeEnv({
    waOverrides: {
      metadata: async (jid) => ({
        jid,
        subject: 'Grup Uji',
        desc: 'Deskripsi grup',
        participants: [
          { jid: '6281111111111@s.whatsapp.net', isAdmin: true, isSuperAdmin: true },
          { jid: '6282222222222@s.whatsapp.net', isAdmin: false }
        ]
      })
    }
  })
  try {
    const fallback = await env.control.handleAction('getGroupDetails', { chatJid: GROUP })
    assert.equal(fallback.ok, true)
    assert.equal(fallback.chatJid, GROUP)
    assert.equal(fallback.fresh, false)
    assert.equal(fallback.group.subject, 'Grup Uji')
    assert.equal(fallback.group.participantCount, 2)
    assert.equal(fallback.group.adminCount, 1)
    assert.equal(fallback.group.participants[0].role, 'superadmin')
    assert.equal(fallback.settings.mode, 'auto')

    env.groupSettings.set(GROUP, { mode: 'approve' })
    const withSettings = await env.control.handleAction('getGroupDetails', { chatJid: GROUP })
    assert.equal(withSettings.settings.mode, 'approve')

    const nonGroup = await env.control.handleAction('getGroupDetails', {
      chatJid: '6281111111111@s.whatsapp.net'
    })
    assert.equal(nonGroup.ok, false)
    assert.match(nonGroup.message, /grup/)

    const noWa = createDashboardControl({
      store: env.store,
      config: env.config,
      groupSettings: env.groupSettings,
      moderator: env.moderator,
      wa: null,
      now: () => 1700000000
    })
    const noConnection = await noWa.handleAction('getGroupDetails', { chatJid: GROUP })
    assert.equal(noConnection.ok, false)
    assert.match(noConnection.message, /belum siap/)
  } finally {
    env.store.close()
    fs.rmSync(env.dir, { recursive: true, force: true })
  }

  const calls = []
  const freshEnv = makeEnv({
    waOverrides: {
      groupDetails: async (chatJid, options) => {
        calls.push([chatJid, options])
        return {
          jid: chatJid,
          subject: 'Grup Detail',
          size: 3,
          participantCount: 3,
          adminCount: 2,
          superAdminCount: 1,
          botIsAdmin: true,
          participants: [
            { jid: '999999999999@lid', role: 'admin', isBot: true },
            { jid: '6282222222222@s.whatsapp.net', role: 'member', isBot: false }
          ],
          fetchedAt: 1234
        }
      }
    }
  })
  try {
    const result = await freshEnv.control.handleAction('getGroupDetails', {
      chatJid: GROUP,
      fresh: '1'
    })
    assert.equal(result.ok, true)
    assert.equal(result.fresh, true)
    assert.equal(result.group.subject, 'Grup Detail')
    assert.equal(result.group.botIsAdmin, true)
    assert.equal(result.group.participants.length, 2)
    assert.deepEqual(calls, [[GROUP, { fresh: true }]])

    const cached = await freshEnv.control.handleAction('getGroupDetails', { chatJid: GROUP })
    assert.equal(cached.fresh, false)
    assert.deepEqual(calls[1], [GROUP, { fresh: false }])
  } finally {
    freshEnv.store.close()
    fs.rmSync(freshEnv.dir, { recursive: true, force: true })
  }
})

test('dashboard control: editor persona lewat controller dengan whitelist, audit, dan reload', async () => {
  const baseDir = fs.mkdtempSync(path.join('/tmp/opencode', 'celia-ctrl-persona-'))
  const personaDir = path.join(baseDir, 'persona')
  fs.mkdirSync(personaDir, { recursive: true })
  fs.writeFileSync(path.join(personaDir, 'persona.md'), 'Profil awal Celia\n')
  fs.writeFileSync(path.join(personaDir, 'character.md'), 'Karakter awal Celia\n')
  fs.writeFileSync(path.join(personaDir, 'examples.json'), '["contoh satu"]\n')
  const configFile = path.join(baseDir, 'config', 'config.json')
  fs.mkdirSync(path.dirname(configFile), { recursive: true })
  fs.writeFileSync(
    configFile,
    JSON.stringify({
      botName: 'Celia',
      llm: { apiKey: 'sk-rahasia-ctrl' },
      dashboard: { token: 'token-dashboard-ctrl' },
      persona: { enabled: true, ownerName: 'Owner Lama', autonomy: { level: 'high' } }
    })
  )
  const managerConfig = {
    persona: {
      enabled: true,
      ownerName: 'Owner Lama',
      autonomy: { level: 'high' }
    }
  }
  const persona = {
    profile: 'Profil awal Celia',
    character: 'Karakter awal Celia',
    examples: ['contoh satu']
  }
  const personaManager = createPersonaManager({
    dir: personaDir,
    configFile,
    config: managerConfig,
    persona
  })
  const env = makeEnv({ personaManager })
  try {
    const read = await env.control.handleAction('getPersona')
    assert.equal(read.ok, true)
    assert.equal(read.profile, 'Profil awal Celia')
    assert.equal(read.config.ownerName, 'Owner Lama')
    assert.doesNotMatch(JSON.stringify(read), /sk-rahasia-ctrl|token-dashboard-ctrl/)

    const unknown = await env.control.handleAction('savePersona', {
      profile: 'x',
      admin: true
    })
    assert.equal(unknown.ok, false)
    assert.match(unknown.message, /field persona tidak dikenal/)

    const invalid = await env.control.handleAction('savePersona', {
      config: { replyChance: 9 }
    })
    assert.equal(invalid.ok, false)
    assert.match(invalid.message, /rentang/)

    const saved = await env.control.handleAction('savePersona', {
      profile: 'Profil rahasia baru',
      examples: ['a', 'b'],
      config: { ownerName: 'Owner Baru', autonomy: { maxRepliesPerHour: 7 } }
    })
    assert.equal(saved.ok, true)
    assert.match(saved.message, /disimpan/)
    assert.equal(saved.profile, 'Profil rahasia baru')
    assert.deepEqual(saved.examples, ['a', 'b'])
    assert.equal(saved.config.ownerName, 'Owner Baru')
    assert.equal(saved.config.autonomy.level, 'high')
    assert.equal(saved.config.autonomy.maxRepliesPerHour, 7)
    assert.equal(persona.profile, 'Profil rahasia baru')
    assert.equal(managerConfig.persona.ownerName, 'Owner Baru')
    assert.equal(managerConfig.persona.autonomy.level, 'high')

    const raw = JSON.parse(fs.readFileSync(configFile, 'utf8'))
    assert.equal(raw.llm.apiKey, 'sk-rahasia-ctrl')
    assert.equal(raw.dashboard.token, 'token-dashboard-ctrl')
    assert.equal(raw.persona.ownerName, 'Owner Baru')
    assert.equal(raw.persona.autonomy.maxRepliesPerHour, 7)
    assert.equal(raw.persona.autonomy.level, 'high')

    const auditRows = env.store.recentAudit(50)
    const saveAudit = auditRows.filter((row) => row.action === 'dashboard-save-persona')
    assert.equal(saveAudit.length >= 2, true)
    const successAudit = saveAudit.find((row) => /^ok:/.test(String(row.detail)))
    assert.match(String(successAudit?.detail), /files=profile,examples/)
    assert.match(String(successAudit?.detail), /config=ownerName,autonomy\.maxRepliesPerHour/)
    assert.equal(
      auditRows.some(
        (row) => row.action === 'dashboard-save-persona' && /^gagal:/.test(String(row.detail))
      ),
      true
    )
    assert.doesNotMatch(
      JSON.stringify(auditRows),
      /Profil rahasia baru|sk-rahasia-ctrl|token-dashboard-ctrl/
    )

    fs.writeFileSync(path.join(personaDir, 'persona.md'), 'Diubah manual di disk\n')
    const reloaded = await env.control.handleAction('reloadPersona')
    assert.equal(reloaded.ok, true)
    assert.equal(reloaded.profile, 'Diubah manual di disk')
    assert.equal(persona.profile, 'Diubah manual di disk')
    assert.equal(
      env.store.recentAudit(50).some((row) => row.action === 'dashboard-reload-persona'),
      true
    )
  } finally {
    env.store.close()
    fs.rmSync(env.dir, { recursive: true, force: true })
    fs.rmSync(baseDir, { recursive: true, force: true })
  }
})

test('dashboard control: sinkronisasi daftar grup memanggil WA, audit, dan error aman', async () => {
  const okEnv = makeEnv({
    waOverrides: {
      syncGroups: async () => ({ fetched: 3, at: 123 })
    }
  })
  try {
    const result = await okEnv.control.handleAction('syncGroups')
    assert.equal(result.ok, true)
    assert.equal(result.fetched, 3)
    assert.match(result.message, /3 grup/)
    assert.equal(
      okEnv.store
        .recentAudit(20)
        .some(
          (row) =>
            row.action === 'dashboard-sync-groups' && String(row.detail).includes('3 grup')
        ),
      true
    )
  } finally {
    okEnv.store.close()
    fs.rmSync(okEnv.dir, { recursive: true, force: true })
  }

  const failEnv = makeEnv({
    waOverrides: {
      syncGroups: async () => {
        throw new Error('query timeout')
      }
    }
  })
  try {
    const failed = await failEnv.control.handleAction('syncGroups')
    assert.equal(failed.ok, false)
    assert.match(failed.message, /query timeout/)
    assert.equal(
      failEnv.store
        .recentAudit(20)
        .some(
          (row) =>
            row.action === 'dashboard-sync-groups' && /^gagal:/.test(String(row.detail))
        ),
      true
    )
  } finally {
    failEnv.store.close()
    fs.rmSync(failEnv.dir, { recursive: true, force: true })
  }

  const noSyncEnv = makeEnv()
  try {
    const unavailable = await noSyncEnv.control.handleAction('syncGroups')
    assert.equal(unavailable.ok, false)
    assert.match(unavailable.message, /tidak tersedia/)
  } finally {
    noSyncEnv.store.close()
    fs.rmSync(noSyncEnv.dir, { recursive: true, force: true })
  }
})

test('dashboard control: warn manual menghormati mode efektif grup (dry-run hanya audit)', async () => {
  const dryEnv = makeEnv({ mode: 'dry-run' })
  try {
    const result = await dryEnv.control.handleAction('moderationAction', {
      chatJid: GROUP,
      memberJid: MEMBER,
      moderationType: 'warn',
      reason: 'uji dry-run'
    })
    assert.equal(result.ok, true)
    assert.match(result.message, /dry-run/i)
    assert.equal(dryEnv.actions.some((a) => a[0] === 'send'), false)
    assert.equal(dryEnv.store.listPending().length, 0)
    const row = dryEnv.store
      .recentAudit(20)
      .find((item) => item.action === 'dashboard-moderation-warn')
    assert.ok(row)
    assert.match(String(row.detail), /uji dry-run/)
  } finally {
    dryEnv.store.close()
    fs.rmSync(dryEnv.dir, { recursive: true, force: true })
  }

  // Override mode per grup ke dry-run mengalahkan mode global auto.
  const groupEnv = makeEnv({ mode: 'auto' })
  try {
    groupEnv.groupSettings.set(GROUP, { mode: 'dry-run' })
    const result = await groupEnv.control.handleAction('moderationAction', {
      chatJid: GROUP,
      memberJid: MEMBER,
      moderationType: 'warn',
      reason: 'uji dry-run grup'
    })
    assert.equal(result.ok, true)
    assert.match(result.message, /dry-run/i)
    assert.equal(groupEnv.actions.some((a) => a[0] === 'send'), false)
  } finally {
    groupEnv.store.close()
    fs.rmSync(groupEnv.dir, { recursive: true, force: true })
  }

  // Mode auto tetap mengirim peringatan.
  const autoEnv = makeEnv({ mode: 'auto' })
  try {
    const result = await autoEnv.control.handleAction('moderationAction', {
      chatJid: GROUP,
      memberJid: MEMBER,
      moderationType: 'warn',
      reason: 'uji auto'
    })
    assert.equal(result.ok, true)
    assert.equal(
      autoEnv.actions.some((a) => a[0] === 'send' && /uji auto/.test(String(a[2]?.text))),
      true
    )
  } finally {
    autoEnv.store.close()
    fs.rmSync(autoEnv.dir, { recursive: true, force: true })
  }
})
