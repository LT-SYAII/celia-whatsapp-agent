/**
 * Autonomous admin reporting untuk pelanggaran aturan grup.
 *
 * Batas penting:
 * - Hanya melaporkan (kirim pesan ke admin yang valid dari metadata).
 * - Tidak pernah kick/promote/demote/mengubah konfigurasi; aksi administratif
 *   tetap melalui Moderator + authz.js + approval workflow.
 * - Dedupe berdasarkan pesan sumber + jenis pelanggaran, cooldown per anggota
 *   dan grup, serta batas harian mencegah spam laporan.
 */

import { createHash } from 'node:crypto'
import { jidToPhone, nowSec, sameUser } from '../util.js'
import { log } from '../log.js'
import { cidTag, redactSecrets, safeError } from '../observability.js'
import { resolveRequesterRole } from '../authz.js'
import {
  evaluateRuleViolations,
  resolveGroupRules,
  verifiedAdminJids
} from './rule-awareness.js'

const DEFAULT_SETTINGS = Object.freeze({
  enabled: true,
  onlyWhenNotAdmin: true,
  perMemberCooldownSec: 1800,
  groupCooldownSec: 300,
  maxPerDay: 5,
  maxAdminsToMention: 2,
  minConfidence: 0.7
})

function clampConfidence(value, fallback = 0.85) {
  const num = Number(value)
  if (!Number.isFinite(num)) return fallback
  return Math.max(0, Math.min(1, Math.round(num * 100) / 100))
}

function sourceKeyFor({ messageId, sourceMemoryId, text }) {
  if (messageId) return String(messageId)
  if (sourceMemoryId != null) return `mem:${sourceMemoryId}`
  const hash = createHash('sha256').update(String(text || '')).digest('hex').slice(0, 16)
  return `txt:${hash}`
}

function safeTargetLabel(senderName, senderJid) {
  const name = String(senderName || '').trim()
  const phone = jidToPhone(senderJid)
  return name ? `${name} (${phone})` : phone
}

export class GroupReporter {
  constructor({ store, config = null, wa = null, now = () => nowSec() } = {}) {
    if (!store) throw new Error('GroupReporter membutuhkan Store')
    this.store = store
    this.config = config
    this.wa = wa
    this.now = now
  }

  get settings() {
    return {
      ...DEFAULT_SETTINGS,
      ...(this.config?.moderation?.adminReporting || {})
    }
  }

  /**
   * Evaluasi apakah pelanggaran perlu dilaporkan ke admin (tanpa mengirim).
   */
  decide({
    chatJid,
    senderJid,
    senderName = null,
    text = '',
    metadata = null,
    settings = null,
    botIsAdmin = true,
    ruleResult = null,
    floodCount = 0,
    confidence = 0.85,
    sourceMemoryId = null,
    messageId = null,
    at = this.now()
  } = {}) {
    const base = { shouldReport: false, action: 'observe', reason: '', admins: [] }
    if (this.settings.enabled === false) {
      return { ...base, reason: 'pelaporan admin nonaktif' }
    }
    const groupRules = resolveGroupRules({ config: this.config, settings })
    const violation = evaluateRuleViolations({ ruleResult, floodCount, groupRules })
    if (!violation.violationTypes.length) {
      return { ...base, reason: 'tidak ada pelanggaran aturan yang terverifikasi' }
    }

    const role = resolveRequesterRole({
      metadata,
      senderJid,
      ownerNumbers: this.config?.ownerNumbers || []
    })
    if (role === 'owner' || role === 'admin') {
      return { ...base, reason: `pengirim adalah ${role} (dikecualikan)` }
    }
    if ((groupRules.whitelist || []).some((number) => sameUser(senderJid, number))) {
      return { ...base, reason: 'pengirim ada di whitelist moderasi' }
    }
    if (this.settings.onlyWhenNotAdmin !== false && botIsAdmin === true) {
      return { ...base, reason: 'bot sudah admin; moderasi standar menangani pelanggaran' }
    }

    const admins = verifiedAdminJids({
      metadata,
      max: this.settings.maxAdminsToMention,
      isBot: this.wa?.isBot || null
    })
    if (!admins.length) {
      return { ...base, reason: 'tidak ada admin terverifikasi di metadata grup' }
    }

    const finalConfidence = clampConfidence(confidence, 0.85)
    // Evaluasi strategi deteksi: bila laporan sebelumnya berkali-kali ditandai
    // false positive, Celia menaikkan ambang keyakinan sebelum melapor lagi.
    const dismissedCount = this.store
      .listGroupReports({ chatJid, statuses: ['dismissed'], limit: 100 })
      .length
    const adjustedMinConfidence = Math.min(
      0.95,
      Math.round(
        (Number(this.settings.minConfidence || 0.7) + (dismissedCount >= 2 ? 0.1 : 0)) * 100
      ) / 100
    )
    if (finalConfidence < adjustedMinConfidence) {
      return { ...base, reason: 'confidence di bawah ambang laporan' }
    }

    const sourceKey = sourceKeyFor({ messageId, sourceMemoryId, text })
    const violationType = violation.violationTypes.join('+')
    const reports = this.store.listGroupReports({ chatJid, limit: 500 })
    const sentReports = reports.filter((row) => row.status === 'sent')
    if (
      sentReports.some(
        (row) => row.source_message_id === sourceKey && row.violation_type === violationType
      )
    ) {
      return { ...base, reason: 'laporan duplikat untuk pesan sumber yang sama' }
    }
    if (
      sentReports.some(
        (row) =>
          String(row.target_member_jid || '').toLowerCase() === String(senderJid).toLowerCase() &&
          Number(row.created_at) > at - Number(this.settings.perMemberCooldownSec || 0)
      )
    ) {
      return { ...base, reason: 'cooldown laporan untuk anggota ini' }
    }
    if (
      sentReports.some(
        (row) => Number(row.created_at) > at - Number(this.settings.groupCooldownSec || 0)
      )
    ) {
      return { ...base, reason: 'cooldown laporan untuk grup ini' }
    }
    const lastDay = sentReports.filter((row) => Number(row.created_at) >= at - 86400)
    if (lastDay.length >= Number(this.settings.maxPerDay || 5)) {
      return { ...base, reason: 'batas laporan harian tercapai' }
    }

    return {
      shouldReport: true,
      action: 'report_admin',
      reason: violation.reasons.join('; '),
      admins,
      violationTypes: violation.violationTypes,
      violationType,
      confidence: finalConfidence,
      sourceKey,
      groupRules
    }
  }

