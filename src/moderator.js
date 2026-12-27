import { decideAction, FloodTracker, judgeMessage, ruleCheck } from './moderation.js'
import { canUseGroupAdminTools, describeRole, resolveRequesterRole } from './authz.js'
import { jidToPhone, mentionTag, nowSec, phoneToJid, sameUser } from './util.js'
import { error, log } from './log.js'
import { cidTag, redactSecrets, safeError } from './observability.js'

const WARN_TEMPLATES = [
  '⚠️ {tag} peringatan ({total}/{kickAt} poin): {reason}.\nKalau masih dilanggar, bisa dikeluarkan dari grup.',
  '⚠️ {tag} tolong diikuti aturan grup ya ({total}/{kickAt} poin): {reason}.\nBerikutnya bisa dikeluarkan.',
  '⚠️ {tag} ini peringatan ({total}/{kickAt} poin): {reason}. Mohon berhenti.'
]

export class Moderator {
  constructor({
    config,
    store,
    llm,
    wa,
    recentProvider = () => [],
    groupSettings = null,
    reporter = null
  }) {
    this.config = config
    this.store = store
    this.llm = llm
    this.wa = wa
    this.groupSettings = groupSettings
    this.recentProvider = recentProvider
    this.reporter = reporter
    this.flood = new FloodTracker({
      maxPerMinute: config.moderation.rules.maxMessagesPerMinute
    })
    this.lastCleanup = Date.now()
  }

  settingsFor(groupJid = null) {
    if (this.groupSettings?.get) {
      const settings = this.groupSettings.get(groupJid)
      return {
        ...settings,
        mode: settings.mode ?? this.config.mode,
        whitelist: settings.whitelist ?? this.config.moderation.whitelist,
        badWords: settings.badWords ?? this.config.moderation.badWords,
        groupAdminTools: settings.groupAdminTools ?? this.config.moderation.groupAdminTools,
        rules: settings.rules ?? this.config.moderation.rules,
        allowedLinkDomains:
          settings.allowedLinkDomains ?? this.config.moderation.allowedLinkDomains
      }
    }
    return {
      mode: this.config.mode,
      whitelist: this.config.moderation.whitelist,
      badWords: this.config.moderation.badWords,
      groupAdminTools: this.config.moderation.groupAdminTools,
      rules: this.config.moderation.rules,
      allowedLinkDomains: this.config.moderation.allowedLinkDomains
    }
  }

  getMode(groupJid = null) {
    return this.settingsFor(groupJid).mode
  }

  isExempt(senderJid, isGroupAdmin, chatJid = null) {
    const cfg = this.config.moderation
    const settings = this.settingsFor(chatJid)
    if (this.wa.isBot(senderJid)) return true
    if (cfg.exemptAdmins && isGroupAdmin) return true
    if (settings.whitelist.some((number) => sameUser(senderJid, number))) return true
    if (this.config.ownerNumbers.some((number) => sameUser(senderJid, number))) return true
    return false
  }

