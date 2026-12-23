import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { Store } from '../src/db.js'
import {
  BoundaryMemory,
  isTextBlockedByBoundaries,
  parseBoundaryStatement
} from '../src/social/boundaries.js'

const ANDI = '628111@s.whatsapp.net'
const BUDI = '628222@s.whatsapp.net'

function tempStore() {
  fs.mkdirSync('/tmp/opencode', { recursive: true })
  const dir = fs.mkdtempSync(path.join('/tmp/opencode', 'celia-bound-'))
  return new Store(path.join(dir, 'test.db'))
}

test('parser batasan eksplisit berbahasa Indonesia', () => {
  assert.deepEqual(parseBoundaryStatement('jangan bahas anime'), {
    boundaryType: 'topic',
    subject: 'anime',
    action: 'avoid',
    detail: 'jangan bahas anime'
  })
  assert.equal(parseBoundaryStatement('stop bahas politik ya').subject, 'politik')
  assert.equal(parseBoundaryStatement('aku gak mau bahas agama').subject, 'agama')
  assert.equal(parseBoundaryStatement('jangan bercanda').boundaryType, 'interaction')
  assert.equal(parseBoundaryStatement('jangan bercanda').subject, 'bercanda')
  assert.equal(parseBoundaryStatement('pakai bahasa formal').action, 'prefer')
  assert.equal(parseBoundaryStatement('pakai bahasa formal').subject, 'bahasa formal')
  assert.equal(parseBoundaryStatement('jangan panggil aku sayang').subject, 'panggilan:sayang')
  assert.equal(parseBoundaryStatement('boleh bahas anime lagi').remove, true)
  assert.equal(parseBoundaryStatement('hapus batasan anime').remove, true)
  assert.equal(parseBoundaryStatement('halo celia apa kabar'), null)
})

test('batasan tersimpan per anggota dan per chat, bisa diubah dan dihapus', () => {
  const store = tempStore()
  try {
    const boundaries = new BoundaryMemory({ store, now: () => 100 })
    const created = boundaries.set({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      boundaryType: 'topic',
      subject: 'anime',
      action: 'avoid',
      detail: 'tidak suka dibahas'
    })
    assert.equal(created.subject, 'anime')
    assert.equal(created.source, 'explicit')

    boundaries.set({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      boundaryType: 'communication',
      subject: 'bahasa formal',
      action: 'prefer'
    })
    boundaries.set({
      chatJid: 'g@g.us',
      memberJid: BUDI,
      boundaryType: 'topic',
      subject: 'anime'
    })
    boundaries.set({
      chatJid: 'h@g.us',
      memberJid: ANDI,
      boundaryType: 'topic',
      subject: 'anime'
    })

    assert.equal(boundaries.list({ chatJid: 'g@g.us', memberJid: ANDI }).length, 2)
    assert.equal(boundaries.list({ chatJid: 'g@g.us', memberJid: BUDI }).length, 1)
    assert.equal(boundaries.list({ chatJid: 'h@g.us', memberJid: ANDI }).length, 1)

    // Update baris yang sama (unique per jenis+subjek).
    const updated = boundaries.set({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      boundaryType: 'topic',
      subject: 'anime',
      action: 'avoid',
      detail: 'diperbarui',
      at: 200
    })
    assert.equal(updated.id, created.id)
    assert.equal(updated.detail, 'diperbarui')
    assert.equal(updated.created_at, 100)
    assert.equal(updated.updated_at, 200)

    // Terbaca ulang dari instance baru (persistensi SQLite).
    const reopened = new BoundaryMemory({ store })
    assert.equal(reopened.list({ chatJid: 'g@g.us', memberJid: ANDI }).length, 2)

    assert.equal(
      reopened.removeBy({
        chatJid: 'g@g.us',
        memberJid: ANDI,
        boundaryType: 'topic',
        subject: 'anime'
      }),
      1
    )
    assert.equal(reopened.list({ chatJid: 'g@g.us', memberJid: ANDI }).length, 1)
    assert.equal(reopened.list({ chatJid: 'g@g.us', memberJid: BUDI }).length, 1)

    assert.equal(reopened.removeForMember('g@g.us', ANDI), 1)
    assert.equal(reopened.list({ chatJid: 'g@g.us', memberJid: ANDI }).length, 0)
    assert.equal(reopened.list({ chatJid: 'g@g.us', memberJid: BUDI }).length, 1)

    assert.equal(reopened.removeForChat('g@g.us'), 1)
    assert.equal(reopened.list({ chatJid: 'g@g.us' }).length, 0)
    assert.equal(reopened.list({ chatJid: 'h@g.us' }).length, 1)
  } finally {
    store.close()
  }
})

