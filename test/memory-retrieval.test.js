import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { Store } from '../src/db.js'
import { WorkingMemory } from '../src/memory/working.js'
import { EpisodicMemory } from '../src/memory/episodic.js'
import { MemoryRetrieval } from '../src/memory/retrieval.js'

function tempStore() {
  fs.mkdirSync('/tmp/opencode', { recursive: true })
  const dir = fs.mkdtempSync(path.join('/tmp/opencode', 'celia-retrieval-'))
  return new Store(path.join(dir, 'test.db'))
}

const NOW = 3000 * 1000

function makeSystem(store) {
  const workingMemory = new WorkingMemory({ store, maxMessages: 20 })
  const episodic = new EpisodicMemory({ store, now: () => 3000 })
  const retrieval = new MemoryRetrieval({
    workingMemory,
    episodic,
    now: () => NOW
  })
  return { workingMemory, episodic, retrieval }
}

test('retrieval mengambil pesan terbaru per chat tanpa kebocoran', () => {
  const store = tempStore()
  try {
    const { workingMemory, retrieval } = makeSystem(store)
    workingMemory.append('a@g.us', { name: 'Andi', text: 'halo satu', senderJid: '111@s' })
    workingMemory.append('a@g.us', { name: 'Budi', text: 'halo dua', senderJid: '222@s' })
    workingMemory.append('b@g.us', { name: 'Citra', text: 'rahasia chat B', senderJid: '333@s' })

    const aMessages = retrieval.recentMessages('a@g.us', 10)
    assert.deepEqual(aMessages.map((message) => message.text), ['halo satu', 'halo dua'])
    assert.deepEqual(aMessages.map((message) => message.senderJid), ['111@s', '222@s'])
    assert.deepEqual(
      retrieval.recentMessages('b@g.us', 10).map((message) => message.text),
      ['rahasia chat B']
    )
    assert.deepEqual(retrieval.recentMessages('a@g.us', 1).map((m) => m.text), ['halo dua'])
    assert.deepEqual(
      retrieval.recentMessages('chat-baru@g.us', 5),
      []
    )
    assert.throws(() => retrieval.recentMessages('', 5), /chatJid wajib/)
  } finally {
    store.close()
  }
})

test('retrieval episode memfilter chat, peserta, tipe, waktu, dan limit', () => {
  const store = tempStore()
  try {
    const { workingMemory, episodic, retrieval } = makeSystem(store)
    workingMemory.append('a@g.us', { name: 'Andi', text: 'aku suka anime', senderJid: '111@s' })
    workingMemory.append('a@g.us', { name: 'Budi', text: 'aku suka bola', senderJid: '222@s' })
    workingMemory.append('b@g.us', { name: 'Citra', text: 'anime juga seru', senderJid: '333@s' })
    const memoriesA = store.recentMemory('a@g.us', 10)
    const memoryB = store.recentMemory('b@g.us', 10)[0]

    const anime = episodic.create({
      chatJid: 'a@g.us',
      eventType: 'minat',
      topic: 'anime',
      description: 'Andi suka nonton anime',
      participants: ['andi'],
      importance: 0.8,
      confidence: 0.9,
      occurredAt: 1000,
      sourceMemoryIds: [memoriesA[0].id]
    })
    const bola = episodic.create({
      chatJid: 'a@g.us',
      eventType: 'minat',
      topic: 'sepak bola',
      description: 'Budi bermain sepak bola',
      participants: ['budi'],
      importance: 0.7,
      confidence: 0.6,
      occurredAt: 2000,
      sourceMemoryIds: [memoriesA[1].id]
    })
    const chatB = episodic.create({
      chatJid: 'b@g.us',
      eventType: 'minat',
      topic: 'anime',
      description: 'Citra bahas anime rahasia',
      participants: ['citra'],
      importance: 1,
      confidence: 1,
      occurredAt: 3000,
      sourceMemoryIds: [memoryB.id]
    })

    // Filter chat: episode chat B tidak pernah ikut walau skornya tinggi.
    const allA = retrieval.relevantEpisodes({ chatJid: 'a@g.us', limit: 10 })
    assert.deepEqual(new Set(allA.map((episode) => episode.id)), new Set([anime.id, bola.id]))
    assert.ok(allA.every((episode) => episode.chat_jid === 'a@g.us'))
    assert.ok(!allA.some((episode) => episode.id === chatB.id))

    // Filter peserta mencegah episodenya anggota lain ikut terbaca.
    assert.deepEqual(
      retrieval.relevantEpisodes({ chatJid: 'a@g.us', participants: ['budi'] }).map((e) => e.id),
      [bola.id]
    )
    assert.deepEqual(
      retrieval.relevantEpisodes({ chatJid: 'a@g.us', participants: ['andi'] }).map((e) => e.id),
      [anime.id]
    )
    assert.deepEqual(
      retrieval.relevantEpisodes({ chatJid: 'a@g.us', participants: ['citra'] }),
      []
    )

    // Filter tipe dan rentang waktu.
    assert.deepEqual(
      retrieval.relevantEpisodes({ chatJid: 'a@g.us', eventType: 'minat', limit: 2 })
        .map((episode) => episode.id)
        .sort(),
      [anime.id, bola.id].sort()
    )
    assert.deepEqual(
      retrieval.relevantEpisodes({ chatJid: 'a@g.us', eventType: 'lainnya' }),
      []
    )
    assert.deepEqual(
      retrieval.relevantEpisodes({ chatJid: 'a@g.us', from: 1500, to: 2500 }).map((e) => e.id),
      [bola.id]
    )

    // Filter confidence.
    assert.deepEqual(
      retrieval.relevantEpisodes({ chatJid: 'a@g.us', minConfidence: 0.8 }).map((e) => e.id),
      [anime.id]
    )

    // Limit dipatuhi.
    const limited = retrieval.relevantEpisodes({ chatJid: 'a@g.us', limit: 1 })
    assert.equal(limited.length, 1)
    assert.ok([anime.id, bola.id].includes(limited[0].id))
    assert.throws(() => retrieval.relevantEpisodes({}), /chatJid wajib/)
  } finally {
    store.close()
  }
})