  /** Dipanggil untuk setiap pesan grup yang bukan dari pemilik akun. */
  async onGroupMessage({
    groupJid,
    senderJid,
    senderName,
    text,
    isGroupAdmin,
    metadata,
    quote = null,
    correlationId = null
  }) {
    const cfg = this.config.moderation
    const cid = cidTag(correlationId)
    const settings = this.settingsFor(groupJid)
    if (!cfg.enabled || !text) return
    if (this.isExempt(senderJid, isGroupAdmin, groupJid)) return

    // bersihkan state flood sesekali
    if (Date.now() - this.lastCleanup > 60000) {
      this.flood.cleanup()
      this.store.purgeExpiredStrikes()
      this.lastCleanup = Date.now()
    }

    const floodCount = this.flood.hit(`${groupJid}:${senderJid}`)
    const effectiveRules = settings.rules || cfg.rules
    const allowedLinkDomains = settings.allowedLinkDomains ?? cfg.allowedLinkDomains
    const rule = ruleCheck(text, effectiveRules, settings.badWords, allowedLinkDomains)

    let points = rule.points
    const reasons = [...rule.reasons]

    if (effectiveRules.flood && floodCount > effectiveRules.maxMessagesPerMinute) {
      points += effectiveRules.flood
      reasons.push(`flood (${floodCount} pesan dalam 1 menit)`)
    }

    const flagged = points > 0
    const shouldJudge =
      this.llm.enabled && (cfg.llmJudge === 'all' || (cfg.llmJudge === 'flagged' && flagged))

    if (shouldJudge) {
      const judge = await judgeMessage(this.llm, {
        text,
        senderName,
        groupName: metadata?.subject,
        groupJid: groupJid,
        recent: this.recentProvider(groupJid)
      })
      if (judge?.violation) {
        const judgePoints = Math.max(1, judge.severity)
        // jangan menumpuk poin aturan + penilaian untuk satu pesan yang sama
        points = Math.max(points, judgePoints)
        reasons.push(`dinilai moderator: ${judge.reason}`)
      }
    }

    if (points <= 0) return

    // Pelaporan otonom ke admin (hanya bila ada pelanggaran aturan yang
    // terverifikasi dan lolos dedupe/cooldown). Ini hanya mengirim pesan
    // laporan; tidak pernah mengeksekusi aksi administratif.
    if (this.reporter) {
      try {
        const botIsAdmin = await this.wa.isBotAdmin(groupJid).catch(() => false)
        await this.reporter.handleViolation({
          chatJid: groupJid,
          senderJid,
          senderName,
          text,
          metadata,
          settings,
          botIsAdmin,
          ruleResult: rule,
          floodCount,
          confidence: rule.points > 0 || floodCount > (effectiveRules.maxMessagesPerMinute || 0) ? 0.85 : 0.6,
          messageId: quote?.key?.id || null,
          correlationId
        })
      } catch (reportError) {
        error(`[lapor]${cid} Gagal mengirim laporan admin:`, safeError(reportError))
      }
    }

    // Sudah melewati ambang kick tapi aksi tidak akan dieksekusi otomatis
    // (dry-run/approve): berhenti menumpuk strike dan notifikasi.
    const priorTotal = this.store.activeStrikePoints(groupJid, senderJid)
    if (priorTotal >= cfg.kickAt && settings.mode !== 'auto') return

    const reasonText = [...new Set(reasons)].join('; ').slice(0, 250)
    this.store.addStrike({
      groupJid,
      memberJid: senderJid,
      points,
      reason: reasonText,
      expiryDays: cfg.strikeExpiryDays
    })

    const total = this.store.activeStrikePoints(groupJid, senderJid)
    const lastWarnAt = Number(this.store.getKV(`warn:${groupJid}:${senderJid}`) || 0)
    const action = decideAction({
      points: total,
      warnAt: cfg.warnAt,
      kickAt: cfg.kickAt,
      lastWarnAt,
      warnCooldownSec: cfg.warnCooldownMin * 60
    })

    log(`[moderasi]${cid} ${senderName} +${points} poin (total ${total}) -> ${action}: ${redactSecrets(reasonText, 250)}`)

    if (action === 'warn') {
      await this.warn({ groupJid, senderJid, total, reason: reasonText, quote, correlationId })
    } else if (action === 'kick') {
      await this.requestAction({
        groupJid,
        memberJid: senderJid,
        action: 'kick',
        reason: `strike ${total}/${cfg.kickAt}: ${reasonText}`,
        requestedBy: 'celia',
        source: 'auto',
        correlationId
      })
    }
  }

  async warn({ groupJid, senderJid, total, reason, quote = null, correlationId = null }) {
    const cid = cidTag(correlationId)
    // Peringatan hanya dikirim kalau bot benar-benar admin di grup.
    const botAdmin = await this.wa.isBotAdmin(groupJid).catch(() => false)
    if (!botAdmin) {
      log(`[moderasi]${cid} peringatan untuk ${jidToPhone(senderJid)} dilewati: bot bukan admin di ${groupJid}`)
      return
    }

    const cfg = this.config.moderation
    this.store.setKV(`warn:${groupJid}:${senderJid}`, String(nowSec()))
    const template = WARN_TEMPLATES[Math.floor(Math.random() * WARN_TEMPLATES.length)]
    const text = template
      .replaceAll('{tag}', mentionTag(senderJid))
      .replaceAll('{total}', String(total))
      .replaceAll('{kickAt}', String(cfg.kickAt))
      .replaceAll('{reason}', reason)

    await this.wa.send(groupJid, { text, mentions: [senderJid], quote })
    this.store.audit({
      groupJid,
      actor: 'celia',
      action: 'warn',
      target: senderJid,
      detail: reason
    })
  }

