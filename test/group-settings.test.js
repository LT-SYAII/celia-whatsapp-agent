import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { Store } from '../src/db.js'
import { GroupSettings } from '../src/group-settings.js'
import { DEFAULTS } from '../src/config.js'

function make() {
  fs.mkdirSync('/tmp/opencode', { recursive: true })
  const dir = fs.mkdtempSync(path.join('/tmp/opencode', 'celia-group-'))
  const store = new Store(path.join(dir, 'test.db'))
  const config = structuredClone(DEFAULTS)
  const settings = new GroupSettings({ store, config })
  return { store, config, settings }
}

test('GroupSettings memakai default config lalu override per grup', () => {
  const { store, settings } = make()
  try {
    const before = settings.get('1@g.us')
    assert.equal(before.mode, DEFAULTS.mode)
    assert.equal(before.autonomy.enabled, true)
    assert.equal(
      before.autonomy.stickerOnlyChance,
      DEFAULTS.persona.autonomy.stickerOnlyChance
    )

    settings.set('1@g.us', { mode: 'dry-run', autonomy: { enabled: false } })
    const after = settings.get('1@g.us')
    assert.equal(after.mode, 'dry-run')
    assert.equal(after.autonomy.enabled, false)
    // override partial tidak menghapus field lain
    assert.equal(after.autonomy.maxRepliesPerHour, DEFAULTS.persona.autonomy.maxRepliesPerHour)

    // grup lain tidak terpengaruh
    assert.equal(settings.get('2@g.us').mode, DEFAULTS.mode)

    // override berikutnya digabung
    settings.set('1@g.us', { stickerOnEveryReply: true })
    assert.equal(settings.get('1@g.us').mode, 'dry-run')
    assert.equal(settings.get('1@g.us').stickerOnEveryReply, true)

    assert.equal(settings.list().length, 1)
    settings.reset('1@g.us')
    assert.equal(settings.get('1@g.us').mode, DEFAULTS.mode)
  } finally {
    store.close()
  }
})