test('retrieval mengurutkan episode berdasarkan relevansi dan waktu secara deterministik', () => {
  const store = tempStore()
  try {
    const { workingMemory, episodic, retrieval } = makeSystem(store)
    workingMemory.append('g@g.us', { name: 'Andi', text: 'bahas anime', senderJid: '111@s' })
    workingMemory.append('g@g.us', { name: 'Budi', text: 'bahas bola', senderJid: '222@s' })
    const memories = store.recentMemory('g@g.us', 10)

    const anime = episodic.create({
      chatJid: 'g@g.us',
      eventType: 'hobi',
      topic: 'anime',
      description: 'Andi suka anime',
      participants: ['andi'],
      confidence: 0.8,
      occurredAt: 1000,
      sourceMemoryIds: [memories[0].id]
    })
    const bola = episodic.create({
      chatJid: 'g@g.us',
      eventType: 'hobi',
      topic: 'sepak bola',
      description: 'Budi suka sepak bola',
      participants: ['budi'],
      confidence: 0.8,
      occurredAt: 2000,
      sourceMemoryIds: [memories[1].id]
    })

    // Query "anime" mendahulukan episode anime walau lebih lama.
    const animeFirst = retrieval.relevantEpisodes({ chatJid: 'g@g.us', query: 'anime' })
    assert.equal(animeFirst[0].id, anime.id)
    assert.equal(animeFirst.length, 2)
    const repeated = retrieval.relevantEpisodes({ chatJid: 'g@g.us', query: 'anime' })
    assert.deepEqual(repeated.map((episode) => episode.id), animeFirst.map((episode) => episode.id))

    // Query "sepak bola" mendahulukan episode bola.
    const bolaFirst = retrieval.relevantEpisodes({ chatJid: 'g@g.us', query: 'sepak bola' })
    assert.equal(bolaFirst[0].id, bola.id)

    // Tanpa query, episode yang lebih baru tampil lebih dulu.
    const recentFirst = retrieval.relevantEpisodes({ chatJid: 'g@g.us' })
    assert.deepEqual(recentFirst.map((episode) => episode.id), [bola.id, anime.id])
  } finally {
    store.close()
  }
})

