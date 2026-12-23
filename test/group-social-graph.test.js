import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { Store } from '../src/db.js'
import { RelationshipMemory } from '../src/social/relationships.js'
import { InteractionMemory } from '../src/social/interaction.js'
import { BoundaryMemory } from '../src/social/boundaries.js'
import { AdaptivePreferences } from '../src/learning/preferences.js'
import { GroupSocialGraph } from '../src/group/social-graph.js'

const ANDI = '628111@s.whatsapp.net'
const BUDI = '628222@s.whatsapp.net'
const CITRA = '628333@s.whatsapp.net'

function tempStore() {
  fs.mkdirSync('/tmp/opencode', { recursive: true })
  const dir = fs.mkdtempSync(path.join('/tmp/opencode', 'celia-gsocial-'))
  return new Store(path.join(dir, 'test.db'))
}

test('recordEvent menyimpan fakta sosial berbukti, menolak duplikat dan informasi sensitif', () => {
  const store = tempStore()
  try {
    const graph = new GroupSocialGraph({ store, now: () => 100 })
    const first = graph.recordEvent({
      chatJid: 'g@g.us',
      eventType: 'help',
      actorMemberJid: BUDI,
      targetMemberJid: ANDI,
      description: 'Budi membantu Andi pindahan',
      confidence: 0.8,
      sourceMemoryId: 1
    })
    assert.equal(first.event_type, 'help')
    assert.equal(first.actor_member_jid, BUDI)
    assert.equal(first.target_member_jid, ANDI)
    assert.equal(first.topic, null)

    const duplicate = graph.recordEvent({
      chatJid: 'g@g.us',
      eventType: 'help',
      actorMemberJid: BUDI,
      targetMemberJid: ANDI,
      description: 'Budi membantu Andi pindahan',
      confidence: 0.9,
      sourceMemoryId: 1
    })
    assert.equal(duplicate.id, first.id)
    assert.equal(store.listGroupSocialEvents({ chatJid: 'g@g.us' }).length, 1)

    assert.equal(
      graph.recordEvent({
        chatJid: 'g@g.us',
        eventType: 'help',
        actorMemberJid: BUDI,
        targetMemberJid: ANDI,
        description: 'Andi menderita diabetes',
        sourceMemoryId: 2
      }),
      null
    )
    assert.throws(
      () =>
        graph.recordEvent({
          chatJid: 'g@g.us',
          eventType: 'help',
          actorMemberJid: BUDI,
          targetMemberJid: BUDI
        }),
      /tidak boleh sama/
    )
    assert.throws(
      () =>
        graph.recordEvent({
          chatJid: 'g@g.us',
          eventType: 'tidak_ada',
          actorMemberJid: BUDI
        }),
      /eventType tidak dikenal/
    )
    assert.equal(store.listGroupSocialEvents({ chatJid: 'g@g.us' }).length, 1)
    assert.equal(store.listGroupSocialEvents({ chatJid: 'h@g.us' }).length, 0)
  } finally {
    store.close()
  }
})

test('noteMessage mengenali pernyataan bantuan/proyek eksplisit dan menolak nama tak dikenal', () => {
  const store = tempStore()
  try {
    const graph = new GroupSocialGraph({ store, now: () => 100 })
    const knownMembers = [
      { jid: ANDI, name: 'Andi' },
      { jid: BUDI, name: 'Budi' }
    ]
    const help = graph.noteMessage({
      chatJid: 'g@g.us',
      senderJid: ANDI,
      text: 'makasih Budi udah bantu aku kemarin',
      knownMembers,
      sourceMemoryId: 10,
      at: 100
    })
    assert.equal(help.length, 1)
    assert.equal(help[0].event_type, 'help')
    assert.equal(help[0].actor_member_jid, BUDI)
    assert.equal(help[0].target_member_jid, ANDI)

    const projects = graph.noteMessage({
      chatJid: 'g@g.us',
      senderJid: ANDI,
      text: 'aku sama Budi lagi kerja proyek rakit PC',
      knownMembers,
      sourceMemoryId: 11,
      at: 110
    })
    assert.equal(projects.length, 2)
    assert.ok(projects.every((event) => event.event_type === 'shared_project'))
    assert.ok(projects.every((event) => event.topic === 'rakit pc'))
    assert.deepEqual(
      projects.map((event) => event.actor_member_jid).sort(),
      [ANDI, BUDI].sort()
    )

    // Nama tidak dikenal tidak dikarang menjadi anggota.
    const unknown = graph.noteMessage({
      chatJid: 'g@g.us',
      senderJid: ANDI,
      text: 'makasih Admin udah bantu aku',
      knownMembers,
      sourceMemoryId: 12,
      at: 120
    })
    assert.deepEqual(unknown, [])
  } finally {
    store.close()
  }
})

