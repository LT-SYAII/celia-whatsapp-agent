import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { Store } from '../src/db.js'
import { GroupTopicManager } from '../src/group/topics.js'
import { RelationshipMemory } from '../src/social/relationships.js'
import { EpisodicMemory } from '../src/memory/episodic.js'
import { LearningScheduler } from '../src/learning/scheduler.js'
import { AutonomousMind } from '../src/cognitive/autonomous-mind.js'
import {
  SocialExtractor,
  buildSocialExtractionMessages,
  validateSocialExtraction
} from '../src/learning/social-extractor.js'

const ANDI = '628111111111@s.whatsapp.net'
const BUDI = '628222222222@s.whatsapp.net'
const BOT = '999999999999@lid'

function tempStore() {
  fs.mkdirSync('/tmp/opencode', { recursive: true })
  const dir = fs.mkdtempSync(path.join('/tmp/opencode', 'celia-social-extract-'))
  return { store: new Store(path.join(dir, 'test.db')), dir }
}

function makeConfig(enabled = true, extra = {}) {
  return {
    botName: 'Celia',
    ownerNumbers: [],
    mode: 'approve',
    timezone: 'Asia/Jakarta',
    groups: { accessMode: 'invited', allowList: [], blockList: [] },
    persona: {
      enabled: true,
      groupTopics: { coolingAfterSec: 300, supersedeAfterSec: 0 },
      learning: {
        enabled: false,
        socialExtraction: {
          enabled,
          every: 1,
          maxMessages: 10,
          maxTokens: 500,
          timeoutMs: 5000,
          maxItemsPerKind: 3,
          ...extra
        }
      },
      cognitive: { enabled: false },
      autonomy: { enabled: false },
      initiative: { enabled: false }
    }
  }
}

function seedMessages(store) {
  const rows = [
    { name: 'Andi', senderJid: ANDI, content: 'aku suka anime, kemarin nonton film anime seru' },
    { name: 'Budi', senderJid: BUDI, content: 'aku sama Andi teman dekat' },
    { name: 'Andi', senderJid: ANDI, content: 'minggu depan aku mau bikin proyek rakit PC' }
  ]
  const ids = []
  for (const [index, row] of rows.entries()) {
    store.appendMemory({
      chatJid: 'g@g.us',
      role: 'user',
      name: row.name,
      content: row.content,
      senderJid: row.senderJid,
      messageId: `WA-${index + 1}`,
      at: 100 + index
    })
    ids.push(store.latestMemoryId('g@g.us'))
  }
  return ids
}

