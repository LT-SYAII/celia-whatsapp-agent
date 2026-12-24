import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { Store } from '../src/db.js'
import { Discussion } from '../src/discuss.js'
import {
  GroupContextService,
  membersFromMetadata,
  mentionHandleForMember,
  selectMentionHandles
} from '../src/group/context.js'
import {
  formatMentionPrompt,
  formatMentionsInText,
  resolveMentions
} from '../src/mentions.js'

const OWNER = '628000000000@s.whatsapp.net'
const FIRJA_PN = '6284444444444@s.whatsapp.net'
const FIRJA_LID = '123456789012345@lid'
const BOT_PN = '628999999999@s.whatsapp.net'
const BOT_LID = '999999999999999@lid'

const reasoningJson = JSON.stringify({
  intent: 'instruction',
  confidence: 0.9,
  ambiguous: false,
  needsClarification: false,
  summary: 'minta tanya Firja Dua',
  candidates: [{ action: 'respond', reason: 'jawab', confidence: 0.9 }],
  selected: { action: 'respond', reason: 'jawab', confidence: 0.9 },
  plan: [{ action: 'respond', description: 'jawab' }],
  goal: null,
  goalUpdate: null,
  incomplete: false
})

function tempStore() {
  fs.mkdirSync('/tmp/opencode', { recursive: true })
  const dir = fs.mkdtempSync(path.join('/tmp/opencode', 'celia-mention-'))
  return { store: new Store(path.join(dir, 'test.db')), dir }
}

function makeConfig(cognitiveEnabled = true) {
  return {
    botName: 'Celia',
    ownerNumbers: [],
    mode: 'approve',
    timezone: 'Asia/Jakarta',
    llm: {
      maxToolSteps: 2,
      maxToolCalls: 2,
      toolTimeoutMs: 1000,
      timeoutMs: 5000,
      maxRetries: 0,
      retryDelayMs: 1
    },
    groups: { accessMode: 'invited', allowList: [], blockList: [] },
    moderation: {
      enabled: true,
      groupAdminTools: 'owner+admin',
      warnAt: 2,
      kickAt: 5,
      strikeExpiryDays: 7,
      maxActionsPerHour: 5,
      warnCooldownMin: 10,
      llmJudge: 'off',
      rules: { links: 1, badWords: 1, flood: 2, maxMessagesPerMinute: 10 },
      allowedLinkDomains: [],
      badWords: [],
      whitelist: [],
      exemptAdmins: true
    },
    persona: {
      enabled: true,
      identity: 'character',
      ownerName: '',
      ownerOnlyDMs: false,
      groupCooldownSec: 0,
      autoChatGroups: [],
      replyChance: 0,
      replyDelayMs: [1, 1],
      maxContextMessages: 20,
      maxContextChars: 8000,
      memoryRecallEnabled: true,
      memoryRecallEpisodes: 3,
      socialEnabled: true,
      socialMaxItems: 5,
      learning: { enabled: false, retentionDays: 90 },
      cognitive: {
        enabled: cognitiveEnabled,
        maxReasoningIterations: 2,
        maxPlanSteps: 5,
        timeoutMs: 15000,
        maxTokens: 350,
        temperature: 0.2,
        minConfidence: 0.35
      },
      governance: { reviewEvery: 3, strategyTtlSec: 3600 },
      summaryEnabled: false,
      profilesEnabled: false,
      autonomy: { enabled: false },
      selfLearn: { enabled: false },
      initiative: { enabled: false }
    }
  }
}

function makeWa() {
  return {
    botJid: BOT_PN,
    selfJids: [BOT_PN, BOT_LID],
    isBot: (jid) => [BOT_PN, BOT_LID].includes(String(jid || '')),
    sameUser: (a, b) =>
      String(a || '').replace(/\D/g, '') === String(b || '').replace(/\D/g, ''),
    metadata: async () => null
  }
}

