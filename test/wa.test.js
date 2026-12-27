import test from 'node:test'
import assert from 'node:assert/strict'
import { WA, normalizeGroupMetadata } from '../src/wa.js'

function fakeClient() {
  const calls = []
  return {
    calls,
    auth: {
      getCurrentCredentials: () => ({
        meJid: '6281111111111:3@s.whatsapp.net',
        meLid: '999@lid'
      })
    },
    message: {
      send: async (...args) => {
        calls.push(['message.send', ...args])
        return { id: 'MSG1' }
      },
      sendReceipt: async (...args) => {
        calls.push(['message.sendReceipt', ...args])
      }
    },
    group: {
      removeParticipants: async (...args) => {
        calls.push(['group.removeParticipants', ...args])
        return [{ status: '200' }]
      }
    },
    presence: {
      sendChatstate: async (...args) => {
        calls.push(['presence.sendChatstate', ...args])
      }
    }
  }
}

test('WA.send meneruskan quote dan mentions ke zapo', async () => {
  const client = fakeClient()
  const sentIds = []
  const wa = new WA(client, { onSent: (sent) => sentIds.push(sent.id) })
  const quote = { key: { remoteJid: '1203@g.us', id: 'Q1', fromMe: false } }

  const result = await wa.send('1203@g.us', {
    text: 'halo',
    mentions: ['6282222222222@s.whatsapp.net'],
    quote
  })

  assert.equal(result.id, 'MSG1')
  assert.deepEqual(sentIds, ['MSG1'])
  assert.equal(client.calls[0][0], 'message.send')
  assert.equal(client.calls[0][1], '1203@g.us')
  assert.deepEqual(client.calls[0][2], { type: 'text', text: 'halo' })
  assert.deepEqual(client.calls[0][3], {
    quote,
    mentions: ['6282222222222@s.whatsapp.net']
  })
})

test('WA.send tanpa quote/mentions mengirim opsi kosong', async () => {
  const client = fakeClient()
  const wa = new WA(client)
  await wa.send('1203@g.us', { text: 'hai' })
  assert.deepEqual(client.calls[0][3], {})
})

test('WA.isBot mengenali JID PN (dengan device suffix) dan LID', () => {
  const wa = new WA(fakeClient())
  assert.equal(wa.isBot('6281111111111@s.whatsapp.net'), true)
  assert.equal(wa.isBot('6281111111111:7@s.whatsapp.net'), true)
  assert.equal(wa.isBot('999@lid'), true)
  assert.equal(wa.isBot('6282222222222@s.whatsapp.net'), false)
})

test('WA.kick memanggil removeParticipants', async () => {
  const client = fakeClient()
  const wa = new WA(client)
  await wa.kick('1203@g.us', '6282222222222@s.whatsapp.net')
  assert.deepEqual(client.calls[0], [
    'group.removeParticipants',
    '1203@g.us',
    ['6282222222222@s.whatsapp.net']
  ])
})

test('WA.send menyimpan pesan terakhir untuk edit/revoke', async () => {
  const client = fakeClient()
  const wa = new WA(client)
  assert.equal(wa.lastSentFor('1203@g.us'), null)
  await wa.send('1203@g.us', { text: 'halo' })
  assert.equal(wa.lastSentFor('1203@g.us').id, 'MSG1')
})

test('WA.typing menampilkan composing lalu paused', async () => {
  const client = fakeClient()
  const wa = new WA(client)
  await wa.typing('1203@g.us', 1)
  assert.deepEqual(client.calls[0], ['presence.sendChatstate', '1203@g.us', { state: 'composing' }])
  assert.deepEqual(client.calls[1], ['presence.sendChatstate', '1203@g.us', { state: 'paused' }])
})

