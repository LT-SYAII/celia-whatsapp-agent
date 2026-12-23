import test from 'node:test'
import assert from 'node:assert/strict'
import { buildAgentTools } from '../src/tools.js'

function setup({ isGroup = true, senderJid = '6282222222222@s.whatsapp.net', state = null } = {}) {
  const calls = []
  const socketCalls = []
  const kv = new Map()
  const config = {
    ownerNumbers: ['6281111111111'],
    moderation: { whitelist: [], groupAdminTools: 'owner+admin' }
  }
  const wa = {
    isBot: (jid) => String(jid).startsWith('628999'),
    isBotAdmin: async () => true,
    react: async (...args) => {
      socketCalls.push(['react', ...args])
    },
    send: async (...args) => {
      socketCalls.push(['send', ...args])
      return { id: `S${socketCalls.length}` }
    },
    poll: async (...args) => {
      socketCalls.push(['poll', ...args])
    },
    sticker: async (...args) => {
      socketCalls.push(['sticker', ...args])
      return { id: 'ST1' }
    },
    typing: async (...args) => {
      socketCalls.push(['typing', ...args])
    }
  }
  const moderator = {
    getMode: () => 'auto',
    requestAction: async (args) => {
      calls.push(args)
      return { ok: true, message: `aksi ${args.action} untuk ${args.memberJid}` }
    }
  }
  const store = {
    activeStrikePoints: () => 3,
    listStrikes: () => [
      { points: 2, reason: 'link' },
      { points: 1, reason: 'flood' }
    ],
    getKV: (key) => kv.get(key) ?? null,
    setKV: (key, value) => kv.set(key, value)
  }
  const metadata = {
    subject: 'Grup Uji',
    participants: [
      {
        jid: '6281111111111@s.whatsapp.net',
        phoneNumber: '6281111111111@s.whatsapp.net',
        isAdmin: true,
        isSuperAdmin: true,
        displayName: 'Owner'
      },
      {
        jid: '6282222222222@s.whatsapp.net',
        phoneNumber: '6282222222222@s.whatsapp.net',
        isAdmin: false,
        displayName: 'Member'
      },
      {
        jid: '6283333333333@s.whatsapp.net',
        phoneNumber: '6283333333333@s.whatsapp.net',
        isAdmin: true,
        displayName: 'Admin'
      },
      {
        jid: '6289999999999@s.whatsapp.net',
        phoneNumber: '6289999999999@s.whatsapp.net',
        isAdmin: false,
        displayName: 'Bot'
      }
    ]
  }
  const tools = buildAgentTools({
    wa,
    moderator,
    store,
    config,
    chatJid: '1203@g.us',
    senderJid,
    isGroup,
    metadata,
    event: { key: { remoteJid: '1203@g.us', id: 'IN1', fromMe: false } },
    stickerLibrary: {
      enabled: true,
      ensureSynced: async () => ({ all: [] }),
      pick: () => ({ file: '/tmp/stiker.webp' })
    },
    state
  })
  const byName = (name) => tools.find((t) => t.schema.function.name === name)
  return { tools, byName, calls, socketCalls }
}

test('tool grup hanya tersedia di grup', () => {
  assert.ok(setup({ isGroup: true, senderJid: '6281111111111@s.whatsapp.net' }).tools.length >= 30)
  assert.equal(setup({ isGroup: false }).tools.some((t) => t.schema.function.name === 'info_grup'), false)
})

test('tool owner hanya tersedia untuk owner', () => {
  const member = setup({ isGroup: false, senderJid: '6282222222222@s.whatsapp.net' })
  assert.equal(member.tools.some((t) => t.schema.function.name === 'lihat_privasi'), false)

  const owner = setup({ isGroup: false, senderJid: '6281111111111@s.whatsapp.net' })
  assert.equal(owner.tools.some((t) => t.schema.function.name === 'lihat_privasi'), true)
})

