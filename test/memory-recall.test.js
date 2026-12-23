import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { Store } from '../src/db.js'
import { EpisodicMemory } from '../src/memory/episodic.js'
import { MemoryRetrieval, formatEpisodePrompt } from '../src/memory/retrieval.js'
import { Discussion } from '../src/discuss.js'

const ANDI = '628111@s.whatsapp.net'
const BUDI = '628222@s.whatsapp.net'
const CITRA = '628333@s.whatsapp.net'

function tempStore() {
  fs.mkdirSync('/tmp/opencode', { recursive: true })
  const dir = fs.mkdtempSync(path.join('/tmp/opencode', 'celia-recall-'))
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
      autonomy: { enabled: false },
      selfLearn: { enabled: false },
      ...personaPatch
    }
  }
}

function makeWa() {
  return { isBot: (jid) => String(jid).startsWith('999'), sameUser: () => false }
}

test('episode relevan otomatis masuk ke prompt balasan dan terisolasi', async () => {
  const store = tempStore()
  try {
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
    const discussion = new Discussion({ config, llm, persona: {}, wa: makeWa(), store, episodic })

    discussion.record('g@g.us', { id: 'A1', name: 'Andi', text: 'kita jadi nonton?', senderJid: ANDI })
    discussion.record('g@g.us', { id: 'B1', name: 'Budi', text: 'jalan santai aja', senderJid: BUDI })
    discussion.record('h@g.us', { id: 'C1', name: 'Citra', text: 'anime apa?', senderJid: CITRA })
    const gRows = store.recentMemory('g@g.us', 10)
    const hRows = store.recentMemory('h@g.us', 10)

    const shared = episodic.create({
      chatJid: 'g@g.us',
      eventType: 'rencana',
      topic: 'anime',
      description: 'Andi dan Budi sepakat nonton anime Jumat',
      participants: [ANDI, BUDI],
      importance: 0.8,
      confidence: 0.7,
      occurredAt: 1500,
      sourceMemoryIds: [gRows[0].id, gRows[1].id]
    })
    const budiOnly = episodic.create({
      chatJid: 'g@g.us',
      eventType: 'fakta',
      topic: 'rahasia',
      description: 'Budi punya rahasia pribadi',
      participants: [BUDI],
      importance: 0.9,
      confidence: 0.9,
      occurredAt: 1600,
      sourceMemoryIds: [gRows[1].id]
    })
    const otherChat = episodic.create({
      chatJid: 'h@g.us',
      eventType: 'rencana',
      topic: 'anime',
      description: 'episode anime di chat lain',
      participants: [ANDI],
      importance: 1,
      confidence: 1,
      occurredAt: 1700,
      sourceMemoryIds: [hRows[0].id]
    })
    assert.ok(shared.id && budiOnly.id && otherChat.id)

    // Balasan untuk Andi: episode bersama ikut, episode khusus Budi & chat lain tidak.
    await discussion.generateReply({
      chatJid: 'g@g.us',
      senderName: 'Andi',
      senderJid: ANDI
    })
    const andiPrompt = prompts.at(-1)
    assert.match(andiPrompt, /\[Memori kejadian relevan di chat ini\]/)
    assert.match(andiPrompt, /Andi dan Budi sepakat nonton anime Jumat/)
    assert.match(andiPrompt, /keyakinan 70%/)
    assert.match(andiPrompt, /bukan kepastian/)
    assert.doesNotMatch(andiPrompt, /Budi punya rahasia pribadi/)
    assert.doesNotMatch(andiPrompt, /episode anime di chat lain/)

    // Balasan untuk Budi: episode bersama + episode yang melibatkan Budi, bukan chat lain.
    await discussion.generateReply({
      chatJid: 'g@g.us',
      senderName: 'Budi',
      senderJid: BUDI
    })
    const budiPrompt = prompts.at(-1)
    assert.match(budiPrompt, /Andi dan Budi sepakat nonton anime Jumat/)
    assert.match(budiPrompt, /Budi punya rahasia pribadi/)
    assert.doesNotMatch(budiPrompt, /episode anime di chat lain/)

    // Recall bisa dimatikan lewat config.
    const disabled = new Discussion({
      config: makeConfig({ memoryRecallEnabled: false }),
      llm,
      persona: {},
      wa: makeWa(),
      store,
      episodic
    })
    await disabled.generateReply({
      chatJid: 'g@g.us',
      senderName: 'Andi',
      senderJid: ANDI
    })
    const disabledPrompt = prompts.at(-1)
    assert.doesNotMatch(disabledPrompt, /Memori kejadian relevan/)
    assert.doesNotMatch(disabledPrompt, /Andi dan Budi sepakat nonton anime Jumat/)
  } finally {
    store.close()
  }
})

test('retrieval terintegrasi memakai working memory untuk pesan terbaru', () => {
  const store = tempStore()
  try {
    const episodic = new EpisodicMemory({ store })
    const config = makeConfig()
    const discussion = new Discussion({
      config,
      llm: { enabled: true },
      persona: {},
      wa: makeWa(),
      store,
      episodic
    })
    discussion.record('g@g.us', { id: 'M1', name: 'Andi', text: 'pesan satu', senderJid: ANDI })
    discussion.record('g@g.us', { id: 'M2', name: 'Budi', text: 'pesan dua', senderJid: BUDI })

    assert.ok(discussion.memoryRetrieval instanceof MemoryRetrieval)
    assert.deepEqual(
      discussion.memoryRetrieval.recentMessages('g@g.us', 5).map((entry) => entry.text),
      ['pesan satu', 'pesan dua']
    )
    assert.deepEqual(discussion.recallEpisodes({ chatJid: 'g@g.us', senderJid: ANDI }), [])
  } finally {
    store.close()
  }
})

test('formatEpisodePrompt kosong untuk daftar kosong dan memuat keyakinan', () => {
  assert.equal(formatEpisodePrompt([]), '')
  const text = formatEpisodePrompt([
    {
      event_type: 'rencana',
      topic: 'anime',
      description: 'Nonton bareng',
      confidence: 0.42,
      occurred_at: 1700000000
    }
  ])
  assert.match(text, /\(rencana\) anime: Nonton bareng/)
  assert.match(text, /keyakinan 42%/)
})
