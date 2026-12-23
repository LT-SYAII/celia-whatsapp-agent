import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { Store } from '../src/db.js'
import {
  ReflectionEngine,
  evaluateReflection
} from '../src/cognitive/reflection.js'
import { CharacterIdentity } from '../src/cognitive/character.js'

const ANDI = '628111@s.whatsapp.net'
const BUDI = '628222@s.whatsapp.net'

function tempStore() {
  fs.mkdirSync('/tmp/opencode', { recursive: true })
  const dir = fs.mkdtempSync(path.join('/tmp/opencode', 'celia-reflection-'))
  return new Store(path.join(dir, 'test.db'))
}

const boundaries = [{ boundary_type: 'topic', subject: 'anime', action: 'avoid' }]

test('reflection menilai balasan sukses dan menaikkan keyakinan secara terbatas', () => {
  const evaluation = evaluateReflection({
    chatJid: 'g@g.us',
    memberJid: ANDI,
    decision: { action: 'respond', intent: 'question', confidence: 0.6 },
    reply: 'Jumat ya, jam 7 malam',
    boundaries
  })
  assert.equal(evaluation.answeredNeed, true)
  assert.equal(evaluation.actionSucceeded, true)
  assert.deepEqual(evaluation.issues, [])
  assert.equal(evaluation.confidenceBefore, 0.6)
  assert.equal(evaluation.confidenceAfter, 0.65)
  assert.match(evaluation.summary, /Aksi respond: berhasil/)
  assert.match(evaluation.summary, /kebutuhan terjawab/)
  assert.match(evaluation.summary, /intent=question/)
  assert.match(evaluation.summary, /keyakinan 0\.6->0\.65/)
})

test('reflection mendeteksi provider error, error runtime, dan balasan kosong', () => {
  const evaluation = evaluateReflection({
    chatJid: 'g@g.us',
    memberJid: ANDI,
    decision: { action: 'respond', intent: 'question', confidence: 0.7 },
    reply: '',
    error: new Error('LLM timeout setelah 100ms'),
    providerFailed: true,
    boundaries
  })
  assert.equal(evaluation.answeredNeed, false)
  assert.equal(evaluation.actionSucceeded, false)
  assert.ok(evaluation.issues.includes('provider_error'))
  assert.ok(evaluation.issues.includes('runtime_error'))
  assert.ok(evaluation.issues.includes('no_reply'))
  assert.equal(evaluation.confidenceAfter, 0.6)
  assert.match(evaluation.summary, /masalah=provider_error, runtime_error, no_reply/)
  assert.match(evaluation.summary, /error=LLM timeout/)
})

test('reflection mendeteksi kegagalan tool, intent mismatch, dan konteks tidak relevan', () => {
  const evaluation = evaluateReflection({
    decision: { action: 'use_tool', intent: 'request', confidence: 0.8 },
    reply: 'Toolnya gagal',
    outcome: { toolSuccess: false, intentMatched: false, contextRelevant: false },
    boundaries
  })
  assert.ok(evaluation.issues.includes('tool_failed'))
  assert.ok(evaluation.issues.includes('intent_mismatch'))
  assert.ok(evaluation.issues.includes('context_irrelevant'))
  assert.equal(evaluation.actionSucceeded, false)
  assert.equal(evaluation.intentMismatch, true)
  assert.equal(evaluation.contextRelevant, false)
})

test('reflection mendeteksi pelanggaran batasan anggota dan identitas karakter', () => {
  const boundary = evaluateReflection({
    decision: { action: 'respond', intent: 'question', confidence: 0.8 },
    reply: 'Yuk kita bahas anime favorit!',
    boundaries
  })
  assert.equal(boundary.boundaryViolation, true)
  assert.deepEqual(boundary.boundaryViolationSubjects, ['anime'])
  assert.ok(boundary.issues.includes('boundary_violation'))
  assert.equal(boundary.answeredNeed, false)
  assert.equal(boundary.confidenceAfter, 0.6)

  const character = evaluateReflection({
    decision: { action: 'respond', intent: 'question', confidence: 0.8 },
    reply: 'Tentu! Ada yang bisa saya bantu?',
    boundaries
  })
  assert.equal(character.characterViolation, true)
  assert.ok(character.issues.includes('character_violation'))
  assert.equal(character.confidenceAfter, 0.6)
})

