import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { Store } from '../src/db.js'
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