test('summarize memisahkan fakta, observasi, inferensi, dan tidak bocor antarchat', () => {
  const store = tempStore()
  try {
    const relationships = new RelationshipMemory({ store })
    const interactions = new InteractionMemory({ store })
    const boundaries = new BoundaryMemory({ store })
    const graph = new GroupSocialGraph({ store, now: () => 1000 })

    relationships.upsert({
      chatJid: 'g@g.us',
      memberA: ANDI,
      memberB: BUDI,
      relationType: 'teman',
      description: 'teman dekat',
      at: 100
    })
    relationships.observe({ chatJid: 'g@g.us', memberA: ANDI, memberB: BUDI, at: 100 })
    relationships.observe({ chatJid: 'g@g.us', memberA: BUDI, memberB: ANDI, at: 200 })
    relationships.upsert({
      chatJid: 'h@g.us',
      memberA: ANDI,
      memberB: CITRA,
      relationType: 'musuh',
      at: 100
    })

    for (const member of [ANDI, BUDI]) {
      interactions.record({ chatJid: 'g@g.us', memberJid: member, patternType: 'topic', topic: 'anime', at: 100 })
      interactions.record({ chatJid: 'g@g.us', memberJid: member, patternType: 'topic', topic: 'anime', at: 110 })
    }
    interactions.record({ chatJid: 'h@g.us', memberJid: ANDI, patternType: 'topic', topic: 'film', at: 100 })
    interactions.record({ chatJid: 'h@g.us', memberJid: ANDI, patternType: 'topic', topic: 'film', at: 110 })
    interactions.record({ chatJid: 'h@g.us', memberJid: BUDI, patternType: 'topic', topic: 'film', at: 100 })
    interactions.record({ chatJid: 'h@g.us', memberJid: BUDI, patternType: 'topic', topic: 'film', at: 110 })

    boundaries.set({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      boundaryType: 'topic',
      subject: 'horor',
      action: 'avoid',
      at: 100
    })

    graph.recordEvent({
      chatJid: 'g@g.us',
      eventType: 'shared_project',
      actorMemberJid: ANDI,
      targetMemberJid: BUDI,
      topic: 'rakit pc',
      sourceMemoryId: 1,
      at: 100
    })
    const prefs = new AdaptivePreferences({
      store,
      config: { persona: { learning: { preferenceTtlSec: 100000 } } },
      now: () => 1000
    })
    for (const member of [ANDI, BUDI]) {
      prefs.record({
        chatJid: 'g@g.us',
        memberJid: member,
        kind: 'fact',
        key: 'proyek',
        value: 'bangun web app',
        confidence: 0.85,
        observedAt: 1000
      })
    }
    const topic = store.insertGroupTopic({
      chatJid: 'g@g.us',
      topicKey: 'anime',
      name: 'Anime',
      status: 'active',
      confidence: 0.7,
      firstSeenAt: 100,
      lastSeenAt: 100,
      at: 100
    })
    store.addGroupTopicParticipant({ topicId: topic.id, memberJid: ANDI, at: 100 })

    const summary = graph.summarize({ chatJid: 'g@g.us', memberJid: ANDI, limit: 5 })
    assert.ok(summary.explicitRelations.some((row) => row.relation_type === 'teman'))
    assert.ok(summary.observations.some((row) => row.relation_type === 'sering_berinteraksi'))
    assert.ok(summary.sharedInterests.some((row) => row.topic === 'anime'))
    assert.ok(summary.sharedProjects.some((row) => /rakit pc/i.test(row.topic)))
    assert.ok(summary.sharedProjects.some((row) => /web app/i.test(row.topic)))
    assert.ok(summary.topicInvolvement.some((row) => row.name === 'Anime' && row.members.some((m) => m.memberJid === ANDI)))
    assert.ok(summary.avoidTopics.some((row) => row.memberJid === ANDI && row.topic === 'horor'))
    assert.equal(summary.explicitRelations.some((row) => row.chat_jid === 'h@g.us'), false)
    assert.equal(summary.sharedInterests.some((row) => row.topic === 'film'), false)
    assert.match(summary.note, /bukan bukti kedekatan/)

    // Chat lain hanya melihat datanya sendiri.
    const other = graph.summarize({ chatJid: 'h@g.us', memberJid: ANDI, limit: 5 })
    assert.equal(other.explicitRelations.some((row) => row.relation_type === 'musuh'), true)
    assert.equal(other.sharedInterests.some((row) => row.topic === 'film'), true)
    assert.equal(other.sharedInterests.some((row) => row.topic === 'anime'), false)
  } finally {
    store.close()
  }
})
