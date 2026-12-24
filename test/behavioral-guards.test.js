import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { Store } from '../src/db.js'
import { Discussion } from '../src/discuss.js'
import { LLM } from '../src/llm.js'
import { AutonomousMind } from '../src/cognitive/autonomous-mind.js'

const ANDI = '628111111111@s.whatsapp.net'

function tempStore() {
  fs.mkdirSync('/tmp/opencode', { recursive: true })
  const dir = fs.mkdtempSync(path.join('/tmp/opencode', 'celia-guards-'))
  return new Store(path.join(dir, 'test.db'))
}

function makeConfig(personaPatch = {}) {
  return {
    botName: 'Celia',
    ownerNumbers: [],
    mode: 'dry-run',
    timezone: 'Asia/Jakarta',
    groups: { accessMode: 'invited', allowList: [], blockList: [] },
    llm: {
      maxToolSteps: 2,
      maxToolCalls: 2,
      toolTimeoutMs: 1000,
      timeoutMs: 5000,
      maxRetries: 0,
      retryDelayMs: 1
    },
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
      governance: { reviewEvery: 1, strategyTtlSec: 3600 },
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
    isBot: (jid) => String(jid || '').startsWith('999999'),
    sameUser: (a, b) =>
      String(a || '').replace(/\D/g, '') === String(b || '').replace(/\D/g, '')
  }
}

async function captureLogs(fn) {
  const lines = []
  const original = console.log
  console.log = (...args) => {
    lines.push(args.map(String).join(' '))
  }
  try {
    const result = await fn()
    return { result, lines }
  } finally {
    console.log = original
  }
}

function seedBoundary(discussion) {
  discussion.social.boundaries.set({
    chatJid: 'g@g.us',
    memberJid: ANDI,
    boundaryType: 'topic',
    subject: 'anime',
    action: 'avoid',
    detail: 'jangan bahas anime',
    at: Math.floor(Date.now() / 1000)
  })
  discussion.record('g@g.us', {
    id: 'M-BOUNDARY-1',
    name: 'Andi',
    text: 'halo celia',
    senderJid: ANDI
  })
}

test('Discussion: balasan yang melanggar batasan ditulis ulang sekali dan hasil bersih dipakai', async () => {
  const store = tempStore()
  try {
    const prompts = []
    const replies = [
      'anime itu seru banget, aku suka banget!',
      'wah, kamu lagi suka hal apa selain kerjaan?'
    ]
    const calls = []
    const llm = {
      enabled: true,
      async chat(options) {
        calls.push(options)
        prompts.push(options.messages[1].content)
        return replies.shift()
      }
    }
    const discussion = new Discussion({
      config: makeConfig(),
      llm,
      persona: {},
      wa: makeWa(),
      store
    })
    seedBoundary(discussion)

    const { result, lines } = await captureLogs(() =>
      discussion.generateReply({
        chatJid: 'g@g.us',
        senderName: 'Andi',
        senderJid: ANDI,
        correlationId: 'corr-boundary-ok'
      })
    )

    assert.equal(result, 'wah, kamu lagi suka hal apa selain kerjaan?')
    assert.equal(calls.length, 2)
    assert.equal(calls[1].usageContext.correlationId, 'corr-boundary-ok')
    assert.equal(calls[1].usageContext.purpose, 'reply')
    assert.match(prompts[0], /Batasan eksplisit/)
    assert.match(calls[1].messages.at(-1).content, /melanggar batasan eksplisit anggota/)
    const output = lines.join('\n')
    assert.match(output, /\[batasan\]\[cid=corr-boundary-ok\] g@g\.us: balasan menyentuh batasan/)
    assert.match(output, /\[batasan\]\[cid=corr-boundary-ok\] g@g\.us: meminta ulang|minta ulang/)
  } finally {
    store.close()
  }
})

test('Discussion: bila hasil tulis ulang masih melanggar batasan, balasan dibatalkan', async () => {
  const store = tempStore()
  try {
    let calls = 0
    const llm = {
      enabled: true,
      async chat() {
        calls += 1
        return 'anime lagi ya, anime terbaik!'
      }
    }
    const discussion = new Discussion({
      config: makeConfig(),
      llm,
      persona: {},
      wa: makeWa(),
      store
    })
    seedBoundary(discussion)

    const { result, lines } = await captureLogs(() =>
      discussion.generateReply({
        chatJid: 'g@g.us',
        senderName: 'Andi',
        senderJid: ANDI,
        correlationId: 'corr-boundary-fail'
      })
    )

    assert.equal(result, null)
    assert.equal(calls, 2)
    const output = lines.join('\n')
    assert.match(output, /\[batasan\]\[cid=corr-boundary-fail\] g@g\.us: balasan menyentuh batasan/)
    assert.match(
      output,
      /\[batasan\]\[cid=corr-boundary-fail\] g@g\.us: hasil tulis ulang masih melanggar batasan, balasan dibatalkan/
    )
  } finally {
    store.close()
  }
})