  /**
   * Verifikasi peminta aksi admin di sisi backend (bukan mengandalkan LLM).
   * `source: 'auto'` hanya untuk moderasi otomatis.
   */
  async authorizeRequester({ groupJid, requestedBy, source = 'agent' }) {
    if (source === 'auto') return { ok: true, role: 'system' }
    if (!requestedBy) return { ok: false, role: 'unknown' }

    const metadata = await this.wa.metadata?.(groupJid, { fresh: true }).catch(() => null)
    const role = resolveRequesterRole({
      metadata,
      senderJid: requestedBy,
      ownerNumbers: this.config.ownerNumbers
    })
    const settings = this.settingsFor(groupJid)
    return {
      ok: canUseGroupAdminTools(role, settings.groupAdminTools),
      role
    }
  }

  async #denyRequest({ groupJid, memberJid, action, reason, requestedBy, role }) {
    this.store.audit({
      groupJid,
      actor: requestedBy || 'unknown',
      action: `denied-${action}`,
      target: memberJid,
      detail: `peminta ${describeRole(role || 'unknown')}: ${reason}`
    })
    log(
      `[ditolak] ${action} ${jidToPhone(memberJid)} oleh ${jidToPhone(requestedBy)} (${describeRole(role)}): bukan owner/admin`
    )
    await this.notifyOwnersThrottled(
      `denied:${groupJid}:${requestedBy}:${action}`,
      `Permintaan ${action} untuk ${jidToPhone(memberJid)} di grup ${groupJid} ditolak: peminta ${describeRole(role || 'unknown')}, bukan owner/admin grup.`
    )
    return {
      ok: false,
      message: 'GAGAL: hanya owner atau admin grup yang boleh meminta aksi ini.'
    }
  }

  /**
   * Target yang tidak boleh ditindak lewat jalur apa pun (termasuk execute langsung).
   * @returns {string|null} alasan penolakan
   */
  targetGuard(groupJid, memberJid) {
    if (this.wa.isBot(memberJid)) return 'tidak bisa menindak akun bot sendiri.'
    if ((this.config.ownerNumbers || []).some((number) => sameUser(memberJid, number))) {
      return 'target adalah owner bot.'
    }
    const settings = this.settingsFor(groupJid)
    if ((settings.whitelist || []).some((number) => sameUser(memberJid, number))) {
      return 'target ada di whitelist moderasi.'
    }
    return null
  }

  /**
   * Jalankan aksi destruktif sesuai mode: dry-run (log saja),
   * approve (minta persetujuan owner), atau auto (langsung).
   */
  async requestAction({
    groupJid,
    memberJid,
    action,
    reason,
    requestedBy = 'celia',
    source = 'agent',
    correlationId = null,
    trustedOwner = false
  }) {
    const cid = cidTag(correlationId)
    const targetError = this.targetGuard(groupJid, memberJid)
    if (targetError) return { ok: false, message: `GAGAL: ${targetError}` }

    const auth = trustedOwner
      ? { ok: true, role: 'owner', trusted: true }
      : await this.authorizeRequester({ groupJid, requestedBy, source })
    if (!auth.ok) {
      return this.#denyRequest({ groupJid, memberJid, action, reason, requestedBy, role: auth.role })
    }

    const mode = this.getMode(groupJid)
    const auditActor = source === 'auto' ? 'celia' : requestedBy || 'unknown'

    if (mode === 'dry-run') {
      this.store.audit({
        groupJid,
        actor: auditActor,
        action: `would-${action}`,
        target: memberJid,
        detail: reason
      })
      log(`[dry-run]${cid} ${action} ${jidToPhone(memberJid)}: ${redactSecrets(reason, 250)}`)
      await this.notifyOwnersThrottled(
        `dryrun:${groupJid}:${memberJid}:${action}`,
        `[dry-run] Celia ingin ${action} ${jidToPhone(memberJid)} di grup ${groupJid}.\nAlasan: ${reason}`
      )
      return { ok: true, message: `Mode dry-run: aksi ${action} hanya dicatat, tidak dieksekusi.` }
    }

    if (mode === 'approve') {
      if (this.store.findPending(groupJid, memberJid, action)) {
        return { ok: true, message: 'Sudah ada permintaan persetujuan yang menunggu untuk member ini.' }
      }
      const id = this.store.createPending({ groupJid, memberJid, action, reason })
      this.store.audit({
        groupJid,
        actor: auditActor,
        action: `request-${action}`,
        target: memberJid,
        detail: `#${id} ${reason}`
      })
      await this.notifyOwners(
        `Celia mencatat aksi menunggu #${id}: ${action} ${jidToPhone(memberJid)} di grup ${groupJid}.\nAlasan: ${reason}\n(Mode approve: aksi tidak dieksekusi otomatis.)`
      )
      return { ok: true, message: `Menunggu persetujuan owner (#${id}).` }
    }

    return this.execute({
      groupJid,
      memberJid,
      action,
      reason,
      requestedBy,
      source,
      trustedOwner
    })
  }

  async execute({
    groupJid,
    memberJid,
    action,
    reason,
    requestedBy = 'celia',
    pendingId = null,
    source = 'agent',
    trustedOwner = false
  }) {
    const targetError = this.targetGuard(groupJid, memberJid)
    if (targetError) return { ok: false, message: `GAGAL: ${targetError}` }

    const auth = trustedOwner
      ? { ok: true, role: 'owner', trusted: true }
      : await this.authorizeRequester({ groupJid, requestedBy, source })
    if (!auth.ok) {
      return this.#denyRequest({ groupJid, memberJid, action, reason, requestedBy, role: auth.role })
    }

    const auditActor = source === 'auto' ? 'celia' : requestedBy || 'unknown'
    const mode = this.getMode(groupJid)
    if (!trustedOwner && mode !== 'auto') {
      this.store.audit({
        groupJid,
        actor: auditActor,
        action: `denied-${action}`,
        target: memberJid,
        detail: `eksekusi langsung ditolak: mode moderasi "${mode}" (butuh alur persetujuan)`
      })
      return {
        ok: false,
        message: `GAGAL: mode moderasi "${mode}" tidak mengizinkan eksekusi langsung.`
      }
    }

    if (pendingId != null) {
      const pending = this.store.getPending?.(pendingId)
      if (
        !pending ||
        pending.status !== 'pending' ||
        pending.group_jid !== groupJid ||
        pending.member_jid !== memberJid ||
        pending.action !== action
      ) {
        this.store.audit({
          groupJid,
          actor: auditActor,
          action: `denied-${action}`,
          target: memberJid,
          detail: `pending action #${pendingId} tidak valid atau sudah selesai`
        })
        return { ok: false, message: 'GAGAL: permintaan persetujuan tidak valid.' }
      }
    }

    const cfg = this.config.moderation

    if (action === 'warn') {
      const botAdmin = await this.wa.isBotAdmin(groupJid).catch(() => false)
      if (!botAdmin) return { ok: false, message: 'Gagal: akun bot bukan admin grup.' }
      const total = Number(this.store.activeStrikePoints?.(groupJid, memberJid) || 0) + 1
      await this.warn({
        groupJid,
        senderJid: memberJid,
        total,
        reason
      })
      if (pendingId) this.store.resolvePending(pendingId, 'approved')
      return { ok: true, message: 'Peringatan dikirim.' }
    }

    if (action === 'kick') {
      const recentKicks = this.store.countActionsSince(nowSec() - 3600, ['kick'])
      if (recentKicks >= cfg.maxActionsPerHour) {
        await this.notifyOwnersThrottled(
          `ratelimit:${groupJid}`,
          `Batas ${cfg.maxActionsPerHour} kick/jam tercapai. Aksi untuk ${jidToPhone(memberJid)} dilewati.`
        )
        return { ok: false, message: 'Rate limit aksi tercapai, coba lagi nanti.' }
      }

      const botAdmin = await this.wa.isBotAdmin(groupJid).catch(() => false)
      if (!botAdmin) {
        await this.notifyOwnersThrottled(
          `noadmin:${groupJid}`,
          `Gagal kick ${jidToPhone(memberJid)}: akun bot bukan admin di grup ${groupJid}.`
        )
        return { ok: false, message: 'Gagal: akun bot bukan admin grup.' }
      }

      await this.wa.kick(groupJid, memberJid)
      this.store.clearStrikes(groupJid, memberJid)
      this.store.audit({
        groupJid,
        actor: requestedBy,
        action: 'kick',
        target: memberJid,
        detail: reason
      })
      await this.wa
        .send(groupJid, {
          text: `${mentionTag(memberJid)} dikeluarkan dari grup.\nAlasan: ${reason}`,
          mentions: [memberJid]
        })
        .catch((e) => error('Gagal mengirim pesan kick:', safeError(e)))

      if (pendingId) this.store.resolvePending(pendingId, 'approved')
      return { ok: true, message: `Member ${jidToPhone(memberJid)} dikeluarkan.` }
    }

    if (action === 'promote' || action === 'demote') {
      const botAdmin = await this.wa.isBotAdmin(groupJid).catch(() => false)
      if (!botAdmin) return { ok: false, message: 'Gagal: akun bot bukan admin grup.' }
      await this.wa[action](groupJid, memberJid)
      this.store.audit({
        groupJid,
        actor: requestedBy,
        action,
        target: memberJid,
        detail: reason || null
      })
      if (pendingId) this.store.resolvePending(pendingId, 'approved')
      return { ok: true, message: `Member ${jidToPhone(memberJid)} berhasil di-${action}.` }
    }

    return { ok: false, message: `Aksi tidak dikenal: ${action}` }
  }

  /**
   * Aksi admin yang dimulai dari dashboard owner (token sudah terverifikasi).
   * Tetap menghormati mode moderasi dan targetGuard.
   */
  async ownerAction({
    groupJid,
    memberJid,
    action,
    reason,
    correlationId = null,
    actor = 'dashboard-owner'
  }) {
    if (!['kick', 'promote', 'demote'].includes(action)) {
      return { ok: false, message: `Aksi tidak dikenal: ${action}` }
    }
    return this.requestAction({
      groupJid,
      memberJid,
      action,
      reason: String(reason || '').slice(0, 200) || `diminta lewat dashboard oleh ${actor}`,
      requestedBy: actor,
      source: 'agent',
      correlationId,
      trustedOwner: true
    })
  }

  /**
   * Setujui aksi pending (mode approve) lalu eksekusi lewat jalur terotorisasi owner.
   */
  async approvePending({ pendingId, actor = 'dashboard-owner' }) {
    const pending = this.store.getPending?.(Number(pendingId))
    if (!pending || pending.status !== 'pending') {
      return { ok: false, message: 'GAGAL: permintaan persetujuan tidak ditemukan atau sudah selesai.' }
    }
    this.store.audit?.({
      groupJid: pending.group_jid,
      actor,
      action: `approve-${pending.action}`,
      target: pending.member_jid,
      detail: `#${pending.id} ${pending.reason || ''}`.slice(0, 300)
    })
    return this.execute({
      groupJid: pending.group_jid,
      memberJid: pending.member_jid,
      action: pending.action,
      reason: pending.reason || 'disetujui lewat dashboard',
      requestedBy: actor,
      pendingId: pending.id,
      trustedOwner: true
    })
  }

  /** Tolak aksi pending tanpa mengeksekusi apa pun. */
  async rejectPending({ pendingId, actor = 'dashboard-owner', note = null }) {
    const pending = this.store.getPending?.(Number(pendingId))
    if (!pending || pending.status !== 'pending') {
      return { ok: false, message: 'GAGAL: permintaan persetujuan tidak ditemukan atau sudah selesai.' }
    }
    const changed = this.store.resolvePending?.(pending.id, 'rejected') || 0
    this.store.audit?.({
      groupJid: pending.group_jid,
      actor,
      action: `reject-${pending.action}`,
      target: pending.member_jid,
      detail: `#${pending.id} ${note || pending.reason || ''}`.slice(0, 300)
    })
    return {
      ok: changed > 0,
      message: changed > 0 ? `Permintaan #${pending.id} ditolak.` : 'GAGAL: permintaan tidak dapat ditolak.'
    }
  }

  async notifyOwners(text) {
    if (!this.config.ownerNumbers.length) {
      log(`[owner] ${redactSecrets(text, 300)}`)
      return
    }
    for (const owner of this.config.ownerNumbers) {
      await this.wa
        .send(phoneToJid(owner), { text })
        .catch((e) => error(`Gagal mengirim notifikasi ke owner ${owner}:`, safeError(e)))
    }
  }

  /** Notifikasi owner dengan cooldown agar tidak spam saat flood. */
  async notifyOwnersThrottled(key, text, cooldownSec = 600) {
    const kvKey = `notify:${key}`
    const last = Number(this.store.getKV(kvKey) || 0)
    if (nowSec() - last < cooldownSec) return false
    this.store.setKV(kvKey, String(nowSec()))
    await this.notifyOwners(text)
    return true
  }
}
