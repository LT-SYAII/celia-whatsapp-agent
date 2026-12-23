import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { parseReminder } from '../src/reminders.js'
import { Store } from '../src/db.js'

const TZ = 'Asia/Jakarta'
const NOW = Date.UTC(2026, 11, 18, 2, 0, 0) // 09.00 WIB, 18 Des 2026

test('parseReminder memahami "ingetin aku jam HH.MM"', () => {
  const result = parseReminder('ingetin aku jam 19.30 buat kerja', { timezone: TZ, now: NOW })
  assert.ok(result)
  assert.equal(result.note, 'buat kerja')
  // 19.30 WIB = 12.30 UTC
  assert.equal(result.remindAt, Date.UTC(2026, 11, 18, 12, 30, 0))
})

test('parseReminder memindahkan ke besok kalau jam sudah lewat', () => {
  const result = parseReminder('ingatkan aku jam 7 olahraga', { timezone: TZ, now: NOW })
  assert.ok(result)
  // jam 07.00 sudah lewat dari 09.00 → besok 19 Des
  assert.equal(result.remindAt, Date.UTC(2026, 11, 19, 0, 0, 0))
  assert.equal(result.note, 'olahraga')
})

test('parseReminder memahami durasi relatif', () => {
  const result = parseReminder('remind me 10 menit lagi minum obat', { timezone: TZ, now: NOW })
  assert.ok(result)
  assert.equal(result.remindAt, NOW + 10 * 60 * 1000)
  assert.equal(result.note, 'minum obat')
})

test('parseReminder mengembalikan null untuk pesan biasa', () => {
  assert.equal(parseReminder('halo semua', { timezone: TZ, now: NOW }), null)
  assert.equal(parseReminder('ingetin aku dong', { timezone: TZ, now: NOW }), null)
  assert.equal(parseReminder('ingetin aku jam 99', { timezone: TZ, now: NOW }), null)
})

test('ReminderService menyimpan, membatasi, dan mengirim pengingat jatuh tempo', async () => {
  fs.mkdirSync('/tmp/opencode', { recursive: true })
  const dir = fs.mkdtempSync(path.join('/tmp/opencode', 'celia-rem-'))
  const store = new Store(path.join(dir, 'test.db'))
  const sent = []
  const wa = {
    botJid: '6281111111111@s.whatsapp.net',
    isBot: () => false,
    send: async (jid, content) => {
      sent.push({ jid, text: content.text })
      return { id: 'M1' }
    }
  }
  const config = { botName: 'Celia', persona: { reminderMaxPerDay: 2 } }

  try {
    const service = new (await import('../src/reminders.js')).ReminderService({
      store,
      config,
      wa,
      timezone: TZ
    })

    const now = Date.now()
    const confirm = await service.maybeCreate({
      chatJid: '1@g.us',
      senderJid: '6282222222222@s.whatsapp.net',
      text: 'ingetin aku jam 7 besok',
      now
    })
    assert.match(confirm, /nanti aku ingetin/i)

    // pengingat kedua (yang akan datang) diterima
    const second = await service.maybeCreate({
      chatJid: '1@g.us',
      senderJid: '6282222222222@s.whatsapp.net',
      text: 'ingetin aku 5 menit lagi tes',
      now
    })
    assert.match(second, /nanti aku ingetin/i)

    // batas per chat per 24 jam
    const limited = await service.maybeCreate({
      chatJid: '1@g.us',
      senderJid: '6282222222222@s.whatsapp.net',
      text: 'ingetin aku 10 menit lagi ketiga',
      now
    })
    assert.match(limited, /batasnya 2/)

    // tick di masa depan mengirim keduanya
    assert.equal(await service.tick(Math.floor(now / 1000) + 2 * 24 * 3600), 2)
    assert.equal(sent.length, 2)
    assert.match(sent[0].text, /diingetin/i)

    // tick berikutnya tidak mengirim ulang
    assert.equal(await service.tick(Math.floor(now / 1000) + 2 * 24 * 3600 + 10), 0)
  } finally {
    store.close()
  }
})
