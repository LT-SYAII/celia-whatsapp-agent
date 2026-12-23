import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { Store } from '../src/db.js'
import {
  InteractionMemory,
  PATTERN_MIN_COUNT,
  classifyMessagePatterns
} from '../src/social/interaction.js'

const ANDI = '628111@s.whatsapp.net'
const BUDI = '628222@s.whatsapp.net'

function tempStore() {
  fs.mkdirSync('/tmp/opencode', { recursive: true })
  const dir = fs.mkdtempSync(path.join('/tmp/opencode', 'celia-int-'))
  return new Store(path.join(dir, 'test.db'))
}

test('klasifikasi pola komunikasi sederhana', () => {
  const types = classifyMessagePatterns('wkwk 😂 apa kabar?').map((p) => p.patternType)
  assert.ok(types.includes('humor'))
  assert.ok(types.includes('emoji'))
  assert.ok(types.includes('bertanya'))
  assert.ok(types.includes('singkat'))
  assert.ok(types.includes('santai'))

  const formal = classifyMessagePatterns('Mohon maaf, apakah anda bisa membantu saya?').map(
    (p) => p.patternType
  )
  assert.ok(formal.includes('formal'))
  assert.ok(formal.includes('bertanya'))
  assert.ok(!formal.includes('singkat'))

  const long = classifyMessagePatterns('a'.repeat(130)).map((p) => p.patternType)
  assert.ok(long.includes('panjang'))
})

test('pola interaksi per anggota terisolasi dan tidak dibuat dari satu kejadian', () => {
  const store = tempStore()
  try {
    const memory = new InteractionMemory({ store, now: () => 100 })
    memory.recordMessage({ chatJid: 'g@g.us', memberJid: ANDI, text: 'wkwk seru banget', at: 100 })
    assert.equal(memory.summarize({ chatJid: 'g@g.us', memberJid: ANDI }).patterns.length, 0)

    memory.recordMessage({ chatJid: 'g@g.us', memberJid: ANDI, text: 'wkwk lucu banget', at: 200 })
    const andi = memory.summarize({ chatJid: 'g@g.us', memberJid: ANDI })
    assert.ok(andi.patterns.some((row) => row.pattern_type === 'humor' && row.count === 2))
    assert.equal(
      andi.patterns.every((row) => row.member_jid === ANDI && row.chat_jid === 'g@g.us'),
      true
    )

    memory.recordMessage({
      chatJid: 'g@g.us',
      memberJid: BUDI,
      text: 'Mohon maaf, apakah anda bisa membantu saya?',
      at: 300
    })
    memory.recordMessage({
      chatJid: 'g@g.us',
      memberJid: BUDI,
      text: 'Terima kasih, apakah ada lagi?',
      at: 400
    })
    const budi = memory.summarize({ chatJid: 'g@g.us', memberJid: BUDI })
    assert.ok(budi.patterns.some((row) => row.pattern_type === 'formal' && row.count === 2))
    assert.equal(budi.patterns.some((row) => row.member_jid === ANDI), false)

    // Chat lain tidak melihat pola chat ini.
    assert.equal(memory.list({ chatJid: 'h@g.us' }).length, 0)
    assert.equal(memory.summarize({ chatJid: 'h@g.us', memberJid: ANDI }).patterns.length, 0)
  } finally {
    store.close()
  }
})

test('topik sering dibicarakan butuh pengulangan; topik sensitif tidak disimpan', () => {
  const store = tempStore()
  try {
    const memory = new InteractionMemory({ store, now: () => 100 })
    const first = memory.recordMessage({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      text: 'anime yang tadi seru',
      at: 100
    })
    assert.equal(first.topics[0].topic, 'anime')
    assert.equal(memory.summarize({ chatJid: 'g@g.us', memberJid: ANDI }).topics.length, 0)

    memory.recordTopic({ chatJid: 'g@g.us', memberJid: ANDI, topic: 'anime', at: 200 })
    const summary = memory.summarize({ chatJid: 'g@g.us', memberJid: ANDI })
    assert.equal(summary.topics.length, 1)
    assert.equal(summary.topics[0].topic, 'anime')
    assert.equal(summary.topics[0].count, 2)
    assert.ok(summary.topics[0].importance > 0)

    // Topik sensitif dan pesan sensitif tidak dipelajari otomatis.
    assert.equal(
      memory.recordTopic({ chatJid: 'g@g.us', memberJid: ANDI, topic: 'agama' }),
      null
    )
    const sensitive = memory.recordMessage({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      text: 'dia menderita diabetes',
      at: 300
    })
    assert.deepEqual(sensitive, { patterns: [], topics: [] })
    assert.equal(
      memory.list({ chatJid: 'g@g.us' }).some((row) => row.topic === 'agama'),
      false
    )
  } finally {
    store.close()
  }
})

test('perubahan pola komunikasi terdeteksi dibanding jendela waktu', () => {
  const store = tempStore()
  try {
    const memory = new InteractionMemory({ store })
    memory.record({ chatJid: 'g@g.us', memberJid: ANDI, patternType: 'formal', at: 100 })
    memory.record({ chatJid: 'g@g.us', memberJid: ANDI, patternType: 'formal', at: 120 })
    memory.record({ chatJid: 'g@g.us', memberJid: ANDI, patternType: 'humor', at: 2000 })
    memory.record({ chatJid: 'g@g.us', memberJid: ANDI, patternType: 'humor', at: 2020 })

    const changes = memory.detectChanges({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      since: 1000,
      now: 2020
    })
    assert.deepEqual(changes.newPatterns, ['humor'])
    assert.deepEqual(changes.droppedPatterns, ['formal'])
    assert.equal(changes.checkedAt, 2020)

    // Pola yang hanya muncul sekali tidak dianggap perubahan mapan.
    memory.record({ chatJid: 'g@g.us', memberJid: BUDI, patternType: 'emoji', at: 2100 })
    const budiChanges = memory.detectChanges({
      chatJid: 'g@g.us',
      memberJid: BUDI,
      since: 1000
    })
    assert.deepEqual(budiChanges.newPatterns, [])
  } finally {
    store.close()
  }
})

test('pola bisa diperbarui, dibaca ulang, dan dihapus per anggota atau chat', () => {
  const store = tempStore()
  try {
    const memory = new InteractionMemory({ store })
    const first = memory.record({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      patternType: 'humor',
      at: 100
    })
    memory.record({ chatJid: 'g@g.us', memberJid: ANDI, patternType: 'humor', at: 200 })
    memory.record({ chatJid: 'g@g.us', memberJid: BUDI, patternType: 'formal', at: 300 })
    assert.equal(memory.list({ chatJid: 'g@g.us', memberJid: ANDI })[0].count, 2)
    assert.equal(PATTERN_MIN_COUNT, 2)

    const reopened = new InteractionMemory({ store })
    assert.equal(reopened.list({ chatJid: 'g@g.us', memberJid: ANDI })[0].count, 2)

    assert.equal(reopened.remove(first.id), 1)
    assert.equal(reopened.list({ chatJid: 'g@g.us', memberJid: ANDI }).length, 0)
    assert.equal(reopened.removeForMember('g@g.us', BUDI), 1)
    assert.equal(reopened.list({ chatJid: 'g@g.us' }).length, 0)

    memory.record({ chatJid: 'g@g.us', memberJid: ANDI, patternType: 'emoji', at: 400 })
    assert.equal(memory.removeForChat('g@g.us'), 1)
    assert.equal(memory.list({ chatJid: 'g@g.us' }).length, 0)
  } finally {
    store.close()
  }
})