test('WA.react, poll, dan readReceipt meneruskan ke zapo', async () => {
  const client = fakeClient()
  const wa = new WA(client)
  const key = { remoteJid: '1203@g.us', id: 'IN1', fromMe: false }

  await wa.react('1203@g.us', '👍', key)
  assert.deepEqual(client.calls[0][2], { type: 'reaction', emoji: '👍', target: key })

  await wa.poll('1203@g.us', { name: 'makan?', options: ['a', 'b'] })
  assert.deepEqual(client.calls[1][2], {
    type: 'poll',
    name: 'makan?',
    options: ['a', 'b'],
    selectableCount: 1
  })

  await wa.readReceipt({ key })
  assert.equal(client.calls[2][0], 'message.sendReceipt')
  assert.deepEqual(client.calls[2][2], { type: 'read' })
})

test('normalizeGroupMetadata mempertahankan field lengkap, peran peserta, dan status admin bot', () => {
  const raw = {
    jid: '1203@g.us',
    subject: 'Grup Uji',
    subjectOwner: '628111:2@s.whatsapp.net',
    subjectTime: 1700000001,
    owner: '628111@s.whatsapp.net',
    ownerPhoneNumber: '628111@s.whatsapp.net',
    ownerUsername: 'owner_u',
    ownerCountryCode: '62',
    creation: 1700000000,
    desc: 'Deskripsi grup',
    descId: 'desc-1',
    descOwner: '628222@s.whatsapp.net',
    descTime: 1700000002,
    restrict: true,
    announce: false,
    ephemeral: 86400,
    ephemeralTrigger: 1,
    size: 3,
    addressingMode: 'lid',
    isParentGroup: false,
    isClosedCommunity: false,
    isDefaultSubgroup: false,
    allowNonAdminSubGroupCreation: true,
    membershipApprovalEnabled: false,
    noFrequentlyForwarded: true,
    support: false,
    suspended: false,
    incognito: false,
    allowAdminReports: true,
    autoAddDisabled: false,
    groupHistory: true,
    capi: false,
    groupSafetyCheck: true,
    participantLabelEnabled: false,
    limitSharingEnabled: true,
    evolutionVersion: 2,
    memberAddMode: 'admin_add',
    memberLinkMode: 'admin_link',
    memberShareGroupHistoryMode: 'on',
    growthLockedExpiration: 0,
    appealStatus: 'none',
    appealUpdateTime: 0,
    linkedParentJid: null,
    participants: [
      {
        jid: '628111@s.whatsapp.net',
        lid: '999@lid',
        phoneNumber: '628111@s.whatsapp.net',
        isAdmin: true,
        isSuperAdmin: true,
        displayName: 'Owner',
        username: 'owner_u',
        expirationSeconds: 0
      },
      {
        jid: '628222@s.whatsapp.net',
        lid: '888@lid',
        isAdmin: true,
        isSuperAdmin: false,
        displayName: 'Admin',
        username: null
      },
      {
        jid: '628333@s.whatsapp.net',
        isAdmin: false,
        isSuperAdmin: false,
        displayName: 'Anggota'
      }
    ]
  }
  const group = normalizeGroupMetadata(raw, {
    selfJids: ['999:4@lid', '628111:3@s.whatsapp.net'],
    fetchedAt: 1234
  })
  assert.equal(group.jid, '1203@g.us')
  assert.equal(group.subject, 'Grup Uji')
  assert.equal(group.owner, '628111@s.whatsapp.net')
  assert.equal(group.desc, 'Deskripsi grup')
  assert.equal(group.restrict, true)
  assert.equal(group.announce, false)
  assert.equal(group.ephemeral, 86400)
  assert.equal(group.addressingMode, 'lid')
  assert.equal(group.memberAddMode, 'admin_add')
  assert.equal(group.autoAddDisabled, false)
  assert.equal(group.participantCount, 3)
  assert.equal(group.size, 3)
  assert.equal(group.adminCount, 2)
  assert.equal(group.superAdminCount, 1)
  assert.equal(group.botIsAdmin, true)
  assert.equal(group.fetchedAt, 1234)
  assert.equal(group.participants[0].role, 'superadmin')
  assert.equal(group.participants[0].isBot, true)
  assert.equal(group.participants[1].role, 'admin')
  assert.equal(group.participants[1].isBot, false)
  assert.equal(group.participants[2].role, 'member')
  assert.equal(group.participants[2].lid, null)
  assert.equal(group.participants[0].expirationSeconds, 0)
})

