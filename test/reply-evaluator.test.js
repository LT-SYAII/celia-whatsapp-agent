import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { Store } from '../src/db.js'
import { Discussion } from '../src/discuss.js'
import {
  ReplyEvaluator,
  buildEvaluationMessages,
  validateEvaluation
} from '../src/cognitive/reply-evaluator.js'

const ANDI = '628111111111@s.whatsapp.net'

function tempStore() {
  fs.mkdirSync('/tmp/opencode', { recursive: true })
  const dir = fs.mkdtempSync(path.join('/tmp/opencode', 'celia-eval-'))
  return { store: new Store(path.join(dir, 'test.db')), dir }
}

function makeConfig(evaluationEnabled = true) {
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
      evaluation: {
        enabled: evaluationEnabled,
        maxTokens: 180,
        timeoutMs: 10000,
        minScore: 0.6
      },
      summaryEnabled: false,
      profilesEnabled: false,
      autonomy: { enabled: false },
      selfLearn: { enabled: false },
      initiative: { enabled: false }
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

async function waitFor(fn, timeoutMs = 2000) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    if (await fn()) return true
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  throw new Error('waitFor timeout')
}

test('validateEvaluation memvalidasi skor, issue whitelist, dan alasan', () => {
  assert.deepEqual(validateEvaluation('{"score":0.85,"issues":[],"reason":"Relevan"}'), {
    score: 0.85,
    issues: [],
    reason: 'Relevan'
  })
  assert.deepEqual(
    validateEvaluation({ score: 0.4, issues: ['style_mismatch', 'issue_ngawur'], reason: 'x' }),
    { score: 0.4, issues: ['style_mismatch'], reason: 'x' }
  )
  assert.equal(validateEvaluation('bukan json'), null)
  assert.equal(validateEvaluation({ score: 2, issues: [] }), null)
  assert.deepEqual(validateEvaluation({ score: 0.5 }), { score: 0.5, issues: [], reason: '' })
})

test('ReplyEvaluator menilai balasan, menyimpan refleksi evaluator, dan menghormati budget', async () => {
  const { store, dir } = tempStore()
  try {
    const calls = []
    const llm = {
      enabled: true,
      async chat(options) {
        calls.push(options)
        return '{"score":0.9,"issues":[],"reason":"Relevan dan natural"}'
      }
    }
    const evaluator = new ReplyEvaluator({
      llm,
      store,
      config: makeConfig(true),
      now: () => 1000
    })
    assert.equal(evaluator.enabled, true)
    const result = await evaluator.evaluate({
      chatJid: 'g@g.us',
      userText: 'halo celia',
      reply: 'hai juga',
      memberJid: ANDI,
      correlationId: 'eval-1'
    })
    assert.equal(result.ran, true)
    assert.equal(result.score, 0.9)
    assert.equal(result.success, true)
    assert.equal(calls.length, 1)
    assert.equal(calls[0].usageContext.purpose, 'background')
    assert.equal(calls[0].usageContext.correlationId, 'eval-1')
    const prompt = calls[0].messages[1].content
    assert.match(prompt, /<pesan_terakhir>/)
    assert.match(prompt, /halo celia/)
    assert.match(prompt, /<balasan_celia>/)
    assert.match(prompt, /hai juga/)

    const rows = store.listReflections({ chatJid: 'g@g.us', limit: 10 })
    assert.equal(rows.length, 1)
    assert.equal(rows[0].action, 'evaluator')
    assert.equal(rows[0].success, 1)
    assert.match(rows[0].summary, /Evaluator LLM: skor 0\.9/)

    // Budget habis: LLM tidak dipanggil.
    let blockedCalls = 0
    const blockedEvaluator = new ReplyEvaluator({
      llm: {
        enabled: true,
        async chat() {
          blockedCalls += 1
          return '{"score":1,"issues":[]}'
        }
      },
      store,
      config: makeConfig(true),
      budget: { check: () => ({ allowed: false, reason: 'budget_grup' }) }
    })
    const blocked = await blockedEvaluator.evaluate({
      chatJid: 'g@g.us',
      userText: 'halo',
      reply: 'hai'
    })
    assert.equal(blocked.ran, false)
    assert.match(blocked.reason, /budget_grup/)
    assert.equal(blockedCalls, 0)

    // Output tidak valid tidak menyimpan refleksi dan tidak melempar error.
    const invalidEvaluator = new ReplyEvaluator({
      llm: { enabled: true, chat: async () => 'bukan json' },
      store,
      config: makeConfig(true)
    })
    const invalid = await invalidEvaluator.evaluate({
      chatJid: 'g@g.us',
      userText: 'halo',
      reply: 'hai'
    })
    assert.equal(invalid.ran, false)
    assert.equal(invalid.reason, 'output_tidak_valid')
    assert.equal(store.listReflections({ chatJid: 'g@g.us', limit: 10 }).length, 1)

    // Default nonaktif.
    const disabled = new ReplyEvaluator({ llm, store, config: makeConfig(false) })
    assert.equal(disabled.enabled, false)
    assert.equal((await disabled.evaluate({ chatJid: 'g@g.us', reply: 'x' })).ran, false)
  } finally {
    store.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('Discussion memicu evaluator async setelah balasan dan menyimpan refleksi evaluator', async () => {
  const { store, dir } = tempStore()
  try {
    const prompts = []
    const llm = {
      enabled: true,
      async chat(options) {
        const system = String(options.messages?.[0]?.content || '')
        prompts.push(system)
        if (system.includes('Kamu evaluator kualitas balasan')) {
          return '{"score":0.8,"issues":["style_mismatch"],"reason":"Bisa lebih singkat"}'
        }
        return 'halo juga'
      }
    }
    const discussion = new Discussion({
      config: makeConfig(true),
      llm,
      persona: {},
      wa: makeWa(),
      store
    })
    discussion.record('g@g.us', {
      id: 'M-1',
      name: 'Andi',
      text: 'halo celia',
      senderJid: ANDI
    })
    const reply = await discussion.generateReply({
      chatJid: 'g@g.us',
      correlationId: 'corr-eval-int',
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
    assert.equal(reply, 'halo juga')
    assert.ok(prompts.some((item) => item.includes('Kamu evaluator kualitas balasan')))
    await waitFor(
      () =>
        store
          .listReflections({ chatJid: 'g@g.us', limit: 10 })
          .some((row) => row.action === 'evaluator')
    )
    const row = store
      .listReflections({ chatJid: 'g@g.us', limit: 10 })
      .find((entry) => entry.action === 'evaluator')
    assert.equal(row.success, 0)
    assert.deepEqual(row.issues, ['style_mismatch'])
  } finally {
    store.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
