import test from 'node:test'
import assert from 'node:assert/strict'
import {
  EMBEDDING_DIMENSIONS,
  cosineSimilarity,
  embedText,
  hybridRelevance,
  semanticSimilarity
} from '../src/memory/embeddings.js'

test('embedding lokal deterministik dan menangkap kemiripan bentuk kata', () => {
  const vector = embedText('kucing lucu')
  assert.equal(vector.length, EMBEDDING_DIMENSIONS)
  assert.deepEqual(vector, embedText('kucing lucu'))
  assert.ok(
    semanticSimilarity('kucing lucu', 'kucingnya lucu banget') >
      semanticSimilarity('kucing lucu', 'mobil cepat')
  )
  assert.equal(cosineSimilarity([1, 0], [0, 1]), 0)
  assert.equal(cosineSimilarity(null, [1]), 0)
})

test('hybridRelevance mempertahankan relevansi leksikal dan memberi lift semantik', () => {
  assert.equal(hybridRelevance(1, 0), 1)
  assert.equal(hybridRelevance(0, 0), 0)
  assert.ok(hybridRelevance(0.5, 0.9) > 0.5)
  assert.ok(hybridRelevance(0, 0.8) > 0)
})
