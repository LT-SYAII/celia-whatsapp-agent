import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { Store } from '../src/db.js'
import { DEFAULTS } from '../src/config.js'
import { createPersonaManager } from '../src/persona-store.js'
import { WorkingMemory } from '../src/memory/working.js'
import { GroupTopicManager } from '../src/group/topics.js'
import { CognitiveEngine } from '../src/cognitive/core.js'
import { CharacterIdentity } from '../src/cognitive/character.js'
import { GoalTracker } from '../src/cognitive/goals.js'
import { SelfGovernance } from '../src/cognitive/self-governance.js'
import { ReplyEvaluator } from '../src/cognitive/reply-evaluator.js'
import { SocialInitiativeEngine } from '../src/social/initiative.js'
import { LearningService } from '../src/learning/service.js'
import { LearningScheduler } from '../src/learning/scheduler.js'
import { AdaptivePreferences } from '../src/learning/preferences.js'
import { KnowledgeConsolidator } from '../src/learning/consolidation.js'
import { SocialExtractor } from '../src/learning/social-extractor.js'
import { GroupReporter } from '../src/group/reporting.js'
import { ReminderService } from '../src/reminders.js'
import { Discussion } from '../src/discuss.js'

const ANDI = '628111@s.whatsapp.net'
const BUDI = '628222@s.whatsapp.net'

function tempDir(prefix = 'celia-live-') {
  fs.mkdirSync('/tmp/opencode', { recursive: true })
  return fs.mkdtempSync(path.join('/tmp/opencode', prefix))
}

function tempStore() {
  const dir = tempDir()
  return new Store(path.join(dir, 'test.db'))
}

function makeWa() {
  return {
    botJid: '999999999999@lid',
    selfJids: ['999999999999@lid'],
    isBot: (jid) => String(jid).startsWith('999999'),
    sameUser: (a, b) =>
      String(a || '').replace(/\D/g, '') === String(b || '').replace(/\D/g, '')
  }
}

function makeDiscussionConfig(personaPatch = {}) {
  return {
    botName: 'Celia',
    ownerNumbers: [],
    timezone: 'Asia/Jakarta',
    mode: 'auto',
    llm: { maxToolSteps: 4, maxToolCalls: 4, toolTimeoutMs: 1000, timeoutMs: 5000 },
    groups: { accessMode: 'invited', allowList: [], blockList: [] },
    moderation: {
      enabled: true,
      groupAdminTools: 'owner+admin',
      rules: { links: 1, badWords: 1, flood: 2, maxMessagesPerMinute: 10 },
      whitelist: [],
      badWords: [],
      allowedLinkDomains: []
    },
    persona: {
      enabled: true,
      vision: 'humanlike',
      identity: 'character',
      ownerName: '',
      ownerOnlyDMs: false,
      groupCooldownSec: 0,
      autoChatGroups: [],
      replyChance: 0,
      replyDelayMs: [1, 1],
      maxContextMessages: 20,
      maxContextChars: 8000,
      memoryRecallEnabled: true,
      memoryRecallEpisodes: 3,
      socialEnabled: false,
      socialMaxItems: 5,
      learning: { enabled: false },
      cognitive: { enabled: false },
      governance: { reviewEvery: 3, strategyTtlSec: 3600 },
      summaryEnabled: false,
      summarizeEvery: 1,
      profilesEnabled: false,
      profileEvery: 1,
      selfLearn: { enabled: false },
      initiative: { enabled: false },
      autonomy: { enabled: false },
      evaluation: { enabled: false },
      ...personaPatch
    }
  }
}

