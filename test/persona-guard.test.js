import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { Discussion } from '../src/discuss.js'
import {
  asksAboutBeingAi,
  buildSystemPrompt,
  loadPersona,
  looksLikeChatbotTemplate,
  mentionsSelfAsAi
} from '../src/persona.js'
import { ROOT_DIR } from '../src/config.js'

const ANDI = '6281111111111@s.whatsapp.net'

test('looksLikeChatbotTemplate mengenali template penolakan chatbot', () => {
  for (const text of [
    'eh makasih, tapi aku nggak bisa jadi yang kayak gitu ya. aku di sini buat nemenin ngobrol aja. kalau mau lanjut cerita soal anime, aku siap dengerin kok',
    'eh makasih, tapi aku cuma temen ngobrol di sini ya wkwk. mending lanjut cerita anime aja',
    'Aku nggak bisa jadi yang kayak gitu ya'
  ]) {
    assert.equal(looksLikeChatbotTemplate(text), true, text)
  }
  for (const text of [
    'ih apaan sih tiba-tiba, malu aku wkwk',
    'nggak ya, aku kan Celia 😌',
    'wkwk dasar, sana mandi dulu',
    'eh serius? cerita dong',
    'iya iya aku dengerin, terus gimana?',
    'Aku siap dengerin kok, kalau mau cerita aja.',
    'Iya, aku Celia, AI yang mengelola akun WhatsApp ini.',
    'Aku AI yang ngurus akun ini, tapi ngobrolnya santai aja ya.'
  ]) {
    assert.equal(looksLikeChatbotTemplate(text), false, text)
  }
})

