import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { Store } from '../src/db.js'
import { EpisodicMemory } from '../src/memory/episodic.js'
import {
  RelationshipMemory,
  parseRelationshipStatement,
  relationsConflict
} from '../src/social/relationships.js'

const ANDI = '628111@s.whatsapp.net'
const BUDI = '628222@s.whatsapp.net'
const CITRA = '628333@s.whatsapp.net'

function tempStore() {
  fs.mkdirSync('/tmp/opencode', { recursive: true })
  const dir = fs.mkdtempSync(path.join('/tmp/opencode', 'celia-rel-'))
  return new Store(path.join(dir, 'test.db'))
}

test('parser relasi eksplisit mengenali pola jelas dan menolak kalimat umum', () => {
  assert.deepEqual(parseRelationshipStatement('aku sama Budi teman'), {
    other: 'Budi',
    relationType: 'teman',
    description: 'aku sama Budi teman'
  })
  assert.equal(parseRelationshipStatement('aku sama Budi itu bukan teman').relationType, 'bukan_teman')
  assert.equal(parseRelationshipStatement('Budi itu temanku').other, 'Budi')
  assert.equal(parseRelationshipStatement('aku berteman dengan Budi').other, 'Budi')
  assert.equal(parseRelationshipStatement('aku sama kamu teman'), null)
  assert.equal(parseRelationshipStatement('hari ini cuaca cerah banget'), null)
  assert.equal(parseRelationshipStatement('aku lagi makan'), null)
  assert.equal(relationsConflict('teman', 'musuh'), true)
  assert.equal(relationsConflict('teman', 'bukan_teman'), true)
  assert.equal(relationsConflict('teman', 'sahabat'), false)
})

test('relasi dibuat, diperbarui berdasarkan bukti baru, dan dihapus', () => {
  const store = tempStore()
  try {
    const relationships = new RelationshipMemory({ store, now: () => 5000 })
    const created = relationships.upsert({
      chatJid: 'g@g.us',
      memberA: BUDI,
      memberB: ANDI,
      relationType: 'teman',
      description: 'teman dekat'
    })
    assert.equal(created.member_a, ANDI)
    assert.equal(created.member_b, BUDI)
    assert.equal(created.source, 'explicit')
    assert.equal(created.evidence_count, 1)
    assert.equal(created.confidence, 0.7)
    assert.equal(created.conflict, false)
    assert.ok(created.importance > 0)

    const updated = relationships.upsert({
      chatJid: 'g@g.us',
      memberA: ANDI,
      memberB: BUDI,
      relationType: 'teman',
      description: 'teman SMA'
    })
    assert.equal(updated.id, created.id)
    assert.equal(updated.evidence_count, 2)
    assert.equal(updated.description, 'teman SMA')
    assert.equal(relationships.list({ chatJid: 'g@g.us' }).length, 1)

    assert.equal(relationships.remove(created.id), 1)
    assert.equal(relationships.list({ chatJid: 'g@g.us' }).length, 0)
  } finally {
    store.close()
  }
})

test('relasi terisolasi antarchat dan antaranggota', () => {
  const store = tempStore()
  try {
    const relationships = new RelationshipMemory({ store })
    relationships.upsert({ chatJid: 'g@g.us', memberA: ANDI, memberB: BUDI, relationType: 'teman' })
    relationships.upsert({ chatJid: 'h@g.us', memberA: ANDI, memberB: BUDI, relationType: 'musuh' })
    relationships.upsert({ chatJid: 'g@g.us', memberA: ANDI, memberB: CITRA, relationType: 'sahabat' })

    const gAndi = relationships.list({ chatJid: 'g@g.us', member: ANDI })
    assert.equal(gAndi.length, 2)
    assert.deepEqual(new Set(gAndi.map((row) => row.relation_type)), new Set(['teman', 'sahabat']))

    const gBudi = relationships.list({ chatJid: 'g@g.us', member: BUDI })
    assert.equal(gBudi.length, 1)
    assert.equal(gBudi[0].relation_type, 'teman')

    const hRows = relationships.list({ chatJid: 'h@g.us' })
    assert.equal(hRows.length, 1)
    assert.equal(hRows[0].relation_type, 'musuh')

    assert.equal(relationships.getBetween('g@g.us', ANDI, CITRA)[0].relation_type, 'sahabat')
    assert.equal(relationships.getBetween('g@g.us', BUDI, CITRA).length, 0)
  } finally {
    store.close()
  }
})

