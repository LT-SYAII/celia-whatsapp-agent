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

test('strike aktif, kedaluwarsa, dan dihapus', () => {
  const store = tempDb()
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
