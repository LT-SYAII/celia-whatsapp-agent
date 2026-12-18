import test from 'node:test'
import assert from 'node:assert/strict'
import { analyzeStyle, formatStyleHint } from '../src/style.js'

test('analyzeStyle mendeteksi chat santai penuh slang', () => {
  const profile = analyzeStyle([
    { text: 'wkwk gila sih' },
    { text: 'gue setuju banget jir' },
    { text: 'gas aja' },
    { text: '[gambar]' }
  ])
  assert.equal(profile.sampleSize, 3)
  assert.equal(profile.tone, 'santai')
  assert.ok(profile.slang.includes('wkwk'))
  assert.ok(profile.slang.includes('gue'))
  assert.ok(profile.lowercaseRatio > 0.6)
})

test('analyzeStyle mendeteksi chat formal', () => {
  const profile = analyzeStyle([
    { text: 'Selamat pagi, apakah Anda sudah menerima laporan kami?' },
    { text: 'Mohon maaf atas keterlambatan, terima kasih.' }
  ])
  assert.equal(profile.tone, 'formal')
  assert.equal(profile.questionRate, 0.5)
})

test('analyzeStyle aman untuk input kosong', () => {
  const profile = analyzeStyle([])
  assert.equal(profile.sampleSize, 0)
  assert.equal(profile.tone, 'netral')
})

test('formatStyleHint memberi fallback dan instruksi sesuai register', () => {
  assert.match(formatStyleHint(analyzeStyle([])), /Belum banyak sampel/)

  const formal = formatStyleHint(
    analyzeStyle([{ text: 'Selamat pagi, apakah Anda baik?' }, { text: 'Terima kasih banyak.' }])
  )
  assert.match(formal, /Nada: formal/)
  assert.match(formal, /kurangi slang/)

  const santai = formatStyleHint(analyzeStyle([{ text: 'wkwk gue juga' }, { text: 'gas jir' }]))
  assert.match(santai, /Nada: santai/)
  assert.match(santai, /boleh slang/)
})
