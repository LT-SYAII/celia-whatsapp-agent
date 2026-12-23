import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { Store } from '../src/db.js'
import {
  MoodEngine,
  MOOD_BASELINE,
  assessTreatment,
  formatMoodPrompt,
  moodLevelFor
} from '../src/mood.js'
import { Discussion } from '../src/discuss.js'

function tempStore() {
  fs.mkdirSync('/tmp/opencode', { recursive: true })
  const dir = fs.mkdtempSync(path.join('/tmp/opencode', 'celia-mood-'))
  return new Store(path.join(dir, 'test.db'))
}

test('assessTreatment membaca pujian, terima kasih, makian, dan abaikan', () => {
  assert.equal(assessTreatment('dasar goblok', { directedAtBot: false }), null)
  assert.equal(assessTreatment('halo juga apa kabar'), null)
  assert.equal(assessTreatment('mainan ini seru banget'), null)

  assert.equal(assessTreatment('kamu cantik banget ya Celia').reason, 'dipuji')
  assert.ok(assessTreatment('kamu cantik banget ya Celia').delta > 0)
  assert.equal(assessTreatment('makasih ya celia').reason, 'berterima kasih')
  assert.equal(assessTreatment('maaf celia, aku tadi salah').reason, 'minta maaf')
  assert.equal(assessTreatment('kamu gimana? udah makan?').reason, 'diperhatikan')

  const abuse = assessTreatment('dasar goblok')
  assert.equal(abuse.reason, 'dihina')
  assert.ok(abuse.delta < 0)
  assert.ok(assessTreatment('dasar bot').delta < 0)
  assert.ok(assessTreatment('kamu bot ya?').delta < 0)
  assert.ok(assessTreatment('kamu lucu banget').delta > 0)
  assert.equal(assessTreatment('kamu bukan bot kok'), null)
  assert.equal(assessTreatment('sayangnya aku lagi sibuk'), null)
  const dismiss = assessTreatment('diem aja')
  assert.equal(dismiss.reason, 'disuruh diam/diabaikan')
  assert.ok(dismiss.delta < 0)

  // cacian umum yang tidak diarahkan ke Celia tidak menurunkan mood
  assert.equal(assessTreatment('dasar goblok', { directedAtBot: false }), null)
})

test('mood naik saat dipuji dan turun saat dihina', () => {
  const now = 1_700_000_000_000
  const mood = new MoodEngine({ now: () => now })
  assert.equal(mood.get('1@g.us').score, MOOD_BASELINE)
  assert.equal(mood.get('1@g.us').level, 'netral')

  const praised = mood.noteTreatment({ chatJid: '1@g.us', text: 'kamu cantik banget Celia' })
  assert.equal(praised.changed, true)
  assert.equal(praised.state.score, 66)
  assert.equal(praised.state.level, 'senang')

  const thanked = mood.noteTreatment({ chatJid: '1@g.us', text: 'makasih ya' })
  assert.equal(thanked.state.score, 72)

  const insulted = mood.noteTreatment({ chatJid: '1@g.us', text: 'dasar goblok' })
  assert.equal(insulted.state.score, 58)
  assert.equal(insulted.state.level, 'netral')

  // dua hinaan berat berturut-turut menurunkan ke jengkel/kesal
  const low = new MoodEngine({ now: () => now })
  low.noteTreatment({ chatJid: '2@g.us', text: 'dasar goblok' })
  const second = low.noteTreatment({ chatJid: '2@g.us', text: 'dasar bot goblok' })
  assert.equal(second.state.score, 21)
  assert.equal(second.state.level, 'kesal')
  assert.equal(low.allowsSticker('2@g.us'), false)
  assert.equal(low.allowsAutonomy('2@g.us'), false)

  // permintaan maaf melunakkan mood perlahan
  const sorry = low.noteTreatment({ chatJid: '2@g.us', text: 'maaf ya celia, aku salah' })
  assert.equal(sorry.state.score, 28)
  assert.equal(low.allowsSticker('2@g.us'), false)
})

test('mood meluncur kembali ke netral seiring waktu', () => {
  const start = 1_700_000_000_000
  let now = start
  const mood = new MoodEngine({ now: () => now })

  mood.noteTreatment({ chatJid: '1@g.us', text: 'dasar goblok' })
  assert.equal(mood.get('1@g.us').score, 41)
  assert.equal(mood.get('1@g.us').level, 'jengkel')

  now += 2 * 60 * 60 * 1000
  assert.equal(mood.get('1@g.us').score, 47)
  now += 4 * 60 * 60 * 1000
  assert.equal(mood.get('1@g.us').score, 55)
  assert.equal(mood.get('1@g.us').level, 'netral')
  assert.equal(mood.get('1@g.us').reason, null)

  // mood tinggi juga kembali pelan-pelan
  now += 60 * 60 * 1000
  mood.noteTreatment({ chatJid: '2@g.us', text: 'kamu pinter banget' })
  assert.equal(mood.get('2@g.us').score, 66)
  now += 4 * 60 * 60 * 1000
  assert.equal(mood.get('2@g.us').score, 55)
})

