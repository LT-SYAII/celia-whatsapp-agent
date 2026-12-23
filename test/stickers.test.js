import test from 'node:test'
import assert from 'node:assert/strict'
import { emojiForEmotion, pickStickerFromIndex } from '../src/stickers.js'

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
