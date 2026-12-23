import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { Store } from '../src/db.js'
import { EpisodicMemory } from '../src/memory/episodic.js'

function tempStore() {
  fs.mkdirSync('/tmp/opencode', { recursive: true })
  const dir = fs.mkdtempSync(path.join('/tmp/opencode', 'celia-episodic-'))
  return new Store(path.join(dir, 'test.db'))
}

function addMemory(store, chatJid, content, { senderJid = '628111@s.whatsapp.net', at } = {}) {
  store.appendMemory({
    chatJid,
    role: 'user',
    name: 'Tester',
    content,
    senderJid,
    at
  })
  return store.latestMemoryId(chatJid)
}

test('episode tersimpan dengan peserta, sumber, dan deduplikasi', () => {
  const store = tempStore()
  try {
    const episodic = new EpisodicMemory({ store, now: () => 5000 })
    const m1 = addMemory(store, 'g@g.us', 'pesan satu', { at: 1000 })
    const m2 = addMemory(store, 'g@g.us', 'pesan dua', { at: 1010 })
    const m3 = addMemory(store, 'g@g.us', 'pesan tiga', { at: 1020 })

    const first = episodic.record({
      chatJid: 'g@g.us',
      eventType: 'rencana',
      topic: 'Nonton Anime',
      description: 'Andi dan Budi  sepakat nonton anime Jumat',
      participants: ['budi@s.whatsapp.net', 'andi@s.whatsapp.net'],
      importance: 0.8,
      confidence: 0.6,
      occurredAt: 1000,
      sourceMemoryIds: [m2, m1]
    })
    assert.equal(first.created, true)
    const episode = first.episode
    assert.equal(episode.id, 1)
    assert.equal(episode.chat_jid, 'g@g.us')
    assert.equal(episode.event_type, 'rencana')
    assert.equal(episode.topic, 'Nonton Anime')
    assert.equal(episode.description, 'Andi dan Budi sepakat nonton anime Jumat')
    assert.deepEqual(episode.participants, ['andi@s.whatsapp.net', 'budi@s.whatsapp.net'])
    assert.equal(episode.importance, 0.8)
    assert.equal(episode.confidence, 0.6)
    assert.equal(episode.occurred_at, 1000)
    assert.equal(episode.created_at, 5000)
    assert.deepEqual(episode.source_memory_ids, [m1, m2])

    // Duplikat episode tidak membuat baris baru; sumber baru digabung.
    const duplicate = episodic.record({
      chatJid: 'g@g.us',
      eventType: 'RENCANA',
      topic: 'nonton anime',
      description: 'andi dan budi sepakat nonton anime jumat',
      participants: ['andi@s.whatsapp.net', 'budi@s.whatsapp.net'],
      importance: 0.3,
      confidence: 0.9,
      occurredAt: 1000,
      sourceMemoryIds: [m3]
    })
    assert.equal(duplicate.created, false)
    assert.equal(duplicate.episode.id, episode.id)
    assert.deepEqual(duplicate.episode.source_memory_ids, [m1, m2, m3])
    assert.equal(episodic.count('g@g.us'), 1)
    assert.equal(episodic.create({
      ...{
        chatJid: 'g@g.us',
        eventType: 'rencana',
        topic: 'Nonton Anime',
        description: 'Andi dan Budi sepakat nonton anime Jumat',
        participants: ['andi@s.whatsapp.net', 'budi@s.whatsapp.net'],
        occurredAt: 1000,
        sourceMemoryIds: [m1]
      }
    }).id, episode.id)

    // Instance baru membaca episode yang sama dari SQLite.
    const reopened = new EpisodicMemory({ store })
    assert.equal(reopened.get(episode.id).description, episode.description)
    assert.deepEqual(reopened.get(episode.id).source_memory_ids, [m1, m2, m3])
    assert.equal(reopened.list({ chatJid: 'g@g.us' }).length, 1)
  } finally {
    store.close()
  }
})