test('konflik relasi hanya dihitung untuk pasangan anggota yang sama', () => {
  const store = tempStore()
  try {
    const relationships = new RelationshipMemory({ store })
    relationships.upsert({ chatJid: 'g@g.us', memberA: ANDI, memberB: BUDI, relationType: 'teman' })
    relationships.upsert({ chatJid: 'g@g.us', memberA: ANDI, memberB: CITRA, relationType: 'musuh' })
    const rows = relationships.list({ chatJid: 'g@g.us', member: ANDI })
    assert.equal(rows.length, 2)
    assert.ok(rows.every((row) => row.conflict === false))
    const budiRelation = rows.find((row) => row.member_b === BUDI || row.member_a === BUDI)
    assert.equal(budiRelation.relation_type, 'teman')
    assert.equal(budiRelation.conflict, false)
  } finally {
    store.close()
  }
})

test('pernyataan eksplisit dari anggota memakai nama dikenal dan menandai konflik', () => {
  const store = tempStore()
  try {
    const relationships = new RelationshipMemory({ store })
    const knownMembers = [
      { jid: ANDI, name: 'Andi' },
      { jid: BUDI, name: 'Budi' }
    ]
    const first = relationships.noteStatement({
      chatJid: 'g@g.us',
      speaker: ANDI,
      speakerName: 'Andi',
      text: 'aku sama Budi itu teman',
      knownMembers
    })
    assert.equal(first.member_b, BUDI)
    assert.equal(first.relation_type, 'teman')

    // Informasi bertentangan: disimpan keduanya, tidak ada kesimpulan sepihak.
    const second = relationships.noteStatement({
      chatJid: 'g@g.us',
      speaker: ANDI,
      speakerName: 'Andi',
      text: 'Budi itu musuhku',
      knownMembers
    })
    assert.equal(second.relation_type, 'musuh')
    const between = relationships.getBetween('g@g.us', ANDI, BUDI)
    assert.equal(between.length, 2)
    assert.ok(between.every((row) => row.conflict === true))
    const teman = between.find((row) => row.relation_type === 'teman')
    assert.equal(teman.conflicting[0].relation_type, 'musuh')
  } finally {
    store.close()
  }
})

test('observasi hubungan butuh bukti berulang sebelum dianggap relevan', () => {
  const store = tempStore()
  try {
    const relationships = new RelationshipMemory({ store })
    const first = relationships.observe({ chatJid: 'g@g.us', memberA: ANDI, memberB: BUDI, at: 100 })
    assert.equal(first.source, 'observed')
    assert.equal(first.evidence_count, 1)
    assert.equal(first.established, false)
    assert.equal(relationships.relevantFor({ chatJid: 'g@g.us', member: ANDI }).length, 0)

    const second = relationships.observe({ chatJid: 'g@g.us', memberA: BUDI, memberB: ANDI, at: 200 })
    assert.equal(second.id, first.id)
    assert.equal(second.evidence_count, 2)
    assert.equal(second.established, true)
    const relevant = relationships.relevantFor({ chatJid: 'g@g.us', member: ANDI })
    assert.equal(relevant.length, 1)
    assert.equal(relevant[0].relation_type, 'sering_berinteraksi')

    // Chat lain tetap kosong.
    assert.equal(relationships.relevantFor({ chatJid: 'h@g.us', member: ANDI }).length, 0)
  } finally {
    store.close()
  }
})