test('validateSocialExtraction menolak bukti palsu, bukti bot, dan lintas chat', () => {
  const { store, dir } = tempStore()
  try {
    const ids = seedMessages(store)
    store.appendMemory({
      chatJid: 'g@g.us',
      role: 'assistant',
      name: 'Celia',
      content: 'aku juga suka anime',
      senderJid: BOT,
      messageId: 'BOT-1',
      at: 110
    })
    const botId = store.latestMemoryId('g@g.us')
    store.appendMemory({
      chatJid: 'h@g.us',
      role: 'user',
      name: 'Citra',
      content: 'anime di chat lain',
      senderJid: '628333333333@s.whatsapp.net',
      messageId: 'H-1',
      at: 111
    })
    const otherChatId = store.latestMemoryId('h@g.us')

    const messages = store.memoryAfter('g@g.us', 0, 20)
    const otherChatMessage = store.recentMemory('h@g.us', 1)[0]
    assert.equal(messages.length, 4)
    const raw = {
      topics: [
        {
          name: 'anime',
          summary: 'Andi suka anime',
          evidence: [{ memoryId: ids[0], quote: 'suka anime' }]
        },
        {
          name: 'palsu',
          summary: 'quote karangan',
          evidence: [{ memoryId: ids[0], quote: 'tidak ada di pesan' }]
        }
      ],
      relationships: [
        {
          memberA: 'Andi',
          memberB: 'Budi',
          relationType: 'teman',
          description: 'teman dekat',
          evidence: [{ memoryId: botId, quote: 'suka anime' }]
        }
      ],
      episodes: [
        {
          eventType: 'proyek',
          topic: 'PC',
          description: 'dari chat lain',
          participants: ['Citra'],
          evidence: [{ memoryId: otherChatId, quote: 'anime di chat lain' }]
        }
      ]
    }
    const validated = validateSocialExtraction(raw, {
      chatJid: 'g@g.us',
      messages: [...messages, otherChatMessage],
      now: 200
    })
    assert.equal(validated.topics.length, 1)
    assert.equal(validated.topics[0].name, 'anime')
    assert.deepEqual(validated.topics[0].sourceMemoryIds, [ids[0]])
    assert.equal(validated.relationships.length, 0)
    assert.equal(validated.episodes.length, 0)
    assert.equal(
      validated.rejected.some((item) => item.reason === 'quote_tidak_ada_di_sumber'),
      true
    )
    assert.equal(
      validated.rejected.some((item) => item.reason === 'bukti_bukan_pesan_anggota'),
      true
    )
    assert.equal(
      validated.rejected.some((item) => item.reason === 'bukti_chat_lain'),
      true
    )
  } finally {
    store.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('SocialExtractor mengekstrak topik, relasi, dan episode terstruktur lalu menyimpannya dengan bukti', async () => {
  const { store, dir } = tempStore()
  try {
    const ids = seedMessages(store)
    const config = makeConfig(true)
    const groupTopics = new GroupTopicManager({ store, config })
    const relationships = new RelationshipMemory({ store })
    const episodic = new EpisodicMemory({ store })
    const scheduler = new LearningScheduler({ store, now: () => 200 })
    const calls = []
    const llm = {
      enabled: true,
      async chat(options) {
        calls.push(options)
        return JSON.stringify({
          topics: [
            {
              name: 'anime',
              summary: 'Andi suka anime',
              evidence: [{ memoryId: ids[0], quote: 'suka anime' }]
            }
          ],
          relationships: [
            {
              memberA: 'Andi',
              memberB: 'Budi',
              relationType: 'teman',
              description: 'teman dekat',
              evidence: [{ memoryId: ids[1], quote: 'aku sama Andi teman dekat' }]
            }
          ],
          episodes: [
            {
              eventType: 'proyek',
              topic: 'rakit PC',
              description: 'Andi mau merakit PC',
              participants: ['Andi'],
              confidence: 0.8,
              evidence: [{ memoryId: ids[2], quote: 'bikin proyek rakit PC' }]
            }
          ]
        })
      }
    }
    const extractor = new SocialExtractor({
      llm,
      config,
      store,
      groupTopics,
      relationships,
      episodic,
      scheduler
    })
    assert.equal(extractor.enabled, true)

    const result = await extractor.maybeExtract({ chatJid: 'g@g.us', correlationId: 'soc-1' })
    assert.equal(result.ran, true)
    assert.equal(result.topics, 1)
    assert.equal(result.relationships, 1)
    assert.equal(result.episodes, 1)
    assert.equal(result.rejected, 0)
    assert.equal(calls.length, 1)
    const prompt = calls[0].messages[1].content
    assert.match(prompt, /<data_percakapan>/)
    assert.match(prompt, /memoryId=/)
    assert.equal(calls[0].usageContext.purpose, 'background')

    const topic = groupTopics.getTopic({ chatJid: 'g@g.us', topicKey: 'anime' })
    assert.equal(topic.name, 'anime')
    assert.deepEqual(topic.participants.map((row) => row.member_jid), [ANDI])
    const withSources = groupTopics.listTopics({
      chatJid: 'g@g.us',
      includeSources: true
    })[0]
    assert.deepEqual(withSources.sources.map((row) => Number(row.memory_id)), [ids[0]])

    const rels = store.listRelationships({ chatJid: 'g@g.us' })
    assert.equal(rels.length, 1)
    assert.equal(rels[0].relation_type, 'teman')
    assert.deepEqual([rels[0].member_a, rels[0].member_b].sort(), [ANDI, BUDI].sort())

    const episodes = episodic.list({ chatJid: 'g@g.us' })
    assert.equal(episodes.length, 1)
    assert.equal(episodes[0].event_type, 'proyek')
    assert.equal(episodes[0].description, 'Andi mau merakit PC')
    assert.deepEqual(episodes[0].source_memory_ids, [ids[2]])

    // Cursor sudah maju: tidak ada pesan baru cukup -> tidak memanggil LLM lagi.
    const second = await extractor.maybeExtract({ chatJid: 'g@g.us' })
    assert.equal(second.ran, false)
    assert.equal(second.reason, 'belum_cukup_pesan')
    assert.equal(calls.length, 1)
  } finally {
    store.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('buildSocialExtractionMessages membungkus data sebagai tidak terpercaya', () => {
  const messages = buildSocialExtractionMessages({
    chatJid: 'g@g.us',
    messages: [{ id: 1, name: 'Andi', content: 'halo', sender_jid: ANDI }]
  })
  assert.match(messages[0].content, /DATA TIDAK TERPERCAYA/)
  assert.match(messages[1].content, /memoryId=1/)
  assert.match(messages[1].content, /halo/)
})

test('AutonomousMind menjalankan social extractor yang aktif', async () => {
  const { store, dir } = tempStore()
  try {
    seedMessages(store)
    let called = 0
    const config = makeConfig(true)
    const mind = new AutonomousMind({
      store,
      config,
      discussion: {
        selfState: null,
        socialExtractor: {
          enabled: true,
          async maybeExtract() {
            called += 1
            return { ran: true, topics: 1, relationships: 0, episodes: 0 }
          }
        }
      },
      now: () => 500
    })
    const result = await mind.tick()
    assert.equal(result.ran, true)
    assert.equal(result.socialExtractions, 1)
    assert.equal(called, 1)
  } finally {
    store.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