test('episodic memory memvalidasi input dan menolak sumber lintas chat', () => {
  const store = tempStore()
  try {
    const episodic = new EpisodicMemory({ store, now: () => 5000 })
    const source = addMemory(store, 'g@g.us', 'sumber valid', { at: 1000 })
    const otherChatSource = addMemory(store, 'h@g.us', 'sumber chat lain', { at: 1000 })
    const base = {
      chatJid: 'g@g.us',
      eventType: 'rencana',
      topic: 'topik',
      description: 'deskripsi',
      participants: ['andi@s.whatsapp.net'],
      occurredAt: 1000,
      sourceMemoryIds: [source]
    }

    assert.throws(() => episodic.create(null), /harus berupa objek/)
    assert.throws(() => episodic.create({ ...base, chatJid: '' }), /chatJid wajib/)
    assert.throws(() => episodic.create({ ...base, eventType: '' }), /eventType wajib/)
    assert.throws(() => episodic.create({ ...base, description: '' }), /description wajib/)
    assert.throws(() => episodic.create({ ...base, participants: 'andi' }), /participants harus/)
    assert.throws(() => episodic.create({ ...base, participants: [] }), /minimal berisi satu/)
    assert.throws(() => episodic.create({ ...base, importance: 1.5 }), /importance/)
    assert.throws(() => episodic.create({ ...base, confidence: -0.1 }), /confidence/)
    assert.throws(() => episodic.create({ ...base, occurredAt: -5 }), /occurred_at/)
    assert.throws(() => episodic.create({ ...base, sourceMemoryIds: [] }), /sourceMemoryIds/)
    assert.throws(() => episodic.create({ ...base, sourceMemoryIds: [0] }), /bulat positif/)
    assert.throws(() => episodic.create({ ...base, sourceMemoryIds: [99999] }), /tidak ditemukan/)
    assert.throws(
      () => episodic.create({ ...base, sourceMemoryIds: [otherChatSource] }),
      /bukan milik chat/
    )
    assert.equal(episodic.count('g@g.us'), 0)
    assert.equal(episodic.list({ chatJid: 'g@g.us' }).length, 0)
  } finally {
    store.close()
  }
})

test('episodic memory mendukung filter chat, peserta, tipe, waktu, dan batas', () => {
  const store = tempStore()
  try {
    const episodic = new EpisodicMemory({ store, now: () => 9000 })
    const sourcesA = [1, 2, 3, 4].map((i) =>
      addMemory(store, 'a@g.us', `pesan a ${i}`, { at: 1000 + i })
    )
    const sourceB = addMemory(store, 'b@g.us', 'pesan b', { at: 1000 })

    const ep1 = episodic.create({
      chatJid: 'a@g.us',
      eventType: 'rencana',
      topic: 'anime',
      description: 'rencana nonton anime',
      participants: ['andi', 'budi'],
      confidence: 0.5,
      occurredAt: 1000,
      sourceMemoryIds: [sourcesA[0]]
    })
    const ep2 = episodic.create({
      chatJid: 'a@g.us',
      eventType: 'fakta',
      topic: 'bola',
      description: 'budi main bola',
      participants: ['budi'],
      confidence: 0.9,
      occurredAt: 2000,
      sourceMemoryIds: [sourcesA[1]]
    })
    const ep3 = episodic.create({
      chatJid: 'a@g.us',
      eventType: 'rencana',
      topic: 'makan',
      description: 'makan siang bareng',
      participants: ['andi'],
      confidence: 0.4,
      occurredAt: 3000,
      sourceMemoryIds: [sourcesA[2]]
    })
    episodic.create({
      chatJid: 'b@g.us',
      eventType: 'rencana',
      topic: 'anime',
      description: 'obrolan anime di chat B',
      participants: ['andi'],
      occurredAt: 1500,
      sourceMemoryIds: [sourceB]
    })

    const allA = episodic.list({ chatJid: 'a@g.us' })
    assert.deepEqual(allA.map((episode) => episode.id), [ep3.id, ep2.id, ep1.id])
    assert.ok(allA.every((episode) => episode.chat_jid === 'a@g.us'))

    assert.deepEqual(
      episodic.list({ chatJid: 'a@g.us', participants: ['budi'] }).map((episode) => episode.id),
      [ep2.id, ep1.id]
    )
    assert.deepEqual(
      episodic.list({ chatJid: 'a@g.us', eventType: 'rencana' }).map((episode) => episode.id),
      [ep3.id, ep1.id]
    )
    assert.deepEqual(
      episodic.list({ chatJid: 'a@g.us', eventTypes: ['fakta', 'rencana'], limit: 2 }).map((episode) => episode.id),
      [ep3.id, ep2.id]
    )
    assert.deepEqual(
      episodic.list({ chatJid: 'a@g.us', from: 1500, to: 2500 }).map((episode) => episode.id),
      [ep2.id]
    )
    assert.deepEqual(
      episodic.list({ chatJid: 'a@g.us', limit: 1, offset: 1 }).map((episode) => episode.id),
      [ep2.id]
    )
    assert.throws(() => episodic.list({}), /chatJid wajib/)
    assert.throws(
      () => episodic.list({ chatJid: 'a@g.us', from: 3000, to: 1000 }),
      /from tidak boleh/
    )
  } finally {
    store.close()
  }
})

