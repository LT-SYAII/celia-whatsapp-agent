import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { Store } from '../src/db.js'
import { Discussion } from '../src/discuss.js'
import { AdaptivePreferences } from '../src/learning/preferences.js'
import { LearningScheduler } from '../src/learning/scheduler.js'
import { runOwnerCommand } from '../src/owner-control.js'

const ANDI = '628111@s.whatsapp.net'
const BUDI = '628222@s.whatsapp.net'
const BOT = '999@lid'

function tempStore() {
  fs.mkdirSync('/tmp/opencode', { recursive: true })
  const dir = fs.mkdtempSync(path.join('/tmp/opencode', 'celia-learn-'))
  return new Store(path.join(dir, 'test.db'))
}

async function waitFor(fn, timeoutMs = 10000) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    if (await fn()) return true
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error('waitFor timeout')
}

function makeConfig(personaPatch = {}) {
  return {
    botName: 'Celia',
    ownerNumbers: [],
    mode: 'approve',
    timezone: 'Asia/Jakarta',
    llm: { maxToolSteps: 4, maxToolCalls: 4, toolTimeoutMs: 1000 },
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
      cognitive: {
        enabled: true,
        maxReasoningIterations: 2,
        maxPlanSteps: 5,
        timeoutMs: 15000,
        maxTokens: 350,
        temperature: 0.2,
        minConfidence: 0.35,
        goalTtlSec: { conversation: 21600, temporary: 86400, long_term: 2592000 }
      },
      summaryEnabled: true,
      summarizeEvery: 2,
      profilesEnabled: true,
      profileEvery: 2,
      autonomy: { enabled: false },
      selfLearn: { enabled: false },
      ...personaPatch
    }
  }
}

function makeWa() {
  return { isBot: (jid) => String(jid).startsWith('999'), sameUser: () => false }
}

const defaultReasoning = JSON.stringify({
  intent: 'question',
  confidence: 0.9,
  ambiguous: false,
  needsClarification: false,
  summary: 'tanya jadwal',
  objective: 'jawab',
  candidates: [{ action: 'respond', reason: 'jawab', confidence: 0.9 }],
  selected: { action: 'respond', reason: 'jawab', confidence: 0.9 },
  plan: [{ action: 'respond', description: 'jawab' }],
  goal: null,
  goalUpdate: null,
  incomplete: false
})

function makeProvider(handlers = {}) {
  const calls = []
  return {
    enabled: true,
    calls,
    async chat(options) {
      calls.push(options)
      const system = String(options.messages?.[0]?.content || '')
      if (system.includes('mengekstrak informasi terstruktur')) {
        return handlers.extract ? handlers.extract(options, calls) : JSON.stringify({ items: [] })
      }
      if (system.includes('mesin reasoning internal Celia')) {
        return handlers.reason ? handlers.reason(options, calls) : defaultReasoning
      }
      if (system.includes('merangkum percakapan grup')) {
        return handlers.summarize ? handlers.summarize(options, calls) : 'Ringkasan grup.'
      }
      if (system.includes('mengamati gaya sebuah grup')) {
        return handlers.style ? handlers.style(options, calls) : 'catatan gaya grup'
      }
      return handlers.reply ? handlers.reply(options, calls) : 'Jumat ya.'
    }
  }
}

function extractionItems(userText) {
  const ids = [...userText.matchAll(/memoryId=(\d+)/g)].map((match) => Number(match[1]))
  if (userText.includes('Nama: Andi')) {
    return JSON.stringify({
      items: [
        {
          kind: 'fact',
          key: 'suka_anime',
          value: 'suka anime',
          confidence: 0.85,
          evidence: [{ memoryId: ids[0], quote: 'suka anime' }]
        },
        {
          kind: 'preference',
          key: 'panjang_jawaban',
          value: 'singkat',
          confidence: 0.9,
          evidence: [{ memoryId: ids[ids.length - 1], quote: 'jawab singkat' }]
        }
      ]
    })
  }
  return JSON.stringify({
    items: [
      {
        kind: 'fact',
        key: 'suka_coding',
        value: 'suka coding',
        confidence: 0.85,
        evidence: [{ memoryId: ids[0], quote: 'suka coding' }]
      },
      {
        kind: 'preference',
        key: 'formalitas',
        value: 'formal',
        confidence: 0.9,
        evidence: [{ memoryId: ids[ids.length - 1], quote: 'pakai bahasa formal' }]
      }
    ]
  })
}

