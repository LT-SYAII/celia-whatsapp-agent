import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { Store } from '../src/db.js'
import { WorkingMemory } from '../src/memory/working.js'
import { ConversationContinuity } from '../src/conversation/continuity.js'
import { RelationshipMemory } from '../src/social/relationships.js'
import { BoundaryMemory } from '../src/social/boundaries.js'
import { GoalTracker } from '../src/cognitive/goals.js'
import { SocialInitiativeEngine } from '../src/social/initiative.js'
import { AutonomousMind } from '../src/cognitive/autonomous-mind.js'
import { Discussion } from '../src/discuss.js'
import { GroupTopicManager } from '../src/group/topics.js'
import { SelfState } from '../src/cognitive/self-state.js'

const ANDI = '628111@s.whatsapp.net'
const NOON = Math.floor(Date.parse('2026-06-01T05:00:00Z') / 1000) // 12:00 WIB
const LATE_NIGHT = Math.floor(Date.parse('2026-06-01T16:00:00Z') / 1000) // 23:00 WIB

function tempStore() {
  fs.mkdirSync('/tmp/opencode', { recursive: true })
  const dir = fs.mkdtempSync(path.join('/tmp/opencode', 'celia-init-'))
  return new Store(path.join(dir, 'test.db'))
}

function makeConfig(overrides = {}) {
  return {
    botName: 'Celia',
    ownerNumbers: [],
    mode: 'approve',
    timezone: 'Asia/Jakarta',
    llm: { maxToolSteps: 4, maxToolCalls: 4, toolTimeoutMs: 1000, timeoutMs: 5000 },
    groups: { accessMode: 'invited', allowList: [], blockList: [] },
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
      socialEnabled: true,
      socialMaxItems: 5,
      learning: {
        enabled: true,
        minConfidence: 0.6,
        maxItems: 5,
        maxItemsPerBatch: 10,
        batchSize: 30,
        maxTokens: 450,
        timeoutMs: 20000,
        leaseSec: 120,
        retryBackoffSec: 0,
        preferenceTtlSec: 7776000,
        maxProfileFacts: 5
      },
      cognitive: { enabled: false },
      summaryEnabled: false,
      profilesEnabled: false,
      autonomy: {
        enabled: true,
        level: 'high',
        minIntervalSec: 0,
        maxRepliesPerHour: 100,
        prefilter: false,
        mediaChance: 0,
        keywords: []
      },
      selfLearn: { enabled: false },
      initiative: {
        enabled: true,
        maxPerDay: 1,
        maxPerDayGroup: 1,
        minGapSec: 3600,
        minQuietSec: 900,
        minGreetingGapSec: 86400,
        quietHoursStart: 22,
        quietHoursEnd: 7,
        maxCandidatesPerTick: 3
      },
      ...overrides
    }
  }
}

function seedConversation(store, chatJid = 'g@g.us', humanAt = NOON - 7200) {
  store.appendMemory({
    chatJid,
    role: 'user',
    name: 'Andi',
    content: 'film apa yang bagus?',
    senderJid: ANDI,
    messageId: `H-${humanAt}`,
    at: humanAt
  })
  const continuity = new ConversationContinuity({
    store,
    workingMemory: new WorkingMemory({ store })
  })
  continuity.noteMessage({
    chatJid,
    senderJid: ANDI,
    text: 'film apa yang bagus?',
    at: humanAt
  })
  return { continuity }
}

function makeModules(store, config, now = () => NOON) {
  const relationships = new RelationshipMemory({ store, now })
  const boundaries = new BoundaryMemory({ store, now })
  const continuity = new ConversationContinuity({
    store,
    workingMemory: new WorkingMemory({ store }),
    now
  })
  const goals = new GoalTracker({ store, config, now })
  const initiative = new SocialInitiativeEngine({
    store,
    config,
    goals,
    social: { relationships, boundaries, continuity },
    now
  })
  return { relationships, boundaries, continuity, goals, initiative }
}

