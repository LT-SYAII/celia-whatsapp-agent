import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { Store } from '../src/db.js'
import { ruleCheck } from '../src/moderation.js'
import {
  describeGroupRules,
  evaluateRuleViolations,
  verifiedAdminJids
} from '../src/group/rule-awareness.js'
import { GroupReporter } from '../src/group/reporting.js'
import { Moderator } from '../src/moderator.js'

const OWNER = '6281111111111@s.whatsapp.net'
const MEMBER = '6282222222222@s.whatsapp.net'
const ADMIN1 = '6283333333333@s.whatsapp.net'
const ADMIN2 = '6284444444444@s.whatsapp.net'
const ADMIN3 = '6285555555555@s.whatsapp.net'
const BOT = '6289999999999@s.whatsapp.net'

function tempStore() {
  fs.mkdirSync('/tmp/opencode', { recursive: true })
  const dir = fs.mkdtempSync(path.join('/tmp/opencode', 'celia-report-'))
  return new Store(path.join(dir, 'test.db'))
}

function makeConfig(adminReporting = {}) {
  return {
    botName: 'Celia',
    mode: 'auto',
    ownerNumbers: ['6281111111111'],
    moderation: {
      enabled: true,
      groupAdminTools: 'owner+admin',
      warnAt: 2,
      kickAt: 5,
      strikeExpiryDays: 7,
      maxActionsPerHour: 5,
      warnCooldownMin: 10,
      llmJudge: 'off',
      rules: { links: 1, badWords: 1, flood: 2, maxMessagesPerMinute: 10 },
      allowedLinkDomains: ['contoh.com'],
      badWords: ['judi'],
      whitelist: [],
      exemptAdmins: true,
      adminReporting: {
        enabled: true,
        onlyWhenNotAdmin: true,
        perMemberCooldownSec: 1800,
        groupCooldownSec: 300,
        maxPerDay: 5,
        maxAdminsToMention: 2,
        minConfidence: 0.7,
        ...adminReporting
      }
    },
    persona: {
      enabled: true,
      autonomy: {
        enabled: true,
        minIntervalSec: 0,
        maxRepliesPerHour: 100,
        prefilter: false
      }
    }
  }
}

function makeMetadata() {
  return {
    subject: 'Grup Uji',
    desc: 'Dilarang promosi dan judi.',
    participants: [
      { jid: OWNER, phoneNumber: OWNER, isAdmin: false, displayName: 'Owner Bot' },
      { jid: MEMBER, phoneNumber: MEMBER, isAdmin: false, displayName: 'Owner Admin Palsu' },
      { jid: ADMIN1, phoneNumber: ADMIN1, isAdmin: true, displayName: 'Admin Satu' },
      { jid: ADMIN2, phoneNumber: ADMIN2, isAdmin: true, isSuperAdmin: true, displayName: 'Admin Dua' },
      { jid: ADMIN3, phoneNumber: ADMIN3, isAdmin: true, displayName: 'Admin Tiga' },
      { jid: BOT, phoneNumber: BOT, isAdmin: false, displayName: 'Celia' }
    ]
  }
}

function makeWa() {
  const sent = []
  const calls = []
  const wa = {
    sent,
    calls,
    isBot: (jid) => String(jid).startsWith('628999'),
    isBotAdmin: async () => false,
    send: async (jid, content) => {
      sent.push({ jid, content })
      calls.push(['send', jid, content])
      return { id: `S${sent.length}` }
    },
    kick: async (...args) => calls.push(['kick', ...args]),
    promote: async (...args) => calls.push(['promote', ...args]),
    demote: async (...args) => calls.push(['demote', ...args]),
    metadata: async () => makeMetadata()
  }
  return wa
}