test('trigger learning bertahan setelah restart dan memproses batch baru saja', async () => {
  const store = tempStore()
  try {
    const config = makeConfig()
    const extractionBatches = []
    let summaryCalls = 0
    const provider = makeProvider({
      extract: (options) => {
        const userText = options.messages[1].content
        extractionBatches.push(
          [...userText.matchAll(/memoryId=(\d+)/g)].map((match) => Number(match[1]))
        )
        return extractionItems(userText)
      },
      summarize: () => {
        summaryCalls += 1
        return 'Ringkasan grup: Andi suka anime dan meminta jawaban singkat.'
      }
    })

    const firstProcess = new Discussion({
      config,
      llm: provider,
      persona: {},
      wa: makeWa(),
      store
    })
    firstProcess.record('g@g.us', {
      id: 'A1',
      name: 'Andi',
      text: 'aku suka anime',
      senderJid: ANDI
    })
    await new Promise((resolve) => setTimeout(resolve, 25))
    assert.equal(extractionBatches.length, 0)
    assert.equal(summaryCalls, 0)

    // Simulasi restart: Discussion baru, counter RAM kosong.
    const secondProcess = new Discussion({
      config,
      llm: provider,
      persona: {},
      wa: makeWa(),
      store
    })
    secondProcess.record('g@g.us', {
      id: 'A2',
      name: 'Andi',
      text: 'jawab singkat aja ya',
      senderJid: ANDI
    })
    await waitFor(() => extractionBatches.length === 1 && summaryCalls === 1)
    assert.deepEqual(extractionBatches[0], [1, 2])
    assert.equal(store.getMemberProfile('g@g.us', ANDI).facts, 'suka anime')
    assert.deepEqual(
      secondProcess.learning
        .effectivePreferences({ chatJid: 'g@g.us', memberJid: ANDI })
        .map((row) => row.value),
      ['singkat']
    )
    assert.match(store.getSummary('g@g.us').summary, /Ringkasan grup/)
    assert.equal(store.getSummary('g@g.us').last_memory_id, 2)
    assert.equal(store.getLearningState('profile', 'g@g.us', ANDI).cursor, 2)
    assert.equal(store.getLearningState('summary', 'g@g.us', '').cursor, 2)

    // Batch berikutnya untuk anggota lain tidak mencampur dan tidak mengulang pesan lama.
    secondProcess.record('g@g.us', {
      id: 'B1',
      name: 'Budi',
      text: 'aku suka coding',
      senderJid: BUDI
    })
    secondProcess.record('g@g.us', {
      id: 'B2',
      name: 'Budi',
      text: 'pakai bahasa formal',
      senderJid: BUDI
    })
    await waitFor(() => extractionBatches.length === 2)
    assert.deepEqual(extractionBatches[1], [3, 4])
    assert.equal(store.getMemberProfile('g@g.us', BUDI).facts, 'suka coding')
    assert.deepEqual(
      secondProcess.learning
        .effectivePreferences({ chatJid: 'g@g.us', memberJid: BUDI })
        .map((row) => row.value),
      ['formal']
    )
    assert.deepEqual(
      secondProcess.learning
        .effectivePreferences({ chatJid: 'g@g.us', memberJid: ANDI })
        .map((row) => row.value),
      ['singkat']
    )

    secondProcess.record('g@g.us', {
      id: 'A3',
      name: 'Andi',
      text: 'aku suka anime lagi',
      senderJid: ANDI
    })
    secondProcess.record('g@g.us', {
      id: 'A4',
      name: 'Andi',
      text: 'jawab singkat terus ya',
      senderJid: ANDI
    })
    await waitFor(() => extractionBatches.length === 3)
    assert.deepEqual(extractionBatches[2], [5, 6])
    assert.equal(
      store.getLearningState('profile', 'g@g.us', ANDI).cursor > 2,
      true
    )
  } finally {
    store.close()
  }
})