test('batasan eksplisit mengalahkan sumber lain dan langsung berlaku', () => {
  const store = tempStore()
  try {
    const boundaries = new BoundaryMemory({ store, now: () => 100 })
    // Simulasikan asumsi sistem (inferred) yang nanti dikoreksi pengguna.
    store.saveBoundary({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      boundaryType: 'topic',
      subject: 'anime',
      action: 'prefer',
      detail: 'asumsi sistem',
      source: 'inferred',
      createdAt: 50,
      updatedAt: 50
    })
    assert.equal(boundaries.effective({ chatJid: 'g@g.us', memberJid: ANDI })[0].source, 'inferred')

    boundaries.set({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      boundaryType: 'topic',
      subject: 'anime',
      action: 'avoid',
      at: 100
    })
    const effective = boundaries.effective({ chatJid: 'g@g.us', memberJid: ANDI })
    assert.equal(effective.length, 1)
    assert.equal(effective[0].source, 'explicit')
    assert.equal(effective[0].action, 'avoid')
    assert.equal(effective[0].created_at, 50)
    assert.equal(boundaries.blocksText({ chatJid: 'g@g.us', memberJid: ANDI, text: 'bahas anime yuk' }), true)
    assert.equal(boundaries.blocksText({ chatJid: 'g@g.us', memberJid: BUDI, text: 'bahas anime yuk' }), false)
    assert.equal(boundaries.blocksText({ chatJid: 'h@g.us', memberJid: ANDI, text: 'bahas anime yuk' }), false)
  } finally {
    store.close()
  }
})

test('noteStatement menyimpan dan menghapus batasan dari kalimat natural', () => {
  const store = tempStore()
  try {
    const boundaries = new BoundaryMemory({ store, now: () => 100 })
    assert.equal(
      boundaries.noteStatement({ chatJid: 'g@g.us', memberJid: ANDI, text: 'jangan bahas anime', at: 100 })
        .subject,
      'anime'
    )
    boundaries.noteStatement({ chatJid: 'g@g.us', memberJid: ANDI, text: 'pakai bahasa formal', at: 110 })
    boundaries.noteStatement({ chatJid: 'g@g.us', memberJid: ANDI, text: 'jangan bercanda', at: 120 })
    boundaries.noteStatement({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      text: 'jangan panggil aku sayang',
      at: 130
    })
    assert.equal(boundaries.list({ chatJid: 'g@g.us', memberJid: ANDI }).length, 4)

    assert.equal(
      boundaries.noteStatement({
        chatJid: 'g@g.us',
        memberJid: ANDI,
        text: 'boleh bahas anime lagi',
        at: 140
      }).removed,
      1
    )
    assert.equal(
      boundaries.noteStatement({
        chatJid: 'g@g.us',
        memberJid: ANDI,
        text: 'hapus batasan bercanda',
        at: 150
      }).removed,
      1
    )
    const remaining = boundaries.list({ chatJid: 'g@g.us', memberJid: ANDI })
    assert.deepEqual(
      new Set(remaining.map((row) => row.subject)),
      new Set(['bahasa formal', 'panggilan:sayang'])
    )

    // Batasan dari pesan menyimpan provenance message ID.
    const tracked = boundaries.noteStatement({
      chatJid: 'g@g.us',
      memberJid: ANDI,
      text: 'jawab singkat aja',
      sourceMessageId: 'WA-77',
      at: 160
    })
    assert.equal(tracked.source_message_id, 'WA-77')
    assert.equal(tracked.provenance, 'explicit_statement')
    assert.equal(tracked.confidence, 1)
    assert.equal(tracked.evidence_count, 1)

    // Helper murni juga menghormati action prefer (tidak memblokir topik).
    assert.equal(
      isTextBlockedByBoundaries('anime', [
        { boundary_type: 'topic', action: 'prefer', subject: 'anime' }
      ]),
      false
    )
    assert.equal(
      isTextBlockedByBoundaries('anime', [
        { boundary_type: 'topic', action: 'avoid', subject: 'anime' }
      ]),
      true
    )
  } finally {
    store.close()
  }
})