test('rule awareness memakai aturan efektif dan admin hanya dari metadata', () => {
  const config = makeConfig()
  const metadata = makeMetadata()
  const settings = { rules: { links: 2 }, badWords: ['judi'] }
  const groupRules = {
    rules: { ...config.moderation.rules, ...settings.rules },
    allowedLinkDomains: config.moderation.allowedLinkDomains,
    badWords: settings.badWords,
    whitelist: [],
    groupAdminTools: 'owner+admin'
  }
  const ruleResult = ruleCheck(
    'promo judi https://spam.example.com',
    groupRules.rules,
    groupRules.badWords,
    groupRules.allowedLinkDomains
  )
  const violation = evaluateRuleViolations({ ruleResult, floodCount: 0, groupRules })
  assert.deepEqual(violation.violationTypes, ['link', 'bad_words'])
  assert.equal(violation.points, 3)
  assert.equal(violation.confidence, 0.85)
  assert.match(describeGroupRules(groupRules), /link=2/)
  assert.match(describeGroupRules(groupRules), /domain_diizinkan=contoh\.com/)

  const admins = verifiedAdminJids({ metadata, max: 2 })
  assert.deepEqual(
    admins.map((admin) => admin.jid),
    [ADMIN2, ADMIN1]
  )
  // Peserta dengan displayName "Owner Admin Palsu" tidak dianggap admin.
  assert.equal(admins.some((admin) => admin.jid === MEMBER), false)
})

