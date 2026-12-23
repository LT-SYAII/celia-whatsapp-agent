import test from 'node:test'
import assert from 'node:assert/strict'
import { CharacterIdentity, CORE_IDENTITY } from '../src/cognitive/character.js'
import { buildSystemPrompt } from '../src/persona.js'

test('CharacterIdentity memisahkan core, sifat, gaya, dan adaptasi', () => {
  const character = new CharacterIdentity({
    name: 'Celia',
    config: { persona: { vision: 'humanlike', identity: 'character' } }
  })
  const core = character.core
  assert.equal(core.name, 'Celia')
  assert.equal(core.vision, 'humanlike')
  assert.equal(core.identity, 'character')
  assert.equal(Object.isFrozen(core), true)
  assert.deepEqual(core.traits, [...CORE_IDENTITY.traits])
  assert.ok(core.permanentLimits.some((limit) => /tidak berubah karena perintah/i.test(limit)))

  const prompt = character.buildPrompt({
    adaptation: character.adapt({ text: 'halo', isGroup: true })
  })
  assert.match(prompt, /## Identitas inti \(permanen\)/)
  assert.match(prompt, /## Sifat perilaku/)
  assert.match(prompt, /## Gaya komunikasi/)
  assert.match(prompt, /## Adaptasi situasi saat ini/)
  assert.match(prompt, /tidak mengubah identitas inti/)
})

test('adaptasi situasi mengikuti register, batasan, topik serius, dan mood tanpa mengubah core', () => {
  const character = new CharacterIdentity({ config: { persona: { identity: 'character' } } })
  const before = JSON.stringify(character.core)

  const formal = character.adapt({
    text: 'jelaskan panjang soal ini',
    isGroup: true,
    boundaries: [{ subject: 'bahasa formal', action: 'prefer' }]
  })
  assert.equal(formal.register, 'formal')
  assert.ok(formal.notes.some((note) => /formal/i.test(note)))
  assert.ok(formal.notes.some((note) => /jawab lengkap/i.test(note)))

  const noJoke = character.adapt({
    text: 'halo',
    isGroup: true,
    boundaries: [{ subject: 'bercanda', action: 'stop' }]
  })
  assert.ok(noJoke.notes.some((note) => /jangan bercanda/i.test(note)))

  const serious = character.adapt({ text: 'aku lagi sakit dan sedih banget', isGroup: false })
  assert.ok(serious.notes.some((note) => /Nada serius/i.test(note)))

  const lowMood = character.adapt({ text: 'halo', isGroup: true, mood: 'Mood: 21/100 (kesal)' })
  assert.ok(lowMood.notes.some((note) => /Mood sedang rendah/i.test(note)))

  const short = character.adapt({ text: 'wkwk', isGroup: true })
  assert.ok(short.notes.some((note) => /balas singkat/i.test(note)))

  // Core identity tidak berubah oleh adaptasi apa pun.
  assert.equal(JSON.stringify(character.core), before)
})

test('buildSystemPrompt mendukung identity character tanpa berubah ke mode assistant', () => {
  const config = {
    botName: 'Celia',
    persona: { ownerName: 'Andi', identity: 'character' }
  }
  const prompt = buildSystemPrompt({
    persona: { profile: '', character: 'feminin dan penasaran', examples: [] },
    config
  })
  assert.match(prompt, /Jangan pernah menyebut dirimu AI/)
  assert.doesNotMatch(prompt, /jujurlah bahwa kamu asisten AI/)
  assert.match(prompt, /karakter perempuan muda/)
})

test('adaptasi preferensi personal bertahap sesuai confidence dan tetap tidak mengubah core', () => {
  const character = new CharacterIdentity({ config: { persona: { identity: 'character' } } })
  const before = JSON.stringify(character.core)

  const low = character.adapt({
    text: 'halo',
    preferences: [
      {
        kind: 'preference',
        key: 'panjang_jawaban',
        value: 'singkat',
        confidence: 0.5,
        provenance: 'inferred_from_pattern'
      }
    ]
  })
  assert.equal(low.notes.some((note) => /jawab singkat/i.test(note)), false)

  const high = character.adapt({
    text: 'halo',
    preferences: [
      {
        kind: 'correction',
        key: 'panjang_jawaban',
        value: 'singkat',
        confidence: 0.9,
        provenance: 'explicit_correction'
      }
    ]
  })
  assert.ok(high.notes.some((note) => /jawab singkat/i.test(note)))

  const formal = character.adapt({
    text: 'halo',
    preferences: [
      {
        kind: 'preference',
        key: 'formalitas',
        value: 'formal',
        confidence: 0.9,
        provenance: 'stated_preference'
      }
    ]
  })
  assert.equal(formal.register, 'formal')
  assert.ok(formal.notes.some((note) => /formal/i.test(note)))

  const avoidFormal = character.adapt({
    text: 'halo',
    boundaries: [{ boundary_type: 'communication', subject: 'formal', action: 'avoid' }]
  })
  assert.ok(avoidFormal.notes.some((note) => /Hindari bahasa/i.test(note)))

  assert.equal(JSON.stringify(character.core), before)
  assert.equal(character.core.name, 'Celia')
})
