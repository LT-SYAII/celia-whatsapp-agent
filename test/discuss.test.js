import test from 'node:test'
import assert from 'node:assert/strict'
import { Discussion, isInterestingMessage } from '../src/discuss.js'

function makeDiscussion({ store = null } = {}) {
  const config = {
    botName: 'Celia',
    ownerNumbers: [],
    persona: {
      enabled: true,
      ownerOnlyDMs: false,
      groupCooldownSec: 999,
      autoChatGroups: [],
      replyChance: 0,
      maxContextMessages: 20,
      autonomy: { enabled: false }
    }
  }
  const wa = { isBot: (jid) => String(jid).startsWith('999'), sameUser: () => false }
  const llm = { enabled: true }
  return new Discussion({ config, llm, persona: {}, wa, store })
}

test('balasan ke pesan Celia selalu ditanggapi walau cooldown aktif', () => {
  const discussion = makeDiscussion()
  discussion.lastReplyAt.set('g@g.us', Date.now())
  assert.equal(
    discussion.shouldReply({
      chatJid: 'g@g.us',
      isGroup: true,
      text: 'halo',
      quotedParticipant: '999@lid'
    }),
    true
  )
  assert.equal(
    discussion.shouldReply({ chatJid: 'g@g.us', isGroup: true, text: 'halo', repliedToBot: true }),
    true
  )
  // pesan biasa saat cooldown tetap diam
  assert.equal(discussion.shouldReply({ chatJid: 'g@g.us', isGroup: true, text: 'halo' }), false)
})

test('markStickerReply mencatat cooldown dan batas balasan per jam tanpa LLM', () => {
  const discussion = makeDiscussion()
  const now = Date.now()
  discussion.markStickerReply('g@g.us', now)
  assert.equal(discussion.lastReplyAt.get('g@g.us'), now)
  assert.equal(discussion.replyTimes.get('g@g.us').length, 1)
  discussion.markStickerReply('g@g.us', now + 1000)
  assert.equal(discussion.replyTimes.get('g@g.us').length, 2)
})

test('record menyimpan sampel gaya dari pesan member', () => {
  const samples = []
  const store = {
    recentMemory: () => [],
    appendMemory: () => {},
    recordStyleSample: (input) => samples.push(input)
  }
  const discussion = makeDiscussion({ store })
  discussion.record('1203@g.us', {
    name: 'Andi',
    text: 'wkwk gila jir',
    senderJid: '6281111111111@s.whatsapp.net'
  })

  assert.equal(samples.length, 1)
  assert.equal(samples[0].chatJid, '1203@g.us')
  assert.ok(samples[0].features.slang.includes('wkwk'))
})

test('balasan panjang tidak dipotong di 800 karakter', async () => {
  const discussion = makeDiscussion()
  const long = 'penjelasan panjang. '.repeat(80).trimEnd() // ~1599 karakter
  discussion.llm.chat = async () => long
  discussion.record('1203@g.us', {
    name: 'Andi',
    text: 'jelaskan panjang',
    senderJid: '6281111111111@s.whatsapp.net'
  })

  const reply = await discussion.generateReply({ chatJid: '1203@g.us', senderName: 'Andi' })
  assert.equal(reply.length, long.length)
})

test('prompt berikutnya menghindari gaya yang baru dipakai', async () => {
  const discussion = makeDiscussion()
  const prompts = []
  const replies = ['wkwk iya nih', 'santai aja']
  discussion.llm.chat = async (options) => {
    prompts.push(options.messages[1].content)
    return replies.shift()
  }
  discussion.record('1203@g.us', {
    name: 'Andi',
    text: 'halo',
    senderJid: '6281111111111@s.whatsapp.net'
  })

  await discussion.generateReply({ chatJid: '1203@g.us', senderName: 'Andi' })
  await discussion.generateReply({ chatJid: '1203@g.us', senderName: 'Andi' })

  assert.match(prompts[1], /Jangan ulang gaya ini/)
  assert.match(prompts[1], /wkwk iya nih/)
})

test('prompt memakai ringkasan dan profil member dari store', async () => {
  const store = {
    recentMemory: () => [],
    appendMemory: () => {},
    recordStyleSample: () => {},
    getStyleRow: () => null,
    getSummary: () => ({ summary: 'mereka bahas anime' }),
    getMemberProfile: () => ({ facts: 'suka anime' })
  }
  const discussion = makeDiscussion({ store })
  let captured = null
  discussion.llm.chat = async (options) => {
    captured = options.messages[1].content
    return 'oh gitu'
  }
  discussion.record('1203@g.us', {
    name: 'Andi',
    text: 'anime apa yang bagus?',
    senderJid: '6281111111111@s.whatsapp.net'
  })

  await discussion.generateReply({
    chatJid: '1203@g.us',
    senderName: 'Andi',
    senderJid: '6281111111111@s.whatsapp.net'
  })

  assert.match(captured, /Ringkasan percakapan sebelumnya/)
  assert.match(captured, /Profil Andi/)
})