test('normalizeGroupMetadata aman untuk input kosong/aneh dan memotong teks', () => {
  const group = normalizeGroupMetadata(
    {
      subject: `judul-${'x'.repeat(500)}`,
      desc: `desk-${'y'.repeat(5000)}`,
      participants: [{ jid: '628111@s.whatsapp.net', displayName: 'z'.repeat(400) }, null]
    },
    { selfJids: undefined, fetchedAt: 99 }
  )
  assert.equal(group.subject.length, 300)
  assert.equal(group.desc.length, 4000)
  assert.equal(group.participants.length, 2)
  assert.equal(group.participants[0].displayName.length, 120)
  assert.equal(group.participants[1].jid, null)
  assert.equal(group.participants[1].role, 'member')
  assert.equal(group.botIsAdmin, false)
  assert.equal(group.fetchedAt, 99)
  const empty = normalizeGroupMetadata()
  assert.equal(empty.participantCount, 0)
  assert.equal(empty.size, 0)
  assert.equal(empty.botIsAdmin, false)
})

test('WA.groupDetails, cache summary, fresh fetch, dan isBotAdmin', async () => {
  let fetches = 0
  let selfJid = '999@lid'
  let selfLid = '999@lid'
  const sent = []
  const client = {
    auth: {
      getCurrentCredentials: () => ({ meJid: `${selfJid}`, meLid: selfLid })
    },
    group: {
      queryGroupMetadata: async (jid) => {
        fetches += 1
        sent.push(jid)
        return {
          jid,
          subject: `Grup ${fetches}`,
          participants: [
            { jid: '628111@s.whatsapp.net', lid: '999@lid', isAdmin: true },
            { jid: '628222@s.whatsapp.net', isAdmin: false }
          ]
        }
      }
    }
  }
  const wa = new WA(client)
  assert.equal(await wa.isBotAdmin('1203@g.us'), true)
  const first = await wa.groupDetails('1203@g.us')
  assert.equal(first.subject, 'Grup 1')
  assert.equal(first.botIsAdmin, true)
  assert.equal(first.participants[0].isBot, true)
  assert.equal(fetches, 1)
  const cached = await wa.groupDetails('1203@g.us')
  assert.equal(cached.subject, 'Grup 1')
  assert.equal(fetches, 1)
  const summary = wa.getCachedGroupSummary('1203@g.us')
  assert.equal(summary.subject, 'Grup 1')
  assert.equal(summary.adminCount, 1)
  assert.equal(summary.botIsAdmin, true)
  assert.equal(summary.participantCount, 2)
  const fresh = await wa.groupDetails('1203@g.us', { fresh: true })
  assert.equal(fresh.subject, 'Grup 2')
  assert.equal(fetches, 2)

  // client baru (mis. setelah logout/reset) mengosongkan cache.
  wa.setClient(client)
  assert.equal(wa.getCachedGroupSummary('1203@g.us'), null)
  selfJid = '628000@s.whatsapp.net'
  selfLid = '888@lid'
  assert.equal(await wa.isBotAdmin('1203@g.us'), false)
})

