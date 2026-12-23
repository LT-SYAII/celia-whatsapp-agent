import test from 'node:test'
import assert from 'node:assert/strict'
import { WA } from '../src/wa.js'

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
