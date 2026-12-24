import test from 'node:test'
import assert from 'node:assert/strict'
import {
  StickerLibrary,
  emojiForEmotion,
  pickStickerFromIndex,
  shouldSendSticker
} from '../src/stickers.js'

test('shouldSendSticker mengirim stiker saat lawan kirim stiker', () => {
  assert.equal(shouldSendSticker({ mediaKind: 'sticker' }), true)
  assert.equal(shouldSendSticker({ mediaKind: 'image' }), false)
  assert.equal(shouldSendSticker({ mediaKind: 'image', stickerOnEveryReply: true }), true)
  assert.equal(shouldSendSticker({ mediaKind: 'sticker', stickerReplyToSticker: false }), false)
})

test('emojiForEmotion mencocokkan nama dan sinonim', () => {
  assert.ok(emojiForEmotion('senang').includes('😀'))
  assert.ok(emojiForEmotion('sangat marah').includes('😡'))
  assert.equal(emojiForEmotion('xyz'), null)
})

test('pickStickerFromIndex mengutamakan emosi yang cocok', () => {
  const index = {
    all: [
      { file: 'a.webp', emoji: '😀' },
      { file: 'b.webp', emoji: '😡' },
      { file: 'c.webp', emoji: '😢' }
    ]
  }
  assert.equal(pickStickerFromIndex(index, 'marah', () => 0).file, 'b.webp')
  assert.equal(pickStickerFromIndex(index, 'tidak dikenal', () => 0).file, 'a.webp')
  assert.equal(pickStickerFromIndex({ all: [] }, 'marah'), null)
})

test('pickStickerFromIndex mengutamakan tag emosi hasil vision', () => {
  const index = {
    all: [
      { file: 'a.webp', emoji: '💖', emotion: 'senang' },
      { file: 'b.webp', emoji: '💖', emotion: 'sedih' }
    ]
  }
  assert.equal(pickStickerFromIndex(index, 'sedih', () => 0).file, 'b.webp')
  assert.notEqual(pickStickerFromIndex(index, 'marah', () => 0), null)
})

test('pickStickerFromIndex fallback saat emosi tidak punya stiker', () => {
  const index = { all: [{ file: 'a.webp', emoji: '😀' }] }
  assert.equal(pickStickerFromIndex(index, 'marah', () => 0).file, 'a.webp')
})

test('ensureSynced langsung sync bila daftar set stiker di config berubah', async () => {
  const dir = '/tmp/opencode/sticker-test-' + Date.now()
  const library = new StickerLibrary({
    token: 'token',
    dir,
    sets: ['marinkitagawas2', 'FrierenAnim'],
    maxPerSet: 120
  })
  library.index = {
    updatedAt: Date.now(),
    sets: ['marinkitagawas2'],
    all: [{ file: 'lama.webp', set: 'marinkitagawas2', emoji: '😀' }]
  }
  let synced = 0
  library.sync = async () => {
    synced += 1
    library.index = {
      updatedAt: Date.now(),
      sets: ['marinkitagawas2', 'FrierenAnim'],
      all: [
        { file: 'lama.webp', set: 'marinkitagawas2', emoji: '😀' },
        { file: 'baru.webp', set: 'FrierenAnim', emoji: '😌' }
      ]
    }
    return library.index
  }
  const result = await library.ensureSynced()
  assert.equal(synced, 1)
  assert.equal(result.all.length, 2)
  assert.deepEqual(
    result.sets.sort(),
    ['FrierenAnim', 'marinkitagawas2'].sort()
  )

  // Setelah set sama dan masih segar, tidak sync ulang.
  await library.ensureSynced()
  assert.equal(synced, 1)
})

test('ensureSynced menganggap perubahan urutan set sama, tetapi set berbeda memicu sync', async () => {
  const library = new StickerLibrary({
    token: 'token',
    dir: '/tmp/opencode/sticker-test-order-' + Date.now(),
    sets: ['b', 'a']
  })
  library.index = { updatedAt: Date.now(), sets: ['a', 'b'], all: [] }
  let synced = 0
  library.sync = async () => {
    synced += 1
    return library.index
  }
  await library.ensureSynced()
  assert.equal(synced, 0)
  library.sets = ['a', 'c']
  await library.ensureSynced()
  assert.equal(synced, 1)
})