test('Discussion: balasan yang tidak menyentuh batasan tidak ditulis ulang', async () => {
  const store = tempStore()
  try {
    let calls = 0
    const llm = {
      enabled: true,
      async chat() {
        calls += 1
        return 'aku lagi santai, kamu gimana?'
      }
    }
    const discussion = new Discussion({
      config: makeConfig(),
      llm,
      persona: {},
      wa: makeWa(),
      store
    })
    seedBoundary(discussion)

    const result = await discussion.generateReply({
      chatJid: 'g@g.us',
      senderName: 'Andi',
      senderJid: ANDI,
      correlationId: 'corr-boundary-none'
    })

    assert.equal(result, 'aku lagi santai, kamu gimana?')
    assert.equal(calls, 1)
  } finally {
    store.close()
  }
})

test('Self-governance terintegrasi ke prompt balasan Discussion', async () => {
  const store = tempStore()
  try {
    const now = Math.floor(Date.now() / 1000)
    store.insertReflection({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      action: 'respond',
      success: false,
      issues: ['boundary_violation'],
      summary: 'melanggar batasan eksplisit',
      at: now
    })
    let captured = null
    const llm = {
      enabled: true,
      async chat(options) {
        captured = options.messages[1].content
        return 'oke siap'
      }
    }
    const discussion = new Discussion({
      config: makeConfig(),
      llm,
      persona: {},
      wa: makeWa(),
      store
    })
    const reviewed = await discussion.selfGovernance.maybeReview({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      at: now
    })
    assert.equal(reviewed.ran, true)
    assert.equal(reviewed.result.strategy.strategy_key, 'strengthen_boundaries')
    assert.equal(reviewed.result.strategy.status, 'active')
    assert.equal(
      discussion.selfGovernance.getHints({ chatJid: 'g@g.us', memberJid: ANDI, at: now })
        .strictBoundaries,
      true
    )

    discussion.record('g@g.us', {
      id: 'M-GOV-1',
      name: 'Andi',
      text: 'halo celia',
      senderJid: ANDI
    })
    const reply = await discussion.generateReply({
      chatJid: 'g@g.us',
      senderName: 'Andi',
      senderJid: ANDI,
      correlationId: 'corr-gov-prompt'
    })
    assert.equal(reply, 'oke siap')
    assert.match(captured, /\[Strategi batasan\]: patuhi batasan eksplisit anggota/)
  } finally {
    store.close()
  }
})

test('LLM: log error provider membawa correlation ID dan rahasia teredaksi', async () => {
  const originalFetch = globalThis.fetch
  const secret = 'sk-lograhasia123456789'
  globalThis.fetch = async () =>
    new Response(`token=${secret}`, { status: 500, headers: { 'content-type': 'text/plain' } })
  try {
    const llm = new LLM({
      baseUrl: 'https://provider.invalid/v1',
      apiKey: 'api-key-yang-tidak-boleh-tercetak',
      model: 'm',
      maxRetries: 0,
      timeoutMs: 1000
    })
    const { result, lines } = await captureLogs(async () => {
      const error = await llm
        .chat({
          messages: [{ role: 'user', content: 'halo' }],
          usageContext: { correlationId: 'corr-llm-err', purpose: 'reply' }
        })
        .catch((e) => e)
      return error
    })
    assert.ok(result instanceof Error)
    assert.equal(result.code, 'LLM_HTTP_ERROR')
    const output = lines.join('\n')
    assert.match(output, /\[llm\]\[cid=corr-llm-err\] gagal setelah 1\/1 percobaan:/)
    assert.match(output, /token=\[REDACTED\]/)
    assert.doesNotMatch(output, new RegExp(secret))
    assert.doesNotMatch(output, /api-key-yang-tidak-boleh-tercetak/)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('AutonomousMind: akses grup ditolak ter-log dengan correlation ID tanpa memicu inisiatif', async () => {
  const store = tempStore()
  try {
    const now = Math.floor(Date.now() / 1000)
    store.appendMemory({
      chatJid: 'g@g.us',
      role: 'user',
      name: 'Andi',
      content: 'halo semua',
      senderJid: ANDI,
      at: now - 7200
    })
    let evaluated = false
    const config = makeConfig({ initiative: { enabled: true } })
    config.groups.blockList = ['g@g.us']
    const mind = new AutonomousMind({
      store,
      config,
      discussion: { config, wa: makeWa(), learning: null },
      initiative: {
        settings: { maxCandidatesPerTick: 1 },
        evaluate() {
          evaluated = true
          return { shouldInitiate: true }
        },
        record() {}
      },
      send: async () => ({ id: 'BOT-X' }),
      now: () => now
    })
    const { result, lines } = await captureLogs(() => mind.tick())
    assert.equal(result.initiatives, 0)
    assert.equal(evaluated, false)
    const output = lines.join('\n')
    assert.match(output, /\[inisiatif\]\[cid=[a-f0-9]+\] g@g\.us: status=lewati alasan=akses:/)
  } finally {
    store.close()
  }
})
