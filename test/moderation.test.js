import test from 'node:test'
import assert from 'node:assert/strict'
import {
  decideAction,
  findBadWords,
  findLinks,
  FloodTracker,
  judgeMessage,
  linkAllowed,
  ruleCheck
} from '../src/moderation.js'

test('findLinks mendeteksi http, https, dan www', () => {
  assert.deepEqual(findLinks('cek https://a.com dan www.b.id'), ['https://a.com', 'www.b.id'])
  assert.deepEqual(findLinks('tanpa link'), [])
})

test('linkAllowed mencocokkan domain dan subdomain', () => {
  assert.equal(linkAllowed('https://youtube.com/watch?v=1', ['youtube.com']), true)
  assert.equal(linkAllowed('https://m.youtube.com/watch?v=1', ['youtube.com']), true)
  assert.equal(linkAllowed('https://evil.com/x', ['youtube.com']), false)
  assert.equal(linkAllowed('https://anything.com', []), false)
})

test('findBadWords tidak cocok di tengah kata', () => {
  assert.deepEqual(findBadWords('dasar anjing kamu', ['anjing']), ['anjing'])
  assert.deepEqual(findBadWords('menganjing saja', ['anjing']), [])
  assert.deepEqual(findBadWords('ANJING!', ['anjing']), ['anjing'])
})

test('ruleCheck menjumlahkan poin link dan kata kasar', () => {
  const result = ruleCheck('goblok lihat https://spam.com', { links: 1, badWords: 1 }, ['goblok'])
  assert.equal(result.points, 2)
  assert.equal(result.reasons.length, 2)
})

test('ruleCheck menghormati domain yang diizinkan', () => {
  const result = ruleCheck('tonton https://youtube.com/x', { links: 1 }, [], ['youtube.com'])
  assert.equal(result.points, 0)
})

test('decideAction: warn, kick, cooldown', () => {
  const base = { warnAt: 2, kickAt: 5, warnCooldownSec: 600, now: 10_000 }
  assert.equal(decideAction({ ...base, points: 1 }), 'none')
  assert.equal(decideAction({ ...base, points: 2, lastWarnAt: 0 }), 'warn')
  assert.equal(decideAction({ ...base, points: 2, lastWarnAt: 9_500 }), 'none')
  assert.equal(decideAction({ ...base, points: 5, lastWarnAt: 9_500 }), 'kick')
})

test('FloodTracker menghitung dalam jendela waktu', () => {
  const tracker = new FloodTracker({ maxPerMinute: 3, windowMs: 1000 })
  assert.equal(tracker.hit('a', 0), 1)
  assert.equal(tracker.hit('a', 100), 2)
  assert.equal(tracker.hit('a', 200), 3)
  assert.equal(tracker.hit('a', 1500), 1) // jendela lama kedaluwarsa
})

test('judgeMessage aman saat LLM tidak tersedia', async () => {
  const result = await judgeMessage({ enabled: false }, { text: 'halo', senderName: 'A' })
  assert.equal(result, null)
})

test('judgeMessage memvalidasi dan meng-clamp output LLM', async () => {
  const llm = {
    enabled: true,
    chatJSON: async () => ({ violation: true, severity: 9, reason: 'spam' })
  }
  const result = await judgeMessage(llm, { text: 'promo', senderName: 'A', groupName: 'G' })
  assert.deepEqual(result, { violation: true, severity: 3, reason: 'spam' })
})