test('stiker tidak memicu otonomi media, gambar biasa tetap bisa', () => {
  const discussion = makeDiscussion()
  discussion.config.persona.autonomy = {
    enabled: true,
    minIntervalSec: 0,
    maxRepliesPerHour: 5,
    prefilter: true,
    mediaChance: 1,
    keywords: []
  }

  assert.equal(
    discussion.shouldReply({
      chatJid: 'g@g.us',
      isGroup: true,
      text: '',
      hasMedia: true,
      mediaKind: 'sticker'
    }),
    false
  )
  discussion.lastAttemptAt.clear()
  assert.equal(
    discussion.shouldReply({
      chatJid: 'g@g.us',
      isGroup: true,
      text: '',
      hasMedia: true,
      mediaKind: 'image'
    }),
    true
  )
})

test('media bisa memicu otonomi sesuai mediaChance', () => {
  const discussion = makeDiscussion()
  discussion.config.persona.autonomy = {
    enabled: true,
    minIntervalSec: 0,
    maxRepliesPerHour: 5,
    prefilter: true,
    mediaChance: 1,
    keywords: []
  }
  assert.equal(
    discussion.shouldReply({ chatJid: 'g@g.us', isGroup: true, text: '', hasMedia: true }),
    true
  )

  discussion.lastAttemptAt.clear()
  discussion.config.persona.autonomy.mediaChance = 0
  assert.equal(
    discussion.shouldReply({ chatJid: 'g@g.us', isGroup: true, text: '', hasMedia: true }),
    false
  )
})

test('generateReply mengantrekan permintaan per chat secara berurutan', async () => {  const discussion = makeDiscussion()
  const order = []
  discussion.llm.chat = async () => {
    order.push('mulai')
    await new Promise((resolve) => setTimeout(resolve, 5))
    order.push('selesai')
    return 'ok'
  }
  discussion.record('1203@g.us', {
    name: 'Andi',
    text: 'halo semua',
    senderJid: '6281111111111@s.whatsapp.net'
  })

  const first = discussion.generateReply({ chatJid: '1203@g.us', senderName: 'Andi' })
  const second = discussion.generateReply({ chatJid: '1203@g.us', senderName: 'Andi' })
  const results = await Promise.all([first, second])

  assert.deepEqual(results, ['ok', 'ok'])
  assert.deepEqual(order, ['mulai', 'selesai', 'mulai', 'selesai'])
})

test('mention juga diprioritaskan saat cooldown', () => {
  const discussion = makeDiscussion()
  discussion.lastReplyAt.set('g@g.us', Date.now())
  assert.equal(
    discussion.shouldReply({ chatJid: 'g@g.us', isGroup: true, text: 'Celia', mentioned: true }),
    true
  )
})

test('generateReply menyisipkan hint gaya chat ke prompt', async () => {
  const config = {
    botName: 'Celia',
    ownerNumbers: [],
    llm: { maxToolSteps: 2, maxTokens: 100, temperature: 0.5 },
    persona: {
      enabled: true,
      ownerOnlyDMs: false,
      groupCooldownSec: 0,
      autoChatGroups: [],
      replyChance: 0,
      autonomy: { enabled: false },
      maxContextMessages: 20
    }
  }
  const wa = { isBot: () => false, sameUser: () => false }
  let captured = null
  const llm = {
    enabled: true,
    chat: async (options) => {
      captured = options.messages
      return 'iya nih'
    }
  }
  const discussion = new Discussion({ config, llm, persona: {}, wa })
  discussion.record('1203@g.us', {
    name: 'Andi',
    text: 'wkwk gue bingung jir',
    senderJid: '6281111111111@s.whatsapp.net'
  })
  discussion.record('1203@g.us', {
    name: 'Budi',
    text: 'gas aja santuy',
    senderJid: '6282222222222@s.whatsapp.net'
  })

  const reply = await discussion.generateReply({
    chatJid: '1203@g.us',
    senderName: 'Andi',
    isReplyToBot: true,
    quotedText: 'pesan lama yang dibalas'
  })
  assert.equal(reply, 'iya nih')
  assert.match(captured[1].content, /Gaya chat/)
  assert.match(captured[1].content, /Nada: santai/)
  assert.match(captured[1].content, /balasan untuk pesanmu sendiri/)
  assert.match(captured[1].content, /\[Pesan yang dibalas\]: "pesan lama yang dibalas"/)
})


test('isInterestingMessage menyaring pesan pendek dan basa-basi', () => {
  assert.equal(isInterestingMessage('halo'), false)
  assert.equal(isInterestingMessage('wkwk'), false)
  assert.equal(isInterestingMessage('ok 👍'), false)
})

test('isInterestingMessage menerima pertanyaan dan pesan panjang', () => {
  assert.equal(isInterestingMessage('besok kita rapat jam berapa?'), true)
  assert.equal(isInterestingMessage('menurut gue film itu bagus banget sih'), true)
})

test('isInterestingMessage mendukung keyword khusus', () => {
  assert.equal(isInterestingMessage('ada promo nih'), false)
  assert.equal(isInterestingMessage('ada promo nih', ['promo']), true)
})
