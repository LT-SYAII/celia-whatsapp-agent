import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { Store } from '../src/db.js'
import { AdaptivePreferences } from '../src/learning/preferences.js'
import { KnowledgeConsolidator } from '../src/learning/consolidation.js'
import { LearningService } from '../src/learning/service.js'

const ANDI = '628111@s.whatsapp.net'
const BUDI = '628222@s.whatsapp.net'

function tempStore() {
  fs.mkdirSync('/tmp/opencode', { recursive: true })
  const dir = fs.mkdtempSync(path.join('/tmp/opencode', 'celia-consol-'))
  return new Store(path.join(dir, 'test.db'))
}

function makeConfig(overrides = {}) {
  return {
    persona: {
      profileEvery: 2,
      summarizeEvery: 2,
      learning: {
        enabled: true,
        minConfidence: 0.6,
        maxItems: 5,
        maxItemsPerBatch: 10,
        batchSize: 30,
        maxTokens: 450,
        timeoutMs: 20000,
        leaseSec: 120,
        retryBackoffSec: 0,
        preferenceTtlSec: 100000,
        maxProfileFacts: 3
      },
      ...overrides
    }
  }
}

test('konsolidasi menggabungkan fakta konsisten, mendedupe, dan idempotent', () => {
  const store = tempStore()
  try {
    const config = makeConfig()
    const prefs = new AdaptivePreferences({ store, config, now: () => 1000 })
    const consolidator = new KnowledgeConsolidator({
      store,
      preferences: prefs,
      config,
      now: () => 1000
    })
    prefs.record({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      kind: 'fact',
      key: 'suka_anime',
      value: 'suka anime',
      confidence: 0.8,
      sourceMessageIds: [1]
    })
    prefs.record({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      kind: 'fact',
      key: 'suka_anime',
      value: 'Suka anime!',
      confidence: 0.8,
      sourceMessageIds: [2]
    })
    prefs.record({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      kind: 'hypothesis',
      key: 'mungkin_suka_horror',
      value: 'mungkin suka horror',
      confidence: 0.9,
      sourceMessageIds: [1]
    })
    prefs.record({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      kind: 'fact',
      key: 'suka_coding',
      value: 'suka coding',
      confidence: 0.7,
      sourceMessageIds: [3]
    })
    prefs.record({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      kind: 'fact',
      key: 'mungkin_suka_teh',
      value: 'mungkin suka teh',
      confidence: 0.5,
      sourceMessageIds: [4]
    })

    const first = consolidator.consolidate({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      memberName: 'Andi',
      at: 1000
    })
    assert.equal(first.updated, true)
    assert.equal(first.profileFacts, 'suka anime | suka coding')
    assert.equal(first.facts, 2)
    assert.equal(first.hypotheses, 1)
    assert.deepEqual(first.conflicts, [])
    assert.equal(store.getMemberProfile('g@g.us', ANDI).name, 'Andi')
    assert.equal(store.getMemberProfile('g@g.us', BUDI), undefined)
    assert.equal(store.getMemberProfile('h@g.us', ANDI), undefined)

    // Jalankan ulang: tidak ada duplikasi/perubahan.
    const rowsBefore = store.listAdaptiveKnowledge({ chatJid: 'g@g.us', includeExpired: true, now: 1000 })
    const second = consolidator.consolidate({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      memberName: 'Andi',
      at: 1001
    })
    assert.equal(second.updated, false)
    assert.equal(second.profileFacts, 'suka anime | suka coding')
    const rowsAfter = store.listAdaptiveKnowledge({ chatJid: 'g@g.us', includeExpired: true, now: 1000 })
    assert.equal(rowsAfter.length, rowsBefore.length)
    assert.deepEqual(
      rowsAfter.map((row) => row.id),
      rowsBefore.map((row) => row.id)
    )
  } finally {
    store.close()
  }
})

