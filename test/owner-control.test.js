import test from 'node:test'
import assert from 'node:assert/strict'
import { parseOwnerCommand, runOwnerCommand } from '../src/owner-control.js'

function makeEnv() {
  const kv = new Map()
  const clears = []
  const config = {
    mode: 'auto',
    botName: 'Celia',
    timezone: 'Asia/Jakarta',
    persona: {
      enabled: true,
      stickerOnEveryReply: false,
      autonomy: { enabled: true }
    }
  }
  const store = {
    getKV: (k) => kv.get(k) ?? null,
    setKV: (k, v) => kv.set(k, v),
    deleteKV: (k) => kv.delete(k),
    clearChatData: (jid) => {
      clears.push(jid)
      return { memory: 3, summary: 1 }
    }
  }
  const group = new Map()
  const groupSettings = {
    get: (jid) => ({ mode: 'auto', conversationEnabled: true, autonomy: { enabled: true }, stickerOnEveryReply: false, ...(group.get(jid) || {}) }),
    set: (jid, patch) => {
      group.set(jid, { ...(group.get(jid) || {}), ...patch, ...(patch.autonomy ? { autonomy: { ...(group.get(jid)?.autonomy || { enabled: true }), ...patch.autonomy } } : {}) })
      return groupSettings.get(jid)
    },
    list: () => [...group.keys()].map((jid) => ({ chatJid: jid }))
  }
  const discussion = { resetContext: (jid) => clears.push(`ctx:${jid}`) }
  const moderator = { store: { listPending: () => [] } }
  const budget = { usageToday: () => ({ total: 1234, calls: 5 }) }
  const moodResets = []
  const mood = {
    get: () => ({ score: 39, level: 'jengkel', label: 'jengkel' }),
    reset: (jid) => moodResets.push(jid)
  }
  return { config, store, groupSettings, discussion, moderator, budget, mood, kv, clears, group, moodResets }
}

test('parseOwnerCommand mengenali perintah owner bahasa natural', () => {
  assert.deepEqual(parseOwnerCommand('pause'), { command: 'pause', value: '' })
  assert.deepEqual(parseOwnerCommand('Celia, lanjut'), { command: 'resume', value: '' })
  assert.deepEqual(parseOwnerCommand('mode dry-run'), { command: 'mode', value: 'dry-run' })
  assert.deepEqual(parseOwnerCommand('celia mode AUTO'), { command: 'mode', value: 'auto' })
  assert.deepEqual(parseOwnerCommand('stiker off'), { command: 'sticker', value: 'off' })
  assert.deepEqual(parseOwnerCommand('otonomi on'), { command: 'autonomy', value: 'on' })
  assert.deepEqual(parseOwnerCommand('lupakan chat ini'), { command: 'forget', value: '' })
  assert.deepEqual(parseOwnerCommand('status'), { command: 'status', value: '' })
  assert.equal(parseOwnerCommand('halo celia apa kabar'), null)
  assert.equal(parseOwnerCommand('mode invalid'), null)
})

test('pause dan resume mengatur flag global', async () => {
  const env = makeEnv()
  const paused = await runOwnerCommand({
    parsed: { command: 'pause', value: '' },
    chatJid: '1@g.us',
    isGroup: true,
    ...env
  })
  assert.match(paused, /pause/i)
  assert.equal(env.kv.get('paused'), '1')

  await runOwnerCommand({
    parsed: { command: 'resume', value: '' },
    chatJid: '1@g.us',
    isGroup: true,
    ...env
  })
  assert.equal(env.kv.has('paused'), false)
})

test('mode di grup mengubah override grup; di DM mengubah global', async () => {
  const env = makeEnv()
  await runOwnerCommand({
    parsed: { command: 'mode', value: 'dry-run' },
    chatJid: '1@g.us',
    isGroup: true,
    ...env
  })
  assert.equal(env.groupSettings.get('1@g.us').mode, 'dry-run')
  assert.equal(env.config.mode, 'auto')

  await runOwnerCommand({
    parsed: { command: 'mode', value: 'approve' },
    chatJid: '6281111111111@s.whatsapp.net',
    isGroup: false,
    ...env
  })
  assert.equal(env.config.mode, 'approve')
  assert.equal(env.kv.get('mode_global'), 'approve')
})

test('forget menghapus data chat dan konteks', async () => {
  const env = makeEnv()
  const reply = await runOwnerCommand({
    parsed: { command: 'forget', value: '' },
    chatJid: '1@g.us',
    isGroup: true,
    ...env
  })
  assert.match(reply, /lupakan/i)
  assert.deepEqual(env.clears, ['1@g.us', 'ctx:1@g.us'])
  assert.deepEqual(env.moodResets, ['1@g.us'])
})

test('status menampilkan token hari ini dan budget', async () => {
  const env = makeEnv()
  const reply = await runOwnerCommand({
    parsed: { command: 'status', value: '' },
    chatJid: '1@g.us',
    isGroup: true,
    ...env
  })
  assert.match(reply, /Status Celia/)
  assert.match(reply, /Token hari ini: 1\.234/)
  assert.match(reply, /Mood Celia di grup ini: jengkel \(39\/100\)/)
  assert.match(reply, /Timezone: Asia\/Jakarta/)
})
