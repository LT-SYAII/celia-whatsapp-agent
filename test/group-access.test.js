import test from 'node:test'
import assert from 'node:assert/strict'
import { evaluateGroupAccess, GROUP_ACCESS_MODES } from '../src/group-access.js'

test('mode invited mengizinkan grup tempat Celia diundang tanpa allowlist manual', () => {
  assert.deepEqual([...GROUP_ACCESS_MODES], ['invited', 'allowlist'])
  const access = evaluateGroupAccess({
    chatJid: '120363000000000001@g.us',
    isGroup: true,
    accessMode: 'invited',
    allowList: []
  })
  assert.equal(access.canReceiveMessages, true)
  assert.equal(access.canReply, true)
  assert.equal(access.canInitiate, true)
  assert.equal(access.canUseTools, true)
  assert.equal(access.canChangeConfig, false)
  assert.equal(access.canAdmin, false)
  assert.equal(access.explicitAllowlist, false)
  assert.equal(access.mode, 'invited')

  const explicit = evaluateGroupAccess({
    chatJid: '120363000000000001@g.us',
    isGroup: true,
    accessMode: 'invited',
    allowList: ['120363000000000001@g.us']
  })
  assert.equal(explicit.canReceiveMessages, true)
  assert.equal(explicit.explicitAllowlist, true)
})

test('blockList menolak semua hak interaksi', () => {
  const access = evaluateGroupAccess({
    chatJid: '120363000000000001@g.us',
    isGroup: true,
    accessMode: 'invited',
    allowList: ['120363000000000001@g.us'],
    blockList: ['120363000000000001@g.us']
  })
  assert.equal(access.canReceiveMessages, false)
  assert.equal(access.canReply, false)
  assert.equal(access.canInitiate, false)
  assert.match(access.reason, /blockList/)

  const dmBlocked = evaluateGroupAccess({
    chatJid: '628111@s.whatsapp.net',
    isGroup: false,
    blockList: ['628111@s.whatsapp.net']
  })
  assert.equal(dmBlocked.canReceiveMessages, false)
})

test('mode allowlist tetap fail-closed dan hanya grup terdaftar yang boleh', () => {
  const empty = evaluateGroupAccess({
    chatJid: '120363000000000001@g.us',
    isGroup: true,
    accessMode: 'allowlist',
    allowList: []
  })
  assert.equal(empty.canReceiveMessages, false)
  assert.match(empty.reason, /fail-closed/)

  const notListed = evaluateGroupAccess({
    chatJid: '120363000000000001@g.us',
    isGroup: true,
    accessMode: 'allowlist',
    allowList: ['120363000000000002@g.us']
  })
  assert.equal(notListed.canReceiveMessages, false)
  assert.equal(notListed.canReply, false)

  const listed = evaluateGroupAccess({
    chatJid: '120363000000000001@g.us',
    isGroup: true,
    accessMode: 'allowlist',
    allowList: ['120363000000000001@g.us']
  })
  assert.equal(listed.canReceiveMessages, true)
  assert.equal(listed.canReply, true)
  assert.equal(listed.canInitiate, true)
  assert.equal(listed.canChangeConfig, false)
  assert.equal(listed.canAdmin, false)
  assert.equal(listed.explicitAllowlist, true)
})

test('JID tidak valid selalu ditolak; DM tidak memberi hak admin/konfigurasi', () => {
  assert.equal(
    evaluateGroupAccess({ chatJid: 'bukan-jid', isGroup: true }).canReceiveMessages,
    false
  )
  const dm = evaluateGroupAccess({
    chatJid: '628111@s.whatsapp.net',
    isGroup: false,
    accessMode: 'allowlist',
    allowList: []
  })
  assert.equal(dm.canReceiveMessages, true)
  assert.equal(dm.canReply, true)
  assert.equal(dm.canInitiate, true)
  assert.equal(dm.canUseTools, true)
  assert.equal(dm.canChangeConfig, false)
  assert.equal(dm.canAdmin, false)
})
