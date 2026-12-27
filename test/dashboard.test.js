import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { Store } from '../src/db.js'
import { DEFAULTS } from '../src/config.js'
import { GroupSettings } from '../src/group-settings.js'
import { Moderator } from '../src/moderator.js'
import { createPersonaManager } from '../src/persona-store.js'
import { buildStatusPayload, startDashboard } from '../src/dashboard.js'

function tempStore() {
  fs.mkdirSync('/tmp/opencode', { recursive: true })
  const dir = fs.mkdtempSync(path.join('/tmp/opencode', 'celia-dash-'))
  return { store: new Store(path.join(dir, 'test.db')), dir }
}

test('buildStatusPayload aman: tanpa API key/token/isi pesan', () => {
  const { store, dir } = tempStore()
  try {
    store.addUsage({
      day: '2026-12-25',
      chatJid: 'g@g.us',
      promptTokens: 100,
      completionTokens: 50
    })
    store.setKV('paused', '1')
    store.appendMemory({
      chatJid: 'g@g.us',
      role: 'user',
      name: 'Andi',
      content: 'pesan pribadi rahasia',
      senderJid: '628111@s.whatsapp.net',
      at: 100
    })
    const payload = buildStatusPayload({
      store,
      config: {
        botName: 'Celia',
        mode: 'auto',
        timezone: 'Asia/Jakarta',
        llm: {
          apiKey: 'sk-rahasia-jangan-bocor',
          dailyTokenBudget: 3000000,
          groupDailyTokenBudget: 1000000
        },
        telegram: { token: '123:rahasia-telegram' },
        moderation: { enabled: true }
      },
      budget: { usageToday: () => ({ day: '2026-12-25', prompt: 100, completion: 50, calls: 1, total: 150 }) },
      groupSettings: {
        list: () => [{ chatJid: 'g@g.us', overrides: { mode: 'auto', autonomy: { enabled: true } }, updatedAt: 10 }]
      },
      stickerLibrary: {
        enabled: true,
        refresh: () => ({ all: [{ file: 'a.webp' }, { file: 'b.webp' }], sets: ['setA'] })
      },
      statusProvider: () => ({ connected: true, botJid: '628999@s.whatsapp.net' }),
      now: () => Date.UTC(2026, 11, 25, 4, 0, 0)
    })
    const json = JSON.stringify(payload)
    assert.equal(payload.botName, 'Celia')
    assert.equal(payload.paused, true)
    assert.equal(payload.connection.connected, true)
    assert.equal(payload.usage.totalTokens, 150)
    assert.equal(payload.usage.calls, 1)
    assert.equal(payload.groups.customSettingsCount, 1)
    assert.deepEqual(payload.groups.settings[0].overrides, ['autonomy', 'mode'])
    assert.equal(payload.stickers.total, 2)
    assert.equal(payload.generatedAt, '2026-12-25T04:00:00.000Z')
    assert.doesNotMatch(json, /sk-rahasia|rahasia-telegram|pesan pribadi rahasia|123:rahasia/)
  } finally {
    store.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('dashboard HTTP menyajikan halaman dan API dengan autentikasi token', async () => {
  const { store, dir } = tempStore()
  let dashboard = null
  try {
    store.addUsage({
      day: '2026-12-25',
      chatJid: 'g@g.us',
      promptTokens: 10,
      completionTokens: 20
    })
    const config = {
      botName: 'Celia',
      mode: 'approve',
      timezone: 'Asia/Jakarta',
      dashboard: { enabled: true, host: '127.0.0.1', port: 0, token: 'token-lokal' },
      llm: { dailyTokenBudget: 1000, groupDailyTokenBudget: 500 },
      moderation: { enabled: true }
    }
    dashboard = await startDashboard({
      store,
      config,
      budget: { usageToday: () => ({ day: '2026-12-25', prompt: 10, completion: 20, calls: 1, total: 30 }) },
      groupSettings: { list: () => [] },
      stickerLibrary: { enabled: false, refresh: () => ({ all: [], sets: [] }) },
      statusProvider: () => ({ connected: false, botJid: null })
    })
    assert.match(dashboard.url, /^http:\/\/127\.0\.0\.1:\d+$/)

    const unauth = await fetch(`${dashboard.url}/api/status`)
    assert.equal(unauth.status, 401)

    const api = await fetch(`${dashboard.url}/api/status?token=token-lokal`)
    assert.equal(api.status, 200)
    const data = await api.json()
    assert.equal(data.botName, 'Celia')
    assert.equal(data.usage.totalTokens, 30)
    assert.equal(data.moderation.pendingApprovals, 0)

    const headerAuth = await fetch(`${dashboard.url}/api/status`, {
      headers: { Authorization: 'Bearer token-lokal' }
    })
    assert.equal(headerAuth.status, 200)

    const page = await fetch(`${dashboard.url}/?token=token-lokal`)
    assert.equal(page.status, 200)
    const html = await page.text()
    assert.match(html, /Celia Dashboard/)
    assert.match(html, /_app\/immutable/)

    const health = await fetch(`${dashboard.url}/health?token=token-lokal`)
    assert.equal(health.status, 200)
    assert.deepEqual(await health.json(), { ok: true })

    const notFound = await fetch(`${dashboard.url}/tidak-ada?token=token-lokal`)
    assert.equal(notFound.status, 404)
  } finally {
    if (dashboard) await dashboard.close()
    store.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('dashboard HTTP: pairing QR/code dan endpoint kontrol dengan token + JSON', async () => {
  const { store, dir } = tempStore()
  let dashboard = null
  try {
    const actions = []
    const pairingRequests = []
    const control = {
      listPending: () => ({ ok: true, pending: [] }),
      handleAction: async (action, payload, opts) => {
        actions.push({ action, payload, actor: opts?.actor })
        return { ok: true, message: `aksi ${action} ok` }
      },
      getDiagnostics: ({ chatJid }) => ({
        ok: true,
        chatJid,
        selfState: { chatJid, lastAction: 'text' },
        topics: []
      }),
      getAudit: ({ limit }) => ({ ok: true, audit: [{ id: 1, limit }] })
    }
    const config = {
      botName: 'Celia',
      mode: 'approve',
      timezone: 'Asia/Jakarta',
      dashboard: { enabled: true, host: '127.0.0.1', port: 0, token: 'token-kontrol' },
      llm: { dailyTokenBudget: 1000, groupDailyTokenBudget: 500 },
      moderation: { enabled: true }
    }
    dashboard = await startDashboard({
      store,
      config,
      control,
      pairingProvider: () => ({
        status: 'waiting_scan',
        qr: '2@abcdefghijklmnop',
        pairingCode: null,
        pairingPhone: null,
        updatedAt: 123
      }),
      connectionProvider: () => ({
        requestPairingCode: async (phone) => {
          pairingRequests.push(phone)
          return {
            status: 'waiting_pairing_code',
            pairingCode: 'ABCD-1234',
            pairingPhone: phone,
            updatedAt: 456
          }
        }
      })
    })

    // pairing butuh token
    assert.equal((await fetch(`${dashboard.url}/api/pairing`)).status, 401)
    const pairingRes = await fetch(`${dashboard.url}/api/pairing`, {
      headers: { 'x-dashboard-token': 'token-kontrol' }
    })
    assert.equal(pairingRes.status, 200)
    const pairingData = await pairingRes.json()
    assert.equal(pairingData.ok, true)
    assert.equal(pairingData.pairing.status, 'waiting_scan')
    assert.match(pairingData.pairing.qrDataUrl, /^data:image\/png;base64,/)

    // pairing code hanya via POST JSON + token header
    const noJsonType = await fetch(`${dashboard.url}/api/pairing/request-code`, {
      method: 'POST',
      headers: { 'x-dashboard-token': 'token-kontrol' },
      body: JSON.stringify({ phone: '628111111111' })
    })
    assert.equal(noJsonType.status, 415)
    const queryOnly = await fetch(
      `${dashboard.url}/api/pairing/request-code?token=token-kontrol`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ phone: '628111111111' })
      }
    )
    assert.equal(queryOnly.status, 401)
    const codeRes = await fetch(`${dashboard.url}/api/pairing/request-code`, {
      method: 'POST',
      headers: {
        'x-dashboard-token': 'token-kontrol',
        'content-type': 'application/json'
      },
      body: JSON.stringify({ phone: '628111111111' })
    })
    assert.equal(codeRes.status, 200)
    const codeData = await codeRes.json()
    assert.equal(codeData.pairing.pairingCode, 'ABCD-1234')
    assert.deepEqual(pairingRequests, ['628111111111'])

    // kontrol: butuh token header + JSON
    assert.equal(
      (
        await fetch(`${dashboard.url}/api/control`, {
          method: 'POST',
          headers: { 'x-dashboard-token': 'token-kontrol' },
          body: JSON.stringify({ action: 'pause' })
        })
      ).status,
      415
    )
    assert.equal(
      (
        await fetch(`${dashboard.url}/api/control?token=token-kontrol`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ action: 'pause' })
        })
      ).status,
      401
    )
    const controlRes = await fetch(`${dashboard.url}/api/control`, {
      method: 'POST',
      headers: {
        'x-dashboard-token': 'token-kontrol',
        'content-type': 'application/json'
      },
      body: JSON.stringify({ action: 'setMode', mode: 'auto' })
    })
    assert.equal(controlRes.status, 200)
    const badJson = await fetch(`${dashboard.url}/api/control`, {
      method: 'POST',
      headers: {
        'x-dashboard-token': 'token-kontrol',
        'content-type': 'application/json'
      },
      body: '{bukan json'
    })
    assert.equal(badJson.status, 400)
    assert.match((await badJson.json()).message, /JSON tidak valid/)
    assert.deepEqual(actions, [
      { action: 'setMode', payload: { mode: 'auto' }, actor: 'dashboard-owner' }
    ])

    const diagnostics = await fetch(
      `${dashboard.url}/api/diagnostics?chatJid=g%40g.us&token=token-kontrol`
    )
    assert.equal(diagnostics.status, 200)
    assert.equal((await diagnostics.json()).selfState.chatJid, 'g@g.us')

    const pendingRes = await fetch(`${dashboard.url}/api/pending?token=token-kontrol`)
    assert.equal(pendingRes.status, 200)
    const auditRes = await fetch(
      `${dashboard.url}/api/audit?limit=5&token=token-kontrol`
    )
    assert.equal(auditRes.status, 200)
    assert.equal((await auditRes.json()).audit[0].limit, 5)

    // static asset tidak butuh token, tetapi shell API tetap aman
    const html = await (await fetch(`${dashboard.url}/`)).text()
    const asset = /href="(\/_app\/immutable\/entry\/start\.[^"]+)"/.exec(html)
    assert.ok(asset)
    assert.equal((await fetch(`${dashboard.url}${asset[1]}`)).status, 200)
  } finally {
    if (dashboard) await dashboard.close()
    store.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('buildStatusPayload memuat sesi, persona, fitur, dan statistik operasional tanpa rahasia', () => {
  const { store, dir } = tempStore()
  try {
    store.appendMemory({
      chatJid: 'g@g.us',
      role: 'user',
      name: 'Andi',
      content: 'pesan pribadi status',
      senderJid: '628111@s.whatsapp.net',
      at: 100
    })
    const recentSec = Math.floor(Date.now() / 1000) - 60
    store.addStrike({
      groupJid: 'g@g.us',
      memberJid: '628111@s.whatsapp.net',
      points: 2,
      reason: 'spam',
      expiryDays: 7,
      at: recentSec
    })
    store.audit({ action: 'uji', actor: 'sistem', at: recentSec })
    store.createPending({
      groupJid: 'g@g.us',
      memberJid: '628111@s.whatsapp.net',
      action: 'kick',
      reason: 'spam',
      at: 301
    })

    const config = {
      botName: 'Celia',
      mode: 'auto',
      timezone: 'Asia/Jakarta',
      llm: {
        apiKey: 'sk-rahasia-status',
        dailyTokenBudget: 5000,
        groupDailyTokenBudget: 1000
      },
      dashboard: { token: 'token-rahasia-status' },
      moderation: {
        enabled: true,
        groupAdminTools: 'owner',
        warnAt: 3,
        kickAt: 6,
        strikeExpiryDays: 10,
        maxActionsPerHour: 4,
        exemptAdmins: false,
        llmJudge: 'flagged',
        rules: { links: 2, badWords: 3, flood: 4, maxMessagesPerMinute: 15 },
        adminReporting: { enabled: false },
        allowedLinkDomains: ['a.com'],
        badWords: ['x'],
        whitelist: ['628']
      },
      telegram: { token: 'telegram-rahasia-status', maxPerSet: 20 },
      persona: {
        enabled: true,
        vision: 'default',
        identity: 'assistant',
        ownerName: 'Owner',
        replyChance: 0.4,
        autoChatGroups: ['g@g.us'],
        maxContextMessages: 30,
        maxContextChars: 8000,
        multiBubble: true,
        maxBubbles: 3,
        replyDelayMs: [1000, 2000],
        memoryRecallEnabled: false,
        socialEnabled: false,
        learning: { enabled: false },
        cognitive: { enabled: false },
        initiative: { enabled: false },
        evaluation: { enabled: true },
        autonomy: { level: 'medium' },
        summaryEnabled: false,
        profilesEnabled: false,
        followUpEnabled: false,
        selfLearn: { enabled: false }
      }
    }
    const payload = buildStatusPayload({
      store,
      config,
      budget: {
        usageToday: () => ({
          day: '2026-12-25',
          prompt: 10,
          completion: 5,
          calls: 1,
          total: 15
        })
      },
      groupSettings: { list: () => [], get: () => null },
      stickerLibrary: {
        enabled: true,
        refresh: () => ({ all: [{ file: 'a.webp' }], sets: ['A', 'B'] })
      },
      moderator: {},
      wa: {
        getCachedGroupSummary: (jid) => ({
          jid,
          subject: 'Grup Cache',
          size: 4,
          participantCount: 4,
          adminCount: 2,
          superAdminCount: 1,
          botIsAdmin: true,
          announce: false,
          restrict: false,
          fetchedAt: 123
        })
      },
      statusProvider: () => ({ connected: true, botJid: '628999@s.whatsapp.net' }),
      pairingProvider: () => ({
        status: 'waiting_scan',
        qr: '2@qr-rahasia-status',
        pairingCode: 'ABCD-1234',
        pairingPhone: '628999',
        lastError: null,
        updatedAt: 10
      }),
      sessionProvider: () => ({
        connected: true,
        registered: true,
        authenticated: true,
        hasCredentials: true,
        hasQr: true,
        hasPairingCode: true,
        canLogout: true,
        clientGeneration: 4,
        meJid: '628999@s.whatsapp.net'
      }),
      now: () => Date.UTC(2026, 11, 25, 4, 0, 0)
    })

    assert.equal(payload.connection.connected, true)
    assert.equal(payload.connection.registered, true)
    assert.equal(payload.connection.authenticated, true)
    assert.equal(payload.connection.hasQr, true)
    assert.equal(payload.connection.hasPairingCode, true)
    assert.equal(payload.session.connected, true)
    assert.equal(payload.session.hasCredentials, true)
    assert.equal(payload.session.canLogout, true)
    assert.equal(payload.session.clientGeneration, 4)
    assert.equal('meJid' in payload.session, false)
    assert.equal(payload.pairing.status, 'waiting_scan')
    assert.equal(payload.pairing.hasQr, true)
    assert.equal(payload.pairing.hasPairingCode, true)

    assert.equal(payload.moderation.groupAdminTools, 'owner')
    assert.equal(payload.moderation.warnAt, 3)
    assert.equal(payload.moderation.kickAt, 6)
    assert.equal(payload.moderation.rules.maxMessagesPerMinute, 15)
    assert.equal(payload.moderation.adminReportingEnabled, false)
    assert.equal(payload.moderation.allowedLinkDomainsCount, 1)
    assert.equal(payload.moderation.badWordsCount, 1)
    assert.equal(payload.moderation.whitelistCount, 1)

    assert.equal(payload.stickers.setCount, 2)
    assert.equal(payload.stickers.maxPerSet, 20)
    assert.equal(payload.persona.ownerName, 'Owner')
    assert.equal(payload.persona.identity, 'assistant')
    assert.equal(payload.persona.autonomyLevel, 'medium')
    assert.deepEqual(payload.persona.replyDelayMs, [1000, 2000])
    assert.equal(payload.features.persona, true)
    assert.equal(payload.features.memoryRecall, false)
    assert.equal(payload.features.evaluation, true)
    assert.equal(payload.features.summaries, false)

    assert.equal(payload.operational.memories, 1)
    assert.equal(payload.operational.activeStrikes, 1)
    assert.equal(payload.operational.auditEvents, 1)
    assert.equal(payload.operational.auditActions24h, 1)
    assert.equal(typeof payload.operational.episodes, 'number')
    assert.equal(typeof payload.runtime.uptimeSec, 'number')
    assert.equal(payload.runtime.nodeVersion, process.version)

    assert.equal(payload.groups.totalKnownChats, 1)
    assert.equal(payload.groups.groupCount, 1)
    assert.equal(payload.groups.knownChats[0].group.subject, 'Grup Cache')
    assert.equal(payload.groups.knownChats[0].group.botIsAdmin, true)

    const json = JSON.stringify(payload)
    assert.doesNotMatch(
      json,
      /sk-rahasia-status|token-rahasia-status|telegram-rahasia-status|qr-rahasia-status|ABCD-1234|pesan pribadi status/
    )
  } finally {
    store.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('dashboard HTTP: /api/group, /api/persona, dan aksi sesi via /api/control', async () => {
  const { store, dir } = tempStore()
  const baseDir = fs.mkdtempSync(path.join('/tmp/opencode', 'celia-dash-persona-http-'))
  const personaDir = path.join(baseDir, 'persona')
  fs.mkdirSync(personaDir, { recursive: true })
  fs.writeFileSync(path.join(personaDir, 'persona.md'), 'Profil awal HTTP\n')
  fs.writeFileSync(path.join(personaDir, 'character.md'), 'Karakter awal HTTP\n')
  fs.writeFileSync(path.join(personaDir, 'examples.json'), '["contoh http"]\n')
  const configFile = path.join(baseDir, 'config', 'config.json')
  fs.mkdirSync(path.dirname(configFile), { recursive: true })
  fs.writeFileSync(
    configFile,
    JSON.stringify({
      botName: 'Celia',
      llm: { apiKey: 'sk-rahasia-http' },
      dashboard: { token: 'token-rahasia-http' },
      persona: { enabled: true, ownerName: 'Owner Lama', autonomy: { level: 'high' } }
    })
  )

  let dashboard = null
  try {
    const config = {
      botName: 'Celia',
      mode: 'auto',
      timezone: 'Asia/Jakarta',
      dashboard: { enabled: true, host: '127.0.0.1', port: 0, token: 'token-http' },
      llm: { dailyTokenBudget: 1000, groupDailyTokenBudget: 500 },
      moderation: { enabled: true },
      persona: { enabled: true, ownerName: 'Owner Lama', autonomy: { level: 'high' } }
    }
    const groupSettings = new GroupSettings({ store, config })
    const personaManager = createPersonaManager({
      dir: personaDir,
      configFile,
      config,
      persona: {
        profile: 'Profil awal HTTP',
        character: 'Karakter awal HTTP',
        examples: ['contoh http']
      }
    })
    const sessionCalls = []
    const session = {
      reconnect: async () => sessionCalls.push('reconnect'),
      disconnect: async () => sessionCalls.push('disconnect'),
      logout: async () => sessionCalls.push('logout'),
      resetSession: async () => sessionCalls.push('resetSession')
    }
    const groupCalls = []
    const wa = {
      botJid: '999999999999@lid',
      selfJids: ['999999999999@lid'],
      groupDetails: async (chatJid, options) => {
        groupCalls.push([chatJid, options])
        return {
          jid: chatJid,
          subject: 'Grup HTTP',
          size: 2,
          participantCount: 2,
          adminCount: 1,
          superAdminCount: 1,
          botIsAdmin: true,
          participants: [
            { jid: '999999999999@lid', role: 'superadmin', isBot: true },
            { jid: '6282222222222@s.whatsapp.net', role: 'member', isBot: false }
          ],
          fetchedAt: 4321
        }
      }
    }
    dashboard = await startDashboard({
      store,
      config,
      groupSettings,
      personaManager,
      session,
      wa
    })

    const headers = { 'x-dashboard-token': 'token-http' }
    const jsonHeaders = { ...headers, 'content-type': 'application/json' }
    const groupJid = '120363000000000001@g.us'

    // /api/group: butuh token; GET boleh query token; chatJid wajib grup.
    assert.equal((await fetch(`${dashboard.url}/api/group?chatJid=${encodeURIComponent(groupJid)}`)).status, 401)
    const groupRes = await fetch(
      `${dashboard.url}/api/group?chatJid=${encodeURIComponent(groupJid)}&token=token-http`
    )
    assert.equal(groupRes.status, 200)
    const groupData = await groupRes.json()
    assert.equal(groupData.ok, true)
    assert.equal(groupData.group.subject, 'Grup HTTP')
    assert.equal(groupData.group.botIsAdmin, true)
    assert.equal(groupData.group.participants[0].role, 'superadmin')
    assert.deepEqual(groupCalls[0], [groupJid, { fresh: false }])

    const freshRes = await fetch(
      `${dashboard.url}/api/group?chatJid=${encodeURIComponent(groupJid)}&fresh=1`,
      { headers }
    )
    assert.equal(freshRes.status, 200)
    assert.equal((await freshRes.json()).fresh, true)
    assert.deepEqual(groupCalls[1], [groupJid, { fresh: true }])

    const nonGroupRes = await fetch(
      `${dashboard.url}/api/group?chatJid=${encodeURIComponent('6281111111111@s.whatsapp.net')}`,
      { headers }
    )
    assert.equal(nonGroupRes.status, 400)
    assert.match((await nonGroupRes.json()).message, /grup/)
    assert.equal((await fetch(`${dashboard.url}/api/group`, { headers })).status, 400)

    // /api/persona GET: whitelist config, tanpa rahasia.
    assert.equal((await fetch(`${dashboard.url}/api/persona`)).status, 401)
    const personaRes = await fetch(`${dashboard.url}/api/persona?token=token-http`)
    assert.equal(personaRes.status, 200)
    const personaData = await personaRes.json()
    assert.equal(personaData.ok, true)
    assert.equal(personaData.profile, 'Profil awal HTTP')
    assert.deepEqual(personaData.examples, ['contoh http'])
    assert.equal(personaData.config.ownerName, 'Owner Lama')
    assert.equal(personaData.config.autonomy.level, 'high')
    assert.doesNotMatch(
      JSON.stringify(personaData),
      /sk-rahasia-http|token-rahasia-http/
    )

    // /api/persona POST: hanya JSON + token header.
    assert.equal(
      (
        await fetch(`${dashboard.url}/api/persona`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ profile: 'x' })
        })
      ).status,
      415
    )
    assert.equal(
      (
        await fetch(`${dashboard.url}/api/persona?token=token-http`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ profile: 'x' })
        })
      ).status,
      401
    )
    assert.equal(
      (
        await fetch(`${dashboard.url}/api/persona`, {
          method: 'POST',
          headers: jsonHeaders,
          body: '{rusak'
        })
      ).status,
      400
    )
    const personaDenied = await fetch(`${dashboard.url}/api/persona`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ profile: 'tidak boleh', admin: true })
    })
    assert.equal(personaDenied.status, 400)
    const personaDeniedData = await personaDenied.json()
    assert.equal(personaDeniedData.ok, false)
    assert.match(personaDeniedData.message, /field persona tidak dikenal/)
    assert.equal(fs.readFileSync(path.join(personaDir, 'persona.md'), 'utf8'), 'Profil awal HTTP\n')

    const personaSaved = await fetch(`${dashboard.url}/api/persona`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({
        profile: 'Profil HTTP baru',
        character: 'Karakter HTTP baru',
        examples: ['contoh baru'],
        config: { ownerName: 'Owner HTTP', replyChance: 0.5 }
      })
    })
    assert.equal(personaSaved.status, 200)
    const savedData = await personaSaved.json()
    assert.equal(savedData.ok, true)
    assert.equal(savedData.profile, 'Profil HTTP baru')
    assert.equal(savedData.config.ownerName, 'Owner HTTP')
    assert.doesNotMatch(JSON.stringify(savedData), /sk-rahasia-http|token-rahasia-http/)
    assert.equal(fs.readFileSync(path.join(personaDir, 'persona.md'), 'utf8'), 'Profil HTTP baru\n')
    const rawConfig = JSON.parse(fs.readFileSync(configFile, 'utf8'))
    assert.equal(rawConfig.llm.apiKey, 'sk-rahasia-http')
    assert.equal(rawConfig.dashboard.token, 'token-rahasia-http')
    assert.equal(rawConfig.persona.ownerName, 'Owner HTTP')
    assert.equal(rawConfig.persona.autonomy.level, 'high')
    assert.equal(
      store.recentAudit(20).some((row) => row.action === 'dashboard-save-persona'),
      true
    )

    // Status memakai config persona yang sudah diperbarui runtime-nya.
    const statusRes = await fetch(`${dashboard.url}/api/status`, { headers })
    assert.equal(statusRes.status, 200)
    const statusData = await statusRes.json()
    assert.equal(statusData.persona.ownerName, 'Owner HTTP')
    assert.equal(statusData.persona.replyChance, 0.5)

    // Aksi sesi lewat /api/control tetap butuh konfirmasi YA untuk logout/reset.
    const withoutConfirm = await fetch(`${dashboard.url}/api/control`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ action: 'sessionLogout' })
    })
    assert.equal(withoutConfirm.status, 400)
    assert.equal((await withoutConfirm.json()).ok, false)
    assert.deepEqual(sessionCalls, [])

    const logoutRes = await fetch(`${dashboard.url}/api/control`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ action: 'sessionLogout', confirm: 'YA' })
    })
    assert.equal(logoutRes.status, 200)
    assert.equal((await logoutRes.json()).ok, true)
    const resetRes = await fetch(`${dashboard.url}/api/control`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ action: 'sessionReset', confirm: 'YA' })
    })
    assert.equal(resetRes.status, 200)
    assert.equal((await resetRes.json()).ok, true)
    assert.deepEqual(sessionCalls, ['logout', 'resetSession'])
    assert.equal(
      store.recentAudit(20).some((row) => row.action === 'dashboard-session-reset'),
      true
    )
  } finally {
    if (dashboard) await dashboard.close()
    store.close()
    fs.rmSync(dir, { recursive: true, force: true })
    fs.rmSync(baseDir, { recursive: true, force: true })
  }
})