test('konflik disimpan dengan riwayat dan koreksi eksplisit memperbarui profil', () => {
  const store = tempStore()
  try {
    const config = makeConfig()
    const prefs = new AdaptivePreferences({ store, config, now: () => 1000 })
    const consolidator = new KnowledgeConsolidator({
      store,
      preferences: prefs,
      config,
      now: () => 1000
    })
    const original = prefs.record({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      kind: 'fact',
      key: 'suka_anime',
      value: 'suka anime',
      confidence: 0.8,
      sourceMessageIds: [1],
      sourceMessageRefs: ['WA-1']
    })
    const conflicting = prefs.record({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      kind: 'fact',
      key: 'suka_anime',
      value: 'tidak suka anime',
      confidence: 0.85,
      sourceMessageIds: [2],
      sourceMessageRefs: ['WA-2']
    })
    assert.equal(conflicting.status, 'conflicted')
    assert.equal(store.getAdaptiveKnowledge(original.id).status, 'active')

    const withConflict = consolidator.consolidate({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      at: 1000
    })
    assert.equal(withConflict.profileFacts, 'suka anime')
    assert.equal(withConflict.conflicts.length, 1)
    assert.equal(withConflict.conflicts[0].value, 'tidak suka anime')

    // Koreksi eksplisit mengalahkan fakta lama, tetapi baris lama tetap ada
    // sebagai riwayat dengan provenance-nya.
    const correction = prefs.recordCorrection({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      key: 'suka_anime',
      value: 'tidak suka anime',
      confidence: 0.95,
      sourceMessageIds: [3],
      sourceMessageRefs: ['WA-3']
    })
    assert.equal(correction.status, 'active')
    assert.equal(store.getAdaptiveKnowledge(original.id).status, 'superseded')
    assert.equal(store.getAdaptiveKnowledge(original.id).superseded_by, correction.id)
    assert.deepEqual(store.getAdaptiveKnowledge(original.id).source_message_refs, ['WA-1'])

    const corrected = consolidator.consolidate({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      at: 1001
    })
    assert.equal(corrected.profileFacts, '')
    assert.equal(store.getMemberProfile('g@g.us', ANDI).facts, '')

    // Data baru yang valid menggantikan profil kosong.
    prefs.record({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      kind: 'fact',
      key: 'suka_coding',
      value: 'suka coding',
      confidence: 0.9,
      sourceMessageIds: [4]
    })
    const final = consolidator.consolidate({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      at: 1002
    })
    assert.equal(final.profileFacts, 'suka coding')
  } finally {
    store.close()
  }
})

test('LearningService mengekstrak batch per anggota, menyimpan bukti, dan mengisolasi hasil', async () => {
  const store = tempStore()
  try {
    const config = makeConfig()
    for (const [messageId, name, sender, content] of [
      ['WA-A1', 'Andi', ANDI, 'aku suka anime'],
      ['WA-A2', 'Andi', ANDI, 'jawab singkat aja ya'],
      ['WA-B1', 'Budi', BUDI, 'aku suka coding'],
      ['WA-B2', 'Budi', BUDI, 'pakai bahasa formal']
    ]) {
      store.appendMemory({
        chatJid: 'g@g.us',
        role: 'user',
        name,
        content,
        senderJid: sender,
        messageId,
        at: 100
      })
    }

    const calls = []
    const llm = {
      enabled: true,
      chat: async (options) => {
        calls.push(options)
        const userText = options.messages[1].content
        const ids = [...userText.matchAll(/memoryId=(\d+)/g)].map((match) => match[1])
        if (userText.includes('Nama: Andi')) {
          return JSON.stringify({
            items: [
              {
                kind: 'fact',
                key: 'suka_anime',
                value: 'suka anime',
                confidence: 0.85,
                evidence: [{ memoryId: Number(ids[0]), quote: 'suka anime' }]
              },
              {
                kind: 'preference',
                key: 'panjang_jawaban',
                value: 'singkat',
                confidence: 0.9,
                evidence: [{ memoryId: Number(ids[1]), quote: 'jawab singkat aja' }]
              }
            ]
          })
        }
        return JSON.stringify({
          items: [
            {
              kind: 'fact',
              key: 'suka_coding',
              value: 'suka coding',
              confidence: 0.85,
              evidence: [{ memoryId: Number(ids[0]), quote: 'suka coding' }]
            },
            {
              kind: 'preference',
              key: 'formalitas',
              value: 'formal',
              confidence: 0.9,
              evidence: [{ memoryId: Number(ids[1]), quote: 'pakai bahasa formal' }]
            }
          ]
        })
      }
    }
    const service = new LearningService({ store, llm, config, now: () => 1000 })

    const andi = await service.learnMember({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      memberName: 'Andi'
    })
    assert.equal(andi.ran, true)
    assert.equal(andi.result.saved, 2)
    assert.equal(andi.result.cursor, 2)
    assert.equal(store.getMemberProfile('g@g.us', ANDI).facts, 'suka anime')
    assert.deepEqual(
      service.effectivePreferences({ chatJid: 'g@g.us', memberJid: ANDI }).map((row) => row.value),
      ['singkat']
    )
    const andiRows = store.listAdaptiveKnowledge({ chatJid: 'g@g.us', memberJid: ANDI, now: 1000 })
    assert.equal(andiRows.length, 2)
    const prefRow = andiRows.find((row) => row.kind === 'preference')
    assert.deepEqual(prefRow.source_message_ids, [2])
    assert.deepEqual(prefRow.source_message_refs, ['WA-A2'])
    assert.deepEqual(prefRow.evidence_quotes, ['jawab singkat aja'])
    assert.equal(prefRow.provenance, 'stated_preference')
    assert.equal(prefRow.confidence, 0.9)

    // Belum ada data untuk Budi sebelum job Budi dijalankan.
    assert.deepEqual(
      service.effectivePreferences({ chatJid: 'g@g.us', memberJid: BUDI }),
      []
    )
    const budi = await service.learnMember({
      chatJid: 'g@g.us',
      memberJid: BUDI,
      memberName: 'Budi'
    })
    assert.equal(budi.result.saved, 2)
    assert.equal(store.getMemberProfile('g@g.us', BUDI).facts, 'suka coding')
    assert.deepEqual(
      service.effectivePreferences({ chatJid: 'g@g.us', memberJid: ANDI }).map((row) => row.value),
      ['singkat']
    )
    assert.deepEqual(
      service.effectivePreferences({ chatJid: 'g@g.us', memberJid: BUDI }).map((row) => row.value),
      ['formal']
    )
    // Chat lain tetap kosong.
    assert.deepEqual(
      service.effectivePreferences({ chatJid: 'h@g.us', memberJid: ANDI }),
      []
    )

    // Tanpa pesan baru, job tetap idempotent dan tidak memanggil extractor lagi.
    const callsBefore = calls.length
    const repeat = await service.learnMember({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      memberName: 'Andi'
    })
    assert.equal(repeat.ran, true)
    assert.equal(calls.length, callsBefore)
    assert.equal(store.listAdaptiveKnowledge({ chatJid: 'g@g.us', memberJid: ANDI, now: 1000 }).length, 2)
  } finally {
    store.close()
  }
})

