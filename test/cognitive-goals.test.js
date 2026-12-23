import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { Store } from '../src/db.js'
import { EpisodicMemory } from '../src/memory/episodic.js'
import {
  GoalTracker,
  DEFAULT_GOAL_TTL_SEC,
  formatGoalsForPrompt,
  goalDedupeKey
} from '../src/cognitive/goals.js'

const ANDI = '628111@s.whatsapp.net'
const BUDI = '628222@s.whatsapp.net'

function tempStore() {
  fs.mkdirSync('/tmp/opencode', { recursive: true })
  const dir = fs.mkdtempSync(path.join('/tmp/opencode', 'celia-goals-'))
  return new Store(path.join(dir, 'test.db'))
}

function makeConfig(ttl = { conversation: 100, temporary: 200, long_term: 300 }) {
  return { persona: { cognitive: { goalTtlSec: ttl } } }
}

function addEpisode(store, chatJid = 'g@g.us') {
  store.appendMemory({
    chatJid,
    role: 'user',
    name: 'Andi',
    content: 'kita nonton jumat ya',
    senderJid: ANDI,
    at: 100
  })
  const memoryId = store.latestMemoryId(chatJid)
  return new EpisodicMemory({ store, now: () => 1000 }).create({
    chatJid,
    eventType: 'rencana',
    topic: 'film',
    description: 'Rencana nonton film Jumat',
    participants: [ANDI, BUDI],
    confidence: 0.8,
    occurredAt: 100,
    sourceMemoryIds: [memoryId]
  })
}

test('tujuan dibuat lengkap dengan scope, tipe, expiry, dan tautan episode', () => {
  const store = tempStore()
  try {
    const episode = addEpisode(store)
    const tracker = new GoalTracker({ store, config: makeConfig(), now: () => 1000 })
    const goal = tracker.create({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      goalType: 'conversation',
      description: 'tahu jadwal nonton',
      episodeId: episode.id,
      at: 1000
    })
    assert.equal(goal.chat_jid, 'g@g.us')
    assert.equal(goal.member_jid, ANDI)
    assert.equal(goal.goal_type, 'conversation')
    assert.equal(goal.description, 'tahu jadwal nonton')
    assert.equal(goal.status, 'active')
    assert.equal(goal.episode_id, episode.id)
    assert.equal(goal.created_at, 1000)
    assert.equal(goal.updated_at, 1000)
    assert.equal(goal.expires_at, 1100)

    assert.equal(
      goalDedupeKey({ chatJid: 'g@g.us', memberJid: ANDI, goalType: 'conversation', description: 'x' }),
      goalDedupeKey({ chatJid: 'g@g.us', memberJid: ANDI, goalType: 'conversation', description: ' x ' })
    )

    // Dedupe: tujuan sama memperbarui baris yang sama.
    const updated = tracker.create({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      goalType: 'conversation',
      description: 'tahu jadwal nonton',
      at: 1010
    })
    assert.equal(updated.id, goal.id)
    assert.equal(updated.created_at, 1000)
    assert.equal(updated.updated_at, 1010)
    assert.equal(updated.expires_at, 1110)
    assert.equal(tracker.list({ chatJid: 'g@g.us' }).length, 1)

    // Instance baru membaca state dari SQLite.
    const reopened = new GoalTracker({ store, config: makeConfig() })
    assert.equal(reopened.get(goal.id).description, 'tahu jadwal nonton')
  } finally {
    store.close()
  }
})

test('goal menolak candaan dan informasi sensitif', () => {
  const store = tempStore()
  try {
    const tracker = new GoalTracker({ store, config: makeConfig(), now: () => 1000 })
    assert.equal(
      tracker.fromCognitive({
        chatJid: 'g@g.us',
        memberJid: ANDI,
        intent: 'joke',
        goal: { description: 'nonton bareng', goalType: 'temporary' }
      }),
      null
    )
    assert.equal(
      tracker.create({
        chatJid: 'g@g.us',
        memberJid: ANDI,
        description: 'Andi menderita diabetes',
        at: 1000
      }),
      null
    )
    assert.equal(tracker.list({ chatJid: 'g@g.us' }).length, 0)

    const fromCognitive = tracker.fromCognitive({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      intent: 'question',
      goal: { description: 'cari rekomendasi anime', goalType: 'temporary' },
      at: 1000
    })
    assert.equal(fromCognitive.goal_type, 'temporary')
    assert.equal(fromCognitive.status, 'active')
  } finally {
    store.close()
  }
})

