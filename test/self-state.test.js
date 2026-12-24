import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { Store } from '../src/db.js'
import { Discussion } from '../src/discuss.js'
import { AutonomousMind } from '../src/cognitive/autonomous-mind.js'
import {
  SelfState,
  SELF_STATE_PREFIX,
  formatSelfState,
  looksLikeQuestion
} from '../src/cognitive/self-state.js'

const ANDI = '628111111111@s.whatsapp.net'
const BUDI = '628222222222@s.whatsapp.net'

function tempStore() {
  fs.mkdirSync('/tmp/opencode', { recursive: true })
  const dir = fs.mkdtempSync(path.join('/tmp/opencode', 'celia-selfstate-'))
  return { store: new Store(path.join(dir, 'test.db')), dir }
}

function makeConfig(personaPatch = {}) {
  return {
    botName: 'Celia',
    ownerNumbers: [],
    mode: 'approve',
    timezone: 'Asia/Jakarta',
    llm: {
      maxToolSteps: 2,
      maxToolCalls: 2,
      toolTimeoutMs: 1000,
      timeoutMs: 5000,
      maxRetries: 0,
      retryDelayMs: 1
    },
    groups: { accessMode: 'invited', allowList: [], blockList: [] },
    persona: {
      enabled: true,
      ownerOnlyDMs: false,
      groupCooldownSec: 0,
      autoChatGroups: [],
      replyChance: 0,
      maxContextMessages: 20,
      maxContextChars: 8000,
      memoryRecallEnabled: true,
      memoryRecallEpisodes: 3,
      socialEnabled: true,
      socialMaxItems: 5,
      learning: { enabled: false, retentionDays: 90 },
      cognitive: { enabled: false },
      governance: { reviewEvery: 3, strategyTtlSec: 3600 },
      summaryEnabled: false,
      profilesEnabled: false,
      autonomy: { enabled: false },
      selfLearn: { enabled: false },
      initiative: { enabled: false },
      ...personaPatch
    }
  }
}

function makeWa() {
  return {
    botJid: '999999999999@lid',
    selfJids: ['999999999999@lid'],
    isBot: (jid) => String(jid || '').startsWith('999999'),
    sameUser: (a, b) =>
      String(a || '').replace(/\D/g, '') === String(b || '').replace(/\D/g, ''),
    metadata: async () => null
  }
}

test('looksLikeQuestion mengenali tanda tanya dan kata tanya tanpa salah menandai "apa apa"', () => {
  assert.equal(looksLikeQuestion('kamu lagi apa?'), true)
  assert.equal(looksLikeQuestion('gimana kabarnya'), true)
  assert.equal(looksLikeQuestion('ga apa apa kok'), false)
  assert.equal(looksLikeQuestion('aku suka anime'), false)
  assert.equal(looksLikeQuestion(''), false)
})