test('inisiatif DM memakai identitas pengirim dari riwayat dan tetap terisolasi', () => {
  const store = tempStore()
  try {
    const config = makeConfig()
    seedConversation(store, ANDI, NOON - 7200)
    const { initiative } = makeModules(store, config)
    const result = initiative.evaluate({ chatJid: ANDI, isGroup: false, at: NOON })
    assert.equal(result.shouldInitiate, true)
    assert.equal(result.memberJid, ANDI)
    assert.equal(result.isGroup, false)
    assert.equal(result.kind, 'continue_topic')
    // Chat grup lain tidak ikut melihat topik DM
    assert.equal(
      initiative.evaluate({ chatJid: 'g@g.us', isGroup: true, at: NOON }).shouldInitiate,
      false
    )
  } finally {
    store.close()
  }
})

test('inisiatif kontekstual memakai topik berjalan, bukan timer acak', () => {
  const store = tempStore()
  try {
    const config = makeConfig()
    seedConversation(store)
    const { initiative } = makeModules(store, config)
    const result = initiative.evaluate({ chatJid: 'g@g.us', at: NOON })
    assert.equal(result.shouldInitiate, true)
    assert.equal(result.kind, 'continue_topic')
    assert.equal(result.topic, 'film')
    assert.equal(result.memberJid, ANDI)
    assert.match(result.promptHint, /film/i)
    assert.equal(result.isGroup, true)

    // Chat tanpa alasan kontekstual tidak memicu inisiatif.
    store.appendMemory({
      chatJid: 'h@g.us',
      role: 'user',
      name: 'Andi',
      content: 'halo',
      senderJid: ANDI,
      at: NOON - 7200
    })
    const noReason = initiative.evaluate({ chatJid: 'h@g.us', at: NOON })
    assert.equal(noReason.shouldInitiate, false)
    assert.match(noReason.reason, /tidak_ada_alasan_kontekstual/)
  } finally {
    store.close()
  }
})

test('inisiatif menghormati batasan, jam tenang, dan tidak mengulang saat belum dibalas', () => {
  const store = tempStore()
  try {
    const config = makeConfig()
    seedConversation(store)
    const { initiative, boundaries } = makeModules(store, config)

    // Topik yang dibatasi anggota tidak dilanjutkan.
    boundaries.set({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      boundaryType: 'topic',
      subject: 'film',
      at: NOON - 7000
    })
    assert.equal(initiative.evaluate({ chatJid: 'g@g.us', at: NOON }).shouldInitiate, false)
    boundaries.removeBySubject({ chatJid: 'g@g.us', memberJid: ANDI, subject: 'film' })

    // Permintaan jangan menghubungi memblokir inisiatif.
    const contact = boundaries.set({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      boundaryType: 'interaction',
      subject: 'hubungi',
      action: 'stop',
      at: NOON - 7000
    })
    const blocked = initiative.evaluate({ chatJid: 'g@g.us', at: NOON })
    assert.equal(blocked.shouldInitiate, false)
    assert.match(blocked.reason, /dibatasi_anggota/)
    boundaries.remove(contact.id)

    // Jam tenang (23:00 WIB) tidak mengirim inisiatif.
    const quiet = initiative.evaluate({ chatJid: 'g@g.us', at: LATE_NIGHT })
    assert.equal(quiet.shouldInitiate, false)
    assert.equal(quiet.reason, 'jam_tenang')

    // Inisiatif terkirim yang belum dibalas tidak diulang.
    initiative.record({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      kind: 'continue_topic',
      reason: 'topik film',
      message: 'btw filmnya gimana?',
      status: 'sent',
      at: NOON
    })
    const unanswered = initiative.evaluate({ chatJid: 'g@g.us', at: NOON + 100 })
    assert.equal(unanswered.shouldInitiate, false)
    assert.match(unanswered.reason, /belum_dibalas/)

    // Setelah manusia membalas, batas harian tetap berlaku.
    store.appendMemory({
      chatJid: 'g@g.us',
      role: 'user',
      name: 'Andi',
      content: 'filmnya seru',
      senderJid: ANDI,
      at: NOON + 200
    })
    const rateLimited = initiative.evaluate({ chatJid: 'g@g.us', at: NOON + 3700 })
    assert.equal(rateLimited.shouldInitiate, false)
    assert.equal(rateLimited.reason, 'batas_harian_inisiatif')
  } finally {
    store.close()
  }
})