test('prompt karakter tidak mengaku sebagai AI dan memuat persona yang sudah terisi', () => {
  const persona = loadPersona(path.join(ROOT_DIR, 'persona'))
  assert.equal(persona.examples.length >= 10, true)
  assert.doesNotMatch(persona.profile, /Nama panggilan: \.\.\./)
  assert.doesNotMatch(persona.profile, /Pekerjaan \/ konteks: \.\.\./)
  const prompt = buildSystemPrompt({
    persona,
    config: {
      botName: 'Celia',
      timezone: 'Asia/Jakarta',
      persona: { identity: 'character', ownerName: '' }
    }
  })
  assert.match(prompt, /milik dan dikelola olehmu sendiri \(Celia\)/)
  assert.match(prompt, /Jangan pernah menyebut dirimu AI/)
  assert.match(prompt, /Kalau ditanya langsung apakah kamu AI\/bot/)
  assert.match(prompt, /singkatan chat khas Indonesia/)
  assert.match(prompt, /gpp/)
  assert.match(prompt, /## Profil singkat/)
  assert.match(prompt, /14 Februari/)
  assert.match(prompt, /INFP/)
  assert.match(prompt, /Jangan menjawab dengan gaya teknis khas AI/)
  assert.match(prompt, /## Kedekatan dan obrolan personal/)
  assert.match(prompt, /aku di sini buat nemenin ngobrol aja/)
  assert.match(prompt, /Contoh pesan asli Celia/)
  assert.doesNotMatch(prompt, /pemilik akun akan menjawab sendiri/)
})

test('Discussion meminta ulang bila LLM menghasilkan template chatbot', async () => {
  const config = {
    botName: 'Celia',
    ownerNumbers: [],
    mode: 'dry-run',
    timezone: 'Asia/Jakarta',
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
  const calls = []
  const llm = {
    enabled: true,
    chat: async (options) => {
      calls.push(options)
      return calls.length === 1
        ? 'eh makasih, tapi aku nggak bisa jadi yang kayak gitu ya. aku di sini buat nemenin ngobrol aja. kalau mau lanjut cerita soal anime, aku siap dengerin kok'
        : 'ih jangan gitu ah, malu aku wkwk'
    }
  }
  const discussion = new Discussion({ config, llm, persona: {}, wa, store: null })
  discussion.record('g@g.us', {
    name: 'Anda',
    text: 'Celia aku sayang kamu, kamu mau ga jadi my kisah?',
    senderJid: ANDI
  })
  const reply = await discussion.generateReply({
    chatJid: 'g@g.us',
    senderName: 'Anda',
    senderJid: ANDI
  })
  assert.equal(reply, 'ih jangan gitu ah, malu ak wkwk')
  assert.equal(calls.length, 2)
  const correction = calls[1].messages.at(-1).content
  assert.match(correction, /template chatbot/)
  assert.match(correction, /aku di sini buat nemenin ngobrol/)
})

test('sesi ditulis tetap dibatalkan bila penulisan ulang masih berupa template', async () => {
  const config = {
    botName: 'Celia',
    ownerNumbers: [],
    persona: {
      enabled: true,
      ownerOnlyDMs: false,
      groupCooldownSec: 0,
      autoChatGroups: [],
      replyChance: 0,
      maxContextMessages: 20,
      autonomy: { enabled: false }
    }
  }
  const wa = { isBot: (jid) => String(jid).startsWith('999'), sameUser: () => false }
  let calls = 0
  const llm = {
    enabled: true,
    chat: async () => {
      calls += 1
      return 'aku cuma teman ngobrol di sini ya'
    }
  }
  const discussion = new Discussion({ config, llm, persona: {}, wa, store: null })
  discussion.record('g@g.us', {
    name: 'Anda',
    text: 'halo celia',
    senderJid: ANDI
  })
  const reply = await discussion.generateReply({
    chatJid: 'g@g.us',
    senderName: 'Anda',
    senderJid: ANDI
  })
  assert.equal(calls, 2)
  assert.equal(reply, null)
})

test('deteksi pengakuan AI tanpa ditanya dan pertanyaan langsung tentang AI', () => {
  assert.equal(mentionsSelfAsAi('iya, ak AI yg ngurus akun ini'), true)
  assert.equal(mentionsSelfAsAi('Iya, aku Celia, AI yang mengelola akun WhatsApp ini.'), true)
  assert.equal(mentionsSelfAsAi('sebagai AI, saya tidak punya perasaan'), true)
  assert.equal(mentionsSelfAsAi('aku suka AI dan anime'), false)
  assert.equal(mentionsSelfAsAi('besok aku mau kuliah'), false)

  assert.equal(asksAboutBeingAi('kamu AI ya?'), true)
  assert.equal(asksAboutBeingAi('nih orang ai kah pul'), true)
  assert.equal(asksAboutBeingAi('buang ajah ni ai'), true)
  assert.equal(asksAboutBeingAi('bikin panjang aja cel sampe limit'), false)
  assert.equal(asksAboutBeingAi('gw buka aplikasi anime lovers v3 mulu jir'), false)
})

test('Diskusi menulis ulang pengakuan AI yang tidak ditanya, tetap jujur bila ditanya langsung', async () => {
  const config = {
    botName: 'Celia',
    ownerNumbers: [],
    persona: {
      enabled: true,
      ownerOnlyDMs: false,
      groupCooldownSec: 0,
      autoChatGroups: [],
      replyChance: 0,
      maxContextMessages: 20,
      autonomy: { enabled: false }
    }
  }
  const wa = { isBot: (jid) => String(jid).startsWith('999'), sameUser: () => false }
  const calls = []
  const llm = {
    enabled: true,
    chat: async (options) => {
      calls.push(options)
      return calls.length === 1
        ? 'iya, ak AI yg ngurus akun ini, tp ak tetep celia ya'
        : 'siap, aku bikin versi panjangnya ya'
    }
  }
  const discussion = new Discussion({ config, llm, persona: {}, wa, store: null })
  discussion.record('g@g.us', {
    name: 'Anda',
    text: 'bikin panjang aja cel sampe limit',
    senderJid: ANDI
  })
  const reply = await discussion.generateReply({
    chatJid: 'g@g.us',
    senderName: 'Anda',
    senderJid: ANDI
  })
  assert.equal(reply, 'siap, ak bikin versi panjangnya ya')
  assert.equal(calls.length, 2)
  assert.match(calls[1].messages.at(-1).content, /tidak menanyakan apakah kamu AI\/bot/)

  // Bila tetap menyebut AI setelah rewrite, balasan dibatalkan.
  const stubbornCalls = []
  const stubborn = {
    enabled: true,
    chat: async (options) => {
      stubbornCalls.push(options)
      return 'iya, aku AI yang ngurus akun ini'
    }
  }
  const stubbornDiscussion = new Discussion({
    config,
    llm: stubborn,
    persona: {},
    wa,
    store: null
  })
  stubbornDiscussion.record('g@g.us', {
    name: 'Anda',
    text: 'halo celia',
    senderJid: ANDI
  })
  assert.equal(
    await stubbornDiscussion.generateReply({
      chatJid: 'g@g.us',
      senderName: 'Anda',
      senderJid: ANDI
    }),
    null
  )
  assert.equal(stubbornCalls.length, 2)

  // Pertanyaan langsung tentang AI tidak ditulis ulang.
  let directCalls = 0
  const direct = {
    enabled: true,
    chat: async () => {
      directCalls += 1
      return 'Iya, aku Celia, AI yang mengelola akun WhatsApp ini. Kenapa emangnya?'
    }
  }
  const directDiscussion = new Discussion({
    config,
    llm: direct,
    persona: {},
    wa,
    store: null
  })
  directDiscussion.record('g@g.us', {
    name: 'Anda',
    text: 'kamu AI ya?',
    senderJid: ANDI
  })
  assert.equal(
    await directDiscussion.generateReply({
      chatJid: 'g@g.us',
      senderName: 'Anda',
      senderJid: ANDI
    }),
    'Iya, ak Celia, AI yg mengelola akun WhatsApp ini. Knp emangnya?'
  )
  assert.equal(directCalls, 1)
})

test('Jawaban jujur saat ditanya apakah Celia AI tidak dianggap template chatbot', async () => {
  const config = {
    botName: 'Celia',
    ownerNumbers: [],
    persona: {
      enabled: true,
      ownerOnlyDMs: false,
      groupCooldownSec: 0,
      autoChatGroups: [],
      replyChance: 0,
      maxContextMessages: 20,
      autonomy: { enabled: false }
    }
  }
  const wa = { isBot: (jid) => String(jid).startsWith('999'), sameUser: () => false }
  const calls = []
  const llm = {
    enabled: true,
    chat: async (options) => {
      calls.push(options)
      return 'Iya, aku Celia, AI yang mengelola akun WhatsApp ini. Kenapa emangnya?'
    }
  }
  const discussion = new Discussion({ config, llm, persona: {}, wa, store: null })
  discussion.record('g@g.us', {
    name: 'Anda',
    text: 'kamu AI ya?',
    senderJid: ANDI
  })
  const reply = await discussion.generateReply({
    chatJid: 'g@g.us',
    senderName: 'Anda',
    senderJid: ANDI
  })
  assert.equal(reply, 'Iya, ak Celia, AI yg mengelola akun WhatsApp ini. Knp emangnya?')
  assert.equal(calls.length, 1)
})