  /**
   * Evaluasi lalu kirim laporan ke admin terverifikasi bila memenuhi syarat.
   * Mengembalikan keputusan + record `group_reports` yang tersimpan.
   */
  async handleViolation(input = {}) {
    const chatJid = String(input.chatJid || '').trim()
    if (!chatJid) throw new Error('chatJid wajib diisi')
    const cid = cidTag(input.correlationId || null)
    const decision = this.decide(input)
    if (!decision.shouldReport) {
      return { ...decision, sent: false, report: null }
    }

    const {
      senderJid,
      senderName = null,
      text = '',
      metadata = null,
      sourceMemoryId = null,
      messageId = null,
      at = this.now()
    } = input
    const adminHandles = decision.admins.map((admin) => `@${jidToPhone(admin.jid)}`)
    const mentions = decision.admins.map((admin) => admin.jid)
    const reasonText = decision.reason || decision.violationTypes.join(', ')
    const excerpt = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 120)
    const targetLabel = safeTargetLabel(senderName, senderJid)
    const confidencePct = Math.round(decision.confidence * 100)
    const message = [
      `${adminHandles.join(' ')} izin lapor. Sepertinya ada pesan dari ${targetLabel} yang melanggar aturan grup: ${reasonText}.`,
      excerpt ? `Pesan: "${excerpt}"` : '',
      `Keyakinan: ${confidencePct}%.`
    ]
      .filter(Boolean)
      .join('\n')

    let sent = false
    let sendError = null
    if (typeof this.wa?.send === 'function') {
      try {
        await this.wa.send(chatJid, { text: message, mentions })
        sent = true
      } catch (error) {
        sendError = error
      }
    } else {
      sendError = new Error('wa.send tidak tersedia')
    }

    let validSourceMemoryId = null
    if (sourceMemoryId != null) {
      const sourceRow = this.store.getMemoryById?.(sourceMemoryId)
      if (sourceRow && sourceRow.chat_jid === chatJid) {
        validSourceMemoryId = Number(sourceRow.id)
      }
    }

    const report = this.store.insertGroupReport({
      chatJid,
      sourceMemoryId: validSourceMemoryId,
      sourceMessageId: decision.sourceKey,
      targetMemberJid: senderJid,
      violationType: decision.violationType,
      reason: reasonText,
      excerpt,
      confidence: decision.confidence,
      adminJids: mentions,
      message,
      status: sent ? 'sent' : 'failed',
      at
    })
    this.store.audit?.({
      groupJid: chatJid,
      actor: 'celia',
      action: 'report-admin',
      target: senderJid,
      detail: redactSecrets(
        `${decision.violationType}: ${reasonText}${sendError ? `; gagal kirim: ${safeError(sendError)}` : ''}`,
        300
      )
    })
    log(
      `[lapor]${cid} ${chatJid}: ${decision.violationType} dari ${jidToPhone(senderJid)} -> ${
        sent ? 'terkirim ke admin' : `gagal (${sendError ? safeError(sendError) : '-'})`
      }`
    )
    return {
      ...decision,
      sent,
      error: sendError ? safeError(sendError) : null,
      report,
      message,
      mentions
    }
  }

  /**
   * Umpan balik apakah laporan sebelumnya akurat. Laporan yang salah tidak
   * menghapus riwayat; status berubah menjadi `dismissed` dan ambang
   * keyakinan pelaporan naik bila false positive berulang.
   */
  recordFeedback({ chatJid, reportId, accurate, note = null, at = this.now() } = {}) {
    const report = this.store.getGroupReport?.(reportId)
    if (!report || report.chat_jid !== chatJid) return null
    const status = accurate ? 'confirmed' : 'dismissed'
    this.store.updateGroupReport(reportId, { status })
    this.store.audit?.({
      groupJid: chatJid,
      actor: 'celia',
      action: 'report-admin-review',
      target: report.target_member_jid,
      detail: `${accurate ? 'akurat' : 'false-positive'}${note ? `: ${note}` : ''}`.slice(0, 300),
      at
    })
    const dismissedCount = this.store.listGroupReports({
      chatJid,
      statuses: ['dismissed'],
      limit: 100
    }).length
    return {
      report: this.store.getGroupReport(reportId),
      falsePositiveCount: dismissedCount,
      nextMinConfidence: Math.min(
        0.95,
        Math.round(
          (Number(this.settings.minConfidence || 0.7) + (dismissedCount >= 2 ? 0.1 : 0)) * 100
        ) / 100
      )
    }
  }
}
