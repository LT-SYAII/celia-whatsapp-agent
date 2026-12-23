import test from 'node:test'
import assert from 'node:assert/strict'
import { analyzeSituation, formatSituation, timeOfDayLabel } from '../src/situation.js'

test('timeOfDayLabel membagi waktu Indonesia', () => {
  assert.equal(timeOfDayLabel(6), 'pagi')
  assert.equal(timeOfDayLabel(12), 'siang')
  assert.equal(timeOfDayLabel(16), 'sore')
  assert.equal(timeOfDayLabel(20), 'malam')
  assert.equal(timeOfDayLabel(2), 'dini hari')
})

test('analyzeSituation mendeteksi waktu lokal sesuai timezone', () => {
  // 02:00 UTC = 09:00 WIB
  const situation = analyzeSituation({
    recent: [],
    timezone: 'Asia/Jakarta',
    now: new Date('2026-12-18T02:00:00Z')
  })
  assert.equal(situation.hour, 9)
  assert.equal(situation.timeLabel, 'pagi')
})

test('analyzeSituation mendeteksi suasana ramai dan pertanyaan belum dijawab', () => {
  const now = new Date('2026-12-18T02:00:00Z')
  const recent = [
    { name: 'Andi', text: 'GILA MAINAN INI SERU BANGET!', at: now.getTime() - 60000 },
    { name: 'Budi', text: 'ANJIR BENTAR LAGI!', at: now.getTime() - 50000 },
    { name: 'Andi', text: 'kapan kita mabar lagi?', at: now.getTime() - 40000 }
  ]
  const situation = analyzeSituation({ recent, timezone: 'Asia/Jakarta', now })
  assert.equal(situation.mood, 'ramai/bercanda')
  assert.equal(situation.unansweredQuestion, true)

  const text = formatSituation(situation)
  assert.match(text, /Waktu lokal: pagi/)
  assert.match(text, /Suasana: ramai\/bercanda/)
  assert.match(text, /belum dijawab/)
})

test('analyzeSituation mendeteksi diskusi serius panjang dan chat sepi', () => {
  const now = new Date('2026-12-18T02:00:00Z')
  const longText = 'Menurut saya penjelasan ini perlu dilengkapi dengan data yang lebih rinci agar bisa dipertanggungjawabkan. '.repeat(2)
  const recent = [{ name: 'Andi', text: longText, at: now.getTime() - 1000 }]
  const situation = analyzeSituation({ recent, timezone: 'Asia/Jakarta', now })
  assert.equal(situation.mood, 'diskusi serius')

  const sepi = analyzeSituation({
    recent: [{ name: 'Andi', text: 'halo', at: now.getTime() - 60 * 60 * 1000 }],
    timezone: 'Asia/Jakarta',
    now
  })
  assert.equal(sepi.mood, 'sepi')
})

test('analyzeSituation menyertakan ambient realtime dan konteks quote', () => {
  const now = new Date('2026-12-18T02:00:00Z')
  const situation = analyzeSituation({
    recent: [{ name: 'Andi', text: 'ini gambar apa?', at: now.getTime() - 1000 }],
    ambient: '[Realtime] Budi sedang mengetik.',
    timezone: 'Asia/Jakarta',
    now,
    hasQuoted: true,
    hasMedia: true,
    isReplyToBot: true
  })
  const text = formatSituation(situation)
  assert.match(text, /\[Realtime\] Budi sedang mengetik/)
  assert.match(text, /mengutip pesan lain/)
  assert.match(text, /berisi media/)
  assert.match(text, /membalas pesan Celia/)
})
