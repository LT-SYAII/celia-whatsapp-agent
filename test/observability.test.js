import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { Store } from '../src/db.js'
import { Discussion } from '../src/discuss.js'
import { CognitiveEngine } from '../src/cognitive/core.js'
import { AutonomousMind } from '../src/cognitive/autonomous-mind.js'
import {
  cidTag,
  durationMs,
  newCorrelationId,
  redactSecrets,
  safeError
} from '../src/observability.js'

const ANDI = '628111111111@s.whatsapp.net'

function tempStore() {
  fs.mkdirSync('/tmp/opencode', { recursive: true })
  const dir = fs.mkdtempSync(path.join('/tmp/opencode', 'celia-obs-'))
  return new Store(path.join(dir, 'test.db'))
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

function makeConfig(personaPatch = {}) {
  return {
    botName: 'Celia',
    ownerNumbers: [],
    mode: 'approve',
    timezone: 'Asia/Jakarta',
    groups: { accessMode: 'invited', allowList: [], blockList: [] },
    llm: { maxToolSteps: 2, maxToolCalls: 2, toolTimeoutMs: 1000, timeoutMs: 5000 },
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
      cognitive: {
        enabled: true,
        maxReasoningIterations: 1,
        maxPlanSteps: 3,
        timeoutMs: 5000,
        maxTokens: 200,
        temperature: 0.2,
        minConfidence: 0.35
      },
      summaryEnabled: false,
      profilesEnabled: false,
      autonomy: { enabled: false },
      selfLearn: { enabled: false },
      initiative: {
        enabled: true,
        maxPerDay: 3,
        maxPerDayGroup: 1,
        minGapSec: 0,
        minQuietSec: 0,
        minGreetingGapSec: 0,
        quietHoursStart: 22,
        quietHoursEnd: 7,
        maxCandidatesPerTick: 1
      },
      ...personaPatch
    }
  }
}

const makeWa = () => ({
  botJid: '999999999999@lid',
  isBot: (jid) => String(jid || '').startsWith('999999'),
  sameUser: (a, b) => String(a || '').replace(/\D/g, '') === String(b || '').replace(/\D/g, ''),
  metadata: async () => null
})

test('observability: correlation ID, redaksi kredensial, durasi, dan safeError', () => {
  const id = newCorrelationId()
  assert.match(id, /^[a-f0-9]{12}$/)
  assert.equal(newCorrelationId(1).length, 8)
  assert.equal(newCorrelationId(999).length, 32)
  assert.equal(cidTag(null), '')
  assert.equal(cidTag(id), `[cid=${id}]`)

  const redacted = redactSecrets(
    'Authorization: Bearer abc.def.ghi api_key=sk-rahasia123456789 token: 123456:ABCDEFGHIJKLMNOPQRSTUVWXYZ password=hunter2',
    240
  )
  assert.doesNotMatch(redacted, /abc\.def\.ghi|sk-rahasia|ABCDEFGHIJKLMNOPQRSTUVWXYZ|hunter2/)
  assert.match(redacted, /\[REDACTED\]/)
  assert.equal(redactSecrets('a\n\n  b\tc'), 'a b c')
  assert.equal(redactSecrets('abcdef', 4), 'abcd…')
  assert.equal(redactSecrets('abcdef', 0), 'abcdef')
  assert.equal(safeError(new Error('token=rahasia')), 'token=[REDACTED]')
  assert.ok(durationMs(Date.now() - 50) >= 40)
  assert.equal(durationMs(Date.now() + 10000), 0)
})

