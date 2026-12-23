import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { Store } from '../src/db.js'
import { WorkingMemory } from '../src/memory/working.js'
import { Discussion } from '../src/discuss.js'
import { runOwnerCommand } from '../src/owner-control.js'

function tempStore() {
  fs.mkdirSync('/tmp/opencode', { recursive: true })
  const dir = fs.mkdtempSync(path.join('/tmp/opencode', 'celia-working-'))
  return new Store(path.join(dir, 'test.db'))
}

test('working memory terisolasi per chat, urut, dan menjaga identitas pengirim', () => {
  const store = tempStore()
  try {
    const wm = new WorkingMemory({ store, maxMessages: 3, maxChars: 1000 })
    wm.append('a@g.us', { name: 'Andi', text: 'a1', senderJid: '111@s.whatsapp.net' })
    wm.append('a@g.us', { name: 'Budi', text: 'a2', senderJid: '222@s.whatsapp.net' })
    wm.append('b@g.us', { name: 'Citra', text: 'b1', senderJid: '333@s.whatsapp.net' })
    wm.append('a@g.us', {
      name: 'Celia',
      text: 'a3',
      senderJid: '999@s.whatsapp.net',
      role: 'assistant'
    })
    wm.append('a@g.us', { name: 'Andi', text: 'a4', senderJid: '111@s.whatsapp.net' })

    const a = wm.recent('a@g.us', 10)
    assert.deepEqual(a.map((entry) => entry.text), ['a2', 'a3', 'a4'])
    assert.deepEqual(wm.recent('b@g.us', 10).map((entry) => entry.text), ['b1'])
    assert.equal(a[0].senderJid, '222@s.whatsapp.net')
    assert.equal(a[1].senderJid, '999@s.whatsapp.net')
    assert.equal(a[1].role, 'assistant')
    assert.deepEqual(wm.recent('a@g.us', 2).map((entry) => entry.text), ['a3', 'a4'])
    assert.equal(wm.size('a@g.us'), 3)

    // Store menyimpan seluruh riwayat chat (keep 200), bukan hanya jendela aktif.
    const rows = store.recentMemory('a@g.us', 10)
    assert.deepEqual(rows.map((row) => row.content), ['a1', 'a2', 'a3', 'a4'])
    assert.deepEqual(rows.map((row) => row.sender_jid), [
      '111@s.whatsapp.net',
      '222@s.whatsapp.net',
      '999@s.whatsapp.net',
      '111@s.whatsapp.net'
    ])
    assert.equal(rows[2].role, 'assistant')

    // Instance baru memuat ulang konteks dari SQLite dengan identitas tetap.
    const reopened = new WorkingMemory({ store, maxMessages: 3, maxChars: 1000 })
    const hydrated = reopened.recent('a@g.us', 10)
    assert.deepEqual(hydrated.map((entry) => entry.text), ['a2', 'a3', 'a4'])
    assert.equal(hydrated[0].senderJid, '222@s.whatsapp.net')
    assert.equal(hydrated[1].senderJid, '999@s.whatsapp.net')
    assert.equal(hydrated[1].role, 'assistant')
    assert.deepEqual(reopened.recent('b@g.us', 10).map((entry) => entry.text), ['b1'])
  } finally {
    store.close()
  }
})

test('working memory membatasi ukuran konteks', () => {
  const wm = new WorkingMemory({ maxMessages: 10, maxChars: 10 })
  wm.append('c@g.us', { name: 'A', text: '12345', senderJid: '1@s' })
  wm.append('c@g.us', { name: 'B', text: '67890', senderJid: '2@s' })
  assert.deepEqual(wm.recent('c@g.us', 10).map((entry) => entry.text), ['12345', '67890'])

  wm.append('c@g.us', { name: 'C', text: 'abcde', senderJid: '3@s' })
  assert.deepEqual(wm.recent('c@g.us', 10).map((entry) => entry.text), ['67890', 'abcde'])
  assert.ok(wm.chars('c@g.us') <= 10)

  // Satu pesan terbaru yang melebihi maxChars tetap dipertahankan.
  wm.append('c@g.us', { name: 'D', text: 'terlalu panjang sekali', senderJid: '4@s' })
  assert.deepEqual(wm.recent('c@g.us', 10).map((entry) => entry.text), ['terlalu panjang sekali'])

  assert.throws(() => wm.recent('', 5), /chatJid wajib diisi/)
})