test('WA.syncGroups mengisi cache metadata dan menyimpan ringkasan grup ke store', async () => {
  const stored = new Map()
  const storedMeta = new Map()
  const store = {
    setGroupSummary: (jid, summary) => {
      stored.set(jid, JSON.parse(JSON.stringify(summary)))
      return true
    },
    getGroupSummary: (jid) => stored.get(jid) || null,
    setGroupMetadata: (jid, meta) => {
      storedMeta.set(jid, JSON.parse(JSON.stringify(meta)))
      return true
    },
    getGroupMetadata: (jid) => storedMeta.get(jid) || null
  }
  let queryAllCalls = 0
  const client = {
    auth: {
      getCurrentCredentials: () => ({
        meJid: '6281111111111@s.whatsapp.net',
        meLid: '999@lid'
      })
    },
    group: {
      queryAllGroups: async () => {
        queryAllCalls += 1
        return [
          {
            jid: '1203@g.us',
            subject: 'Grup A',
            size: 2,
            participants: [
              { jid: '6281111111111@s.whatsapp.net', isAdmin: true },
              { jid: '6282222222222@s.whatsapp.net', isAdmin: false }
            ]
          },
          {
            jid: '1204@g.us',
            subject: 'Grup B',
            size: 1,
            participants: [{ jid: '999@lid', isAdmin: true }]
          },
          { jid: '', subject: 'tanpa jid' }
        ]
      },
      queryGroupMetadata: async (jid) => ({
        jid,
        subject: `Live ${jid}`,
        participants: []
      })
    }
  }
  const wa = new WA(client, { store })
  const result = await wa.syncGroups()
  assert.equal(result.fetched, 2)
  assert.equal(queryAllCalls, 1)

  // Sync otomatis berikutnya dalam jendela TTL dilewati; force tetap query.
  const throttled = await wa.syncGroups()
  assert.equal(throttled.skipped, true)
  assert.equal(queryAllCalls, 1)
  const forced = await wa.syncGroups({ force: true })
  assert.equal(forced.fetched, 2)
  assert.equal(queryAllCalls, 2)

  const summary = wa.getCachedGroupSummary('1203@g.us')
  assert.equal(summary.subject, 'Grup A')
  assert.equal(summary.participantCount, 2)
  assert.equal(summary.adminCount, 1)
  assert.equal(summary.botIsAdmin, true)
  assert.equal(wa.getCachedGroupSummary('1204@g.us').botIsAdmin, true)
  assert.equal(stored.get('1203@g.us').subject, 'Grup A')
  assert.equal(stored.has('1204@g.us'), true)
  assert.equal(storedMeta.get('1203@g.us').participants.length, 2)

  // Setelah cache memori dibuang (mis. client baru), ringkasan tetap tersedia
  // dari store persisten.
  wa.setClient(client)
  assert.equal(wa.getCachedGroupSummary('1203@g.us').subject, 'Grup A')
  assert.equal(wa.getCachedGroupSummary('1203@g.us').participantCount, 2)

  // groupDetails juga memperbarui ringkasan persisten.
  const details = await wa.groupDetails('1205@g.us')
  assert.equal(details.subject, 'Live 1205@g.us')
  assert.equal(stored.get('1205@g.us').subject, 'Live 1205@g.us')

  // Bila query live gagal dan bukan fresh, metadata persisten dipakai.
  wa.setClient(client)
  client.group.queryGroupMetadata = async () => {
    throw new Error('query timeout')
  }
  const fallback = await wa.groupDetails('1203@g.us')
  assert.equal(fallback.subject, 'Grup A')
  assert.equal(fallback.participantCount, 2)
  await assert.rejects(
    () => wa.groupDetails('1203@g.us', { fresh: true }),
    /query timeout/
  )

  // Tanpa store, tidak ada fallback persisten.
  const noStore = new WA(client)
  assert.equal(noStore.getCachedGroupSummary('1203@g.us'), null)

  // Client tanpa queryAllGroups menghasilkan error yang jelas.
  const noList = new WA({
    auth: { getCurrentCredentials: () => ({}) },
    group: {}
  })
  await assert.rejects(() => noList.syncGroups(), /tidak tersedia/)
})