test('katalog tool lengkap dan setiap skema valid', () => {
  const { tools } = setup({ isGroup: true, senderJid: '6281111111111@s.whatsapp.net' })
  const names = tools.map((t) => t.schema.function.name)
  assert.equal(new Set(names).size, names.length, 'nama tool duplikat')

  for (const tool of tools) {
    const fn = tool.schema.function
    assert.equal(tool.schema.type, 'function')
    assert.ok(fn.name && fn.description, `${fn.name}: nama/deskripsi kosong`)
    assert.equal(fn.parameters.type, 'object')
    for (const required of fn.parameters.required) {
      assert.ok(fn.parameters.properties[required], `${fn.name}: required "${required}" tidak ada di properties`)
    }
    assert.equal(typeof tool.handler, 'function')
  }
})

test('reaksi_emoji mengirim reaksi ke pesan pemicu', async () => {
  const { byName, socketCalls } = setup()
  const result = await byName('reaksi_emoji').handler({ emoji: '👍' })
  assert.match(result, /terkirim/)
  assert.equal(socketCalls[0][0], 'react')
  assert.equal(socketCalls[0][1], '1203@g.us')
  assert.equal(socketCalls[0][2], '👍')
  assert.equal(socketCalls[0][3].id, 'IN1')
})

test('kirim_pesan_singkat dibatasi dua bubble', async () => {
  const { byName, socketCalls } = setup()
  const tool = byName('kirim_pesan_singkat')
  assert.match(await tool.handler({ teks: 'a' }), /terkirim/)
  assert.match(await tool.handler({ teks: 'b' }), /terkirim/)
  assert.match(await tool.handler({ teks: 'c' }), /batas/)
  assert.equal(socketCalls.filter((call) => call[0] === 'send').length, 2)
})

test('buat_poll menolak opsi kurang dari dua', async () => {
  const { byName, socketCalls } = setup()
  assert.match(await byName('buat_poll').handler({ pertanyaan: 'x', opsi: ['a'] }), /GAGAL/)
  assert.match(await byName('buat_poll').handler({ pertanyaan: 'makan?', opsi: ['a', 'b'] }), /terkirim/)
  assert.equal(socketCalls.filter((call) => call[0] === 'poll').length, 1)
})

test('kirim_stiker mengirim file stiker yang dipilih', async () => {
  const { byName, socketCalls } = setup()
  const result = await byName('kirim_stiker').handler({ emosi: 'senang' })
  assert.match(result, /terkirim/)
  const call = socketCalls.find((entry) => entry[0] === 'sticker')
  assert.equal(call[1], '1203@g.us')
  assert.equal(call[2], '/tmp/stiker.webp')
})

test('kirim_stiker dengan state menunda stiker sampai teks dikirim', async () => {
  const state = {}
  const { byName, socketCalls } = setup({ state })
  const result = await byName('kirim_stiker').handler({ emosi: 'gemas' })
  assert.match(result, /setelah teks/i)
  assert.equal(socketCalls.some((entry) => entry[0] === 'sticker'), false)
  assert.equal(state.stickerRequested, true)
  assert.equal(state.stickerEmotion, 'gemas')
})

test('member biasa tidak bisa daftar_anggota dan hanya bisa cek strike sendiri', async () => {
  const { byName } = setup({ senderJid: '6282222222222@s.whatsapp.net' })
  assert.match(
    await byName('daftar_anggota').handler({}),
    /hanya owner atau admin grup/
  )
  // cek strike sendiri boleh
  assert.doesNotMatch(
    await byName('cek_strike').handler({ nomor: '6282222222222' }),
    /hanya bisa melihat strike sendiri/
  )
  // cek strike orang lain ditolak
  assert.match(
    await byName('cek_strike').handler({ nomor: '6283333333333' }),
    /hanya bisa melihat strike sendiri/
  )
})

test('info_akun khusus owner', async () => {
  const member = setup({ senderJid: '6282222222222@s.whatsapp.net' })
  assert.match(await member.byName('info_akun').handler({}), /khusus owner/i)

  const owner = setup({ senderJid: '6281111111111@s.whatsapp.net' })
  const result = await owner.byName('info_akun').handler({})
  assert.match(result, /meJid:/)
})

