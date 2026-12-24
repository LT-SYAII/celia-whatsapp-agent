import test from 'node:test'
import assert from 'node:assert/strict'
import {
  collectSenderJids,
  detectReplyToBot,
  extractMentionTargets,
  extractText,
  isStaleMessage,
  jidToPhone,
  knownMentionJids,
  looksLikeCorrection,
  messageAgeSec,
  normalizeJid,
  normalizePhone,
  parseJsonLoose,
  phoneToJid,
  resolveMentionJids,
  resolveKnownMentionJids,
  sameUser,
  splitBubbles
} from '../src/util.js'
import { buildStats, extractUserMessages, parseExport, pickExamples } from '../scripts/learn-persona.js'

test('normalizePhone menangani +62, 0, dan spasi', () => {
  assert.equal(normalizePhone('+62 812-3456-7890'), '6281234567890')
  assert.equal(normalizePhone('0812 3456 7890'), '6281234567890')
  assert.equal(normalizePhone('6281234567890'), '6281234567890')
  assert.equal(normalizePhone(''), '')
})

test('phoneToJid dan jidToPhone konsisten', () => {
  assert.equal(phoneToJid('0812-3456-7890'), '6281234567890@s.whatsapp.net')
  assert.equal(jidToPhone('6281234567890:12@s.whatsapp.net'), '6281234567890')
  assert.equal(jidToPhone('120363000000000000@g.us'), '120363000000000000')
})

test('sameUser membandingkan nomor dengan format berbeda', () => {
  assert.equal(sameUser('6281234567890@s.whatsapp.net', '0812-3456-7890'), true)
  assert.equal(sameUser('6281111111111@s.whatsapp.net', '0812-3456-7890'), false)
})

test('normalizeJid membuang suffix device dan menormalkan server', () => {
  assert.equal(normalizeJid('6281234567890:12@s.whatsapp.net'), '6281234567890@s.whatsapp.net')
  assert.equal(normalizeJid('6281234567890@c.us'), '6281234567890@s.whatsapp.net')
  assert.equal(normalizeJid('120363000000000000@g.us'), '120363000000000000@g.us')
  assert.equal(normalizeJid('bukan-jid'), null)
  assert.equal(normalizeJid(undefined), null)
})

test('collectSenderJids mengumpulkan varian PN dan LID', () => {
  const direct = collectSenderJids({
    key: { remoteJid: '123@lid', remoteJidAlt: '6281234567890@s.whatsapp.net', fromMe: false }
  })
  assert.deepEqual(direct, ['123@lid', '6281234567890@s.whatsapp.net'])

  const group = collectSenderJids({
    key: {
      isGroup: true,
      remoteJid: '1203@g.us',
      participant: '456@lid',
      participantAlt: '6289876543210@s.whatsapp.net'
    }
  })
  assert.deepEqual(group, ['456@lid', '6289876543210@s.whatsapp.net'])
})

test('extractText membuka pesan ephemeral dan caption media', () => {
  assert.equal(extractText({ conversation: 'halo' }), 'halo')
  assert.equal(
    extractText({ ephemeralMessage: { message: { extendedTextMessage: { text: 'test' } } } }),
    'test'
  )
  assert.equal(extractText({ imageMessage: { caption: 'foto kucing' } }), 'foto kucing')
  assert.equal(extractText({ stickerMessage: {} }), '')
})

test('detectReplyToBot hanya berlaku di grup dan mengenali participant/id', () => {  const contextInfo = { participant: '999@lid', stanzaId: 'MSG-1' }
  const isBot = (jid) => jid === '999@lid'
  const isBotSent = (id) => id === 'MSG-1'

  assert.equal(detectReplyToBot({ isGroup: true, contextInfo, isBot, isBotSent }), true)
  assert.equal(
    detectReplyToBot({ isGroup: true, contextInfo: { stanzaId: 'MSG-1' }, isBot, isBotSent }),
    true
  )
  assert.equal(
    detectReplyToBot({ isGroup: true, contextInfo: { participant: '888@lid' }, isBot, isBotSent }),
    false
  )
  // DM tidak memakai deteksi ini
  assert.equal(detectReplyToBot({ isGroup: false, contextInfo, isBot, isBotSent }), false)
  assert.equal(detectReplyToBot({ isGroup: true, contextInfo: null, isBot, isBotSent }), false)
})

test('parseJsonLoose menerima JSON bersih, ber-fence, dan bercampur teks', () => {
  assert.deepEqual(parseJsonLoose('{"a":1}'), { a: 1 })
  assert.deepEqual(parseJsonLoose('```json\n{"a":1}\n```'), { a: 1 })
  assert.deepEqual(parseJsonLoose('jawaban: {"a":1} selesai'), { a: 1 })
  assert.equal(parseJsonLoose('bukan json'), null)
})