test('buildStatusPayload menampilkan grup tersimpan walau tanpa riwayat chat', () => {
  const { store, dir } = tempStore()
  try {
    store.setGroupSummary('1209@g.us', {
      jid: '1209@g.us',
      subject: 'Grup Aktif',
      size: 3,
      participantCount: 3,
      adminCount: 1,
      superAdminCount: 0,
      botIsAdmin: true,
      announce: false,
      restrict: false,
      fetchedAt: 123
    })
    const payload = buildStatusPayload({
      store,
      config: { botName: 'Celia', mode: 'auto', persona: {}, moderation: {} },
      groupSettings: { list: () => [], get: () => null },
      wa: { getCachedGroupSummary: () => null },
      now: () => 1700000000000
    })
    const row = payload.groups.knownChats.find((item) => item.chatJid === '1209@g.us')
    assert.ok(row)
    assert.equal(row.isGroup, true)
    assert.equal(row.group.subject, 'Grup Aktif')
    assert.equal(row.group.botIsAdmin, true)
    assert.equal(payload.groups.groupCount, 1)
  } finally {
    store.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})


test('dashboard HTTP: moderationAction lewat POST /api/control menjalankan warn dan kick', async () => {
  const { store, dir } = tempStore()
  let dashboard = null
  try {
    const config = structuredClone(DEFAULTS)
    config.mode = 'auto'
    config.timezone = 'Asia/Jakarta'
    config.ownerNumbers = ['6281111111111']
    config.dashboard = {
      enabled: true,
      host: '127.0.0.1',
      port: 0,
      token: 'token-moderasi'
    }
    const groupSettings = new GroupSettings({ store, config })
    const sent = []
    const kicked = []
    const wa = {
      botJid: '999999999999@lid',
      selfJids: ['999999999999@lid'],
      isBot: (jid) => String(jid || '').startsWith('999999'),
      sameUser: (a, b) =>
        String(a || '').replace(/\D/g, '') === String(b || '').replace(/\D/g, ''),
      isBotAdmin: async () => true,
      metadata: async () => ({ subject: 'Grup Uji', participants: [] }),
      kick: async (groupJid, memberJid) => kicked.push([groupJid, memberJid]),
      send: async (chatJid, content) => {
        sent.push([chatJid, content])
        return { id: `MSG-${sent.length}` }
      }
    }
    const moderator = new Moderator({
      config,
      store,
      llm: { enabled: false },
      wa,
      groupSettings
    })
    dashboard = await startDashboard({
      store,
      config,
      groupSettings,
      moderator,
      wa
    })

    const headers = {
      'x-dashboard-token': 'token-moderasi',
      'content-type': 'application/json'
    }
    const post = (body) =>
      fetch(`${dashboard.url}/api/control`, {
        method: 'POST',
        headers,
        body: JSON.stringify(body)
      })

    const chatJid = '120363000000000001@g.us'
    const memberJid = '6282222222222@s.whatsapp.net'

    // Payload lama (action berisi tipe moderasi) harus ditolak, bukan
    // menimpa nama aksi moderationAction.
    const oldPayload = await post({
      action: 'warn',
      chatJid,
      memberJid,
      reason: 'spam uji'
    })
    assert.equal(oldPayload.status, 400)
    assert.match((await oldPayload.json()).message, /aksi tidak dikenal: warn/)

    const warnRes = await post({
      action: 'moderationAction',
      chatJid,
      memberJid,
      moderationType: 'warn',
      reason: 'spam uji'
    })
    assert.equal(warnRes.status, 200)
    const warnData = await warnRes.json()
    assert.equal(warnData.ok, true)
    assert.equal(
      sent.some(([, content]) => /spam uji/.test(String(content?.text))),
      true
    )

    const kickRes = await post({
      action: 'moderationAction',
      chatJid,
      memberJid,
      moderationType: 'kick',
      reason: 'spam uji',
      confirm: 'YA'
    })
    assert.equal(kickRes.status, 200)
    const kickData = await kickRes.json()
    assert.equal(kickData.ok, true)
    assert.deepEqual(kicked, [[chatJid, memberJid]])

    const actions = store.recentAudit(30).map((row) => row.action)
    assert.equal(actions.includes('dashboard-moderation-warn'), true)
    assert.equal(actions.includes('dashboard-moderation-kick'), true)
  } finally {
    if (dashboard) await dashboard.close()
    store.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