test('Discussion: explainReply mengembalikan alasan skip/defer yang eksplisit', () => {
  const baseConfig = {
    botName: 'Celia',
    ownerNumbers: ['628111'],
    persona: {
      enabled: true,
      ownerOnlyDMs: false,
      groupCooldownSec: 60,
      autoChatGroups: [],
      replyChance: 0,
      autonomy: { enabled: true, minIntervalSec: 10, maxRepliesPerHour: 1, prefilter: true }
    }
  }
  const make = (configPatch = {}, deps = {}) => {
    const config = {
      ...baseConfig,
      ...configPatch,
      persona: { ...baseConfig.persona, ...(configPatch.persona || {}) }
    }
    const store = { getKV: () => null, setKV: () => {}, recentMemory: () => [] }
    return new Discussion({
      config,
      llm: deps.llm || { enabled: true, chat: async () => 'ok' },
      persona: {},
      wa: deps.wa || {
        isBot: () => false,
        sameUser: (a, b) =>
          Boolean(a) &&
          Boolean(b) &&
          String(a).replace(/\D/g, '') === String(b).replace(/\D/g, '')
      },
      store: deps.store || null,
      mood: deps.mood || null
    })
  }

  const d = make()
  const base = { chatJid: 'g@g.us', isGroup: true, text: 'halo', senderJid: ANDI }
  assert.deepEqual(d.explainReply({ ...base, fromMe: true }), { ok: false, reason: 'from_me' })
  assert.equal(d.explainReply({ ...base, isGroup: false }).reason, 'dm')

  const noPersona = make({ persona: { enabled: false } })
  assert.equal(noPersona.explainReply(base).reason, 'persona_disabled')
  const noLlm = make({}, { llm: { enabled: false } })
  assert.equal(noLlm.explainReply(base).reason, 'llm_disabled')
  assert.equal(
    d.explainReply({ ...base, settings: { conversationEnabled: false } }).reason,
    'conversation_disabled'
  )

  const ownerOnly = make({ persona: { ownerOnlyDMs: true } })
  assert.equal(
    ownerOnly.explainReply({ ...base, isGroup: false, senderJid: ANDI }).reason,
    'owner_only_dm'
  )
  assert.equal(
    ownerOnly.explainReply({
      ...base,
      isGroup: false,
      senderJid: '628111@s.whatsapp.net'
    }).reason,
    'dm'
  )

  assert.equal(
    d.explainReply({ ...base, repliedToBot: true, quotedParticipant: null }).reason,
    'replied_to_bot'
  )
  assert.equal(d.explainReply({ ...base, mentioned: true }).reason, 'mentioned')

  const lowMood = make({}, { mood: { allowsAutonomy: () => false } })
  assert.equal(lowMood.explainReply(base).reason, 'mood_low')

  d.lastReplyAt.set('g@g.us', Date.now())
  assert.equal(d.explainReply(base).reason, 'group_cooldown')
  d.lastReplyAt.clear()

  const auto = make({ persona: { autoChatGroups: ['g@g.us'], replyChance: 1, autonomy: { enabled: false } } })
  assert.equal(auto.explainReply(base).reason, 'auto_group_chance')

  const noAutonomy = make({ persona: { autonomy: { enabled: false } } })
  assert.equal(noAutonomy.explainReply(base).reason, 'autonomy_disabled')

  const interval = make()
  interval.lastAttemptAt.set('g@g.us', Date.now())
  assert.equal(interval.explainReply(base).reason, 'autonomy_interval')

  const hourly = make()
  hourly.replyTimes.set('g@g.us', [Date.now(), Date.now()])
  assert.equal(hourly.explainReply(base).reason, 'autonomy_hourly_limit')

  const prefilter = make()
  assert.equal(prefilter.explainReply({ ...base, text: 'wkwk' }).reason, 'autonomy_prefilter')
  const allowed = prefilter.explainReply({ ...base, text: 'menurutmu film apa yang seru?' })
  assert.deepEqual(allowed, { ok: true, reason: 'autonomy' })
  assert.equal(prefilter.shouldReply(base), false)
  assert.ok(prefilter.lastAttemptAt.get('g@g.us') > 0)
})

test('Discussion: log retrieval dan error provider membawa correlation ID serta teredaksi', async () => {
  const store = tempStore()
  try {
    const config = makeConfig({
      cognitive: { enabled: false },
      socialEnabled: false,
      learning: { enabled: false }
    })
    const secret = 'sk-superrahasia123456789'
    const llm = {
      enabled: true,
      async chat() {
        throw new Error(`Authorization: Bearer ${secret} gagal`)
      }
    }
    const discussion = new Discussion({
      config,
      llm,
      persona: {},
      wa: makeWa(),
      store
    })
    discussion.record('g@g.us', {
      id: 'M1',
      name: 'Andi',
      text: 'halo',
      senderJid: ANDI
    })

    const { lines } = await captureLogs(() =>
      discussion.generateReply({
        chatJid: 'g@g.us',
        senderName: 'Andi',
        senderJid: ANDI,
        correlationId: 'corr-discuss-1'
      })
    )
    const output = lines.join('\n')
    assert.match(output, /\[memori\]\[cid=corr-discuss-1\] g@g\.us: status=ok episode=0/)
    assert.match(output, /\[llm\]\[cid=corr-discuss-1\] g@g\.us: gagal membuat balasan:/)
    assert.match(output, /\[REDACTED\]/)
    assert.doesNotMatch(output, new RegExp(secret))
  } finally {
    store.close()
  }
})

