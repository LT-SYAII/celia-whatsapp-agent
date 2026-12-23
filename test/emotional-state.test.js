import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { Store } from '../src/db.js'
import { MoodEngine, MOOD_BASELINE } from '../src/mood.js'
import { CharacterIdentity } from '../src/cognitive/character.js'
import { Discussion } from '../src/discuss.js'

const ANDI = '628111@s.whatsapp.net'

function tempStore() {
  fs.mkdirSync('/tmp/opencode', { recursive: true })
  const dir = fs.mkdtempSync(path.join('/tmp/opencode', 'celia-emo-'))
  return new Store(path.join(dir, 'test.db'))
}

test('noteExperience hanya menggerakkan mood dari evaluasi terverifikasi', () => {
  const store = tempStore()
  try {
    const now = 1_700_000_000_000
    const mood = new MoodEngine({ store, now: () => now })
    assert.equal(mood.get('g@g.us').score, MOOD_BASELINE)

    const success = mood.noteExperience({
      chatJid: 'g@g.us',
      evaluation: {
        issues: [],
        answeredNeed: true,
        actionSucceeded: true,
        feedback: { signal: 'positive' }
      }
    })
    assert.equal(success.changed, true)
    assert.equal(success.delta, 2)
    assert.equal(success.state.score, 57)
    assert.equal(success.reason, 'interaksi berjalan baik')

    // Provider error bukan kesalahan sosial → mood tidak berubah.
    const provider = mood.noteExperience({
      chatJid: 'g@g.us',
      evaluation: {
        issues: ['provider_error', 'no_reply'],
        answeredNeed: false,
        actionSucceeded: false
      }
    })
    assert.equal(provider.changed, false)
    assert.equal(provider.state.score, 57)
    assert.equal(provider.reason, 'provider_error')

    // Feedback negatif tanpa kesalahan terverifikasi tidak dianggap bukti Celia salah.
    const disagreement = mood.noteExperience({
      chatJid: 'g@g.us',
      evaluation: {
        issues: [],
        answeredNeed: true,
        actionSucceeded: true,
        feedback: { signal: 'negative' }
      }
    })
    assert.equal(disagreement.changed, false)
    assert.equal(disagreement.state.score, 57)
    assert.equal(disagreement.reason, 'feedback_negatif_belum_terverifikasi')

    // Pelanggaran terverifikasi menurunkan mood.
    const violation = mood.noteExperience({
      chatJid: 'g@g.us',
      evaluation: {
        issues: ['boundary_violation'],
        answeredNeed: false,
        actionSucceeded: true
      }
    })
    assert.equal(violation.delta, -5)
    assert.equal(violation.state.score, 52)
    assert.equal(violation.reason, 'melanggar batas komunikasi')

    // Persistensi setelah instance baru dibuat.
    const reopened = new MoodEngine({ store, now: () => now })
    assert.equal(reopened.get('g@g.us').score, 52)

    // Drift/kontinuitas emosional tetap bekerja setelah waktu berjalan.
    const later = new MoodEngine({ store, now: () => now + 2 * 60 * 60 * 1000 })
    assert.equal(later.get('g@g.us').score, 55)
  } finally {
    store.close()
  }
})

test('keadaan mood mempengaruhi adaptasi karakter tanpa mengubah core identity', () => {
  const character = new CharacterIdentity({ config: { persona: { identity: 'character' } } })
  const before = JSON.stringify(character.core)
  const lowMood = character.adapt({
    text: 'halo',
    isGroup: true,
    mood: 'Skor mood: 21/100 (kesal).'
  })
  assert.ok(lowMood.notes.some((note) => /Mood sedang rendah/i.test(note)))
  const normal = character.adapt({ text: 'halo', isGroup: true, mood: 'Skor mood: 57/100 (netral).' })
  assert.equal(normal.notes.some((note) => /Mood sedang rendah/i.test(note)), false)
  assert.equal(JSON.stringify(character.core), before)
})

test('refleksi Discussion memperbarui mood lewat pengalaman dan tetap di SQLite', async () => {
  const store = tempStore()
  try {
    const mood = new MoodEngine({ store, now: () => Date.now() })
    const config = {
      botName: 'Celia',
      ownerNumbers: [],
      mode: 'approve',
      timezone: 'Asia/Jakarta',
      llm: { maxToolSteps: 4, maxToolCalls: 4, toolTimeoutMs: 1000 },
      persona: {
        enabled: true,
        vision: 'humanlike',
        identity: 'character',
        ownerName: '',
        ownerOnlyDMs: false,
        groupCooldownSec: 0,
        autoChatGroups: [],
        replyChance: 0,
        replyDelayMs: [1, 1],
        maxContextMessages: 20,
        maxContextChars: 8000,
        summaryEnabled: false,
        profilesEnabled: false,
        autonomy: { enabled: false },
        selfLearn: { enabled: false },
        cognitive: {
          enabled: true,
          maxReasoningIterations: 2,
          maxPlanSteps: 5,
          timeoutMs: 15000,
          maxTokens: 350,
          minConfidence: 0.35
        }
      }
    }
    const provider = {
      enabled: true,
      async chat(options) {
        const system = String(options.messages?.[0]?.content || '')
        if (system.includes('mesin reasoning internal Celia')) {
          return JSON.stringify({
            intent: 'question',
            confidence: 0.9,
            ambiguous: false,
            needsClarification: false,
            summary: 'tanya',
            candidates: [{ action: 'respond', reason: 'jawab', confidence: 0.9 }],
            selected: { action: 'respond', reason: 'jawab', confidence: 0.9 },
            plan: [{ action: 'respond', description: 'jawab' }],
            goal: null,
            goalUpdate: null,
            incomplete: false
          })
        }
        return 'Jumat ya.'
      }
    }
    const wa = {
      botJid: '999@lid',
      isBot: (jid) => String(jid).startsWith('999'),
      sameUser: () => false
    }
    const discussion = new Discussion({
      config,
      llm: provider,
      persona: {},
      wa,
      store,
      mood
    })
    const coreBefore = JSON.stringify(discussion.character.core)
    discussion.record('g@g.us', {
      id: 'M1',
      name: 'Andi',
      text: 'kapan nonton?',
      senderJid: ANDI
    })
    const reply = await discussion.generateReply({
      chatJid: 'g@g.us',
      senderName: 'Andi',
      senderJid: ANDI,
      isGroup: true,
      mentioned: true,
      mode: 'approve'
    })
    assert.equal(reply, 'Jumat ya.')
    const state = mood.get('g@g.us')
    assert.equal(state.score, MOOD_BASELINE + 2)
    assert.equal(state.reason, 'interaksi berjalan baik')
    assert.equal(JSON.stringify(discussion.character.core), coreBefore)
    const reflections = store.listReflections({ chatJid: 'g@g.us' })
    assert.equal(reflections.length, 1)
    assert.equal(reflections[0].success, 1)
  } finally {
    store.close()
  }
})