test('scope anggota terisolasi; tujuan bersama chat boleh dibaca, tapi tidak bisa diubah anggota lain', () => {
  const store = tempStore()
  try {
    const tracker = new GoalTracker({ store, config: makeConfig(), now: () => 1000 })
    const andiGoal = tracker.create({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      description: 'tujuan Andi',
      at: 1000
    })
    const budiGoal = tracker.create({
      chatJid: 'g@g.us',
      memberJid: BUDI,
      description: 'tujuan Budi',
      at: 1000
    })
    const sharedGoal = tracker.create({
      chatJid: 'g@g.us',
      memberJid: null,
      description: 'tujuan bersama grup',
      at: 1000
    })

    assert.deepEqual(
      tracker.list({ chatJid: 'g@g.us', memberJid: ANDI }).map((goal) => goal.id).sort((a, b) => a - b),
      [andiGoal.id, sharedGoal.id].sort((a, b) => a - b)
    )
    assert.deepEqual(
      tracker.list({ chatJid: 'g@g.us', memberJid: BUDI }).map((goal) => goal.id).sort((a, b) => a - b),
      [budiGoal.id, sharedGoal.id].sort((a, b) => a - b)
    )
    assert.deepEqual(
      tracker.activeFor({ chatJid: 'g@g.us', memberJid: ANDI, at: 1000 }).map((goal) => goal.id).sort((a, b) => a - b),
      [andiGoal.id, sharedGoal.id].sort((a, b) => a - b)
    )

    // Budi tidak bisa membatalkan goal milik Andi.
    assert.equal(
      tracker.applyUpdate({
        chatJid: 'g@g.us',
        senderJid: BUDI,
        update: { id: andiGoal.id, status: 'cancelled' },
        at: 1010
      }),
      null
    )
    assert.equal(tracker.get(andiGoal.id).status, 'active')

    // Andi bisa menyelesaikan goal sendiri.
    const completed = tracker.applyUpdate({
      chatJid: 'g@g.us',
      senderJid: ANDI,
      update: { id: andiGoal.id, status: 'completed' },
      at: 1020
    })
    assert.equal(completed.status, 'completed')
    assert.equal(completed.completed_at, 1020)

    // Chat lain tidak melihat apa pun.
    assert.equal(tracker.list({ chatJid: 'h@g.us' }).length, 0)
  } finally {
    store.close()
  }
})

test('tipe tujuan, expiry otomatis, pembatalan, dan ketidakrelevanan berjalan', () => {
  const store = tempStore()
  try {
    const tracker = new GoalTracker({ store, config: makeConfig(), now: () => 2000 })
    assert.equal(DEFAULT_GOAL_TTL_SEC.conversation > 0, true)

    const conversation = tracker.create({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      goalType: 'conversation',
      description: 'obrolan sekarang',
      at: 2000
    })
    const temporary = tracker.create({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      goalType: 'temporary',
      description: 'permintaan sementara',
      at: 2000
    })
    const longTerm = tracker.create({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      goalType: 'long_term',
      description: 'belajar bahasa Jepang',
      at: 2000
    })
    assert.equal(conversation.expires_at, 2100)
    assert.equal(temporary.expires_at, 2200)
    assert.equal(longTerm.expires_at, 2300)

    // Tujuan temporary expired, long_term masih aktif.
    assert.equal(tracker.expireDue(2201), 2)
    assert.equal(tracker.get(temporary.id).status, 'expired')
    assert.equal(tracker.get(conversation.id).status, 'expired')
    assert.equal(tracker.get(longTerm.id).status, 'active')
    assert.deepEqual(
      tracker.activeFor({ chatJid: 'g@g.us', memberJid: ANDI, at: 2201 }).map((goal) => goal.id),
      [longTerm.id]
    )

    assert.equal(tracker.cancel(longTerm.id, 2210).status, 'cancelled')
    assert.equal(tracker.get(longTerm.id).cancelled_at, 2210)
    assert.equal(tracker.markIrrelevant(longTerm.id, 2220).status, 'irrelevant')
    assert.equal(tracker.list({ chatJid: 'g@g.us', memberJid: ANDI, status: 'active' }).length, 0)
  } finally {
    store.close()
  }
})

test('goal terhapus saat episode dihapus dan saat data chat dibersihkan', () => {
  const store = tempStore()
  try {
    const episode = addEpisode(store)
    const tracker = new GoalTracker({ store, config: makeConfig(), now: () => 1000 })
    const goal = tracker.create({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      description: 'terkait episode',
      episodeId: episode.id,
      at: 1000
    })
    const other = tracker.create({
      chatJid: 'g@g.us',
      memberJid: BUDI,
      description: 'goal lain',
      at: 1000
    })
    assert.equal(goal.episode_id, episode.id)

    store.deleteEpisode(episode.id)
    assert.equal(tracker.get(goal.id).episode_id, null)
    assert.equal(tracker.get(goal.id).status, 'active')

    const cleared = store.clearChatData('g@g.us')
    assert.equal(cleared.goals, 2)
    assert.equal(tracker.get(goal.id), undefined)
    assert.equal(tracker.get(other.id), undefined)

    // Tautan episode lintas chat ditolak.
    const otherEpisode = addEpisode(store, 'h@g.us')
    assert.throws(
      () =>
        tracker.create({
          chatJid: 'g@g.us',
          memberJid: ANDI,
          description: 'salah chat',
          episodeId: otherEpisode.id,
          at: 1000
        }),
      /bukan milik chat/
    )
  } finally {
    store.close()
  }
})

test('formatGoalsForPrompt menampilkan tujuan aktif dengan scope dan expiry', () => {
  const goals = [
    {
      goal_type: 'long_term',
      description: 'belajar bahasa Jepang',
      member_jid: ANDI,
      expires_at: 1700000000
    },
    {
      goal_type: 'temporary',
      description: 'cari rekomendasi film',
      member_jid: null,
      expires_at: 1700000000
    }
  ]
  const text = formatGoalsForPrompt(goals, { timezone: 'Asia/Jakarta' })
  assert.match(text, /\[Tujuan aktif\]/)
  assert.match(text, /\[long_term\] belajar bahasa Jepang/)
  assert.match(text, /\[temporary\] cari rekomendasi film \[bersama chat\]/)
  assert.match(text, /kedaluwarsa/)
  assert.equal(formatGoalsForPrompt([]), '')
})
