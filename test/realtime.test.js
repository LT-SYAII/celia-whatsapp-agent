import test from 'node:test'
import assert from 'node:assert/strict'
import { RealtimeHub } from '../src/realtime.js'

test('noteChatstate menyimpan event zapo dan muncul di ambient', () => {
  const hub = new RealtimeHub()
  hub.noteChatstate({
    chatJid: '1@g.us',
    participantJid: '6281111111111@s.whatsapp.net',
    pushName: 'Andi',
    state: 'recording'
  })
  assert.match(hub.ambient('1@g.us'), /Andi sedang merekam voice note/)
})

test('chatstate lama tidak muncul lagi di ambient', () => {
  const hub = new RealtimeHub({ typingMaxAgeMs: 1000 })
  hub.chatstates.set('1@g.us', [
    { jid: '6281@s.whatsapp.net', name: 'Andi', state: 'composing', at: 500 },
    { jid: '6282@s.whatsapp.net', name: 'Budi', state: 'composing', at: 100 }
  ])
  const text = hub.ambient('1@g.us', 1200)
  assert.match(text, /Andi sedang mengetik/)
  assert.doesNotMatch(text, /Budi/)
})

test('noteGroup mencatat perubahan anggota grup', () => {
  const hub = new RealtimeHub()
  hub.noteGroup({ groupJid: '1@g.us', action: 'add', participants: [{ displayName: 'Andi' }] })
  assert.match(hub.ambient('1@g.us'), /Andi bergabung ke grup/)
})

test('notePresence mencatat jumlah online grup', () => {
  const hub = new RealtimeHub()
  hub.notePresence({ chatJid: '1@g.us', groupOnlineCount: 7 })
  assert.match(hub.ambient('1@g.us'), /7 anggota sedang online/)
})
