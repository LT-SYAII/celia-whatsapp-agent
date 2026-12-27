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

test('setMemberProfile mendedupe fakta berulang', () => {
  const store = tempDb()
  try {
    store.setMemberProfile({
      chatJid: 'g',
      memberJid: 'm',
      name: 'A',
      facts: 'suka anime | suka anime | kerja di Jakarta'
    })
    assert.equal(store.getMemberProfile('g', 'm').facts, 'suka anime | kerja di Jakarta')
  } finally {
    store.close()
  }
})

test('pemakaian LLM, pengingat, feedback, dan pembersihan data', () => {
  const store = tempDb()
  try {
    store.addUsage({ day: '2026-12-18', chatJid: 'g@g.us', promptTokens: 100, completionTokens: 20 })
    store.addUsage({ day: '2026-12-18', chatJid: 'g@g.us', promptTokens: 50, completionTokens: 10 })
    store.addUsage({ day: '2026-12-18', chatJid: 'h@g.us', promptTokens: 5, completionTokens: 5 })
    assert.deepEqual(store.getUsageDay('2026-12-18'), { prompt: 155, completion: 35, calls: 3 })
    assert.deepEqual(store.getUsageChat('2026-12-18', 'g@g.us'), { prompt: 150, completion: 30, calls: 2 })

    const id = store.createReminder({
      chatJid: 'g@g.us',
      senderJid: 'm@s.whatsapp.net',
      note: 'minum obat',
      remindAt: 1000
    })
    assert.equal(store.dueReminders(999).length, 0)
    assert.equal(store.dueReminders(1000).length, 1)
    assert.equal(store.markReminder(id, 'sent', 1001), 1)
    assert.equal(store.dueReminders(2000).length, 0)
    assert.equal(store.countReminders('g@g.us', 0), 1)

    store.addFeedback({ chatJid: 'g@g.us', positive: true, emoji: '👍' })
    store.addFeedback({ chatJid: 'g@g.us', positive: false, emoji: '👎' })
    assert.equal(store.getFeedback('g@g.us').positive, 1)
    assert.equal(store.getFeedback('g@g.us').negative, 1)

    // data chat bisa dihapus total
    const cleared = store.clearChatData('g@g.us')
    assert.equal(cleared.memory, 0)
    assert.equal(cleared.reminders, 1)
    assert.equal(store.getFeedback('g@g.us'), undefined)
  } finally {
    store.close()
  }
})

test('pemeliharaan memori menghapus data lama', () => {
  const store = tempDb()
  try {
    store.appendMemory({ chatJid: 'c', role: 'user', content: 'lama', at: 100 })
    store.appendMemory({ chatJid: 'c', role: 'user', content: 'baru', at: 2000 })
    store.setSummary('c', 'ringkasan lama', 1, 100)
    store.setMemberProfile({ chatJid: 'c', memberJid: 'm', facts: 'lama', at: 100 })

    assert.equal(store.pruneOldMemory(1000), 1)
    assert.equal(store.pruneStaleSummaries(1000), 1)
    assert.equal(store.pruneStaleProfiles(1000), 1)
    assert.deepEqual(store.recentMemory('c', 10).map((r) => r.content), ['baru'])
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

test('operationalStats menghitung ringkasan agregat dengan benar', () => {
  const store = tempDb()
  try {
    const now = Math.floor(Date.now() / 1000)
    store.appendMemory({
      chatJid: 'g@g.us',
      role: 'user',
      name: 'A',
      content: 'halo',
      at: now - 10
    })
    store.addStrike({
      groupJid: 'g@g.us',
      memberJid: '628111@s.whatsapp.net',
      points: 1,
      reason: 'x',
      expiryDays: 7,
      at: now
    })
    store.addStrike({
      groupJid: 'g@g.us',
      memberJid: '628111@s.whatsapp.net',
      points: 1,
      reason: 'x',
      expiryDays: 1,
      at: now - 2 * 86400
    })
    store.audit({ action: 'baru', actor: 'a', at: now - 5 })
    store.audit({ action: 'lama', actor: 'a', at: now - 3 * 86400 })

    const stats = store.operationalStats({ now, since: now - 86400 })
    assert.equal(stats.memories, 1)
    assert.equal(stats.activeStrikes, 1)
    assert.equal(stats.auditEvents, 2)
    assert.equal(stats.auditActions24h, 1)
    for (const key of [
      'episodes',
      'profiles',
      'activeGoals',
      'reflections',
      'adaptiveKnowledge',
      'groupTopics',
      'pendingReminders',
      'groupSettings'
    ]) {
      assert.equal(typeof stats[key], 'number', key)
    }
  } finally {
    store.close()
  }
})

test('cache ringkasan grup WhatsApp tersimpan di kv', () => {
  const store = tempDb()
  try {
    assert.equal(store.getGroupSummary('1203@g.us'), null)
    assert.equal(
      store.setGroupSummary('1203@g.us', {
        jid: '1203@g.us',
        subject: 'Grup Uji',
        participantCount: 2
      }),
      true
    )
    assert.equal(store.getGroupSummary('1203@g.us').subject, 'Grup Uji')
    assert.equal(store.listGroupSummaries()['1203@g.us'].subject, 'Grup Uji')
    assert.equal(store.setGroupSummary('', { subject: 'x' }), false)
    assert.equal(store.setGroupSummary('1203@g.us', null), false)
    store.setKV('wa_group_summary:rusak', '{tidak json')
    assert.equal(store.getGroupSummary('rusak'), null)
    assert.equal(store.getGroupMetadata('1203@g.us'), null)
    assert.equal(
      store.setGroupMetadata('1203@g.us', { jid: '1203@g.us', participants: [{ jid: '1@lid' }] }),
      true
    )
    assert.equal(store.getGroupMetadata('1203@g.us').participants.length, 1)
    assert.equal(store.setGroupMetadata('1203@g.us', null), false)
  } finally {
    store.close()
  }
})
