import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { Store } from '../src/db.js'

function tempDb() {
  const base = '/tmp/opencode'
  fs.mkdirSync(base, { recursive: true })
  const dir = fs.mkdtempSync(path.join(base, 'celia-test-'))
  return new Store(path.join(dir, 'test.db'))
}

test('memori chat tersimpan, dibatasi, dan bisa dibaca ulang', () => {
  const store = tempDb()
  try {
    const chat = '1203@g.us'
    for (let i = 1; i <= 5; i += 1) {
      store.appendMemory({ chatJid: chat, role: i % 2 ? 'user' : 'assistant', name: `u${i}`, content: `pesan ${i}`, keep: 3 })
    }
    assert.equal(store.memoryCount(chat), 3)
    const recent = store.recentMemory(chat, 10)
    assert.deepEqual(recent.map((r) => r.content), ['pesan 3', 'pesan 4', 'pesan 5'])
    assert.equal(store.recentMemory(chat, 2).map((r) => r.content).join(','), 'pesan 4,pesan 5')

    assert.equal(store.clearMemory(chat), 3)
    assert.equal(store.memoryCount(chat), 0)
  } finally {
    store.close()
  }
})

test('pembelajaran gaya chat teragregasi di chat_style', () => {
  const store = tempDb()
  try {
    const chat = '1203@g.us'
    store.recordStyleSample({
      chatJid: chat,
      features: { length: 10, lowercase: true, emoji: false, question: false, slang: ['wkwk'] },
      example: 'wkwk gila'
    })
    store.recordStyleSample({
      chatJid: chat,
      features: { length: 20, lowercase: true, emoji: true, question: true, slang: ['jir'] },
      example: 'jir apa?'
    })

    const row = store.getStyleRow(chat)
    assert.equal(row.samples, 2)
    assert.equal(row.total_chars, 30)
    assert.equal(row.question_samples, 1)
    assert.equal(JSON.parse(row.slang_json).wkwk, 1)
    assert.deepEqual(JSON.parse(row.examples_json), ['wkwk gila', 'jir apa?'])

    store.setStyleNotes(chat, 'suka joke pendek', row.samples)
    const updated = store.getStyleRow(chat)
    assert.equal(updated.notes, 'suka joke pendek')
    assert.equal(updated.notes_samples, 2)
  } finally {
    store.close()
  }
})

test('memoryAfter mengambil pesan setelah id tertentu', () => {
  const store = tempDb()
  try {
    for (let i = 0; i < 5; i += 1) {
      store.appendMemory({ chatJid: 'c', role: 'user', name: 'A', content: `m${i}`, keep: 100 })
    }
    const rows = store.memoryAfter('c', 2, 10)
    assert.deepEqual(rows.map((r) => r.content), ['m2', 'm3', 'm4'])
    assert.equal(store.latestMemoryId('c'), 5)
  } finally {
    store.close()
  }
})

test('ringkasan konteks dan profil member tersimpan', () => {
  const store = tempDb()
  try {
    assert.equal(store.getSummary('g@g.us'), undefined)
    store.setSummary('g@g.us', 'topik A', 10)
    assert.equal(store.getSummary('g@g.us').summary, 'topik A')
    assert.equal(store.getSummary('g@g.us').last_memory_id, 10)

    const member = '6281111111111@s.whatsapp.net'
    assert.equal(store.getMemberProfile('g@g.us', member), undefined)
    store.setMemberProfile({ chatJid: 'g@g.us', memberJid: member, name: 'Andi', facts: 'suka anime' })
    assert.equal(store.getMemberProfile('g@g.us', member).facts, 'suka anime')
    store.setMemberProfile({ chatJid: 'g@g.us', memberJid: member, name: 'Andi', facts: 'suka anime dan bola' })
    assert.equal(store.getMemberProfile('g@g.us', member).facts, 'suka anime dan bola')
  } finally {
    store.close()
  }
})

test('strike aktif, kedaluwarsa, dan dihapus', () => {  const store = tempDb()
  try {
    const group = '1203@g.us'
    const member = '628111@s.whatsapp.net'
    store.addStrike({ groupJid: group, memberJid: member, points: 2, reason: 'link', expiryDays: 7 })
    assert.equal(store.activeStrikePoints(group, member), 2)

    // strike yang sudah kedaluwarsa tidak dihitung
    store.addStrike({ groupJid: group, memberJid: member, points: 5, reason: 'lama', expiryDays: 1, at: 1000 })
    assert.equal(store.activeStrikePoints(group, member), 2)

    assert.equal(store.clearStrikes(group, member), 2)
    assert.equal(store.activeStrikePoints(group, member), 0)
  } finally {
    store.close()
  }
})