test('tool admin grup ditolak untuk member biasa (default-deny backend)', () => {
  const member = setup({ isGroup: true, senderJid: '6282222222222@s.whatsapp.net' })
  for (const name of [
    'keluarkan_member',
    'jadikan_admin',
    'cabut_admin',
    'tambah_member',
    'kunci_grup',
    'ubah_subjek_grup',
    'link_undangan_grup'
  ]) {
    assert.equal(member.byName(name), undefined, `${name} tidak boleh tersedia untuk member biasa`)
  }
  // tool baca-saja tetap ada
  assert.ok(member.byName('info_grup'))
  assert.ok(member.byName('daftar_anggota'))
  assert.ok(member.byName('cek_strike'))
})

test('tool admin grup tersedia untuk admin grup dan owner', () => {
  const admin = setup({ isGroup: true, senderJid: '6283333333333@s.whatsapp.net' })
  const owner = setup({ isGroup: true, senderJid: '6281111111111@s.whatsapp.net' })
  for (const tools of [admin, owner]) {
    assert.ok(tools.byName('keluarkan_member'))
    assert.ok(tools.byName('jadikan_admin'))
    assert.ok(tools.byName('ubah_subjek_grup'))
  }
})

test('groupAdminTools: owner memblokir admin grup', () => {
  const calls = []
  const moderator = {
    getMode: () => 'auto',
    requestAction: async (args) => {
      calls.push(args)
      return { ok: true, message: 'ok' }
    }
  }
  const tools = buildAgentTools({
    wa: {
      isBot: () => false,
      isBotAdmin: async () => true,
      client: {}
    },
    moderator,
    store: null,
    config: {
      ownerNumbers: ['6281111111111'],
      moderation: { whitelist: [], groupAdminTools: 'owner' }
    },
    chatJid: '1203@g.us',
    senderJid: '6283333333333@s.whatsapp.net',
    isGroup: true,
    metadata: {
      participants: [
        {
          jid: '6283333333333@s.whatsapp.net',
          phoneNumber: '6283333333333@s.whatsapp.net',
          isAdmin: true
        }
      ]
    },
    event: { key: { remoteJid: '1203@g.us', id: 'IN1' } }
  })
  assert.equal(tools.some((t) => t.schema.function.name === 'keluarkan_member'), false)
  assert.equal(calls.length, 0)
})

test('keluarkan_member menolak owner, admin grup, dan bot', async () => {
  const { byName, calls } = setup({ senderJid: '6283333333333@s.whatsapp.net' })
  const kick = byName('keluarkan_member')
  assert.match(await kick.handler({ nomor: '6281111111111', alasan: 'x' }), /owner/)
  assert.match(await kick.handler({ nomor: '6283333333333', alasan: 'x' }), /admin/)
  assert.match(await kick.handler({ nomor: '6289999999999', alasan: 'x' }), /bot/)
  assert.equal(calls.length, 0)
})

test('keluarkan_member meneruskan aksi ke Moderator untuk member biasa', async () => {
  const { byName, calls } = setup({ senderJid: '6283333333333@s.whatsapp.net' })
  const result = await byName('keluarkan_member').handler({ nomor: '6282222222222', alasan: 'spam' })
  assert.match(result, /aksi kick/)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].action, 'kick')
  assert.equal(calls[0].memberJid, '6282222222222@s.whatsapp.net')
  assert.equal(calls[0].groupJid, '1203@g.us')
  assert.equal(calls[0].source, 'agent')
})

test('jadikan_admin menolak yang sudah admin', async () => {
  const { byName } = setup({ senderJid: '6283333333333@s.whatsapp.net' })
  assert.match(
    await byName('jadikan_admin').handler({ nomor: '6283333333333', alasan: 'x' }),
    /sudah admin/
  )
})

test('info_grup dan cek_strike mengembalikan data', async () => {
  const { byName } = setup()
  const info = await byName('info_grup').handler({})
  assert.match(info, /Grup Uji/)
  assert.match(info, /Admin grup:/)
  const strike = await byName('cek_strike').handler({ nomor: '6282222222222' })
  assert.match(strike, /3 poin aktif/)
})

test('tinggalkan_grup butuh konfirmasi persis', async () => {
  const { byName } = setup({ senderJid: '6281111111111@s.whatsapp.net' })
  assert.match(await byName('tinggalkan_grup').handler({ konfirmasi: 'ya' }), /konfirmasi/)
})
