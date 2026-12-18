import test from 'node:test'
import assert from 'node:assert/strict'
import { Discussion, isInterestingMessage } from '../src/discuss.js'

function makeDiscussion() {
  const config = {
    botName: 'Celia',
    ownerNumbers: [],
    persona: {
      enabled: true,
      ownerOnlyDMs: false,
      groupCooldownSec: 999,
      autoChatGroups: [],
      replyChance: 0,
      autonomy: { enabled: false }
    }
  }
  const wa = { isBot: (jid) => String(jid).startsWith('999'), sameUser: () => false }
  const llm = { enabled: true }
  return new Discussion({ config, llm, persona: {}, wa })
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
  // pesan biasa saat cooldown tetap diam
  assert.equal(discussion.shouldReply({ chatJid: 'g@g.us', isGroup: true, text: 'halo' }), false)
})

test('mention juga diprioritaskan saat cooldown', () => {
  const discussion = makeDiscussion()
  discussion.lastReplyAt.set('g@g.us', Date.now())
  assert.equal(
    discussion.shouldReply({ chatJid: 'g@g.us', isGroup: true, text: 'Celia', mentioned: true }),
    true
  )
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