test('SelfState menyimpan state per chat, persisten, dan terisolasi', () => {
  const { store, dir } = tempStore()
  try {
    const state = new SelfState({
      store,
      now: () => 1000,
      mood: { get: () => ({ score: 72, level: 'senang', label: 'senang' }) },
      goals: {
        activeFor: () => [
          { id: 7, goal_type: 'conversation', description: 'bahas film besok' }
        ]
      },
      topics: { listTopics: () => [] }
    })
    state.observe({
      chatJid: 'g@g.us',
      senderJid: ANDI,
      senderName: 'Andi',
      text: 'film apa yang bagus?',
      isGroup: true,
      at: 900
    })
    state.observe({
      chatJid: 'h@g.us',
      senderJid: BUDI,
      senderName: 'Budi',
      text: 'aku suka masak',
      isGroup: true,
      at: 901
    })

    const g = state.load('g@g.us')
    assert.equal(g.lastHumanName, 'Andi')
    assert.equal(g.lastHumanAt, 900)
    assert.equal(g.focusTopic, 'film')
    assert.equal(g.openQuestion, 'film apa yang bagus?')
    assert.equal(state.load('h@g.us').lastHumanName, 'Budi')
    assert.equal(state.load('h@g.us').focusTopic, 'kuliner')

    // Instance baru membaca state yang sama dari SQLite.
    const reloaded = new SelfState({
      store,
      now: () => 1000,
      mood: { get: () => ({ score: 72, level: 'senang', label: 'senang' }) },
      goals: {
        activeFor: () => [
          { id: 7, goal_type: 'conversation', description: 'bahas film besok' }
        ]
      },
      topics: { listTopics: () => [] }
    })
    const prompt = reloaded.formatPrompt({ chatJid: 'g@g.us', at: 1000 })
    assert.match(prompt, /\[Keadaan diri Celia saat ini\]/)
    assert.match(prompt, /Fokus topik: film/)
    assert.match(prompt, /Lawan bicara terakhir: Andi/)
    assert.match(prompt, /Pertanyaan terakhir yang belum ditanggapi: "film apa yang bagus\?"/)
    assert.match(prompt, /\[conversation\] bahas film besok/)
    assert.match(prompt, /Mood: senang \(72\/100\)/)
    assert.ok(prompt.length <= 800)

    // Pertanyaan sensitif tidak disimpan ke state.
    state.observe({
      chatJid: 'g@g.us',
      senderJid: ANDI,
      senderName: 'Andi',
      text: 'password aku apa?',
      isGroup: true,
      at: 1001
    })
    assert.equal(state.load('g@g.us').openQuestion, null)

    // Aksi teks menutup pertanyaan terbuka; stiker tidak menghapusnya.
    state.observe({
      chatJid: 'h@g.us',
      senderJid: BUDI,
      senderName: 'Budi',
      text: 'gimana caranya?',
      at: 1002
    })
    state.noteAction({ chatJid: 'h@g.us', kind: 'sticker', at: 1003 })
    assert.equal(state.load('h@g.us').openQuestion, 'gimana caranya?')
    assert.equal(state.load('h@g.us').lastAction, 'sticker')
    state.noteAction({ chatJid: 'h@g.us', kind: 'text', at: 1004 })
    assert.equal(state.load('h@g.us').openQuestion, null)
    assert.equal(state.load('h@g.us').lastAction, 'text')

    // formatSelfState aman untuk state kosong/terpotong.
    assert.equal(formatSelfState(null), '')
    assert.ok(formatSelfState(state.load('g@g.us'), { maxChars: 40 }).endsWith('…'))

    // clear menghapus state chat ini saja.
    assert.equal(state.clear('g@g.us'), 1)
    assert.equal(store.getKV(`${SELF_STATE_PREFIX}g@g.us`), null)
    assert.notEqual(store.getKV(`${SELF_STATE_PREFIX}h@g.us`), null)
  } finally {
    store.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('Discussion memperbarui state saat menerima pesan dan menyertakannya ke prompt', async () => {
  const { store, dir } = tempStore()
  try {
    const prompts = []
    const llm = {
      enabled: true,
      async chat(options) {
        prompts.push(options.messages[1].content)
        return 'bisa kok'
      }
    }
    const discussion = new Discussion({
      config: makeConfig(),
      llm,
      persona: {},
      wa: makeWa(),
      store
    })
    discussion.record('g@g.us', {
      id: 'M-1',
      name: 'Andi',
      text: 'kenapa kamu diem aja?',
      senderJid: ANDI
    })
    const before = discussion.selfState.load('g@g.us')
    assert.equal(before.lastHumanName, 'Andi')
    assert.equal(before.openQuestion, 'kenapa kamu diem aja?')

    const reply = await discussion.generateReply({
      chatJid: 'g@g.us',
      correlationId: 'corr-self',
      senderName: 'Andi',
      senderJid: ANDI,
      tools: [],
      isGroup: true,
      mentioned: true,
      senderRole: 'member',
      canUseAdminTools: false,
      mode: 'approve',
      groupMembers: [{ jid: ANDI, phoneNumber: ANDI, name: 'Andi' }]
    })
    assert.ok(reply)
    assert.match(prompts.at(-1), /\[Keadaan diri Celia saat ini\]/)
    assert.match(prompts.at(-1), /Pertanyaan terakhir yang belum ditanggapi: "kenapa kamu diem aja\?"/)
    const after = discussion.selfState.load('g@g.us')
    assert.equal(after.lastAction, 'text')
    assert.equal(after.openQuestion, null)
  } finally {
    store.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('AutonomousMind menyegarkan state diri chat terbaru', async () => {
  const { store, dir } = tempStore()
  try {
    store.appendMemory({
      chatJid: 'g@g.us',
      role: 'user',
      name: 'Andi',
      content: 'film apa yang bagus?',
      senderJid: ANDI,
      at: Math.floor(Date.now() / 1000)
    })
    const selfState = new SelfState({ store, now: () => 5000 })
    const mind = new AutonomousMind({
      store,
      config: makeConfig(),
      discussion: { selfState },
      now: () => 5000
    })
    const result = await mind.tick()
    assert.equal(result.ran, true)
    assert.equal(result.selfStates, 1)
    assert.equal(selfState.load('g@g.us').updatedAt, 5000)
  } finally {
    store.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
