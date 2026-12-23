import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { Store } from '../src/db.js'
import { WorkingMemory } from '../src/memory/working.js'
import {
  ConversationContinuity,
  extractOngoingTopics,
  findAnsweredQuestion
} from '../src/conversation/continuity.js'

const ANDI = '628111@s.whatsapp.net'
const BUDI = '628222@s.whatsapp.net'
const BOT = '999@lid'

function tempStore() {
  fs.mkdirSync('/tmp/opencode', { recursive: true })
  const dir = fs.mkdtempSync(path.join('/tmp/opencode', 'celia-cont-'))
  return new Store(path.join(dir, 'test.db'))
}

test('topik aktif dan pergantian topik dilacak per anggota dan tersimpan', () => {
  const store = tempStore()
  try {
    const workingMemory = new WorkingMemory({ store })
    const continuity = new ConversationContinuity({ store, workingMemory, now: () => 100 })

    const first = continuity.noteMessage({
      chatJid: 'g@g.us',
      senderJid: ANDI,
      text: 'anime apa yang seru?',
      at: 100
    })
    assert.equal(first.topicSwitched, false)
    assert.equal(first.currentTopic, 'anime')

    const second = continuity.noteMessage({
      chatJid: 'g@g.us',
      senderJid: ANDI,
      text: 'besok kuliah jam berapa?',
      at: 200
    })
    assert.equal(second.topicSwitched, true)
    assert.equal(second.previousTopic, 'anime')
    assert.equal(second.currentTopic, 'pendidikan')

    // Anggota lain punya state sendiri, tidak mewarisi topik Andi.
    const budi = continuity.noteMessage({
      chatJid: 'g@g.us',
      senderJid: BUDI,
      text: 'film apa yang bagus?',
      at: 300
    })
    assert.equal(budi.topicSwitched, false)
    assert.equal(budi.currentTopic, 'film')

    // Chat lain terisolasi.
    continuity.noteMessage({ chatJid: 'h@g.us', senderJid: ANDI, text: 'anime', at: 400 })
    assert.equal(continuity.getState({ chatJid: 'g@g.us', memberJid: ANDI }).last_topic, 'pendidikan')
    assert.equal(continuity.getState({ chatJid: 'h@g.us', memberJid: ANDI }).last_topic, 'anime')

    // Instance baru membaca state yang sama dari SQLite.
    const reopened = new ConversationContinuity({ store, workingMemory })
    const state = reopened.getState({ chatJid: 'g@g.us', memberJid: ANDI })
    assert.equal(state.last_topic, 'pendidikan')
    assert.equal(state.previous_topic, 'anime')
    assert.equal(state.last_topic_at, 200)
    assert.equal(state.last_message_at, 200)
  } finally {
    store.close()
  }
})

test('pertanyaan yang sudah dijawab hanya dikenali untuk anggota yang sama', () => {
  const store = tempStore()
  try {
    const workingMemory = new WorkingMemory({ store })
    const continuity = new ConversationContinuity({ store, workingMemory, now: () => 1000 })
    workingMemory.append('g@g.us', {
      id: '1',
      name: 'Andi',
      text: 'kapan kita nonton?',
      senderJid: ANDI,
      role: 'user'
    })
    workingMemory.append('g@g.us', {
      id: '2',
      name: 'Celia',
      text: 'jumat ya',
      senderJid: BOT,
      role: 'assistant'
    })
    workingMemory.append('g@g.us', {
      id: '3',
      name: 'Budi',
      text: 'kapan kita nonton?',
      senderJid: BUDI,
      role: 'user'
    })

    const andi = findAnsweredQuestion({
      entries: workingMemory.entries('g@g.us'),
      senderJid: ANDI,
      senderName: 'Andi',
      text: 'kapan kita nonton?'
    })
    assert.equal(andi.question, 'kapan kita nonton?')
    assert.equal(andi.answer, 'jumat ya')

    // Budi bertanya hal sama, tetapi jawaban untuk Andi tidak dianggap jawaban Budi.
    const budi = findAnsweredQuestion({
      entries: workingMemory.entries('g@g.us'),
      senderJid: BUDI,
      senderName: 'Budi',
      text: 'kapan kita nonton?'
    })
    assert.equal(budi, null)

    // Chat lain tidak melihat riwayat ini.
    assert.equal(
      findAnsweredQuestion({
        entries: workingMemory.entries('h@g.us'),
        senderJid: ANDI,
        senderName: 'Andi',
        text: 'kapan kita nonton?'
      }),
      null
    )

    const analysis = continuity.analyze({
      chatJid: 'g@g.us',
      senderJid: ANDI,
      senderName: 'Andi',
      text: 'kapan kita nonton?'
    })
    assert.equal(analysis.alreadyAnswered.answer, 'jumat ya')
    assert.equal(
      continuity.analyze({
        chatJid: 'g@g.us',
        senderJid: BUDI,
        senderName: 'Budi',
        text: 'kapan kita nonton?'
      }).alreadyAnswered,
      null
    )
  } finally {
    store.close()
  }
})

test('analisis kesinambungan mengambil topik berjalan dan episode relevan', () => {
  const store = tempStore()
  try {
    const workingMemory = new WorkingMemory({ store })
    workingMemory.append('g@g.us', {
      id: '1',
      name: 'Andi',
      text: 'anime apa yang bagus?',
      senderJid: ANDI,
      role: 'user'
    })
    workingMemory.append('g@g.us', {
      id: '2',
      name: 'Budi',
      text: 'film juga seru',
      senderJid: BUDI,
      role: 'user'
    })
    workingMemory.append('h@g.us', {
      id: '3',
      name: 'Andi',
      text: 'liburan kemana ya',
      senderJid: ANDI,
      role: 'user'
    })

    assert.deepEqual(
      extractOngoingTopics(workingMemory.entries('g@g.us')).map((item) => item.topic).sort(),
      ['anime', 'film']
    )

    const continuity = new ConversationContinuity({ store, workingMemory })
    continuity.noteMessage({
      chatJid: 'g@g.us',
      senderJid: ANDI,
      text: 'anime apa yang bagus?',
      at: 100
    })
    const analysis = continuity.analyze({
      chatJid: 'g@g.us',
      senderJid: ANDI,
      senderName: 'Andi',
      text: 'anime apa yang bagus?',
      episodes: [{ id: 7, topic: 'anime', event_type: 'minat' }]
    })
    assert.deepEqual(
      analysis.ongoingTopics.map((item) => item.topic).sort(),
      ['anime', 'film']
    )
    assert.deepEqual(analysis.episodes, [{ id: 7, topic: 'anime', event_type: 'minat' }])
    assert.equal(analysis.speakerChanged, true)

    // Analisis di chat h tidak membawa topik chat g.
    const otherChat = continuity.analyze({
      chatJid: 'h@g.us',
      senderJid: ANDI,
      senderName: 'Andi',
      text: 'liburan kemana ya'
    })
    assert.deepEqual(otherChat.ongoingTopics.map((item) => item.topic), ['traveling'])

    assert.equal(continuity.removeForMember('g@g.us', ANDI), 1)
    assert.equal(continuity.getState({ chatJid: 'g@g.us', memberJid: ANDI }), undefined)
  } finally {
    store.close()
  }
})
