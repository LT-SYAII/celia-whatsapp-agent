import test from 'node:test'
import assert from 'node:assert/strict'
import { INTENTS, inferIntent, normalizeIntentResult } from '../src/cognitive/intent.js'

test('inferIntent mengenali pertanyaan, permintaan, instruksi, candaan, sapaan, pernyataan', () => {
  assert.equal(INTENTS.includes('question'), true)

  const question = inferIntent({ text: 'besok jadi nonton?' })
  assert.equal(question.intent, 'question')
  assert.equal(question.ambiguous, false)
  assert.equal(question.needsClarification, false)

  assert.equal(inferIntent({ text: 'tolong ingetin aku besok' }).intent, 'request')
  assert.equal(inferIntent({ text: 'keluarkan member itu' }).intent, 'instruction')
  assert.equal(inferIntent({ text: 'jangan bahas anime' }).intent, 'instruction')
  assert.equal(inferIntent({ text: 'wkwk lucu banget' }).intent, 'joke')
  assert.equal(inferIntent({ text: 'halo celia' }).intent, 'greeting')
  assert.equal(inferIntent({ text: 'film itu bagus' }).intent, 'statement')
  assert.equal(inferIntent({ text: '[gambar]', hasMedia: true }).intent, 'statement')
})

test('inferIntent menandai pesan ambigu untuk klarifikasi', () => {
  const vague = inferIntent({ text: 'itu gimana?' })
  assert.equal(vague.intent, 'question')
  assert.equal(vague.ambiguous, true)
  assert.equal(vague.needsClarification, true)
  assert.match(vague.ambiguityReason, /tidak jelas/)

  const short = inferIntent({ text: 'ya' })
  assert.equal(short.ambiguous, true)
  assert.equal(short.needsClarification, true)

  const empty = inferIntent({ text: '' })
  assert.equal(empty.intent, 'unknown')
  assert.equal(empty.ambiguous, true)
  assert.equal(empty.needsClarification, true)
  // sapaan pendek tidak perlu klarifikasi
  assert.equal(inferIntent({ text: 'halo' }).needsClarification, false)
})

test('normalizeIntentResult memvalidasi output LLM dan jatuh ke fallback', () => {
  const fallback = inferIntent({ text: 'apa kabar?' })
  const valid = normalizeIntentResult(
    {
      intent: 'request',
      confidence: 0.93,
      ambiguous: false,
      needsClarification: false,
      summary: '  minta bantuan  '
    },
    fallback
  )
  assert.equal(valid.intent, 'request')
  assert.equal(valid.confidence, 0.93)
  assert.equal(valid.summary, 'minta bantuan')
  assert.equal(valid.source, 'llm')

  const invalid = normalizeIntentResult(
    { intent: 'bukan_intent', confidence: 5, ambiguous: 'bukan boolean', summary: 'x'.repeat(300) },
    fallback
  )
  assert.equal(invalid.intent, fallback.intent)
  assert.equal(invalid.confidence, 1)
  assert.equal(invalid.ambiguous, fallback.ambiguous)
  assert.equal(invalid.summary.length, 160)
  assert.equal(normalizeIntentResult(null, fallback).source, 'heuristic')
})
