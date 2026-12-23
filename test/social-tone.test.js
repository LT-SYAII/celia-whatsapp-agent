import test from 'node:test'
import assert from 'node:assert/strict'
import { analyzeSocialTone, formatTonePrompt } from '../src/social/tone.js'

test('analyzeSocialTone mengenali humor, sarkasme, teasing, serius, marah, tidak nyaman, sedih, sapaan', () => {
  const humor = analyzeSocialTone({ text: 'wkwk ngakak banget 😂', isGroup: true })
  assert.equal(humor.primary, 'humor')
  assert.equal(humor.flags.humor, true)
  assert.equal(humor.isJoke, true)
  assert.equal(humor.shouldNotOverAnswer, true)
  assert.ok(humor.recommendations.some((note) => /humor/i.test(note)))

  const sarcasm = analyzeSocialTone({ text: 'wah hebat banget, gitu aja gak bisa', isGroup: true })
  assert.equal(sarcasm.primary, 'sarcasm')
  assert.equal(sarcasm.flags.sarcasm, true)
  assert.ok(sarcasm.recommendations.some((note) => /sindiran|sarkasme/i.test(note)))

  const teasing = analyzeSocialTone({ text: 'dasar kamu cupu', isGroup: true })
  assert.equal(teasing.primary, 'teasing')
  assert.equal(teasing.flags.teasing, true)

  const serious = analyzeSocialTone({ text: 'tolong, ini penting banget soal ujian besok', isGroup: true })
  assert.equal(serious.primary, 'serious')
  assert.ok(serious.recommendations.some((note) => /serius/i.test(note)))

  const angry = analyzeSocialTone({ text: 'dasar goblok!!!', isGroup: true })
  assert.equal(angry.primary, 'angry')
  assert.equal(angry.flags.angry, true)
  assert.ok(angry.recommendations.some((note) => /marah/i.test(note)))

  const uncomfortable = analyzeSocialTone({ text: 'jangan bahas itu, aku risih', isGroup: true })
  assert.equal(uncomfortable.primary, 'uncomfortable')
  assert.ok(uncomfortable.recommendations.some((note) => /tidak nyaman/i.test(note)))

  const sad = analyzeSocialTone({ text: 'aku sedih banget hari ini', isGroup: false })
  assert.equal(sad.primary, 'sad')
  assert.ok(sad.recommendations.some((note) => /sedih/i.test(note)))

  const greeting = analyzeSocialTone({ text: 'halo celia', isGroup: false })
  assert.equal(greeting.primary, 'greeting')
  assert.equal(greeting.shouldNotOverAnswer, true)
})

test('analyzeSocialTone mengikuti perubahan suasana dari riwayat percakapan panjang', () => {
  const humorEntries = Array.from({ length: 25 }, (_, i) => ({
    name: i % 2 ? 'Andi' : 'Budi',
    text: 'wkwk lucu banget'
  }))
  const current = analyzeSocialTone({
    text: 'aku serius, ini penting',
    entries: humorEntries,
    isGroup: true
  })
  assert.equal(current.primary, 'serious')
  assert.equal(current.atmosphere, 'diskusi serius')
  assert.equal(current.chatType, 'grup')
  assert.equal(current.isGroup, true)

  const calmHumor = analyzeSocialTone({
    text: 'halo semua',
    entries: [
      { text: 'wkwk ngakak' },
      { text: 'haha lucu' }
    ],
    isGroup: true
  })
  assert.equal(calmHumor.primary, 'greeting')
  assert.equal(calmHumor.atmosphere, 'akrab/bercanda')

  const tense = analyzeSocialTone({
    text: 'halo',
    entries: [{ text: 'dasar goblok!!!' }, { text: 'marah banget' }],
    isGroup: true
  })
  assert.equal(tense.atmosphere, 'tegang')

  const empty = analyzeSocialTone({ text: 'halo', entries: [], isGroup: false })
  assert.equal(empty.atmosphere, 'sepi')
  assert.equal(empty.chatType, 'pribadi')

  const sadEntries = analyzeSocialTone({
    text: 'halo',
    entries: [{ text: 'aku sedih banget' }],
    isGroup: false
  })
  assert.equal(sadEntries.atmosphere, 'sedih')
})

test('analyzeSocialTone menghormati batasan anggota dan permintaan tidak dihubungi', () => {
  const limited = analyzeSocialTone({
    text: 'bahas anime yuk',
    entries: [],
    isGroup: true,
    boundaries: [{ boundary_type: 'topic', subject: 'anime', action: 'avoid' }]
  })
  assert.equal(limited.boundaryLimited, true)
  assert.ok(limited.signals.includes('boundary_limited'))
  assert.ok(limited.recommendations.some((note) => /batasan eksplisit/i.test(note)))

  const noContact = analyzeSocialTone({
    text: 'jangan hubungi aku lagi',
    entries: [],
    isGroup: false
  })
  assert.equal(noContact.wantsNoContact, true)

  const prompt = formatTonePrompt(limited, { isGroup: true })
  assert.match(prompt, /\[Keadaan sosial saat ini\]/)
  assert.match(prompt, /Jenis chat: grup/)
  assert.match(prompt, /Nada dominan: humor|Nada dominan: neutral|Nada dominan:/)
  assert.match(prompt, /Suasana chat:/)
})
