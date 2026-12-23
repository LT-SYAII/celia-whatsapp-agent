import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { Store } from '../src/db.js'
import { EpisodicMemory } from '../src/memory/episodic.js'
import { Discussion } from '../src/discuss.js'

const ANDI = '628111@s.whatsapp.net'
const BUDI = '628222@s.whatsapp.net'
const CITRA = '628333@s.whatsapp.net'

function tempStore() {
  fs.mkdirSync('/tmp/opencode', { recursive: true })
  const dir = fs.mkdtempSync(path.join('/tmp/opencode', 'celia-social-'))
  return new Store(path.join(dir, 'test.db'))
}

function makeConfig(personaPatch = {}) {
  return {
    botName: 'Celia',
    ownerNumbers: [],
    timezone: 'Asia/Jakarta',
    persona: {
      enabled: true,
      identity: 'mimic',
      ownerName: '',
      ownerOnlyDMs: false,
      groupCooldownSec: 0,
      autoChatGroups: [],
      replyChance: 0,
      maxContextMessages: 20,
      summaryEnabled: false,
      profilesEnabled: false,
      memoryRecallEnabled: true,
      memoryRecallEpisodes: 3,
      socialEnabled: true,
      socialMaxItems: 5,
      autonomy: { enabled: false },
      selfLearn: { enabled: false },
      ...personaPatch
    }
  }
}

function makeWa() {
  return { isBot: (jid) => String(jid).startsWith('999'), sameUser: () => false }
}

function setupSocialSystem() {
  const store = tempStore()
  const episodic = new EpisodicMemory({ store, now: () => 2000 })
  const config = makeConfig()
  const prompts = []
  const llm = {
    enabled: true,
    chat: async (options) => {
      prompts.push(options.messages[1].content)
      return 'oke'
    }
  }
  const discussion = new Discussion({
    config,
    llm,
    persona: {},
    wa: makeWa(),
    store,
    episodic
  })
  const social = discussion.social
  assert.ok(social)
  return { store, episodic, config, llm, prompts, discussion, social }
}

test('Social Intelligence otomatis belajar dari pesan tapi tidak menyimpan yang sensitif', () => {
  const store = tempStore()
  try {
    const config = makeConfig()
    const discussion = new Discussion({
      config,
      llm: { enabled: true },
      persona: {},
      wa: makeWa(),
      store
    })
    discussion.record('g@g.us', {
      id: 'M1',
      name: 'Budi',
      text: 'halo semua',
      senderJid: BUDI
    })
    discussion.record('g@g.us', {
      id: 'M2',
      name: 'Andi',
      text: 'aku sama Budi itu teman',
      senderJid: ANDI
    })
    discussion.record('g@g.us', {
      id: 'M3',
      name: 'Andi',
      text: 'jangan bahas anime',
      senderJid: ANDI
    })
    discussion.record('g@g.us', {
      id: 'M4',
      name: 'Andi',
      text: 'wkwk seru banget',
      senderJid: ANDI
    })
    discussion.record('g@g.us', {
      id: 'M5',
      name: 'Andi',
      text: 'wkwk lucu banget',
      senderJid: ANDI
    })

    const relationships = discussion.social.relationships.list({ chatJid: 'g@g.us', member: ANDI })
    const explicit = relationships.find((row) => row.relation_type === 'teman')
    assert.ok(explicit)
    assert.equal(explicit.source, 'explicit')
    assert.equal(explicit.member_b, BUDI)

    const boundaries = discussion.social.boundaries.effective({
      chatJid: 'g@g.us',
      memberJid: ANDI
    })
    assert.equal(boundaries.length, 1)
    assert.equal(boundaries[0].subject, 'anime')

    const summary = discussion.social.interactions.summarize({
      chatJid: 'g@g.us',
      memberJid: ANDI
    })
    assert.ok(summary.patterns.some((row) => row.pattern_type === 'humor' && row.count === 2))

    assert.equal(
      discussion.social.continuity.getState({ chatJid: 'g@g.us', memberJid: ANDI }).last_topic,
      'anime'
    )

    // Pesan berisi informasi sensitif tidak dipelajari lebih lanjut,
    // tetapi perintah batasan eksplisit tetap tersimpan.
    discussion.record('g@g.us', {
      id: 'M6',
      name: 'Andi',
      text: 'jangan bahas agama, aku diabetes',
      senderJid: ANDI
    })
    assert.equal(discussion.social.interactions.list({ chatJid: 'g@g.us' }).some((row) => row.topic === 'agama'), false)
    assert.equal(discussion.social.boundaries.list({ chatJid: 'g@g.us', memberJid: ANDI }).length, 2)
  } finally {
    store.close()
  }
})