test('resolveMentions menerjemahkan mention PN/LID menjadi nama anggota dan tidak mengarang nama asing', () => {
  const groupMembers = membersFromMetadata({
    participants: [
      {
        jid: FIRJA_LID,
        lid: FIRJA_LID,
        phoneNumber: FIRJA_PN,
        displayName: 'Firja Dua'
      },
      { jid: BOT_LID, lid: BOT_LID }
    ]
  })

  const fromLid = resolveMentions({
    text: 'Tanya @123456789012345 dong',
    mentionedJids: [FIRJA_LID],
    groupMembers,
    botJids: [BOT_PN, BOT_LID],
    botName: 'Celia'
  })
  assert.equal(fromLid.text, 'Tanya @Firja Dua dong')
  assert.equal(fromLid.mentions.length, 1)
  assert.equal(fromLid.mentions[0].name, 'Firja Dua')
  assert.equal(fromLid.mentions[0].known, true)
  assert.equal(
    formatMentionPrompt(fromLid.mentions),
    '[Mention di pesan terakhir]: @Firja Dua (anggota grup ini). Ini nama anggota yang di-tag, bukan nomor asing. Untuk men-tag, pakai handle valid di daftar Mention valid.'
  )

  // Teks memakai nomor PN, sedangkan contextInfo memakai LID: tetap ketemu lewat variasi peserta.
  const fromPn = resolveMentions({
    text: 'Tanya @6284444444444',
    mentionedJids: [FIRJA_LID],
    groupMembers
  })
  assert.equal(fromPn.text, 'Tanya @Firja Dua')

  const bot = resolveMentions({
    text: '@999999999999999 tolong jawab',
    mentionedJids: [BOT_LID],
    groupMembers,
    botJids: [BOT_PN, BOT_LID],
    botName: 'Celia'
  })
  assert.equal(bot.text, '@Celia tolong jawab')
  assert.equal(bot.mentions[0].isBot, true)

  const stranger = resolveMentions({
    text: 'Tanya @6285555555555',
    mentionedJids: [],
    groupMembers
  })
  assert.equal(stranger.text, 'Tanya @6285555555555')
  assert.equal(stranger.mentions.length, 0)
})

test('resolveMentions memakai nama dari riwayat chat bila metadata tidak punya displayName', () => {
  const groupMembers = membersFromMetadata({
    participants: [{ jid: FIRJA_LID, lid: FIRJA_LID, phoneNumber: FIRJA_PN }]
  })
  const result = resolveMentions({
    text: 'Tanya @123456789012345',
    mentionedJids: [FIRJA_LID],
    groupMembers,
    entries: [{ senderJid: FIRJA_PN, name: 'Firja Dua', text: '[sticker]' }]
  })
  assert.equal(result.text, 'Tanya @Firja Dua')
  assert.equal(result.mentions[0].known, true)
})

test('mention LID-only tetap punya handle valid dari metadata', () => {
  const groupMembers = membersFromMetadata({
    participants: [{ jid: FIRJA_LID, lid: FIRJA_LID }]
  })
  assert.equal(mentionHandleForMember(groupMembers[0]), '@123456789012345')
  const selected = selectMentionHandles({
    groupMembers,
    memberNames: {},
    relevantJids: [FIRJA_LID]
  })
  assert.equal(selected.handles.length, 1)
  assert.equal(selected.handles[0].handle, '@123456789012345')
})

test('mention yang disebut diprioritaskan di daftar handle grup walau anggota banyak', () => {
  const participants = Array.from({ length: 12 }, (_, index) => {
    const number = `62812000000${String(index).padStart(2, '0')}`
    return {
      jid: `${number}@s.whatsapp.net`,
      phoneNumber: `${number}@s.whatsapp.net`,
      displayName: `Anggota ${index}`
    }
  })
  const mentioned = participants[11]
  const service = new GroupContextService({
    store: {
      listMemberProfiles: () => [],
      listMemberNames: () => [],
      listBoundaries: () => [],
      latestSocialInitiative: () => null
    }
  })
  const context = service.build({
    chatJid: 'g@g.us',
    groupMembers: membersFromMetadata({ participants }),
    mentionedJids: [mentioned.jid],
    groupMemories: []
  })
  assert.equal(context.mentionHandles[0].name, 'Anggota 11')
})