test('splitBubbles membagi balasan panjang maksimal 2 bubble', () => {
  assert.deepEqual(splitBubbles('pendek aja', 2), ['pendek aja'])
  assert.deepEqual(splitBubbles('pendek aja', 1, 5), ['pendek aja'])

  const long = 'Kalimat pertama cukup panjang. Kalimat kedua juga panjang sekali. Kalimat ketiga penutup.'
  const bubbles = splitBubbles(long, 2, 40)
  assert.equal(bubbles.length, 2)
  assert.ok(bubbles.every((b) => b.length > 0))
  assert.equal(bubbles.join(' ').replace(/\s+/g, ' '), long)

  assert.equal(splitBubbles('a. b. c. d.', 3, 2).length, 3)
})

test('resolveMentionJids menerjemahkan @nomor menjadi JID mention', () => {
  const known = [
    '6281234567890@s.whatsapp.net',
    '6281234567890@lid',
    '6289876543210@s.whatsapp.net'
  ]
  assert.deepEqual(resolveMentionJids('halo @6281234567890', known), [
    '6281234567890@s.whatsapp.net',
    '6281234567890@lid'
  ])
  // nomor tak dikenal tetap dipakai sebagai JID PN
  assert.deepEqual(resolveMentionJids('@6281111111111', known), ['6281111111111@s.whatsapp.net'])
  // format @nomor@server dihormati
  assert.deepEqual(resolveMentionJids('@6281234567890@lid', known), ['6281234567890@lid'])
  assert.deepEqual(resolveMentionJids('tanpa tag', known), [])
})

test('extractMentionTargets dan knownMentionJids bekerja sama', () => {
  assert.deepEqual(extractMentionTargets('@6281111111111 dan @6281111111111 lagi'), [
    { number: '6281111111111', server: null }
  ])
  const jids = knownMentionJids(
    { participants: [{ jid: '1@s.whatsapp.net', lid: '2@lid', phoneNumber: '3@s.whatsapp.net' }] },
    ['4@g.us']
  )
  assert.deepEqual(jids.sort(), ['1@s.whatsapp.net', '2@lid', '3@s.whatsapp.net', '4@g.us'])
})

test('messageAgeSec dan isStaleMessage mengabaikan backlog lama tanpa menolak timestamp kosong', () => {
  assert.equal(messageAgeSec(1000, 1121), 121)
  assert.equal(messageAgeSec(0, 1121), null)
  assert.equal(messageAgeSec(undefined, 1121), null)
  assert.equal(isStaleMessage(1000, { maxAgeSec: 120, now: 1120 }), false)
  assert.equal(isStaleMessage(1000, { maxAgeSec: 120, now: 1121 }), true)
  assert.equal(isStaleMessage(1000, { maxAgeSec: 0, now: 99999 }), false)
  assert.equal(isStaleMessage(undefined, { maxAgeSec: 120, now: 99999 }), false)
  // timestamp masa depan (clock skew) tidak dianggap pesan lama
  assert.equal(isStaleMessage(2000, { maxAgeSec: 120, now: 1121 }), false)
})

test('looksLikeCorrection mendeteksi ralat', () => {
  assert.equal(looksLikeCorrection('eh maksudnya jam 3'), true)
  assert.equal(looksLikeCorrection('maksudnya bukan gitu'), true)
  assert.equal(looksLikeCorrection('ralat ya'), true)
  assert.equal(looksLikeCorrection('halo semua'), false)
})

test('parseExport membaca format iOS dan Android', () => {
  const content = [
    '[12/31/25, 10:00:00 PM] Andi: halo semuanya',
    'lanjutan pesan',
    '12/31/25, 22.01 - Budi: hai',
    '31/12/2025 22.02 - Andi: <Media omitted>'
  ].join('\n')
  const messages = parseExport(content)
  assert.equal(messages.length, 3)
  assert.equal(messages[0].sender, 'Andi')
  assert.match(messages[0].text, /lanjutan pesan/)
  assert.equal(messages[1].sender, 'Budi')
})

test('extractUserMessages memfilter pesan media dan sistem', () => {
  const messages = parseExport(
    ['1/1/26, 10.00 - Andi: halo', '1/1/26, 10.01 - Andi: <Media omitted>', '1/1/26, 10.02 - Budi: hai'].join('\n')
  )
  assert.deepEqual(extractUserMessages(messages, 'Andi'), ['halo'])
})

test('buildStats dan pickExamples menghasilkan ringkasan berguna', () => {
  const texts = ['halo kak', 'halo juga', 'ini pesan yang cukup panjang untuk dijadikan contoh', 'ok']
  const stats = buildStats(texts)
  assert.equal(stats.count, 4)
  assert.ok(stats.avgLength > 0)
  const examples = pickExamples(texts, 2)
  assert.equal(examples.length, 2)
})

test('resolveKnownMentionJids hanya mengembalikan JID yang dikenal', () => {
  const known = [
    '6281234567890@s.whatsapp.net',
    '6289876543210@s.whatsapp.net'
  ]
  assert.deepEqual(
    resolveKnownMentionJids('halo @6281234567890 dan @6281111111111', known),
    ['6281234567890@s.whatsapp.net']
  )
  assert.deepEqual(resolveKnownMentionJids('tanpa mention', known), [])
  assert.deepEqual(resolveKnownMentionJids('@6281234567890@lid', known), [])
})