test('inisiatif memprioritaskan goal aktif lalu sapaan untuk relasi eksplisit', () => {
  const store = tempStore()
  try {
    const config = makeConfig()
    store.appendMemory({
      chatJid: 'g@g.us',
      role: 'user',
      name: 'Andi',
      content: 'aku mau belajar bahasa Jepang',
      senderJid: ANDI,
      at: NOON - 7200
    })
    const { initiative, goals } = makeModules(store, config)
    const goal = goals.create({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      goalType: 'temporary',
      description: 'belajar bahasa Jepang',
      at: NOON - 7200
    })
    const byGoal = initiative.evaluate({ chatJid: 'g@g.us', at: NOON })
    assert.equal(byGoal.shouldInitiate, true)
    assert.equal(byGoal.kind, 'follow_up_goal')
    assert.equal(byGoal.goalId, goal.id)
    assert.match(byGoal.promptHint, /belajar bahasa Jepang/)

    // Sapaan hanya untuk relasi eksplisit dan percakapan yang sudah lama sepi.
    const greetStore = tempStore()
    try {
      const greetConfig = makeConfig()
      greetStore.appendMemory({
        chatJid: 'g@g.us',
        role: 'user',
        name: 'Andi',
        content: 'halo',
        senderJid: ANDI,
        at: NOON - 2 * 86400
      })
      const greetModules = makeModules(greetStore, greetConfig)
      greetModules.relationships.upsert({
        chatJid: 'g@g.us',
        memberA: ANDI,
        memberB: '628333@s.whatsapp.net',
        relationType: 'teman',
        source: 'explicit',
        at: NOON - 3 * 86400
      })
      const greeting = greetModules.initiative.evaluate({ chatJid: 'g@g.us', at: NOON })
      assert.equal(greeting.shouldInitiate, true)
      assert.equal(greeting.kind, 'greet')
      assert.match(greeting.promptHint, /Sapa/)
    } finally {
      greetStore.close()
    }
  } finally {
    store.close()
  }
})

test('AutonomousMind tick mengirim inisiatif lewat Discussion dan mencatatnya persisten', async () => {
  const store = tempStore()
  try {
    const config = makeConfig()
    seedConversation(store)
    const provider = {
      enabled: true,
      calls: [],
      async chat(options) {
        this.calls.push(options)
        return 'Eh, film yang kemarin itu jadi ditonton gak?'
      }
    }
    const wa = {
      botJid: '999@lid',
      isBot: (jid) => String(jid).startsWith('999'),
      sameUser: () => false
    }
    const discussion = new Discussion({
      config,
      llm: provider,
      persona: {},
      wa,
      store
    })
    const sent = []
    const mind = new AutonomousMind({
      store,
      config,
      discussion,
      send: async (jid, content) => {
        sent.push({ jid, content })
        return { id: 'BOT-INIT-1' }
      },
      now: () => NOON
    })

    const first = await mind.tick()
    assert.equal(first.ran, true)
    assert.equal(first.initiatives, 1)
    assert.equal(sent.length, 1)
    assert.equal(sent[0].jid, 'g@g.us')
    assert.match(sent[0].content.text, /film/i)
    const initiatives = store.listSocialInitiatives({ chatJid: 'g@g.us' })
    assert.equal(initiatives.length, 1)
    assert.equal(initiatives[0].status, 'sent')
    assert.equal(initiatives[0].kind, 'continue_topic')
    assert.equal(initiatives[0].message, 'Eh, film yg kemarin itu jadi ditonton gak?')

    // Pesan bot tercatat di memori chat (role assistant).
    const rows = store.recentMemory('g@g.us', 5)
    const last = rows.at(-1)
    assert.equal(last.role, 'assistant')
    assert.equal(last.content, 'Eh, film yg kemarin itu jadi ditonton gak?')

    // Tick berikutnya tidak mengirim berulang.
    const second = await mind.tick()
    assert.equal(second.ran, true)
    assert.equal(second.initiatives, 0)
    assert.equal(sent.length, 1)
  } finally {
    store.close()
  }
})

