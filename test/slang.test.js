import test from 'node:test'
import assert from 'node:assert/strict'
import { shortenIndonesianSlang } from '../src/slang.js'
import { Discussion } from '../src/discuss.js'

const ANDI = '628111111111@s.whatsapp.net'

function makeDiscussion(personaPatch = {}, llm = null) {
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
      autonomy: { enabled: false },
      shortSlang: true,
      ...personaPatch
    }
  }
  const wa = {
    botJid: '999@lid',
    isBot: (jid) => String(jid).startsWith('999'),
    sameUser: () => false
  }
  return new Discussion({
    config,
    llm: llm || { enabled: true, chat: async () => 'halo' },
    persona: {},
    wa,
    store: null
  })
}

test('shortenIndonesianSlang mengubah contoh utama menjadi singkatan chat', () => {
  assert.equal(shortenIndonesianSlang('ga apa apa'), 'gpp')
  assert.equal(shortenIndonesianSlang('gak apa-apa'), 'gpp')
  assert.equal(shortenIndonesianSlang('nggak apa apa'), 'gpp')
  assert.equal(shortenIndonesianSlang('kenapa'), 'knp')
  assert.equal(shortenIndonesianSlang('aku'), 'ak')
  assert.equal(shortenIndonesianSlang('kamu'), 'km')
})

test('shortenIndonesianSlang mengganti kalimat panjang dengan kosakata chat', () => {
  assert.equal(
    shortenIndonesianSlang(
      'aku ga apa apa, tapi kamu kenapa banget? gimana sudah belum, yang penting dengan karena saja lagi sekarang dulu'
    ),
    'ak gpp, tp km knp bgt? gmn udh blm, yg penting dgn krn aja lg skrg dlu'
  )
})

test('shortenIndonesianSlang mempertahankan kapitalisasi awal', () => {
  assert.equal(shortenIndonesianSlang('Aku tidak apa-apa'), 'Ak gpp')
  assert.equal(shortenIndonesianSlang('Kenapa kamu gitu?'), 'Knp km gitu?')
})

test('shortenIndonesianSlang melindungi URL, mention, email, kode, dan kutipan', () => {
  assert.equal(
    shortenIndonesianSlang(
      'cek https://contoh.id/aku-kamu dan @6281234567890 atau a@b.co, jangan ubah "aku kamu kenapa" atau `aku` ya'
    ),
    'cek https://contoh.id/aku-kamu dan @6281234567890 atau a@b.co, jangan ubah "aku kamu kenapa" atau `aku` ya'
  )
})

test('shortenIndonesianSlang tidak mengubah kata yang hanya mirip atau saat disabled', () => {
  assert.equal(shortenIndonesianSlang('kamuflase dan kenyamanan'), 'kamuflase dan kenyamanan')
  assert.equal(shortenIndonesianSlang('aku kenapa kamu', { enabled: false }), 'aku kenapa kamu')
  assert.equal(shortenIndonesianSlang(null), '')
})

test('Discussion memakai kosakata singkat untuk chat santai tetapi tidak untuk chat formal', async () => {
  const casual = makeDiscussion({}, {
    enabled: true,
    chat: async () => 'Halo, aku ga apa apa. Kamu kenapa?'
  })
  casual.record('g@g.us', { name: 'Andi', text: 'halo celia', senderJid: ANDI })
  const casualReply = await casual.generateReply({
    chatJid: 'g@g.us',
    senderName: 'Andi',
    senderJid: ANDI
  })
  assert.equal(casualReply, 'Halo, ak gpp. Km knp?')

  const formal = makeDiscussion({}, {
    enabled: true,
    chat: async () => 'Sudah aku baca, terima kasih.'
  })
  formal.record('g@g.us', {
    name: 'Andi',
    text: 'Selamat pagi, apakah Anda baik?',
    senderJid: ANDI
  })
  formal.record('g@g.us', {
    name: 'Andi',
    text: 'Mohon maaf atas keterlambatan, terima kasih.',
    senderJid: ANDI
  })
  const formalReply = await formal.generateReply({
    chatJid: 'g@g.us',
    senderName: 'Andi',
    senderJid: ANDI
  })
  assert.equal(formalReply, 'Sudah aku baca, terima kasih.')

  const disabled = makeDiscussion({ shortSlang: false }, {
    enabled: true,
    chat: async () => 'Aku kenapa?'
  })
  disabled.record('g@g.us', { name: 'Andi', text: 'halo', senderJid: ANDI })
  assert.equal(
    await disabled.generateReply({ chatJid: 'g@g.us', senderName: 'Andi', senderJid: ANDI }),
    'Aku kenapa?'
  )
})