test('deduplikasi working memory memakai ID pesan WhatsApp, bukan isi teks', () => {
  const store = tempStore()
  try {
    const wm = new WorkingMemory({ store, maxMessages: 20, maxChars: 1000 })

    // Pesan identik berurutan tanpa ID pesan = dikirim sengaja dua kali, simpan keduanya.
    wm.append('d@g.us', { name: 'A', text: 'sama', senderJid: '1@s' })
    wm.append('d@g.us', { name: 'A', text: 'sama', senderJid: '1@s' })
    assert.equal(wm.size('d@g.us'), 2)
    assert.equal(store.memoryCount('d@g.us'), 2)

    // Pesan identik dengan ID WhatsApp berbeda: keduanya disimpan.
    wm.append('e@g.us', { name: 'A', text: 'sama', senderJid: '1@s', messageId: 'WA-1' })
    wm.append('e@g.us', { name: 'A', text: 'sama', senderJid: '1@s', messageId: 'WA-2' })
    assert.equal(wm.size('e@g.us'), 2)
    assert.equal(store.memoryCount('e@g.us'), 2)

    // Pengiriman ulang ID yang sama tidak menambah entri di RAM maupun SQLite.
    wm.append('e@g.us', { name: 'A', text: 'sama', senderJid: '1@s', messageId: 'WA-2' })
    wm.append('e@g.us', { name: 'A', text: 'sama', senderJid: '1@s', messageId: 'WA-1' })
    assert.equal(wm.size('e@g.us'), 2)
    assert.equal(store.memoryCount('e@g.us'), 2)
    assert.equal(store.hasMemoryMessageId('e@g.us', 'WA-2'), true)

    // Setelah restart, ID pesan tetap dikenali dan tidak tersimpan ulang.
    const reopened = new WorkingMemory({ store })
    reopened.append('e@g.us', { name: 'A', text: 'sama', senderJid: '1@s', messageId: 'WA-1' })
    assert.equal(store.memoryCount('e@g.us'), 2)
    assert.deepEqual(
      store.recentMemory('e@g.us', 10).map((row) => row.message_id),
      ['WA-1', 'WA-2']
    )
    assert.deepEqual(
      reopened.recent('e@g.us', 10).map((entry) => entry.messageId),
      ['WA-1', 'WA-2']
    )

    // ID sama di chat berbeda tetap boleh (dedupe per chat).
    wm.append('f@g.us', { name: 'A', text: 'sama', senderJid: '1@s', messageId: 'WA-1' })
    assert.equal(store.memoryCount('f@g.us'), 1)
  } finally {
    store.close()
  }
})

test('working memory membaca pesan lama dengan sender_jid NULL', () => {
  const store = tempStore()
  try {
    store.appendMemory({
      chatJid: 'legacy@g.us',
      role: 'user',
      name: 'Lama',
      content: 'pesan tanpa identitas',
      at: 100
    })
    const wm = new WorkingMemory({ store })
    const entries = wm.recent('legacy@g.us', 5)
    assert.equal(entries.length, 1)
    assert.equal(entries[0].text, 'pesan tanpa identitas')
    assert.equal(entries[0].senderJid, null)
    assert.equal(entries[0].messageId, null)
    assert.equal(entries[0].role, 'user')
  } finally {
    store.close()
  }
})

test('Discussion mempertahankan senderJid dan peran bot setelah hidrasi', () => {
  const store = tempStore()
  try {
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
        summaryEnabled: false,
        profilesEnabled: false,
        autonomy: { enabled: false }
      }
    }
    const wa = { isBot: (jid) => String(jid).startsWith('999'), sameUser: () => false }
    const llm = { enabled: true }
    const first = new Discussion({ config, llm, persona: {}, wa, store })
    first.record('1203@g.us', {
      name: 'Andi',
      text: 'pesan sama',
      senderJid: '628111@s.whatsapp.net'
    })
    first.record('1203@g.us', {
      name: 'Budi',
      text: 'pesan sama',
      senderJid: '628222@s.whatsapp.net'
    })
    first.record('1203@g.us', {
      name: 'Celia',
      text: 'balasan bot',
      senderJid: '999@lid'
    })

    const second = new Discussion({ config, llm, persona: {}, wa, store })
    const hydrated = second.recent('1203@g.us', 10)
    assert.equal(hydrated.length, 3)
    assert.deepEqual(hydrated.map((entry) => entry.senderJid), [
      '628111@s.whatsapp.net',
      '628222@s.whatsapp.net',
      '999@lid'
    ])
    assert.deepEqual(hydrated.map((entry) => entry.role), ['user', 'user', 'assistant'])
    assert.deepEqual(hydrated.map((entry) => entry.name), ['Andi', 'Budi', 'Celia'])
  } finally {
    store.close()
  }
})

