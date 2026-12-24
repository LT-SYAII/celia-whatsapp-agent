import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {
  StickerLibrary,
  emojiForEmotion,
  pickStickerFromIndex,
  shouldSendSticker,
  shouldSendStickerOnly
} from '../src/stickers.js'
import { DEFAULTS, loadConfig } from '../src/config.js'

test('shouldSendSticker mengirim stiker saat lawan kirim stiker', () => {
  assert.equal(shouldSendSticker({ mediaKind: 'sticker' }), true)
  assert.equal(shouldSendSticker({ mediaKind: 'image' }), false)
  assert.equal(shouldSendSticker({ mediaKind: 'image', stickerOnEveryReply: true }), true)
  assert.equal(shouldSendSticker({ mediaKind: 'sticker', stickerReplyToSticker: false }), false)
})

test('shouldSendStickerOnly hanya untuk momen otonom grup non-langsung', () => {
  const base = {
    isGroup: true,
    mentioned: false,
    repliedToBot: false,
    isOwner: false,
    isFollowUp: false,
    replyReason: 'autonomy',
    stickerAvailable: true,
    stickerOnlyChance: 1,
    random: () => 0
  }
  assert.equal(shouldSendStickerOnly(base), true)
  assert.equal(shouldSendStickerOnly({ ...base, replyReason: 'auto_group_chance' }), true)
  assert.equal(shouldSendStickerOnly({ ...base, isGroup: false }), false)
  assert.equal(shouldSendStickerOnly({ ...base, mentioned: true }), false)
  assert.equal(shouldSendStickerOnly({ ...base, repliedToBot: true }), false)
  assert.equal(shouldSendStickerOnly({ ...base, isOwner: true }), false)
  assert.equal(shouldSendStickerOnly({ ...base, isFollowUp: true }), false)
  assert.equal(shouldSendStickerOnly({ ...base, replyReason: 'mentioned' }), false)
  assert.equal(shouldSendStickerOnly({ ...base, replyReason: 'replied_to_bot' }), false)
  assert.equal(shouldSendStickerOnly({ ...base, stickerAvailable: false }), false)
  assert.equal(shouldSendStickerOnly({ ...base, stickerOnlyChance: 0 }), false)
  assert.equal(shouldSendStickerOnly({ ...base, stickerOnlyChance: 0.35, random: () => 0.34 }), true)
  assert.equal(shouldSendStickerOnly({ ...base, stickerOnlyChance: 0.35, random: () => 0.35 }), false)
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

test('pickStickerFromIndex mendukung bobot per set stiker favorit', () => {
  const index = {
    all: [
      { file: 'a.webp', set: 'A', emoji: '😀' },
      { file: 'b.webp', set: 'B', emoji: '😀' },
      { file: 'c.webp', set: 'C', emoji: '😀' }
    ]
  }
  // Bobot A=1, B=1, C=8: random 0.5 -> r=5 dari total 10 -> C.
  assert.equal(
    pickStickerFromIndex(index, '', () => 0.5, { setWeights: { A: 1, B: 1, C: 8 } }).file,
    'c.webp'
  )
  // Tanpa bobot, random 0.5 pada 3 item -> item kedua.
  assert.equal(pickStickerFromIndex(index, '', () => 0.5).file, 'b.webp')
  // Bobot juga berlaku pada hasil filter emoji.
  const withEmoji = {
    all: [
      { file: 'x.webp', set: 'X', emoji: '😀' },
      { file: 'y.webp', set: 'Y', emoji: '😀' }
    ]
  }
  assert.equal(
    pickStickerFromIndex(withEmoji, 'senang', () => 0.25, {
      setWeights: { X: 1, Y: 5 }
    }).file,
    'y.webp'
  )
})

test('default dan config repo membobot set Hiura Mihate lebih tinggi', () => {
  for (const config of [DEFAULTS, loadConfig()]) {
    const weights = config.telegram.stickerSetWeights
    assert.ok(weights.p_uNBehWg2Xu0DimYicdiC_by_SigStick7Bot > 1)
    assert.ok(weights.ws_L2B4J_by_SoylanetAI_bot > 1)
    assert.ok(
      config.telegram.stickerSets.includes('p_uNBehWg2Xu0DimYicdiC_by_SigStick7Bot')
    )
    assert.ok(config.telegram.stickerSets.includes('ws_L2B4J_by_SoylanetAI_bot'))
  }
})

test('StickerLibrary memakai setWeights saat memilih stiker', () => {
  const dir = '/tmp/opencode/sticker-weight-' + Date.now()
  const library = new StickerLibrary({
    token: 'token',
    dir,
    sets: ['A', 'B'],
    setWeights: { B: 9 }
  })
  library.index = {
    updatedAt: Date.now(),
    sets: ['A', 'B'],
    all: [
      { file: 'a.webp', set: 'A', emoji: '😀' },
      { file: 'b.webp', set: 'B', emoji: '😀' }
    ]
  }
  const originalRandom = Math.random
  Math.random = () => 0.25
  try {
    assert.equal(library.pick('').file, 'b.webp')
  } finally {
    Math.random = originalRandom
  }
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

test('StickerLibrary sync menulis index atomik dan refresh membaca perubahan dari disk', async () => {
  const dir = fs.mkdtempSync('/tmp/opencode/sticker-sync-')
  const set = 'FrierenAnim'
  const setDir = path.join(dir, set)
  fs.mkdirSync(setDir, { recursive: true })
  const output = path.join(setDir, 'sticker1.webp')
  fs.writeFileSync(output, Buffer.from('webp'))
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (url) => {
    if (String(url).includes('getStickerSet')) {
      return {
        ok: true,
        json: async () => ({
          ok: true,
          result: {
            stickers: [
              {
                file_unique_id: 'sticker1',
                file_id: 'f1',
                emoji: '😌',
                is_animated: false,
                is_video: false
              }
            ]
          }
        })
      }
    }
    throw new Error(`tidak boleh mengunduh file yang sudah ada: ${url}`)
  }
  try {
    const library = new StickerLibrary({ token: 'token', dir, sets: [set] })
    const index = await library.sync()
    assert.equal(index.all.length, 1)
    assert.equal(index.all[0].set, set)
    assert.equal(index.all[0].emoji, '😌')
    const parsed = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'))
    assert.equal(parsed.all.length, 1)
    assert.deepEqual(
      fs.readdirSync(dir).filter((name) => name.includes('.tmp.')),
      []
    )

    // Index diubah proses lain → pick() membaca ulang tanpa restart.
    const external = {
      updatedAt: Date.now(),
      sets: [set],
      all: [{ file: output, set, emoji: '💖' }]
    }
    fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify(external))
    const future = new Date(Date.now() + 5000)
    fs.utimesSync(path.join(dir, 'index.json'), future, future)
    assert.equal(library.pick('').emoji, '💖')
  } finally {
    globalThis.fetch = originalFetch
  }
})