test('CognitiveEngine: fallback heuristik tetap ter-log dengan cid dan error teredaksi', async () => {
  const store = tempStore()
  try {
    const config = makeConfig()
    const secret = 'sk-cognitive123456789'
    const engine = new CognitiveEngine({
      llm: {
        enabled: true,
        async chat() {
          throw new Error(`koneksi gagal token=${secret}`)
        }
      },
      config,
      store
    })
    const { result, lines } = await captureLogs(() =>
      engine.analyze({
        chatJid: 'g@g.us',
        senderName: 'Andi',
        senderJid: ANDI,
        text: 'halo celia',
        usageContext: { chatJid: 'g@g.us', purpose: 'cognitive', correlationId: 'corr-core-1' }
      })
    )
    assert.equal(result.fallback, true)
    assert.equal(result.providerFailed, true)
    const output = lines.join('\n')
    assert.match(output, /\[kognitif\]\[cid=corr-core-1\] g@g\.us: fallback heuristik/)
    assert.match(output, /\[REDACTED\]/)
    assert.doesNotMatch(output, new RegExp(secret))
  } finally {
    store.close()
  }
})

test('AutonomousMind: log skip memakai correlation ID dan meneruskan cid ke generateReply', async () => {
  const store = tempStore()
  try {
    const now = Math.floor(Date.now() / 1000)
    store.appendMemory({
      chatJid: 'g@g.us',
      role: 'user',
      name: 'Andi',
      content: 'film apa yang bagus?',
      senderJid: ANDI,
      at: now - 7200
    })
    const config = makeConfig()
    const recorded = []
    let seenCorrelationId = null
    const initiative = {
      settings: { maxCandidatesPerTick: 1, minGapSec: 3600 },
      evaluate() {
        return {
          shouldInitiate: true,
          memberJid: ANDI,
          memberName: 'Andi',
          kind: 'continue_topic',
          reason: 'topik film',
          promptHint: 'lanjutkan topik film'
        }
      },
      record(entry) {
        recorded.push(entry)
      }
    }
    const discussion = {
      config,
      wa: makeWa(),
      learning: null,
      async generateReply(args) {
        seenCorrelationId = args.correlationId
        return null
      }
    }
    const mind = new AutonomousMind({
      store,
      config,
      discussion,
      initiative,
      send: async () => ({ id: 'BOT-1' }),
      now: () => now
    })

    const { result, lines } = await captureLogs(() => mind.tick())
    assert.equal(result.initiatives, 0)
    assert.equal(recorded.length, 1)
    assert.equal(recorded[0].status, 'skipped')
    const output = lines.join('\n')
    const match = /\[inisiatif\]\[cid=([a-f0-9]+)\] g@g\.us: status=skip alasan=cognitive_skip/.exec(
      output
    )
    assert.ok(match, output)
    assert.equal(seenCorrelationId, match[1])
  } finally {
    store.close()
  }
})

test('AutonomousMind: alasan skip inisiatif/akses ter-redaksi tanpa membocorkan rahasia', async () => {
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
    const config = makeConfig({ initiative: { enabled: true } })
    config.groups.blockList = []
    const secret = 'Bearer superrahasia123456789'
    const initiative = {
      settings: { maxCandidatesPerTick: 1 },
      evaluate() {
        return { shouldInitiate: false, reason: `dibatasi ${secret}` }
      },
      record() {}
    }
    const discussion = { config, wa: makeWa(), learning: null }
    const mind = new AutonomousMind({
      store,
      config,
      discussion,
      initiative,
      send: async () => ({ id: 'BOT-2' }),
      now: () => now
    })

    const { result, lines } = await captureLogs(() => mind.tick())
    assert.equal(result.initiatives, 0)
    const output = lines.join('\n')
    assert.match(output, /\[inisiatif\]\[cid=[a-f0-9]+\] g@g\.us: status=lewati alasan=dibatasi/)
    assert.match(output, /\[REDACTED\]/)
    assert.doesNotMatch(output, new RegExp(secret.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
  } finally {
    store.close()
  }
})