test('siklus hidup memori menghapus episode saat sumbernya hilang', () => {
  const store = tempStore()
  try {
    const episodic = new EpisodicMemory({ store, now: () => 5000 })
    const oldA = addMemory(store, 'a@g.us', 'pesan lama', { at: 100 })
    const newA = addMemory(store, 'a@g.us', 'pesan baru', { at: 2000 })
    const oldB = addMemory(store, 'b@g.us', 'pesan lama B', { at: 100 })

    const oldEpisode = episodic.create({
      chatJid: 'a@g.us',
      eventType: 'lama',
      description: 'hanya dari pesan lama',
      participants: ['andi'],
      occurredAt: 100,
      sourceMemoryIds: [oldA]
    })
    const sharedEpisode = episodic.create({
      chatJid: 'a@g.us',
      eventType: 'bersama',
      description: 'punya dua sumber',
      participants: ['budi'],
      occurredAt: 500,
      sourceMemoryIds: [oldA, newA]
    })
    const episodeB = episodic.create({
      chatJid: 'b@g.us',
      eventType: 'lama',
      description: 'episode chat B',
      participants: ['citra'],
      occurredAt: 100,
      sourceMemoryIds: [oldB]
    })

    assert.equal(store.pruneOldMemory(1000), 2)
    assert.equal(store.getEpisode(oldEpisode.id), undefined)
    assert.equal(store.getEpisode(episodeB.id), undefined)
    const remaining = store.getEpisode(sharedEpisode.id)
    assert.deepEqual(remaining.source_memory_ids, [newA])
    assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM episodic_sources').get().n, 1)
    assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM episodic_participants').get().n, 1)

    // clearMemory menghapus memori tersisa beserta episode dan relasinya.
    assert.equal(store.clearMemory('a@g.us'), 1)
    assert.equal(episodic.count('a@g.us'), 0)
    assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM episodic_sources').get().n, 0)
    assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM episodic_participants').get().n, 0)
  } finally {
    store.close()
  }
})

test('appendMemory yang memangkas riwayat ikut membersihkan episode yatim', () => {
  const store = tempStore()
  try {
    const episodic = new EpisodicMemory({ store })
    const first = addMemory(store, 'c@g.us', 'pesan pertama', { at: 100 })
    addMemory(store, 'c@g.us', 'pesan kedua', { at: 200 })
    const episode = episodic.create({
      chatJid: 'c@g.us',
      eventType: 'kejadian',
      description: 'dari pesan pertama',
      participants: ['andi'],
      occurredAt: 100,
      sourceMemoryIds: [first]
    })
    assert.equal(episodic.count('c@g.us'), 1)

    store.appendMemory({
      chatJid: 'c@g.us',
      role: 'user',
      name: 'Tester',
      content: 'pesan ketiga',
      senderJid: '628111@s.whatsapp.net',
      keep: 2,
      at: 300
    })
    assert.equal(store.getEpisode(episode.id), undefined)
    assert.equal(store.recentMemory('c@g.us', 10).length, 2)
    assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM episodic_sources').get().n, 0)
  } finally {
    store.close()
  }
})

test('clearChatData dan remove episode membersihkan episode serta relasinya', () => {
  const store = tempStore()
  try {
    const episodic = new EpisodicMemory({ store })
    const d1 = addMemory(store, 'd@g.us', 'pesan chat D', { at: 100 })
    const episodeD = episodic.create({
      chatJid: 'd@g.us',
      eventType: 'kejadian',
      description: 'episode chat D',
      participants: ['andi', 'budi'],
      occurredAt: 100,
      sourceMemoryIds: [d1]
    })
    const cleared = store.clearChatData('d@g.us')
    assert.equal(cleared.memory, 1)
    assert.equal(cleared.episodes, 1)
    assert.equal(store.getEpisode(episodeD.id), undefined)
    assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM episodic_participants').get().n, 0)
    assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM episodic_sources').get().n, 0)

    const e1 = addMemory(store, 'e@g.us', 'pesan chat E', { at: 100 })
    const episodeE = episodic.create({
      chatJid: 'e@g.us',
      eventType: 'kejadian',
      description: 'episode chat E',
      participants: ['citra'],
      occurredAt: 100,
      sourceMemoryIds: [e1]
    })
    assert.equal(episodic.remove(episodeE.id), 1)
    assert.equal(store.getEpisode(episodeE.id), undefined)
    assert.equal(store.recentMemory('e@g.us', 5).length, 1)
    assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM episodic_sources').get().n, 0)
  } finally {
    store.close()
  }
})
