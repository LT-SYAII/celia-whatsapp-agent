import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { buildSystemPrompt, loadPersona } from '../src/persona.js'

function tempDir() {
  fs.mkdirSync('/tmp/opencode', { recursive: true })
  return fs.mkdtempSync(path.join('/tmp/opencode', 'celia-persona-'))
}

test('loadPersona membaca persona.md, character.md, dan examples.json', () => {
  const dir = tempDir()
  fs.writeFileSync(path.join(dir, 'persona.md'), 'gaya singkat')
  fs.writeFileSync(path.join(dir, 'character.md'), 'feminin dan penasaran')
  fs.writeFileSync(path.join(dir, 'examples.json'), JSON.stringify(['halo', '', 42]))

  const persona = loadPersona(dir)
  assert.equal(persona.profile, 'gaya singkat')
  assert.equal(persona.character, 'feminin dan penasaran')
  assert.deepEqual(persona.examples, ['halo'])
})

test('loadPersona aman saat file tidak ada atau JSON rusak', () => {
  const dir = tempDir()
  fs.writeFileSync(path.join(dir, 'examples.json'), '{rusak')
  const persona = loadPersona(dir)
  assert.equal(persona.profile, '')
  assert.equal(persona.character, '')
  assert.deepEqual(persona.examples, [])
})

test('buildSystemPrompt menyertakan karakter, profil, dan aturan identitas', () => {
  const config = { persona: { ownerName: 'Andi', identity: 'mimic' }, botName: 'Celia' }
  const prompt = buildSystemPrompt({
    persona: { profile: 'santai', character: 'feminin dan penasaran', examples: ['iya nih'] },
    config,
    chat: { groupName: 'Grup Uji', mood: 'Skor mood: 66/100 (senang).' }
  })

  assert.match(prompt, /feminin dan penasaran/)
  assert.match(prompt, /Profil gaya menulis/)
  assert.match(prompt, /Jangan pernah menyebut dirimu AI/)
  assert.match(prompt, /alasan manusiawi/)
  assert.match(prompt, /bukan customer service/)
  assert.match(prompt, /Grup Uji/)
  assert.match(prompt, /iya nih/)
  assert.match(prompt, /## Mood Celia saat ini/)
  assert.match(prompt, /66\/100 \(senang\)/)
})