test('PersonaManager memperbarui config in-place dan reload membaca config.persona dari disk', () => {
  const dir = tempDir()
  const personaDir = path.join(dir, 'persona')
  fs.mkdirSync(personaDir, { recursive: true })
  fs.writeFileSync(path.join(personaDir, 'persona.md'), 'Profil awal\n')
  fs.writeFileSync(path.join(personaDir, 'character.md'), 'Karakter awal\n')
  fs.writeFileSync(path.join(personaDir, 'examples.json'), '["satu"]\n')
  const configFile = path.join(dir, 'config', 'config.json')
  fs.mkdirSync(path.dirname(configFile), { recursive: true })
  fs.writeFileSync(
    configFile,
    JSON.stringify({
      botName: 'Celia',
      llm: { apiKey: 'sk-rahasia-live' },
      dashboard: { token: 'token-rahasia-live' },
      persona: {
        enabled: true,
        ownerName: 'Owner Lama',
        replyChance: 0.35,
        autonomy: { level: 'high', maxRepliesPerHour: 12 }
      }
    })
  )

  const config = {
    persona: {
      enabled: true,
      ownerName: 'Owner Lama',
      replyChance: 0.35,
      autonomy: { level: 'high', maxRepliesPerHour: 12 },
      customUnknownField: { keep: true }
    }
  }
  const personaRef = config.persona
  const autonomyRef = config.persona.autonomy
  const persona = {
    profile: 'Profil awal',
    character: 'Karakter awal',
    examples: ['satu']
  }
  const manager = createPersonaManager({ dir: personaDir, configFile, config, persona })

  try {
    const saved = manager.save({
      profile: 'Profil baru',
      config: {
        ownerName: 'Owner Baru',
        autonomy: { level: 'medium', maxRepliesPerHour: 7 }
      }
    })
    assert.equal(saved.config.ownerName, 'Owner Baru')
    assert.equal(config.persona, personaRef)
    assert.equal(config.persona.autonomy, autonomyRef)
    assert.equal(config.persona.ownerName, 'Owner Baru')
    assert.equal(config.persona.autonomy.level, 'medium')
    assert.equal(config.persona.autonomy.maxRepliesPerHour, 7)
    assert.equal(config.persona.customUnknownField.keep, true)
    assert.equal(persona.profile, 'Profil baru')

    // Edit manual di disk lalu reload: config.persona ikut diperbarui tanpa
    // mengganti objek runtime dan tanpa menyentuh rahasia.
    const raw = JSON.parse(fs.readFileSync(configFile, 'utf8'))
    raw.persona.ownerName = 'Owner Disk'
    raw.persona.replyChance = 0.75
    fs.writeFileSync(configFile, JSON.stringify(raw, null, 2))
    fs.writeFileSync(path.join(personaDir, 'persona.md'), 'Profil dari disk\n')

    const reloaded = manager.reload()
    assert.equal(reloaded.profile, 'Profil dari disk')
    assert.equal(reloaded.config.ownerName, 'Owner Disk')
    assert.equal(reloaded.config.replyChance, 0.75)
    assert.equal(config.persona, personaRef)
    assert.equal(config.persona.autonomy, autonomyRef)
    assert.equal(config.persona.ownerName, 'Owner Disk')
    assert.equal(config.persona.replyChance, 0.75)
    assert.equal(config.persona.customUnknownField.keep, true)
    assert.equal(persona.profile, 'Profil dari disk')

    // config tidak valid tidak boleh menimpa runtime.
    fs.writeFileSync(configFile, '{rusak')
    assert.throws(() => manager.reload(), /tidak valid/)
    assert.equal(config.persona.ownerName, 'Owner Disk')
    assert.equal(persona.profile, 'Profil dari disk')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('semua modul membaca perubahan config.persona secara live tanpa construct ulang', () => {
  const config = structuredClone(DEFAULTS)
  const aiConfig = config.persona

  const workingMemory = new WorkingMemory({
    config,
    maxMessages: aiConfig.maxContextMessages,
    maxChars: aiConfig.maxContextChars
  })
  for (let i = 1; i <= 4; i += 1) {
    workingMemory.append('c@g.us', { id: `M${i}`, name: 'A', text: `pesan ${i}`, senderJid: ANDI })
  }
  assert.equal(workingMemory.entries('c@g.us').length, 4)
  config.persona.maxContextMessages = 2
  assert.equal(workingMemory.maxMessages, 2)
  workingMemory.append('c@g.us', { id: 'M5', name: 'A', text: 'pesan 5', senderJid: ANDI })
  assert.deepEqual(
    workingMemory.entries('c@g.us').map((entry) => entry.text),
    ['pesan 4', 'pesan 5']
  )
  config.persona.maxContextChars = 500
  assert.equal(workingMemory.maxChars, 500)

  const character = new CharacterIdentity({ config })
  assert.equal(character.identityMode, 'character')
  config.persona.identity = 'mimic'
  config.persona.vision = 'default'
  assert.equal(character.identityMode, 'mimic')
  assert.equal(character.vision, 'default')
  assert.equal(character.core.identity, 'mimic')

  config.persona.cognitive.enabled = false
  const engine = new CognitiveEngine({ config })
  assert.equal(engine.enabled, false)
  assert.equal(engine.maxIterations, 2)
  config.persona.cognitive.enabled = true
  config.persona.cognitive.maxReasoningIterations = 1
  config.persona.cognitive.maxPlanSteps = 3
  config.persona.cognitive.maxTokens = 900
  config.persona.cognitive.timeoutMs = 5000
  assert.equal(engine.enabled, true)
  assert.equal(engine.maxIterations, 1)
  assert.equal(engine.maxPlanSteps, 3)
  assert.equal(engine.maxTokens, 900)
  assert.equal(engine.timeoutMs, 5000)
  engine.timeoutMs = 30
  assert.equal(engine.timeoutMs, 30)

  const goals = new GoalTracker({ store: {}, config })
  assert.equal(goals.ttls.conversation, 21600)
  config.persona.cognitive.goalTtlSec.conversation = 999
  assert.equal(goals.ttls.conversation, 999)

  const governance = new SelfGovernance({ store: {}, config })
  assert.equal(governance.reviewEvery, 3)
  config.persona.governance.reviewEvery = 1
  config.persona.governance.strategyTtlSec = 4000
  assert.equal(governance.reviewEvery, 1)
  assert.equal(governance.strategyTtlSec, 4000)

  const evaluator = new ReplyEvaluator({
    llm: { enabled: true, chat: async () => '{}' },
    config
  })
  assert.equal(evaluator.enabled, false)
  config.persona.evaluation.enabled = true
  config.persona.evaluation.maxTokens = 777
  assert.equal(evaluator.enabled, true)
  assert.equal(evaluator.settings.maxTokens, 777)

  const extractor = new SocialExtractor({
    llm: { enabled: true, chat: async () => '{}' },
    config,
    store: {}
  })
  assert.equal(extractor.enabled, false)
  config.persona.learning.socialExtraction.enabled = true
  config.persona.learning.socialExtraction.maxMessages = 17
  assert.equal(extractor.enabled, true)
  assert.equal(extractor.settings.maxMessages, 17)

  const initiative = new SocialInitiativeEngine({ store: {}, config })
  assert.equal(initiative.settings.maxPerDay, 1)
  config.persona.initiative.maxPerDay = 4
  config.timezone = 'Asia/Makassar'
  assert.equal(initiative.settings.maxPerDay, 4)
  assert.equal(initiative.timezone, 'Asia/Makassar')

  const topics = new GroupTopicManager({ store: {}, config })
  assert.equal(topics.coolingAfterSec, 300)
  config.persona.groupTopics.coolingAfterSec = 120
  config.persona.groupTopics.supersedeAfterSec = 30
  assert.equal(topics.coolingAfterSec, 120)
  assert.equal(topics.supersedeAfterSec, 30)

  const learning = new LearningService({ store: {}, config })
  assert.equal(learning.batchSize, 30)
  config.persona.learning.batchSize = 12
  config.persona.profileEvery = 5
  config.persona.summarizeEvery = 6
  config.persona.learning.timeoutMs = 9000
  config.persona.learning.leaseSec = 45
  config.persona.learning.retryBackoffSec = 11
  assert.equal(learning.batchSize, 12)
  assert.equal(learning.profileEvery, 5)
  assert.equal(learning.summarizeEvery, 6)
  assert.equal(learning.timeoutMs, 9000)
  assert.equal(learning.leaseSec, 45)
  assert.equal(learning.retryBackoffSec, 11)

  const scheduler = new LearningScheduler({ store: {}, config })
  assert.equal(scheduler.defaultLeaseSec, 45)
  assert.equal(scheduler.defaultTimeoutMs, 9000)
  assert.equal(scheduler.retryBackoffSec, 11)
  config.persona.learning.leaseSec = 80
  assert.equal(scheduler.defaultLeaseSec, 80)

  const preferences = new AdaptivePreferences({ store: {}, config })
  config.persona.learning.minConfidence = 0.8
  config.persona.learning.maxItems = 9
  config.persona.learning.preferenceTtlSec = 1234
  assert.equal(preferences.minConfidence, 0.8)
  assert.equal(preferences.maxItems, 9)
  assert.equal(preferences.defaultTtlSec, 1234)

  const consolidation = new KnowledgeConsolidator({ store: {}, config })
  config.persona.learning.maxProfileFacts = 8
  assert.equal(consolidation.maxProfileFacts, 8)
  assert.equal(consolidation.minConfidence, 0.8)

  const reporter = new GroupReporter({
    store: {},
    config: { moderation: { adminReporting: { enabled: false } } }
  })
  assert.equal(reporter.settings.enabled, false)
  reporter.config.moderation.adminReporting.enabled = true
  reporter.config.moderation.adminReporting.maxPerDay = 3
  assert.equal(reporter.settings.enabled, true)
  assert.equal(reporter.settings.maxPerDay, 3)

  const reminders = new ReminderService({
    store: {},
    config: { persona: { reminderMaxPerDay: 2 } },
    wa: makeWa(),
    timezone: 'UTC'
  })
  assert.equal(reminders.maxPerChatPerDay, 2)
  reminders.config.persona.reminderMaxPerDay = 7
  assert.equal(reminders.maxPerChatPerDay, 7)

  config.persona.maxContextMessages = 3
  assert.equal(workingMemory.maxMessages, 3)
  assert.equal(aiConfig === config.persona, true)
})

test('Discussion mengikuti toggle social, learning, dan cognitive tanpa restart', async () => {
  // Social: nonaktif saat construct, aktif setelah config berubah.
  {
    const store = tempStore()
    try {
      const config = makeDiscussionConfig()
      const discussion = new Discussion({
        config,
        llm: { enabled: true, chat: async () => 'oke' },
        persona: { profile: 'awal', character: '', examples: [] },
        wa: makeWa(),
        store
      })
      discussion.record('g@g.us', {
        id: 'S1',
        name: 'Andi',
        text: 'aku sama Budi itu teman',
        senderJid: ANDI
      })
      assert.equal(
        discussion.social.relationships.list({ chatJid: 'g@g.us', member: ANDI }).length,
        0
      )
      config.persona.socialEnabled = true
      discussion.record('g@g.us', {
        id: 'S2',
        name: 'Andi',
        text: 'aku sama Budi itu teman',
        senderJid: ANDI
      })
      assert.equal(
        discussion.social.relationships.list({ chatJid: 'g@g.us', member: ANDI }).length > 0,
        true
      )
    } finally {
      store.close()
    }
  }

  // Learning: jalur scheduler hanya aktif setelah learning.enabled true.
  {
    const store = tempStore()
    try {
      const config = makeDiscussionConfig({ summaryEnabled: true, summarizeEvery: 1 })
      const discussion = new Discussion({
        config,
        llm: { enabled: true, chat: async () => 'ringkasan oke' },
        persona: { profile: 'awal', character: '', examples: [] },
        wa: makeWa(),
        store
      })
      const scheduler = discussion.learning.scheduler
      let runs = 0
      const original = scheduler.runExclusive.bind(scheduler)
      scheduler.runExclusive = async (...args) => {
        runs += 1
        return original(...args)
      }
      discussion.record('g@g.us', {
        id: 'L1',
        name: 'Andi',
        text: 'pesan satu',
        senderJid: ANDI
      })
      await new Promise((resolve) => setTimeout(resolve, 30))
      assert.equal(runs, 0)
      config.persona.learning.enabled = true
      discussion.record('g@g.us', {
        id: 'L2',
        name: 'Andi',
        text: 'pesan dua',
        senderJid: ANDI
      })
      await new Promise((resolve) => setTimeout(resolve, 80))
      assert.equal(runs >= 1, true)
    } finally {
      store.close()
    }
  }

  // Cognitive: analyze hanya dipanggil setelah cognitive.enabled true.
  {
    const store = tempStore()
    try {
      const config = makeDiscussionConfig()
      const discussion = new Discussion({
        config,
        llm: { enabled: true, chat: async () => 'balasan oke' },
        persona: { profile: 'awal', character: '', examples: [] },
        wa: makeWa(),
        store
      })
      discussion.record('g@g.us', {
        id: 'C1',
        name: 'Andi',
        text: 'halo apa kabar',
        senderJid: ANDI
      })
      let calls = 0
      discussion.cognitive.analyze = async () => {
        calls += 1
        return null
      }
      await discussion.generateReply({
        chatJid: 'g@g.us',
        senderName: 'Andi',
        senderJid: ANDI,
        isGroup: true
      })
      assert.equal(calls, 0)
      config.persona.cognitive.enabled = true
      discussion.record('g@g.us', {
        id: 'C2',
        name: 'Andi',
        text: 'halo lagi',
        senderJid: ANDI
      })
      await discussion.generateReply({
        chatJid: 'g@g.us',
        senderName: 'Andi',
        senderJid: ANDI,
        isGroup: true
      })
      assert.equal(calls, 1)
    } finally {
      store.close()
    }
  }
})