test('reaksi positif tidak dianggap bukti bahwa semua informasi sebelumnya benar', () => {
  const base = {
    chatJid: 'g@g.us',
    memberJid: ANDI,
    decision: { action: 'respond', intent: 'question', confidence: 0.6 },
    reply: 'Sepertinya iya',
    boundaries
  }
  const neutral = evaluateReflection({ ...base, outcome: {} })
  const positive = evaluateReflection({ ...base, outcome: { userReaction: 'positive' } })
  assert.equal(positive.confidenceAfter, neutral.confidenceAfter)
  assert.equal(positive.answeredNeed, neutral.answeredNeed)
  assert.match(positive.summary, /reaksi=positive/)
  assert.equal(positive.evidence.userReaction, 'positive')

  const character = new CharacterIdentity({ config: { persona: { identity: 'character' } } })
  const before = JSON.stringify(character.core)
  evaluateReflection({ ...base, outcome: { userReaction: 'positive' } })
  assert.equal(JSON.stringify(character.core), before)
})

test('reflection tersimpan di SQLite, bisa dibaca ulang, dan menghitung kesalahan berulang', () => {
  const store = tempStore()
  try {
    const engine = new ReflectionEngine({ store, now: () => 100 })
    const first = engine.reflect({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      decision: { action: 'respond', intent: 'question', confidence: 0.5 },
      reply: '',
      providerFailed: true,
      error: new Error('down'),
      at: 100
    })
    assert.equal(first.id, 1)
    assert.ok(first.issues.includes('provider_error'))

    engine.reflect({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      decision: { action: 'respond', intent: 'question', confidence: 0.5 },
      reply: '',
      providerFailed: true,
      at: 200
    })
    engine.reflect({
      chatJid: 'g@g.us',
      memberJid: BUDI,
      decision: { action: 'respond', intent: 'question', confidence: 0.8 },
      reply: 'Halo juga',
      at: 300
    })
    engine.reflect({
      chatJid: 'h@g.us',
      memberJid: ANDI,
      decision: { action: 'respond', intent: 'question', confidence: 0.5 },
      reply: '',
      providerFailed: true,
      at: 400
    })

    const rows = engine.list({ chatJid: 'g@g.us', memberJid: ANDI, limit: 10 })
    assert.equal(rows.length, 2)
    assert.ok(Array.isArray(rows[0].issues))
    assert.ok(rows[0].issues.includes('provider_error'))
    assert.equal(rows[0].success, 0)

    const repeated = engine.repeatedMistakes({ chatJid: 'g@g.us', memberJid: ANDI, minCount: 2 })
    assert.ok(repeated.some((item) => item.issue === 'provider_error' && item.count === 2))
    assert.deepEqual(engine.repeatedMistakes({ chatJid: 'h@g.us', memberJid: ANDI, minCount: 2 }), [])
    assert.deepEqual(
      engine.repeatedMistakes({ chatJid: 'g@g.us', memberJid: BUDI, minCount: 2 }),
      []
    )

    const successRow = engine.list({ chatJid: 'g@g.us', memberJid: BUDI, limit: 1 })[0]
    assert.equal(successRow.success, 1)
    assert.deepEqual(successRow.issues, [])
  } finally {
    store.close()
  }
})