test('profil member tidak mencampur pesan antaranggota', async () => {
  const prompts = []
  const config = {
    botName: 'Celia',
    ownerNumbers: [],
    persona: {
      enabled: true,
      ownerOnlyDMs: false,
      groupCooldownSec: 0,
      autoChatGroups: [],
      replyChance: 0,
      maxContextMessages: 50,
      summaryEnabled: false,
      profilesEnabled: true,
      profileEvery: 1,
      reflectEvery: 999,
      autonomy: { enabled: false },
      selfLearn: { enabled: false }
    }
  }
  const wa = { isBot: (jid) => String(jid).startsWith('999'), sameUser: () => false }
  const llm = {
    enabled: true,
    chat: async (options) => {
      prompts.push(options.messages[1].content)
      return '-'
    }
  }
  const store = {
    recentMemory: () => [],
    appendMemory: () => {},
    recordStyleSample: () => {},
    getMemberProfile: () => undefined,
    setMemberProfile: () => {}
  }
  const discussion = new Discussion({ config, llm, persona: {}, wa, store })
  for (let i = 1; i <= 5; i += 1) {
    discussion.record('g@g.us', {
      name: 'Andi',
      text: `pesan Andi ${i}`,
      senderJid: '628111@s.whatsapp.net'
    })
  }
  for (let i = 1; i <= 5; i += 1) {
    discussion.record('g@g.us', {
      name: 'Budi',
      text: `pesan Budi ${i}`,
      senderJid: '628222@s.whatsapp.net'
    })
  }
  await new Promise((resolve) => setTimeout(resolve, 20))

  const andiPrompt = prompts.find((prompt) => prompt.includes('Nama: Andi'))
  const budiPrompt = prompts.find((prompt) => prompt.includes('Nama: Budi'))
  assert.ok(andiPrompt)
  assert.ok(budiPrompt)
  assert.match(andiPrompt, /pesan Andi 5/)
  assert.doesNotMatch(andiPrompt, /pesan Budi/)
  assert.match(budiPrompt, /pesan Budi 5/)
  assert.doesNotMatch(budiPrompt, /pesan Andi/)
})

test('Discussion.record mengabaikan pengiriman ulang ID pesan yang sama', () => {
  const store = tempStore()
  try {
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
        summaryEnabled: false,
        profilesEnabled: false,
        autonomy: { enabled: false }
      }
    }
    const wa = { isBot: (jid) => String(jid).startsWith('999'), sameUser: () => false }
    const llm = { enabled: true }
    const discussion = new Discussion({ config, llm, persona: {}, wa, store })
    const entry = {
      id: 'MSG-1',
      name: 'Andi',
      text: 'halo',
      senderJid: '628111@s.whatsapp.net'
    }
    discussion.record('g@g.us', entry)
    discussion.record('g@g.us', entry)
    assert.equal(discussion.recent('g@g.us', 10).length, 1)
    assert.equal(store.memoryCount('g@g.us'), 1)

    // Teks sama dengan ID pesan berbeda tetap dicatat dua kali.
    discussion.record('g@g.us', { ...entry, id: 'MSG-2' })
    assert.equal(discussion.recent('g@g.us', 10).length, 2)
    assert.equal(store.memoryCount('g@g.us'), 2)
    assert.deepEqual(
      store.recentMemory('g@g.us', 10).map((row) => row.message_id),
      ['MSG-1', 'MSG-2']
    )
  } finally {
    store.close()
  }
})

test('lupakan chat ini membersihkan working memory di RAM dan SQLite', async () => {
  const store = tempStore()
  try {
    const config = {
      botName: 'Celia',
      ownerNumbers: [],
      timezone: 'Asia/Jakarta',
      mode: 'auto',
      persona: {
        enabled: true,
        ownerOnlyDMs: false,
        groupCooldownSec: 0,
        autoChatGroups: [],
        replyChance: 0,
        maxContextMessages: 20,
        summaryEnabled: false,
        profilesEnabled: false,
        autonomy: { enabled: false }
      }
    }
    const wa = { isBot: (jid) => String(jid).startsWith('999'), sameUser: () => false }
    const llm = { enabled: true }
    const discussion = new Discussion({ config, llm, persona: {}, wa, store })
    discussion.record('g@g.us', {
      id: 'M1',
      name: 'Andi',
      text: 'halo Celia',
      senderJid: '628111@s.whatsapp.net'
    })
    assert.equal(discussion.recent('g@g.us', 10).length, 1)
    assert.equal(discussion.workingMemory.contexts.has('g@g.us'), true)
    assert.equal(store.memoryCount('g@g.us'), 1)

    const reply = await runOwnerCommand({
      parsed: { command: 'forget', value: '' },
      chatJid: 'g@g.us',
      isGroup: true,
      config,
      store,
      moderator: null,
      discussion,
      groupSettings: null,
      budget: null,
      mood: null
    })
    assert.match(reply, /lupakan/i)
    assert.equal(discussion.workingMemory.contexts.has('g@g.us'), false)
    assert.equal(discussion.workingMemory.loaded.has('g@g.us'), false)
    assert.deepEqual(discussion.recent('g@g.us', 10), [])
    assert.equal(store.memoryCount('g@g.us'), 0)
    assert.equal(store.countEpisodes('g@g.us'), 0)
    assert.equal(store.listInteractionPatterns({ chatJid: 'g@g.us' }).length, 0)
    assert.equal(store.getContinuity('g@g.us', '628111@s.whatsapp.net'), undefined)

    // Chat tetap bisa dipakai dari awal setelah dilupakan.
    discussion.record('g@g.us', {
      id: 'M2',
      name: 'Budi',
      text: 'halo lagi',
      senderJid: '628222@s.whatsapp.net'
    })
    assert.deepEqual(
      discussion.recent('g@g.us', 10).map((entry) => entry.text),
      ['halo lagi']
    )
    assert.equal(store.memoryCount('g@g.us'), 1)
  } finally {
    store.close()
  }
})
