import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {
  PERSONA_CONFIG_SCHEMA,
  PERSONA_LIMITS,
  PersonaManager,
  createPersonaManager,
  pickPersonaConfig,
  validatePersonaConfigPatch
} from '../src/persona-store.js'

function tempDir(prefix = 'celia-persona-') {
  fs.mkdirSync('/tmp/opencode', { recursive: true })
  return fs.mkdtempSync(path.join('/tmp/opencode', prefix))
}

function makeFixture() {
  const dir = tempDir()
  const personaDir = path.join(dir, 'persona')
  fs.mkdirSync(personaDir, { recursive: true })
  fs.writeFileSync(path.join(personaDir, 'persona.md'), 'Profil awal Celia\n')
  fs.writeFileSync(path.join(personaDir, 'character.md'), 'Karakter awal Celia\n')
  fs.writeFileSync(
    path.join(personaDir, 'examples.json'),
    `${JSON.stringify(['contoh satu', 'contoh dua'], null, 2)}\n`
  )
  const configFile = path.join(dir, 'config', 'config.json')
  fs.mkdirSync(path.dirname(configFile), { recursive: true })
  fs.writeFileSync(
    configFile,
    `${JSON.stringify(
      {
        botName: 'Celia',
        llm: { apiKey: 'sk-rahasia-sekali', model: 'model-uji' },
        telegram: { token: '123:rahasia-telegram' },
        dashboard: { token: 'token-dashboard' },
        persona: {
          enabled: true,
          replyChance: 0.35,
          ownerName: 'Owner Lama',
          customUnknownField: { keep: true },
          autonomy: { enabled: true, level: 'high', maxRepliesPerHour: 12 }
        }
      },
      null,
      2
    )}\n`
  )
  const config = {
    botName: 'Celia',
    llm: { apiKey: 'sk-rahasia-sekali' },
    telegram: { token: '123:rahasia-telegram' },
    persona: {
      enabled: true,
      replyChance: 0.35,
      ownerName: 'Owner Lama',
      customUnknownField: { keep: true },
      autonomy: { enabled: true, level: 'high', maxRepliesPerHour: 12 }
    }
  }
  const persona = { profile: 'Profil awal Celia', character: 'Karakter awal Celia', examples: ['contoh satu', 'contoh dua'] }
  const manager = createPersonaManager({
    dir: personaDir,
    configFile,
    config,
    persona
  })
  return { dir, personaDir, configFile, config, persona, manager }
}

