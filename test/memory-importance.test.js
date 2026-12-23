import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_IMPORTANCE_THRESHOLD,
  scoreImportance,
  shouldStoreInfo
} from '../src/memory/importance.js'

test('informasi eksplisit dan relevan bernilai lebih tinggi dari asumsi lemah', () => {
  const explicit = scoreImportance({
    text: 'Andi suka anime',
    explicit: true,
    relevance: 0.9,
    frequency: 1,
    consistency: 0.9,
    memberRelated: true
  })
  const weak = scoreImportance({
    text: 'Andi suka anime',
    explicit: false,
    relevance: 0.1,
    frequency: 1,
    consistency: 0.1,
    memberRelated: false
  })
  assert.ok(explicit.score > weak.score)
  assert.equal(explicit.allowed, true)
  assert.equal(explicit.reason, 'ok')
  assert.equal(explicit.factors.explicit, 1)
  assert.equal(explicit.factors.member, 1)
})

test('frekuensi saja tidak cukup membuat informasi dianggap penting', () => {
  const frequencyOnly = scoreImportance({
    text: 'sesuatu',
    explicit: false,
    relevance: 0,
    frequency: 100,
    consistency: 0,
    memberRelated: false
  })
  assert.equal(frequencyOnly.factors.frequency, 1)
  assert.ok(frequencyOnly.score < DEFAULT_IMPORTANCE_THRESHOLD)
  assert.equal(frequencyOnly.allowed, false)
  assert.equal(frequencyOnly.reason, 'kepentingan di bawah ambang')

  const withConsistency = scoreImportance({
    text: 'sesuatu',
    explicit: false,
    relevance: 0.5,
    frequency: 2,
    consistency: 1,
    memberRelated: true
  })
  assert.ok(withConsistency.score > frequencyOnly.score)
})

test('konsistensi, keterkaitan anggota, dan batas waktu mempengaruhi skor', () => {
  const lowConsistency = scoreImportance({
    text: 'info',
    relevance: 0.5,
    consistency: 0,
    frequency: 1
  })
  const highConsistency = scoreImportance({
    text: 'info',
    relevance: 0.5,
    consistency: 1,
    frequency: 1
  })
  assert.ok(highConsistency.score - lowConsistency.score > 0.14)

  const withoutMember = scoreImportance({ text: 'info', relevance: 0.5, consistency: 0.5 })
  const withMember = scoreImportance({
    text: 'info',
    relevance: 0.5,
    consistency: 0.5,
    memberRelated: true
  })
  assert.ok(withMember.score > withoutMember.score)

  const fresh = scoreImportance({
    text: 'promo',
    explicit: true,
    relevance: 1,
    consistency: 1,
    memberRelated: true,
    timeBound: true,
    occurredAt: 1000,
    ttlSec: 100,
    now: 1050
  })
  const expired = scoreImportance({
    text: 'promo',
    explicit: true,
    relevance: 1,
    consistency: 1,
    memberRelated: true,
    timeBound: true,
    occurredAt: 1000,
    ttlSec: 100,
    now: 1200
  })
  assert.ok(fresh.score > 0)
  assert.equal(expired.score, 0)
  assert.equal(expired.allowed, false)
})

test('informasi sensitif tidak pernah disimpan otomatis walau eksplisit', () => {
  for (const text of [
    'Andi menderita diabetes',
    'Dia beragama islam',
    'Dia gay',
    'Gajinya 10 juta',
    'Nomor KTP nya 123'
  ]) {
    const result = scoreImportance({
      text,
      explicit: true,
      relevance: 1,
      consistency: 1,
      memberRelated: true
    })
    assert.equal(result.sensitive, true, text)
    assert.equal(result.allowed, false, text)
    assert.match(result.reason, /sensitif/)
    assert.equal(shouldStoreInfo({ text, explicit: true, relevance: 1 }), false)
  }

  const normal = shouldStoreInfo({
    text: 'Andi suka anime',
    explicit: true,
    relevance: 0.9,
    consistency: 0.9,
    memberRelated: true
  })
  assert.equal(normal, true)
})