test('retrieveForMember menggabungkan relasi, pola, batasan, episode, dan kesinambungan tanpa bocor', () => {
  const { store, episodic, discussion, social } = setupSocialSystem()
  try {
    discussion.record('g@g.us', {
      id: 'A1',
      name: 'Andi',
      text: 'film apa yang bagus?',
      senderJid: ANDI
    })
    discussion.record('g@g.us', {
      id: 'B1',
      name: 'Budi',
      text: 'halo semua',
      senderJid: BUDI
    })
    discussion.record('h@g.us', {
      id: 'H1',
      name: 'Andi',
      text: 'anime apa?',
      senderJid: ANDI
    })
    const gRows = store.recentMemory('g@g.us', 10)
    const hRows = store.recentMemory('h@g.us', 10)

    const shared = episodic.create({
      chatJid: 'g@g.us',
      eventType: 'rencana',
      topic: 'film',
      description: 'Andi dan Budi sepakat nonton film Jumat',
      participants: [ANDI, BUDI],
      importance: 0.8,
      confidence: 0.7,
      occurredAt: 1500,
      sourceMemoryIds: [gRows[0].id, gRows[1].id]
    })
    episodic.create({
      chatJid: 'g@g.us',
      eventType: 'minat',
      topic: 'anime',
      description: 'Andi suka anime',
      participants: [ANDI],
      confidence: 0.8,
      occurredAt: 1600,
      sourceMemoryIds: [gRows[0].id]
    })
    episodic.create({
      chatJid: 'h@g.us',
      eventType: 'minat',
      topic: 'film',
      description: 'Film dibahas di chat lain',
      participants: [ANDI],
      confidence: 0.9,
      occurredAt: 1700,
      sourceMemoryIds: [hRows[0].id]
    })

    social.relationships.upsert({
      chatJid: 'g@g.us',
      memberA: ANDI,
      memberB: BUDI,
      relationType: 'teman',
      description: 'teman dekat',
      at: 100
    })
    social.relationships.upsert({
      chatJid: 'g@g.us',
      memberA: BUDI,
      memberB: CITRA,
      relationType: 'sahabat',
      at: 100
    })
    social.relationships.upsert({
      chatJid: 'h@g.us',
      memberA: ANDI,
      memberB: BUDI,
      relationType: 'musuh',
      at: 100
    })

    for (const at of [100, 110]) {
      social.interactions.record({
        chatJid: 'g@g.us',
        memberJid: ANDI,
        patternType: 'humor',
        at
      })
      social.interactions.record({
        chatJid: 'g@g.us',
        memberJid: ANDI,
        patternType: 'topic',
        topic: 'film',
        at
      })
      social.interactions.record({
        chatJid: 'g@g.us',
        memberJid: BUDI,
        patternType: 'formal',
        at
      })
      social.interactions.record({
        chatJid: 'h@g.us',
        memberJid: ANDI,
        patternType: 'emoji',
        at
      })
    }

    social.boundaries.set({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      boundaryType: 'topic',
      subject: 'anime',
      at: 100
    })
    social.boundaries.set({
      chatJid: 'g@g.us',
      memberJid: BUDI,
      boundaryType: 'topic',
      subject: 'film',
      at: 100
    })
    social.boundaries.set({
      chatJid: 'h@g.us',
      memberJid: ANDI,
      boundaryType: 'topic',
      subject: 'film',
      at: 100
    })

    const andi = discussion.memoryRetrieval.retrieveForMember({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      memberName: 'Andi',
      query: 'film apa yang bagus?',
      episodeLimit: 3,
      maxItems: 5
    })
    assert.equal(andi.relationships.length, 1)
    assert.equal(andi.relationships[0].relation_type, 'teman')
    assert.equal(andi.relationships[0].description, 'teman dekat')
    assert.equal(andi.relationships.some((row) => row.member_b === CITRA), false)

    assert.deepEqual(andi.interactions.patterns.map((row) => row.pattern_type), ['humor'])
    assert.deepEqual(andi.interactions.topics.map((row) => row.topic), ['film'])

    assert.equal(andi.boundaries.length, 1)
    assert.equal(andi.boundaries[0].subject, 'anime')

    // Episode film ikut; episode anime diblokir batasan; episode chat lain tidak ikut.
    assert.deepEqual(andi.episodes.map((row) => row.id), [shared.id])
    assert.equal(andi.continuity.activeTopic, 'film')
    assert.equal(
      andi.continuity.ongoingTopics.some((item) => item.topic === 'anime'),
      false
    )

    // Untuk Budi: batasan film memblokir episode film, data Andi lain tidak terbawa.
    const budi = discussion.memoryRetrieval.retrieveForMember({
      chatJid: 'g@g.us',
      memberJid: BUDI,
      memberName: 'Budi',
      query: 'film apa yang bagus?',
      episodeLimit: 3,
      maxItems: 5
    })
    assert.equal(budi.boundaries.length, 1)
    assert.equal(budi.boundaries[0].subject, 'film')
    assert.deepEqual(budi.episodes, [])
    assert.equal(budi.relationships.every((row) => row.chat_jid === 'g@g.us'), true)
    assert.equal(budi.relationships.some((row) => row.relation_type === 'musuh'), false)
    assert.equal(budi.interactions.patterns.every((row) => row.pattern_type === 'formal'), true)
  } finally {
    store.close()
  }
})