test('informasi sensitif tidak disimpan sebagai relasi', () => {
  const store = tempStore()
  try {
    const relationships = new RelationshipMemory({ store })
    const skipped = relationships.upsert({
      chatJid: 'g@g.us',
      memberA: ANDI,
      memberB: BUDI,
      relationType: 'teman',
      description: 'Andi menderita diabetes'
    })
    assert.equal(skipped, null)
    assert.equal(relationships.list({ chatJid: 'g@g.us' }).length, 0)
  } finally {
    store.close()
  }
})

test('episode memori terhubung ke anggota dan ikut terhapus', () => {
  const store = tempStore()
  try {
    const episodic = new EpisodicMemory({ store, now: () => 1000 })
    const relationships = new RelationshipMemory({ store, now: () => 1000 })
    store.appendMemory({
      chatJid: 'g@g.us',
      role: 'user',
      name: 'Andi',
      content: 'kita nonton anime yuk',
      senderJid: ANDI,
      at: 100
    })
    const memoryId = store.latestMemoryId('g@g.us')
    const episode = episodic.create({
      chatJid: 'g@g.us',
      eventType: 'rencana',
      topic: 'anime',
      description: 'Andi dan Budi rencana nonton anime',
      participants: [ANDI, BUDI],
      confidence: 0.7,
      occurredAt: 100,
      sourceMemoryIds: [memoryId]
    })

    // Peserta episode otomatis masuk episode_members.
    assert.deepEqual(store.listEpisodeMembers(episode.id), [ANDI, BUDI])
    assert.deepEqual(relationships.episodesForMember('g@g.us', ANDI).map((row) => row.id), [episode.id])
    assert.deepEqual(relationships.episodesForMember('g@g.us', BUDI).map((row) => row.id), [episode.id])
    assert.deepEqual(relationships.episodesForMember('h@g.us', ANDI), [])

    const linked = relationships.linkEpisode({
      chatJid: 'g@g.us',
      episodeId: episode.id,
      memberJids: [CITRA]
    })
    assert.equal(linked.linked, 1)
    assert.deepEqual(relationships.episodesForMember('g@g.us', CITRA).map((row) => row.id), [episode.id])

    assert.throws(
      () => relationships.linkEpisode({ chatJid: 'h@g.us', episodeId: episode.id, memberJids: [CITRA] }),
      /bukan milik chat/
    )

    // Menghapus episode menghapus relasi episode_members lewat cascade.
    store.deleteEpisode(episode.id)
    assert.deepEqual(relationships.episodesForMember('g@g.us', ANDI), [])
    assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM episode_members').get().n, 0)
  } finally {
    store.close()
  }
})

test('hapus relasi per anggota dan per chat konsisten', () => {
  const store = tempStore()
  try {
    const episodic = new EpisodicMemory({ store, now: () => 1000 })
    const relationships = new RelationshipMemory({ store, now: () => 1000 })
    store.appendMemory({ chatJid: 'g@g.us', role: 'user', content: 'halo', senderJid: ANDI, at: 100 })
    const source = store.latestMemoryId('g@g.us')
    const episode = episodic.create({
      chatJid: 'g@g.us',
      eventType: 'obrolan',
      description: 'ngobrol biasa',
      participants: [ANDI, BUDI],
      occurredAt: 100,
      sourceMemoryIds: [source]
    })

    relationships.upsert({ chatJid: 'g@g.us', memberA: ANDI, memberB: BUDI, relationType: 'teman' })
    relationships.upsert({ chatJid: 'g@g.us', memberA: ANDI, memberB: CITRA, relationType: 'teman' })

    assert.equal(relationships.removeForMember('g@g.us', BUDI), 1)
    assert.equal(relationships.list({ chatJid: 'g@g.us' }).length, 1)
    assert.deepEqual(store.listEpisodeMembers(episode.id), [ANDI])
    assert.deepEqual(relationships.episodesForMember('g@g.us', BUDI), [])

    assert.equal(relationships.removeForChat('g@g.us'), 1)
    assert.equal(relationships.list({ chatJid: 'g@g.us' }).length, 0)
    assert.equal(store.listEpisodeMembers(episode.id).length, 0)
  } finally {
    store.close()
  }
})