test('AutonomousMind menghormati keputusan diam ([SKIP]) dan tidak mengirim pesan', async () => {
  const store = tempStore()
  try {
    const config = makeConfig()
    seedConversation(store)
    const provider = {
      enabled: true,
      async chat() {
        return '[SKIP]'
      }
    }
    const wa = {
      botJid: '999@lid',
      isBot: (jid) => String(jid).startsWith('999'),
      sameUser: () => false
    }
    const discussion = new Discussion({ config, llm: provider, persona: {}, wa, store })
    let sentCount = 0
    const mind = new AutonomousMind({
      store,
      config,
      discussion,
      send: async () => {
        sentCount += 1
        return { id: 'X' }
      },
      now: () => NOON
    })
    const result = await mind.tick()
    assert.equal(result.ran, true)
    assert.equal(result.initiatives, 0)
    assert.equal(sentCount, 0)
    const log = store.listSocialInitiatives({ chatJid: 'g@g.us' })
    assert.equal(log.length, 1)
    assert.equal(log[0].status, 'skipped')
  } finally {
    store.close()
  }
})

test('batas inisiatif bertahan setelah restart (log dan lease di SQLite)', async () => {
  const store = tempStore()
  try {
    const config = makeConfig()
    seedConversation(store)
    const provider = {
      enabled: true,
      async chat() {
        return 'Eh, filmnya gimana?'
      }
    }
    const wa = {
      botJid: '999@lid',
      isBot: (jid) => String(jid).startsWith('999'),
      sameUser: () => false
    }
    let sent = 0
    const firstDiscussion = new Discussion({ config, llm: provider, persona: {}, wa, store })
    const firstMind = new AutonomousMind({
      store,
      config,
      discussion: firstDiscussion,
      send: async () => {
        sent += 1
        return { id: 'BOT-1' }
      },
      now: () => NOON
    })
    assert.equal((await firstMind.tick()).initiatives, 1)
    assert.equal(sent, 1)

    // Proses baru (restart): tidak boleh mengirim ulang karena log & lease persisten.
    const secondDiscussion = new Discussion({ config, llm: provider, persona: {}, wa, store })
    const secondMind = new AutonomousMind({
      store,
      config,
      discussion: secondDiscussion,
      send: async () => {
        sent += 1
        return { id: 'BOT-2' }
      },
      now: () => NOON + 120
    })
    assert.equal((await secondMind.tick()).initiatives, 0)
    assert.equal(sent, 1)
  } finally {
    store.close()
  }
})

test('agenda otonom persisten memakai pertanyaan terbuka dari SelfState', () => {
  const store = tempStore()
  try {
    const config = makeConfig()
    seedConversation(store)
    const selfState = new SelfState({ store, now: () => NOON })
    selfState.observe({
      chatJid: 'g@g.us',
      senderJid: ANDI,
      senderName: 'Andi',
      text: 'film apa yang bagus?',
      isGroup: true,
      at: NOON - 7200
    })
    const { initiative } = makeModules(store, config)
    initiative.selfState = selfState
    const result = initiative.evaluate({ chatJid: 'g@g.us', at: NOON })
    assert.equal(result.shouldInitiate, true)
    assert.equal(result.kind, 'answer_open_question')
    assert.equal(result.memberJid, ANDI)
    assert.match(result.promptHint, /film apa yang bagus\?/)
    // Agenda kedaluwarsa tidak dipakai.
    assert.equal(
      selfState.agendaFor({ chatJid: 'g@g.us', at: NOON + 7 * 3600, maxAgeSec: 6 * 3600 }),
      null
    )
  } finally {
    store.close()
  }
})

test('topik grup yang sudah completed tidak dipakai sebagai alasan inisiatif', () => {
  const store = tempStore()
  try {
    const config = makeConfig()
    seedConversation(store)
    const topics = new GroupTopicManager({ store, config, now: () => NOON - 7000 })
    topics.processMessage({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      memberName: 'Andi',
      text: 'film apa yang bagus?',
      memoryId: null,
      at: NOON - 7200
    })
    topics.processMessage({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      memberName: 'Andi',
      text: 'oke sip udah paham makasih',
      memoryId: null,
      at: NOON - 7100
    })
    assert.equal(
      topics.getTopic({ chatJid: 'g@g.us', topicKey: 'film' }).status,
      'completed'
    )
    const { initiative } = makeModules(store, config)
    initiative.topics = topics
    const result = initiative.evaluate({ chatJid: 'g@g.us', at: NOON })
    assert.equal(result.shouldInitiate, false)
    assert.equal(result.reason, 'tidak_ada_alasan_kontekstual')
  } finally {
    store.close()
  }
})