test('prompt balasan memuat konteks sosial, memprioritaskan batasan, dan tidak bocor', async () => {
  const { store, episodic, prompts, discussion, social } = setupSocialSystem()
  try {
    discussion.record('g@g.us', {
      id: 'B1',
      name: 'Budi',
      text: 'halo semua',
      senderJid: BUDI
    })
    discussion.record('g@g.us', {
      id: 'A1',
      name: 'Andi',
      text: 'film apa yang bagus?',
      senderJid: ANDI
    })
    const gRows = store.recentMemory('g@g.us', 10)
    episodic.create({
      chatJid: 'g@g.us',
      eventType: 'rencana',
      topic: 'film',
      description: 'Andi dan Budi sepakat nonton film Jumat',
      participants: [ANDI, BUDI],
      importance: 0.8,
      confidence: 0.7,
      occurredAt: 1500,
      sourceMemoryIds: [gRows[0].id, gRows[1].id]
    })
    episodic.create({
      chatJid: 'g@g.us',
      eventType: 'minat',
      topic: 'anime',
      description: 'Andi suka anime',
      participants: [ANDI],
      confidence: 0.8,
      occurredAt: 1600,
      sourceMemoryIds: [gRows[0].id]
    })

    social.relationships.upsert({
      chatJid: 'g@g.us',
      memberA: ANDI,
      memberB: BUDI,
      relationType: 'teman',
      description: 'teman dekat',
      at: 100
    })
    social.relationships.upsert({
      chatJid: 'g@g.us',
      memberA: BUDI,
      memberB: CITRA,
      relationType: 'sahabat',
      at: 100
    })
    for (const at of [100, 110]) {
      social.interactions.record({
        chatJid: 'g@g.us',
        memberJid: ANDI,
        patternType: 'humor',
        at
      })
      social.interactions.record({
        chatJid: 'g@g.us',
        memberJid: ANDI,
        patternType: 'topic',
        topic: 'film',
        at
      })
    }
    social.boundaries.set({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      boundaryType: 'topic',
      subject: 'anime',
      at: 100
    })

    await discussion.generateReply({
      chatJid: 'g@g.us',
      senderName: 'Andi',
      senderJid: ANDI
    })
    const prompt = prompts.at(-1)
    assert.match(prompt, /\[Batasan eksplisit dari Andi - WAJIB dipatuhi\]/)
    assert.match(prompt, /Jangan bahas topik: anime/)
    assert.match(prompt, /Batasan eksplisit mengalahkan pola kebiasaan atau asumsi lain\./)
    assert.match(prompt, /\[Relasi sosial yang tercatat/)
    assert.match(prompt, /Budi: teman \[dinyatakan langsung, keyakinan 70%\]/)
    assert.match(prompt, /\[Pola interaksi Andi/)
    assert.match(prompt, /humor \(2x\)/)
    assert.match(prompt, /Topik sering dibicarakan: film \(\d+x\)/)
    assert.match(prompt, /\[Kesinambungan percakapan\]/)
    assert.match(prompt, /Andi dan Budi sepakat nonton film Jumat/)
    assert.doesNotMatch(prompt, /Andi suka anime/)
    assert.doesNotMatch(prompt, /Citra/)
    assert.ok(
      prompt.indexOf('[Batasan eksplisit') < prompt.indexOf('[Relasi sosial yang tercatat')
    )

    // socialEnabled false menghilangkan konteks sosial dari prompt.
    const noSocial = new Discussion({
      config: makeConfig({ socialEnabled: false }),
      llm: discussion.llm,
      persona: {},
      wa: makeWa(),
      store,
      episodic
    })
    await noSocial.generateReply({
      chatJid: 'g@g.us',
      senderName: 'Andi',
      senderJid: ANDI
    })
    const noSocialPrompt = prompts.at(-1)
    assert.doesNotMatch(noSocialPrompt, /\[Batasan eksplisit/)
    assert.doesNotMatch(noSocialPrompt, /\[Relasi sosial yang tercatat/)
    assert.match(noSocialPrompt, /Andi dan Budi sepakat nonton film Jumat/)
  } finally {
    store.close()
  }
})

test('profil member otomatis tidak menyimpan atribut sensitif', async () => {
  const store = tempStore()
  try {
    const config = makeConfig({
      profilesEnabled: true,
      profileEvery: 1,
      summaryEnabled: false,
      selfLearn: { enabled: false }
    })
    const discussion = new Discussion({
      config,
      llm: {
        enabled: true,
        chat: async () => 'Andi menderita diabetes dan suka anime'
      },
      persona: {},
      wa: makeWa(),
      store
    })
    for (let i = 1; i <= 5; i += 1) {
      discussion.record('g@g.us', {
        id: `P${i}`,
        name: 'Andi',
        text: `pesan ${i}`,
        senderJid: ANDI
      })
    }
    await new Promise((resolve) => setTimeout(resolve, 30))
    assert.equal(store.getMemberProfile('g@g.us', ANDI), undefined)
  } finally {
    store.close()
  }
})

test('penghapusan data chat membersihkan seluruh data sosial tanpa sisa cache', () => {
  const { store, discussion } = setupSocialSystem()
  try {
    discussion.record('g@g.us', {
      id: 'M1',
      name: 'Budi',
      text: 'halo semua',
      senderJid: BUDI
    })
    discussion.record('g@g.us', {
      id: 'M2',
      name: 'Andi',
      text: 'aku sama Budi itu teman',
      senderJid: ANDI
    })
    discussion.record('g@g.us', {
      id: 'M3',
      name: 'Andi',
      text: 'jangan bahas anime',
      senderJid: ANDI
    })
    assert.ok(discussion.social.relationships.list({ chatJid: 'g@g.us' }).length > 0)
    assert.ok(discussion.social.boundaries.list({ chatJid: 'g@g.us' }).length > 0)
    assert.ok(discussion.social.interactions.list({ chatJid: 'g@g.us' }).length > 0)
    assert.ok(discussion.social.continuity.getState({ chatJid: 'g@g.us', memberJid: ANDI }))

    const cleared = store.clearChatData('g@g.us')
    assert.ok(cleared.relationships >= 1)
    assert.ok(cleared.boundaries >= 1)
    assert.ok(cleared.interactions >= 1)
    assert.ok(cleared.continuity >= 1)
    discussion.resetContext('g@g.us')

    assert.equal(discussion.social.relationships.list({ chatJid: 'g@g.us' }).length, 0)
    assert.equal(discussion.social.boundaries.list({ chatJid: 'g@g.us' }).length, 0)
    assert.equal(discussion.social.interactions.list({ chatJid: 'g@g.us' }).length, 0)
    assert.equal(
      discussion.social.continuity.getState({ chatJid: 'g@g.us', memberJid: ANDI }),
      undefined
    )
    const afterRetrieve = discussion.memoryRetrieval.retrieveForMember({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      memberName: 'Andi',
      query: 'halo'
    })
    assert.deepEqual(afterRetrieve.relationships, [])
    assert.deepEqual(afterRetrieve.boundaries, [])
    assert.deepEqual(afterRetrieve.episodes, [])
    assert.deepEqual(afterRetrieve.messages, [])
  } finally {
    store.close()
  }
})