test('output ekstraksi invalid tidak memajukan cursor dan bisa dicoba ulang', async () => {
  const store = tempStore()
  try {
    const config = makeConfig({ profileEvery: 1 })
    store.appendMemory({
      chatJid: 'g@g.us',
      role: 'user',
      name: 'Andi',
      content: 'aku suka anime',
      senderJid: ANDI,
      messageId: 'WA-1',
      at: 100
    })
    const memoryId = store.latestMemoryId('g@g.us')
    let attempt = 0
    const llm = {
      enabled: true,
      chat: async () => {
        attempt += 1
        if (attempt === 1) return 'ini bukan JSON valid'
        return JSON.stringify({
          items: [
            {
              kind: 'fact',
              key: 'suka_anime',
              value: 'suka anime',
              confidence: 0.85,
              evidence: [{ memoryId, quote: 'suka anime' }]
            }
          ]
        })
      }
    }
    const service = new LearningService({ store, llm, config, now: () => 1000 })

    const first = await service.learnMember({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      memberName: 'Andi'
    })
    assert.ok(first.error)
    assert.match(first.error.message, /tidak valid/)
    assert.equal(store.listAdaptiveKnowledge({ chatJid: 'g@g.us', now: 1000 }).length, 0)
    const firstState = store.getLearningState('profile', 'g@g.us', ANDI)
    assert.equal(firstState.cursor, 0)
    assert.equal(firstState.attempts, 1)

    const second = await service.learnMember({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      memberName: 'Andi'
    })
    assert.equal(second.ran, true)
    assert.equal(second.error, undefined)
    assert.equal(second.result.cursor, memoryId)
    assert.equal(store.listAdaptiveKnowledge({ chatJid: 'g@g.us', now: 1000 }).length, 1)
    assert.equal(store.getMemberProfile('g@g.us', ANDI).facts, 'suka anime')
    const state = store.getLearningState('profile', 'g@g.us', ANDI)
    assert.equal(state.cursor, memoryId)
    assert.equal(state.attempts, 0)
    assert.equal(state.last_error, null)
  } finally {
    store.close()
  }
})