test('reaksi member mengubah mood dan prompt mood mengikuti level', () => {
  const now = 1_700_000_000_000
  const mood = new MoodEngine({ now: () => now })

  const positive = mood.noteReaction({ chatJid: '1@g.us', positive: true, emoji: '❤️' })
  assert.equal(positive.state.score, 61)
  assert.match(positive.reason, /reaksi positif/)

  mood.noteReaction({ chatJid: '1@g.us', positive: false, emoji: '👎' })
  const low = mood.noteReaction({ chatJid: '1@g.us', positive: false, emoji: '😡' })
  assert.equal(low.state.score, 39)
  assert.equal(low.state.level, 'jengkel')
  assert.equal(mood.allowsSticker('1@g.us'), false)

  const promptLow = formatMoodPrompt(low.state)
  assert.match(promptLow, /39\/100 \(jengkel\)/)
  assert.match(promptLow, /jangan pakai kaomoji\/emoji\/stiker/)
  assert.match(promptLow, /Jangan menyebut skor mood/)

  const high = moodLevelFor(85)
  assert.equal(high.level, 'ceria')
  const promptHigh = formatMoodPrompt({ score: 85, level: 'ceria', label: 'ceria banget', reason: 'dipuji' })
  assert.match(promptHigh, /ceria banget/)
  assert.match(promptHigh, /antusias/)
})

test('mood tersimpan di SQLite dan ikut terhapus saat data chat dibersihkan', () => {
  const store = tempStore()
  try {
    const now = 1_700_000_000_000
    const mood = new MoodEngine({ store, now: () => now })
    mood.noteTreatment({ chatJid: 'g@g.us', text: 'makasih cantik' })
    const saved = mood.get('g@g.us').score
    assert.equal(saved, 67)
    assert.equal(store.getMood('g@g.us').score, 67)

    const reopened = new MoodEngine({ store, now: () => now })
    assert.equal(reopened.get('g@g.us').score, 67)

    const cleared = store.clearChatData('g@g.us')
    assert.equal(cleared.mood, 1)
    assert.equal(store.getMood('g@g.us'), undefined)
    assert.equal(reopened.get('g@g.us').score, MOOD_BASELINE)
  } finally {
    store.close()
  }
})

function makeDiscussion({ mood, configPatch = {} } = {}) {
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
    },
    ...configPatch
  }
  const wa = { isBot: (jid) => String(jid).startsWith('999'), sameUser: () => false }
  const llm = { enabled: true }
  return new Discussion({ config, llm, persona: {}, wa, store: null, mood })
}

test('prompt balasan memuat mood dan mood rendah mematikan otonomi grup', async () => {
  const now = 1_700_000_000_000
  const mood = new MoodEngine({ now: () => now })
  const discussion = makeDiscussion({
    mood,
    configPatch: {
      persona: {
        enabled: true,
        ownerOnlyDMs: false,
        groupCooldownSec: 0,
        autoChatGroups: [],
        replyChance: 0,
        maxContextMessages: 20,
        autonomy: { enabled: true, minIntervalSec: 0, maxRepliesPerHour: 10, prefilter: false }
      }
    }
  })

  let systemPrompt = ''
  discussion.llm.chat = async (options) => {
    systemPrompt = options.messages[0].content
    return 'iya nih'
  }
  mood.noteTreatment({ chatJid: 'g@g.us', text: 'kamu cantik banget celia' })
  discussion.record('g@g.us', {
    name: 'Andi',
    text: 'halo celia',
    senderJid: '6281111111111@s.whatsapp.net'
  })
  await discussion.generateReply({ chatJid: 'g@g.us', senderName: 'Andi' })
  assert.match(systemPrompt, /## Mood Celia saat ini/)
  assert.match(systemPrompt, /66\/100 \(senang\)/)

  // mood rendah: tidak ikut obrolan otonom walau prefilter mati
  mood.noteTreatment({ chatJid: 'g@g.us', text: 'dasar goblok' })
  mood.noteTreatment({ chatJid: 'g@g.us', text: 'dasar bot goblok' })
  mood.noteTreatment({ chatJid: 'g@g.us', text: 'dasar goblok' })
  assert.equal(mood.get('g@g.us').level, 'kesal')
  assert.equal(
    discussion.shouldReply({ chatJid: 'g@g.us', isGroup: true, text: 'obrolan menarik panjang sekali' }),
    false
  )
  // tetap membalas kalau di-mention / dibalas
  assert.equal(
    discussion.shouldReply({ chatJid: 'g@g.us', isGroup: true, text: 'celia', mentioned: true }),
    true
  )

  // reaksi positif menaikkan mood lewat Discussion.noteReaction
  discussion.noteReaction({ chatJid: 'x@g.us', positive: true, emoji: '❤️', messageId: 'm1' })
  assert.equal(mood.get('x@g.us').score, 61)
})