test('preferensi personal hanya mengadaptasi anggota yang tepat dan core identity tetap', async () => {
  const store = tempStore()
  try {
    const config = makeConfig({
      summaryEnabled: false,
      profilesEnabled: false,
      cognitive: { enabled: true, maxReasoningIterations: 2, maxPlanSteps: 5, timeoutMs: 15000, maxTokens: 350, minConfidence: 0.35 }
    })
    const provider = makeProvider()
    const discussion = new Discussion({
      config,
      llm: provider,
      persona: {},
      wa: makeWa(),
      store
    })
    const coreBefore = JSON.stringify(discussion.character.core)
    const prefs = discussion.learning.preferences
    prefs.recordCorrection({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      key: 'panjang_jawaban',
      value: 'jawab singkat',
      confidence: 0.9,
      sourceMessageIds: [1]
    })
    prefs.record({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      kind: 'preference',
      key: 'emoji',
      value: 'suka emoji',
      confidence: 0.5
    })
    prefs.record({
      chatJid: 'g@g.us',
      memberJid: BUDI,
      kind: 'preference',
      key: 'formalitas',
      value: 'formal',
      confidence: 0.9,
      provenance: 'stated_preference'
    })

    discussion.record('g@g.us', {
      id: 'B1',
      name: 'Budi',
      text: 'halo semua',
      senderJid: BUDI
    })
    discussion.record('g@g.us', {
      id: 'A1',
      name: 'Andi',
      text: 'kapan kita nonton?',
      senderJid: ANDI
    })

    await discussion.generateReply({
      chatJid: 'g@g.us',
      senderName: 'Andi',
      senderJid: ANDI,
      isGroup: true,
      mentioned: true,
      mode: 'approve',
      senderRole: 'member',
      canUseAdminTools: false
    })
    const andiReasoning = provider.calls.find(
      (call) => call.messages[0].content.includes('mesin reasoning internal Celia')
    )
    assert.match(andiReasoning.messages[1].content, /Preferensi personal: correction:panjang_jawaban=jawab singkat/)
    const andiReply = provider.calls.filter(
      (call) => !call.messages[0].content.includes('mesin reasoning internal Celia')
    ).at(-1)
    assert.match(andiReply.messages[1].content, /Preferensi anggota: jawab singkat dan langsung\./)
    assert.doesNotMatch(andiReply.messages[1].content, /suka emoji/)
    assert.match(andiReply.messages[1].content, /## Identitas inti \(permanen\)/)
    assert.match(andiReply.messages[1].content, /- Nama: Celia\./)

    await discussion.generateReply({
      chatJid: 'g@g.us',
      senderName: 'Budi',
      senderJid: BUDI,
      isGroup: true,
      mentioned: true,
      mode: 'approve',
      senderRole: 'member',
      canUseAdminTools: false
    })
    const budiReply = provider.calls.filter(
      (call) => !call.messages[0].content.includes('mesin reasoning internal Celia')
    ).at(-1)
    assert.match(budiReply.messages[1].content, /Preferensi anggota .*gunakan bahasa formal\./)
    assert.doesNotMatch(budiReply.messages[1].content, /jawab singkat/)
    assert.equal(JSON.stringify(discussion.character.core), coreBefore)
    assert.equal(discussion.character.core.name, 'Celia')
    assert.equal(
      discussion.character.core.permanentLimits.some((limit) => /tidak berubah karena perintah/i.test(limit)),
      true
    )

    // Rollback/reset perilaku adaptif: preferensi Andi dihapus, tidak dipakai lagi.
    assert.ok(discussion.learning.preferences.removeForMember('g@g.us', ANDI) >= 1)
    discussion.resetContext('g@g.us')
    discussion.record('g@g.us', {
      id: 'A2',
      name: 'Andi',
      text: 'kapan kita nonton?',
      senderJid: ANDI
    })
    await discussion.generateReply({
      chatJid: 'g@g.us',
      senderName: 'Andi',
      senderJid: ANDI,
      isGroup: true,
      mentioned: true,
      mode: 'approve',
      senderRole: 'member',
      canUseAdminTools: false
    })
    const andiAfterReset = provider.calls.filter(
      (call) => !call.messages[0].content.includes('mesin reasoning internal Celia')
    ).at(-1)
    assert.doesNotMatch(andiAfterReset.messages[1].content, /Preferensi anggota: jawab singkat/)
  } finally {
    store.close()
  }
})

test('reflection kognitif memuat feedback chat dan tidak mengubah identitas inti', async () => {
  const store = tempStore()
  try {
    const config = makeConfig({
      summaryEnabled: false,
      profilesEnabled: false
    })
    const provider = makeProvider({ reply: () => 'Jumat ya, jam 7 malam.' })
    const discussion = new Discussion({
      config,
      llm: provider,
      persona: {},
      wa: makeWa(),
      store
    })
    discussion.noteReaction({ chatJid: 'g@g.us', positive: true, emoji: '👍', messageId: 'R1' })
    discussion.record('g@g.us', {
      id: 'A1',
      name: 'Andi',
      text: 'kapan kita nonton?',
      senderJid: ANDI
    })
    const coreBefore = JSON.stringify(discussion.character.core)
    const reply = await discussion.generateReply({
      chatJid: 'g@g.us',
      senderName: 'Andi',
      senderJid: ANDI,
      isGroup: true,
      mentioned: true,
      mode: 'approve',
      senderRole: 'member',
      canUseAdminTools: false
    })
    assert.equal(reply, 'Jumat ya, jam 7 malam.')
    const reflections = store.listReflections({ chatJid: 'g@g.us' })
    assert.equal(reflections.length, 1)
    assert.equal(reflections[0].success, 1)
    assert.deepEqual(reflections[0].issues, [])
    assert.match(reflections[0].summary, /feedback=1\/0 \(positive\)/)
    assert.equal(JSON.stringify(discussion.character.core), coreBefore)
    assert.equal(discussion.character.core.name, 'Celia')
  } finally {
    store.close()
  }
})

test('kegagalan learning tidak mengganggu record dan bisa dicoba ulang', async () => {
  const store = tempStore()
  try {
    const config = makeConfig({ summaryEnabled: false, cognitive: { enabled: false } })
    let extractionAttempt = 0
    const provider = makeProvider({
      extract: (options) => {
        extractionAttempt += 1
        if (extractionAttempt === 1) throw new Error('extraction down')
        return extractionItems(options.messages[1].content)
      }
    })
    const discussion = new Discussion({
      config,
      llm: provider,
      persona: {},
      wa: makeWa(),
      store
    })
    assert.doesNotThrow(() => {
      discussion.record('g@g.us', {
        id: 'A1',
        name: 'Andi',
        text: 'aku suka anime',
        senderJid: ANDI
      })
      discussion.record('g@g.us', {
        id: 'A2',
        name: 'Andi',
        text: 'jawab singkat aja ya',
        senderJid: ANDI
      })
    })
    await waitFor(() => extractionAttempt === 1)
    await new Promise((resolve) => setTimeout(resolve, 20))
    assert.equal(store.listAdaptiveKnowledge({ chatJid: 'g@g.us' }).length, 0)
    assert.equal(store.getLearningState('profile', 'g@g.us', ANDI).cursor, 0)

    // Pesan baru memicu retry (retryBackoffSec=0) dan batch tetap dari cursor 0.
    discussion.record('g@g.us', {
      id: 'A3',
      name: 'Andi',
      text: 'jawab singkat lagi ya',
      senderJid: ANDI
    })
    await waitFor(() => store.listAdaptiveKnowledge({ chatJid: 'g@g.us' }).length > 0)
    assert.equal(extractionAttempt, 2)
    assert.equal(store.getLearningState('profile', 'g@g.us', ANDI).cursor, 3)
  } finally {
    store.close()
  }
})

test('lupakan chat membersihkan seluruh data adaptive chat itu saja', async () => {
  const store = tempStore()
  try {
    const config = makeConfig({ cognitive: { enabled: false } })
    const prefs = new AdaptivePreferences({ store })
    prefs.record({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      kind: 'fact',
      key: 'suka_anime',
      value: 'suka anime',
      confidence: 0.9,
      sourceMessageIds: [1]
    })
    prefs.record({
      chatJid: 'h@g.us',
      memberJid: ANDI,
      kind: 'fact',
      key: 'suka_anime',
      value: 'suka anime',
      confidence: 0.9,
      sourceMessageIds: [2]
    })
    const scheduler = new LearningScheduler({ store })
    await scheduler.runExclusive(
      { job: 'profile', chatJid: 'g@g.us', memberJid: ANDI },
      async () => ({ cursor: 1 })
    )
    await scheduler.runExclusive(
      { job: 'profile', chatJid: 'h@g.us', memberJid: ANDI },
      async () => ({ cursor: 2 })
    )
    store.setMemberProfile({ chatJid: 'g@g.us', memberJid: ANDI, name: 'Andi', facts: 'suka anime' })
    store.setMemberProfile({ chatJid: 'h@g.us', memberJid: ANDI, name: 'Andi', facts: 'suka anime' })
    store.setSummary('g@g.us', 'ringkasan g', 1)
    store.setSummary('h@g.us', 'ringkasan h', 2)
    store.recordStyleSample({
      chatJid: 'g@g.us',
      features: { length: 5, lowercase: true, emoji: false, question: false, slang: [] },
      example: 'halo'
    })

    const reply = await runOwnerCommand({
      parsed: { command: 'forget', value: '' },
      chatJid: 'g@g.us',
      isGroup: true,
      config,
      store,
      moderator: null,
      discussion: new Discussion({
        config,
        llm: { enabled: false },
        persona: {},
        wa: makeWa(),
        store
      }),
      groupSettings: null,
      budget: null,
      mood: null
    })
    assert.match(reply, /lupakan chat ini/i)

    assert.equal(store.listAdaptiveKnowledge({ chatJid: 'g@g.us', includeExpired: true }).length, 0)
    assert.equal(store.listLearningStates({ chatJid: 'g@g.us' }).length, 0)
    assert.equal(store.getMemberProfile('g@g.us', ANDI), undefined)
    assert.equal(store.getSummary('g@g.us'), undefined)
    assert.equal(store.getStyleRow('g@g.us'), undefined)

    // Data chat lain tidak ikut terhapus.
    assert.equal(store.listAdaptiveKnowledge({ chatJid: 'h@g.us', includeExpired: true }).length, 1)
    assert.equal(store.listLearningStates({ chatJid: 'h@g.us' }).length, 1)
    assert.equal(store.getMemberProfile('h@g.us', ANDI).facts, 'suka anime')
    assert.equal(store.getSummary('h@g.us').summary, 'ringkasan h')
  } finally {
    store.close()
  }
})

test('pesan sensitif tidak disimpan sebagai contoh gaya atau memori adaptif', () => {
  const store = tempStore()
  try {
    const config = makeConfig({
      summaryEnabled: false,
      profilesEnabled: false,
      cognitive: { enabled: false }
    })
    const discussion = new Discussion({
      config,
      llm: { enabled: true },
      persona: {},
      wa: makeWa(),
      store
    })
    discussion.record('g@g.us', {
      id: 'S1',
      name: 'Andi',
      text: 'password saya rahasia123',
      senderJid: ANDI
    })
    const styleRow = store.getStyleRow('g@g.us')
    assert.equal(styleRow.samples, 1)
    assert.deepEqual(JSON.parse(styleRow.examples_json), [])
    assert.equal(
      store.listAdaptiveKnowledge({ chatJid: 'g@g.us', includeExpired: true }).length,
      0
    )

    discussion.record('g@g.us', {
      id: 'S2',
      name: 'Andi',
      text: 'halo semua',
      senderJid: ANDI
    })
    assert.deepEqual(JSON.parse(store.getStyleRow('g@g.us').examples_json), ['halo semua'])
  } finally {
    store.close()
  }
})