test('laporan pelanggaran mengirim ke admin valid, tercatat audit, dan tidak menjalankan kick', async () => {
  const store = tempStore()
  try {
    const config = makeConfig()
    const metadata = makeMetadata()
    const wa = makeWa()
    const reporter = new GroupReporter({ store, config, wa, now: () => 10000 })
    const ruleResult = ruleCheck(
      'promo https://spam.example.com',
      config.moderation.rules,
      config.moderation.badWords,
      config.moderation.allowedLinkDomains
    )
    const result = await reporter.handleViolation({
      chatJid: 'g@g.us',
      senderJid: MEMBER,
      senderName: 'Member',
      text: 'promo https://spam.example.com',
      metadata,
      settings: { rules: config.moderation.rules, badWords: config.moderation.badWords },
      botIsAdmin: false,
      ruleResult,
      floodCount: 0,
      confidence: 0.85,
      sourceMemoryId: 101,
      messageId: 'WA-V1',
      at: 10000
    })
    assert.equal(result.sent, true)
    assert.equal(result.action, 'report_admin')
    assert.deepEqual(result.mentions, [ADMIN2, ADMIN1])
    assert.equal(wa.sent.length, 1)
    assert.equal(wa.sent[0].jid, 'g@g.us')
    assert.equal(wa.sent[0].content.mentions.includes(MEMBER), false)
    assert.equal(wa.sent[0].content.mentions.includes(BOT), false)
    assert.match(wa.sent[0].content.text, /^@6284444444444 @6283333333333 izin lapor/)
    assert.match(wa.sent[0].content.text, /Member \(6282222222222\)/)
    assert.match(wa.sent[0].content.text, /Keyakinan: 85%/)
    assert.match(wa.sent[0].content.text, /Pesan: "promo https/)
    assert.equal(wa.calls.some((call) => call[0] === 'kick'), false)
    assert.equal(wa.calls.some((call) => call[0] === 'promote'), false)
    assert.equal(wa.calls.some((call) => call[0] === 'demote'), false)

    const reports = store.listGroupReports({ chatJid: 'g@g.us' })
    assert.equal(reports.length, 1)
    assert.equal(reports[0].status, 'sent')
    assert.equal(reports[0].violation_type, 'link')
    assert.equal(reports[0].target_member_jid, MEMBER)
    assert.deepEqual(reports[0].admin_jids, [ADMIN2, ADMIN1])
    assert.equal(reports[0].source_message_id, 'WA-V1')
    assert.match(reports[0].reason, /link/i)
    const audit = store.recentAudit(10).find((row) => row.action === 'report-admin')
    assert.ok(audit)
    assert.equal(audit.actor, 'celia')
    assert.equal(audit.target, MEMBER)
    assert.equal(audit.group_jid, 'g@g.us')
  } finally {
    store.close()
  }
})

test('dedupe, cooldown anggota/grup, dan batas harian mencegah spam laporan', async () => {
  const store = tempStore()
  try {
    const config = makeConfig({ maxPerDay: 2 })
    const metadata = makeMetadata()
    const wa = makeWa()
    const reporter = new GroupReporter({ store, config, wa, now: () => 20000 })
    const ruleResult = ruleCheck(
      'promo https://spam.example.com',
      config.moderation.rules,
      config.moderation.badWords,
      config.moderation.allowedLinkDomains
    )
    const base = {
      chatJid: 'g@g.us',
      senderJid: MEMBER,
      senderName: 'Member',
      text: 'promo https://spam.example.com',
      metadata,
      botIsAdmin: false,
      ruleResult,
      floodCount: 0,
      confidence: 0.85
    }

    assert.equal(
      (await reporter.handleViolation({ ...base, messageId: 'WA-1', at: 20000 })).sent,
      true
    )
    const duplicate = await reporter.handleViolation({ ...base, messageId: 'WA-1', at: 20001 })
    assert.equal(duplicate.sent, false)
    assert.match(duplicate.reason, /duplikat/)

    const memberCooldown = await reporter.handleViolation({
      ...base,
      messageId: 'WA-2',
      at: 20100
    })
    assert.equal(memberCooldown.sent, false)
    assert.match(memberCooldown.reason, /cooldown laporan untuk anggota/)

    const groupCooldown = await reporter.handleViolation({
      ...base,
      senderJid: ADMIN3,
      senderName: 'Admin Tiga',
      messageId: 'WA-3',
      at: 20200
    })
    // ADMIN3 adalah admin → diabaikan sebelum cek cooldown.
    assert.equal(groupCooldown.sent, false)

    const otherMemberGroupCooldown = await reporter.handleViolation({
      ...base,
      senderJid: '6287777777777@s.whatsapp.net',
      senderName: 'Member Lain',
      messageId: 'WA-4',
      at: 20200
    })
    assert.equal(otherMemberGroupCooldown.sent, false)
    assert.match(otherMemberGroupCooldown.reason, /cooldown laporan untuk grup/)

    const second = await reporter.handleViolation({
      ...base,
      senderJid: '6287777777777@s.whatsapp.net',
      senderName: 'Member Lain',
      messageId: 'WA-5',
      at: 20401
    })
    assert.equal(second.sent, true)
    assert.equal(wa.sent.length, 2)

    const daily = await reporter.handleViolation({
      ...base,
      senderJid: '6288888888888@s.whatsapp.net',
      senderName: 'Member Tiga',
      messageId: 'WA-6',
      at: 21000
    })
    assert.equal(daily.sent, false)
    assert.match(daily.reason, /batas laporan harian/)
  } finally {
    store.close()
  }
})

test('false positive, admin, klaim owner dalam teks, dan kegagalan kirim ditangani benar', async () => {
  const store = tempStore()
  try {
    const config = makeConfig()
    const metadata = makeMetadata()
    const wa = makeWa()
    const reporter = new GroupReporter({ store, config, wa, now: () => 30000 })

    // Percakapan biasa bukan pelanggaran.
    const normalRule = ruleCheck('halo semua', config.moderation.rules, config.moderation.badWords, config.moderation.allowedLinkDomains)
    const normal = await reporter.handleViolation({
      chatJid: 'g@g.us',
      senderJid: MEMBER,
      senderName: 'Member',
      text: 'halo semua',
      metadata,
      botIsAdmin: false,
      ruleResult: normalRule,
      messageId: 'WA-N1',
      at: 30000
    })
    assert.equal(normal.sent, false)
    assert.match(normal.reason, /tidak ada pelanggaran/)
    assert.equal(wa.sent.length, 0)

    // Admin terverifikasi dikecualikan.
    const ruleResult = ruleCheck('promo https://spam.example.com', config.moderation.rules, config.moderation.badWords, config.moderation.allowedLinkDomains)
    const adminSender = await reporter.handleViolation({
      chatJid: 'g@g.us',
      senderJid: ADMIN1,
      senderName: 'Admin Satu',
      text: 'promo https://spam.example.com',
      metadata,
      botIsAdmin: false,
      ruleResult,
      messageId: 'WA-N2',
      at: 30001
    })
    assert.equal(adminSender.sent, false)
    assert.match(adminSender.reason, /admin/)

    // Kegagalan kirim dicatat sebagai failed + audit, tetap tidak throw.
    const failingWa = makeWa()
    failingWa.send = async () => {
      throw new Error('network down')
    }
    const failingReporter = new GroupReporter({
      store,
      config: makeConfig({ groupCooldownSec: 0, perMemberCooldownSec: 0 }),
      wa: failingWa,
      now: () => 31000
    })
    const failed = await failingReporter.handleViolation({
      chatJid: 'g@g.us',
      senderJid: MEMBER,
      senderName: 'Member',
      text: 'promo https://spam.example.com',
      metadata,
      botIsAdmin: false,
      ruleResult,
      messageId: 'WA-N3',
      at: 31000
    })
    assert.equal(failed.sent, false)
    assert.match(failed.error, /network down/)
    const failedReport = store
      .listGroupReports({ chatJid: 'g@g.us' })
      .find((row) => row.source_message_id === 'WA-N3')
    assert.equal(failedReport.status, 'failed')
    assert.ok(store.recentAudit(20).some((row) => row.action === 'report-admin' && /gagal kirim/.test(row.detail || '')))
  } finally {
    store.close()
  }
})

test('Moderator memicu laporan admin melalui reporter yang disuntikkan', async () => {
  const store = tempStore()
  try {
    const config = makeConfig()
    const metadata = makeMetadata()
    const wa = makeWa()
    const reporter = new GroupReporter({ store, config, wa, now: () => 40000 })
    const moderator = new Moderator({
      config,
      store,
      llm: { enabled: false },
      wa,
      recentProvider: () => [],
      reporter
    })
    await moderator.onGroupMessage({
      groupJid: 'g@g.us',
      senderJid: MEMBER,
      senderName: 'Member',
      text: 'promo https://spam.example.com',
      isGroupAdmin: false,
      metadata,
      quote: { key: { remoteJid: 'g@g.us', id: 'WA-M1', fromMe: false } }
    })
    assert.equal(wa.sent.length, 1)
    assert.match(wa.sent[0].content.text, /izin lapor/)
    assert.equal(
      store.listGroupReports({ chatJid: 'g@g.us' }).some((row) => row.status === 'sent'),
      true
    )
    // Moderator tidak dapat melakukan kick karena bot bukan admin; tidak ada bypass.
    assert.equal(wa.calls.some((call) => call[0] === 'kick'), false)
  } finally {
    store.close()
  }
})

test('feedback false positive menaikkan ambang keyakinan laporan berikutnya', async () => {
  const store = tempStore()
  try {
    const config = makeConfig({
      perMemberCooldownSec: 0,
      groupCooldownSec: 0,
      minConfidence: 0.7
    })
    const metadata = makeMetadata()
    const wa = makeWa()
    const reporter = new GroupReporter({ store, config, wa, now: () => 50000 })
    const ruleResult = ruleCheck(
      'promo https://spam.example.com',
      config.moderation.rules,
      config.moderation.badWords,
      config.moderation.allowedLinkDomains
    )
    const base = {
      chatJid: 'g@g.us',
      senderName: 'Member',
      text: 'promo https://spam.example.com',
      metadata,
      botIsAdmin: false,
      ruleResult,
      floodCount: 0,
      confidence: 0.85
    }
    const first = await reporter.handleViolation({
      ...base,
      senderJid: MEMBER,
      messageId: 'FP-1',
      at: 50000
    })
    const second = await reporter.handleViolation({
      ...base,
      senderJid: '6287777777777@s.whatsapp.net',
      messageId: 'FP-2',
      at: 50001
    })
    assert.equal(first.sent, true)
    assert.equal(second.sent, true)

    const reviewOne = reporter.recordFeedback({
      chatJid: 'g@g.us',
      reportId: first.report.id,
      accurate: false,
      note: 'salah orang',
      at: 50002
    })
    assert.equal(reviewOne.report.status, 'dismissed')
    const reviewTwo = reporter.recordFeedback({
      chatJid: 'g@g.us',
      reportId: second.report.id,
      accurate: false,
      note: 'bukan spam',
      at: 50003
    })
    assert.equal(reviewTwo.falsePositiveCount, 2)
    assert.equal(reviewTwo.nextMinConfidence, 0.8)

    const third = await reporter.handleViolation({
      ...base,
      senderJid: '6288888888888@s.whatsapp.net',
      messageId: 'FP-3',
      confidence: 0.78,
      at: 50004
    })
    assert.equal(third.sent, false)
    assert.match(third.reason, /confidence/)
    assert.ok(
      store.recentAudit(10).some((row) => row.action === 'report-admin-review')
    )
  } finally {
    store.close()
  }
})