test('reflection memberi umpan balik retrieval untuk episode yang konteksnya tidak relevan', () => {
  const store = tempStore()
  try {
    const engine = new ReflectionEngine({ store, now: () => 100 })
    const base = {
      decision: { action: 'respond', intent: 'question', confidence: 0.7 },
      reply: 'Jawaban',
      outcome: { contextRelevant: false }
    }
    engine.reflect({
      ...base,
      chatJid: 'g@g.us',
      memberJid: ANDI,
      episodesUsed: [{ id: 5 }, { id: 7 }],
      reply: 'jawaban chatting',
      at: 100
    })
    engine.reflect({
      ...base,
      chatJid: 'g@g.us',
      memberJid: BUDI,
      episodesUsed: [{ id: 9 }],
      at: 100
    })
    engine.reflect({
      ...base,
      chatJid: 'h@g.us',
      memberJid: ANDI,
      episodesUsed: [{ id: 11 }],
      at: 100
    })
    engine.reflect({
      ...base,
      chatJid: 'g@g.us',
      memberJid: ANDI,
      episodesUsed: [{ id: 13 }],
      outcome: { contextRelevant: true },
      at: 100
    })

    assert.deepEqual(engine.contextIrrelevantEpisodeIds({ chatJid: 'g@g.us', memberJid: ANDI }), [5, 7])
    assert.deepEqual(engine.contextIrrelevantEpisodeIds({ chatJid: 'g@g.us', memberJid: BUDI }), [9])
    assert.deepEqual(engine.contextIrrelevantEpisodeIds({ chatJid: 'h@g.us', memberJid: ANDI }), [11])
  } finally {
    store.close()
  }
})

test('feedback positif dan negatif dicatat terpisah tanpa dianggap bukti kebenaran fakta', () => {
  const base = {
    decision: { action: 'respond', intent: 'question', confidence: 0.6 },
    reply: 'Jawaban',
    boundaries: []
  }
  const neutral = evaluateReflection({ ...base, feedback: { positive: 0, negative: 0 } })
  const positive = evaluateReflection({ ...base, feedback: { positive: 3, negative: 1 } })
  const negative = evaluateReflection({ ...base, feedback: { positive: 0, negative: 3 } })

  assert.equal(neutral.feedback.signal, 'none')
  assert.equal(positive.feedback.signal, 'positive')
  assert.equal(negative.feedback.signal, 'negative')
  assert.equal(positive.conversationQuality.feedbackSignal, 'positive')
  assert.equal(negative.conversationQuality.feedbackSignal, 'negative')
  assert.equal(positive.factuality.evaluated, false)
  assert.equal(negative.factuality.evaluated, false)
  assert.match(positive.summary, /feedback=3\/1 \(positive\)/)
  assert.match(negative.summary, /feedback=0\/3 \(negative\)/)
  // Reaksi tidak menambah atau mengurangi keyakinan secara langsung.
  assert.equal(positive.confidenceAfter, neutral.confidenceAfter)
  assert.equal(negative.confidenceAfter, neutral.confidenceAfter)
  assert.equal(negative.answeredNeed, true)
})

test('evaluasi tidak konsisten ditandai dan koreksi yang tidak ditangani tercatat', () => {
  const inconsistent = evaluateReflection({
    decision: { action: 'respond', intent: 'question', confidence: 0.7 },
    reply: 'Tentu! Ada yang bisa saya bantu?',
    outcome: { success: true, styleMatched: false },
    feedback: { positive: 5, negative: 0 }
  })
  assert.equal(inconsistent.evaluationConsistent, false)
  assert.equal(inconsistent.answeredNeed, false)
  assert.equal(inconsistent.actionSucceeded, false)
  assert.ok(inconsistent.issues.includes('character_violation'))
  assert.ok(inconsistent.issues.includes('style_mismatch'))
  assert.ok(inconsistent.confidenceAfter < 0.7)

  const correction = evaluateReflection({
    decision: { action: 'respond', intent: 'request', confidence: 0.8 },
    reply: 'Oke',
    outcome: { correctionAddressed: false }
  })
  assert.ok(correction.issues.includes('correction_unaddressed'))
  assert.equal(correction.conversationQuality.correctionAddressed, false)
  assert.equal(correction.evaluationConsistent, true)
})