test('Discussion meneruskan nama mention ke prompt reasoning dan balasan (bug @nomor asing)', async () => {
  const { store, dir } = tempStore()
  try {
    const promptCalls = []
    const llm = {
      enabled: true,
      async chat(options) {
        promptCalls.push(options)
        const system = String(options.messages?.[0]?.content || '')
        if (system.includes('mesin reasoning internal Celia')) return reasoningJson
        return 'Firja Dua, itu karakter dari mana?'
      }
    }
    const discussion = new Discussion({
      config: makeConfig(true),
      llm,
      persona: {},
      wa: makeWa(),
      store
    })
    const groupMembers = membersFromMetadata({
      participants: [
        { jid: FIRJA_LID, lid: FIRJA_LID, phoneNumber: FIRJA_PN },
        { jid: OWNER, phoneNumber: OWNER, displayName: 'Anda' },
        { jid: BOT_LID, lid: BOT_LID }
      ]
    })

    // Firja sudah pernah mengirim stiker (nama hanya diketahui dari pushName/riwayat).
    discussion.record('g@g.us', {
      id: 'M-1',
      name: 'Firja Dua',
      text: '[sticker]',
      senderJid: FIRJA_PN
    })
    // Simulasikan ingestion index.js: token mention diterjemahkan sebelum disimpan.
    const recordedText = resolveMentions({
      text: 'Tanya @123456789012345',
      mentionedJids: [FIRJA_LID],
      groupMembers,
      entries: discussion.recent('g@g.us', 50),
      botJids: makeWa().selfJids,
      botName: 'Celia'
    }).text
    assert.equal(recordedText, 'Tanya @Firja Dua')
    discussion.record('g@g.us', {
      id: 'M-2',
      name: 'Anda',
      text: recordedText,
      senderJid: OWNER
    })

    const reply = await discussion.generateReply({
      chatJid: 'g@g.us',
      correlationId: 'corr-mention',
      groupName: 'Hoshi No Koe',
      senderName: 'Anda',
      senderJid: OWNER,
      tools: [],
      isGroup: true,
      mentioned: false,
      mentionedJids: [FIRJA_LID],
      repliedToBot: true,
      quotedText: 'wih keren, itu karakter dari mana?',
      senderRole: 'owner',
      canUseAdminTools: false,
      mode: 'approve',
      groupMembers
    })

    assert.equal(reply, 'Firja Dua, itu karakter dari mana?')
    const reasoningPrompt = promptCalls.find((call) =>
      call.messages?.[0]?.content?.includes('mesin reasoning internal Celia')
    )?.messages?.[1]?.content
    const replyPrompt = promptCalls.at(-1)?.messages?.[1]?.content
    assert.match(reasoningPrompt, /Tanya @Firja Dua/)
    assert.doesNotMatch(reasoningPrompt, /@123456789012345/)
    assert.match(reasoningPrompt, /\[Mention di pesan terakhir\]: @Firja Dua \(anggota grup ini\)/)
    assert.match(replyPrompt, /Anda: Tanya @Firja Dua/)
    assert.doesNotMatch(replyPrompt, /@123456789012345/)
    assert.match(replyPrompt, /\[Mention di pesan terakhir\]: @Firja Dua \(anggota grup ini\)/)
    assert.match(replyPrompt, /\[Mention valid \(berdasarkan metadata WhatsApp asli\)\]/)
    assert.match(replyPrompt, /Firja Dua: @6284444444444/)
  } finally {
    store.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('generateReply tetap menerjemahkan mention bila teks tersimpan masih berisi @nomor', async () => {
  const prompts = []
  const llm = {
    enabled: true,
    async chat(options) {
      const system = String(options.messages?.[0]?.content || '')
      if (system.includes('mesin reasoning internal Celia')) return reasoningJson
      prompts.push(options.messages[1].content)
      return 'Firja Dua, dari mana tuh karakternya?'
    }
  }
  const discussion = new Discussion({
    config: makeConfig(false),
    llm,
    persona: {},
    wa: makeWa(),
    store: null
  })
  const groupMembers = membersFromMetadata({
    participants: [{ jid: FIRJA_LID, lid: FIRJA_LID, phoneNumber: FIRJA_PN }]
  })
  discussion.record('g@g.us', {
    id: 'M-1',
    name: 'Firja Dua',
    text: '[sticker]',
    senderJid: FIRJA_PN
  })
  discussion.record('g@g.us', {
    id: 'M-2',
    name: 'Anda',
    text: 'Tanya @123456789012345',
    senderJid: OWNER
  })
  const reply = await discussion.generateReply({
    chatJid: 'g@g.us',
    senderName: 'Anda',
    senderJid: OWNER,
    tools: [],
    isGroup: true,
    mentionedJids: [FIRJA_LID],
    repliedToBot: true,
    groupMembers
  })
  assert.equal(reply, 'Firja Dua, dari mana tuh karakternya?')
  assert.match(prompts.at(-1), /Anda: Tanya @Firja Dua/)
  assert.doesNotMatch(prompts.at(-1), /@123456789012345/)
  assert.match(prompts.at(-1), /\[Mention di pesan terakhir\]: @Firja Dua/)
})

test('formatMentionsInText mengganti semua kemunculan tanpa menyentuh token acak', () => {
  const mentions = [
    { jid: FIRJA_LID, local: '123456789012345', name: 'Firja Dua', known: true, isBot: false }
  ]
  assert.equal(
    formatMentionsInText('@123456789012345 @123456789012345 cek @6287777777777', mentions),
    '@Firja Dua @Firja Dua cek @6287777777777'
  )
})