test('retrieval hybrid mengutamakan episode mirip secara semantik walau kata tidak persis sama', () => {
  const store = tempStore()
  try {
    const { workingMemory, episodic, retrieval } = makeSystem(store)
    workingMemory.append('g@g.us', { name: 'Andi', text: 'aku punya kucing', senderJid: '111@s' })
    workingMemory.append('g@g.us', { name: 'Budi', text: 'aku suka bola', senderJid: '222@s' })
    const memories = store.recentMemory('g@g.us', 10)
    const kucing = episodic.create({
      chatJid: 'g@g.us',
      eventType: 'minat',
      topic: 'hewan',
      description: 'Andi memelihara anak kucing di rumah',
      participants: ['andi'],
      confidence: 0.8,
      occurredAt: 1000,
      sourceMemoryIds: [memories[0].id]
    })
    const bola = episodic.create({
      chatJid: 'g@g.us',
      eventType: 'minat',
      topic: 'olahraga',
      description: 'Budi bermain sepak bola',
      participants: ['budi'],
      confidence: 0.8,
      occurredAt: 2000,
      sourceMemoryIds: [memories[1].id]
    })
    const ranked = retrieval.relevantEpisodes({
      chatJid: 'g@g.us',
      query: 'kucingnya',
      limit: 2
    })
    assert.equal(ranked[0].id, kucing.id)
    assert.equal(ranked.some((episode) => episode.id === bola.id), true)
  } finally {
    store.close()
  }
})

test('retrieve mengembalikan pesan dan episode dengan batas terpisah', () => {
  const store = tempStore()
  try {
    const { workingMemory, episodic, retrieval } = makeSystem(store)
    for (let i = 1; i <= 5; i += 1) {
      workingMemory.append('g@g.us', {
        name: i % 2 ? 'Andi' : 'Budi',
        text: `pesan ${i}`,
        senderJid: i % 2 ? '111@s' : '222@s'
      })
    }
    const memories = store.recentMemory('g@g.us', 10)
    const ep1 = episodic.create({
      chatJid: 'g@g.us',
      eventType: 'obrolan',
      topic: 'anime',
      description: 'Andi bahas anime',
      participants: ['andi'],
      occurredAt: 1000,
      sourceMemoryIds: [memories[0].id]
    })
    const ep2 = episodic.create({
      chatJid: 'g@g.us',
      eventType: 'obrolan',
      topic: 'bola',
      description: 'Budi bahas bola',
      participants: ['budi'],
      occurredAt: 2000,
      sourceMemoryIds: [memories[1].id]
    })
    const result = retrieval.retrieve({
      chatJid: 'g@g.us',
      messageLimit: 2,
      episodeLimit: 1,
      query: 'anime'
    })
    assert.equal(result.chatJid, 'g@g.us')
    assert.deepEqual(result.messages.map((message) => message.text), ['pesan 4', 'pesan 5'])
    assert.equal(result.episodes.length, 1)
    assert.equal(result.episodes[0].id, ep1.id)
    assert.ok(ep2.id)
    assert.throws(() => retrieval.retrieve({}), /chatJid wajib/)
  } finally {
    store.close()
  }
})

test('retrieveForMember melewati episode yang ditandai tidak relevan', () => {
  const store = tempStore()
  try {
    const { workingMemory, episodic, retrieval } = makeSystem(store)
    workingMemory.append('g@g.us', { name: 'Andi', text: 'anime satu', senderJid: '111@s' })
    workingMemory.append('g@g.us', { name: 'Andi', text: 'anime dua', senderJid: '111@s' })
    const memories = store.recentMemory('g@g.us', 10)
    const first = episodic.create({
      chatJid: 'g@g.us',
      eventType: 'minat',
      topic: 'anime',
      description: 'episode pertama',
      participants: ['111@s'],
      occurredAt: 1000,
      sourceMemoryIds: [memories[0].id]
    })
    const second = episodic.create({
      chatJid: 'g@g.us',
      eventType: 'minat',
      topic: 'anime',
      description: 'episode kedua',
      participants: ['111@s'],
      occurredAt: 2000,
      sourceMemoryIds: [memories[1].id]
    })

    const all = retrieval.retrieveForMember({
      chatJid: 'g@g.us',
      memberJid: '111@s',
      query: 'anime',
      messageLimit: 0,
      episodeLimit: 5
    })
    assert.deepEqual(new Set(all.episodes.map((episode) => episode.id)), new Set([first.id, second.id]))

    const avoided = retrieval.retrieveForMember({
      chatJid: 'g@g.us',
      memberJid: '111@s',
      query: 'anime',
      messageLimit: 0,
      episodeLimit: 5,
      avoidEpisodeIds: [first.id]
    })
    assert.deepEqual(avoided.episodes.map((episode) => episode.id), [second.id])
  } finally {
    store.close()
  }
})