test('persona store: read hanya mengembalikan config whitelist dan metadata aman', () => {
  const { dir, manager } = makeFixture()
  try {
    const data = manager.read()
    assert.equal(data.profile, 'Profil awal Celia')
    assert.equal(data.character, 'Karakter awal Celia')
    assert.deepEqual(data.examples, ['contoh satu', 'contoh dua'])
    assert.equal(data.config.ownerName, 'Owner Lama')
    assert.deepEqual(data.config.autonomy, {
      enabled: true,
      level: 'high',
      maxRepliesPerHour: 12
    })
    assert.equal('customUnknownField' in data.config, false)
    assert.equal(data.meta.limits.profileMaxChars, PERSONA_LIMITS.profileMaxChars)
    assert.equal(data.meta.files.profile.exists, true)
    assert.equal(data.meta.files.character.exists, true)
    assert.equal(data.meta.files.examples.exists, true)
    assert.equal(data.meta.configFile.exists, true)
    const json = JSON.stringify(data)
    assert.doesNotMatch(json, /sk-rahasia-sekali|rahasia-telegram|token-dashboard/)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('persona store: validasi whitelist, tipe, rentang, dan daftar', () => {
  assert.deepEqual(validatePersonaConfigPatch({ enabled: false }), { enabled: false })
  assert.throws(() => validatePersonaConfigPatch({ hacker: true }), /tidak dikenal/)
  assert.throws(() => validatePersonaConfigPatch({ autonomy: { evil: 1 } }), /autonomy\.evil tidak dikenal/)
  assert.throws(() => validatePersonaConfigPatch({ replyChance: 2 }), /rentang/)
  assert.throws(() => validatePersonaConfigPatch({ maxBubbles: 2.5 }), /bilangan bulat/)
  assert.throws(() => validatePersonaConfigPatch({ identity: 'robot' }), /salah satu dari/)
  assert.throws(() => validatePersonaConfigPatch({ enabled: 'ya' }), /boolean/)
  assert.throws(() => validatePersonaConfigPatch({ replyDelayMs: [5000, 1000] }), /berurutan naik/)
  assert.throws(() => validatePersonaConfigPatch({ autoChatGroups: '123@g.us' }), /array string/)
  const picked = pickPersonaConfig({
    enabled: true,
    hacker: 'x',
    autonomy: { enabled: false, level: 'low', hacker: 'y' },
    learning: { enabled: true, weird: 1 }
  })
  assert.deepEqual(picked, {
    enabled: true,
    autonomy: { enabled: false, level: 'low' },
    learning: { enabled: true }
  })
  assert.equal(Object.keys(PERSONA_CONFIG_SCHEMA).includes('profile'), false)
})

test('persona store: save file + config atomik, rahasia config tetap utuh, runtime ikut berubah', () => {
  const { dir, configFile, config, persona, manager } = makeFixture()
  try {
    const beforeMode = fs.statSync(path.join(dir, 'config', 'config.json')).mode & 0o777
    const saved = manager.save({
      profile: 'Profil baru Celia\n\nDia suka kopi.',
      character: 'Karakter baru yang jujur.',
      examples: ['halo', 'halo', '  apa kabar?  '],
      config: {
        ownerName: 'Owner Baru',
        replyChance: 0.5,
        replyDelayMs: [1000, 2000],
        autoChatGroups: ['123@g.us', '123@g.us', '456@g.us'],
        autonomy: { maxRepliesPerHour: 20 }
      }
    })
    assert.equal(saved.profile, 'Profil baru Celia\n\nDia suka kopi.')
    assert.equal(saved.character, 'Karakter baru yang jujur.')
    assert.deepEqual(saved.examples, ['halo', 'apa kabar?'])
    assert.equal(saved.config.ownerName, 'Owner Baru')
    assert.equal(saved.config.autonomy.maxRepliesPerHour, 20)
    assert.equal(saved.config.autonomy.level, 'high')
    assert.deepEqual(saved.config.autoChatGroups, ['123@g.us', '456@g.us'])
    assert.deepEqual(saved.updated.files.sort(), ['character', 'examples', 'profile'])
    assert.equal(saved.updated.config.includes('autonomy.maxRepliesPerHour'), true)

    // Runtime config & persona sama-sama dimutasi tanpa menghapus field lain.
    assert.equal(config.persona.ownerName, 'Owner Baru')
    assert.equal(config.persona.replyChance, 0.5)
    assert.equal(config.persona.customUnknownField.keep, true)
    assert.equal(config.persona.autonomy.level, 'high')
    assert.equal(persona.profile, 'Profil baru Celia\n\nDia suka kopi.')
    assert.deepEqual(persona.examples, ['halo', 'apa kabar?'])

    const rawWritten = JSON.parse(fs.readFileSync(configFile, 'utf8'))
    assert.equal(rawWritten.llm.apiKey, 'sk-rahasia-sekali')
    assert.equal(rawWritten.telegram.token, '123:rahasia-telegram')
    assert.equal(rawWritten.dashboard.token, 'token-dashboard')
    assert.equal(rawWritten.botName, 'Celia')
    assert.equal(rawWritten.persona.customUnknownField.keep, true)
    assert.equal(rawWritten.persona.autonomy.maxRepliesPerHour, 20)
    assert.equal(rawWritten.persona.autonomy.level, 'high')
    assert.equal(fs.statSync(configFile).mode & 0o777, beforeMode)
    assert.equal(
      JSON.parse(fs.readFileSync(path.join(dir, 'persona', 'examples.json'), 'utf8')).length,
      2
    )
    assert.equal(
      fs.readdirSync(path.join(dir, 'persona')).some((name) => name.endsWith('.tmp')),
      false
    )
    const savedJson = JSON.stringify(saved)
    assert.doesNotMatch(savedJson, /sk-rahasia-sekali|rahasia-telegram|token-dashboard/)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('persona store: tolak payload tidak valid tanpa menulis file, dan reload membaca disk', () => {
  const { dir, personaDir, configFile, config, persona, manager } = makeFixture()
  try {
    const profilePath = path.join(personaDir, 'persona.md')
    const beforeProfile = fs.readFileSync(profilePath, 'utf8')
    const beforeConfig = fs.readFileSync(configFile, 'utf8')

    assert.throws(() => manager.save({}), /tidak ada perubahan/)
    assert.throws(() => manager.save({ profile: 'x', admin: true }), /tidak dikenal/)
    assert.throws(() => manager.save({ profile: 123 }), /harus string/)
    assert.throws(() => manager.save({ profile: 'x', config: { hacker: true } }), /tidak dikenal/)
    assert.throws(
      () => manager.save({ examples: Array.from({ length: 31 }, () => 'contoh') }),
      /maksimal 30/
    )
    assert.throws(
      () => manager.save({ examples: ['x'.repeat(PERSONA_LIMITS.exampleMaxChars + 1)] }),
      /maksimal 500/
    )
    assert.throws(
      () => manager.save({ profile: `${'a'.repeat(PERSONA_LIMITS.profileMaxChars + 1)}` }),
      /maksimal 20000/
    )

    assert.equal(fs.readFileSync(profilePath, 'utf8'), beforeProfile)
    assert.equal(fs.readFileSync(configFile, 'utf8'), beforeConfig)
    assert.equal(fs.readdirSync(personaDir).some((name) => name.endsWith('.tmp')), false)

    // reload membaca perubahan file di disk dan memperbarui runtime persona.
    fs.writeFileSync(profilePath, 'Profil diubah manual\n')
    fs.writeFileSync(path.join(personaDir, 'character.md'), 'Karakter diubah manual\n')
    fs.writeFileSync(path.join(personaDir, 'examples.json'), JSON.stringify(['contoh disk']))
    const reloaded = manager.reload()
    assert.equal(reloaded.profile, 'Profil diubah manual')
    assert.equal(reloaded.character, 'Karakter diubah manual')
    assert.deepEqual(reloaded.examples, ['contoh disk'])
    assert.equal(typeof reloaded.reloadedAt, 'number')
    assert.equal(persona.profile, 'Profil diubah manual')
    assert.equal(config.persona.ownerName, 'Owner Lama')

    // config JSON rusak tidak boleh ditimpa diam-diam.
    fs.writeFileSync(configFile, '{rusak')
    assert.throws(
      () => manager.save({ profile: 'baru', config: { ownerName: 'X' } }),
      /tidak valid/
    )
    assert.equal(fs.readFileSync(configFile, 'utf8'), '{rusak')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('persona store: PersonaManager butuh direktori', () => {
  assert.throws(() => new PersonaManager({}), /direktori persona wajib/)
})
