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
    assert.match(html, /\/api\/status/)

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
