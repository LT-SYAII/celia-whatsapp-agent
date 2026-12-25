/**
 * Autonomous Mind tick.
 *
 * Dijalankan periodik oleh index.js (timer ter-unref) untuk menjaga Celia
 * tetap otonom tanpa loop tak terkendali:
 * - review pembelajaran/strategi dari refleksi yang sudah tersimpan
 * - meninjau konflik memori dan data kedaluwarsa
 * - memulai inisiatif sosial secara kontekstual dengan rate limit persisten
 *
 * Semua batas/lease berasal dari LearningScheduler dan tabel SQLite, sehingga
 * aman terhadap restart dan eksekusi ganda.
 */

import { nowSec } from '../util.js'
import { log } from '../log.js'
import { cidTag, durationMs, newCorrelationId, redactSecrets, safeError } from '../observability.js'
import { evaluateGroupAccess } from '../group-access.js'
import { membersFromMetadata } from '../group/context.js'
import { LEARNING_JOBS } from '../learning/scheduler.js'

export class AutonomousMind {
  constructor({
    store,
    config,
    discussion,
    groupSettings = null,
    initiative = null,
    governance = null,
    send = null,
    now = () => nowSec()
  } = {}) {
    if (!store) throw new Error('AutonomousMind membutuhkan Store')
    this.store = store
    this.config = config
    this.discussion = discussion
    this.groupSettings = groupSettings
    this.initiative = initiative || discussion?.initiative || null
    this.governance = governance || discussion?.selfGovernance || null
    this.send = send
    this.now = now
    this.running = false
  }

  /**
   * Satu siklus terbatas: review chat yang punya aktivitas terbaru, lalu
   * pertimbangkan inisiatif sosial maksimal `maxCandidatesPerTick`.
   */
  async tick() {
    if (this.running) return { ran: false, reason: 'already_running' }
    this.running = true
    try {
      const now = this.now()
      this.store.expireGoals?.(now)
      this.store.expireAdaptiveKnowledge?.(now)
      const retentionDays = Number(this.config?.persona?.learning?.retentionDays) || 90
      const prunedKnowledge = this.store.pruneAdaptiveKnowledge?.(
        now - retentionDays * 86400
      ) || 0

      const chatJids =
        this.store.listRecentChatJids?.(now - 7 * 86400, 30) || []
      let initiatives = 0
      const maxInitiatives = Math.max(
        1,
        Math.min(5, Number(this.initiative?.settings?.maxCandidatesPerTick) || 3)
      )
      const reviewResults = []

      for (const chatJid of chatJids.slice(0, 10)) {
        if (!this.governance) continue
        const members = this.store.listReflectionMembers?.(chatJid) || []
        for (const memberJid of members.slice(0, 5)) {
          const reviewStarted = Date.now()
          const reviewCid = newCorrelationId()
          const tag = cidTag(reviewCid)
          try {
            const reviewed = await this.governance.maybeReview({ chatJid, memberJid, at: now })
            if (reviewed?.ran) {
              reviewResults.push({ chatJid, memberJid, result: reviewed.result })
              const strategy = reviewed.result?.strategy || null
              log(
                `[strategi]${tag} ${chatJid}: status=reviewed strategi=${
                  strategy?.strategy_key || '-'
                } status_strategi=${strategy?.status || '-'} goal=${
                  reviewed.result?.goal ? 'ya' : 'tidak'
                } durasi=${durationMs(reviewStarted)}ms`
              )
            } else if (reviewed?.reason) {
              log(`[strategi]${tag} ${chatJid}: status=lewati alasan=${reviewed.reason}`)
            }
          } catch (error) {
            log(`[otonomi]${tag} review gagal di ${chatJid}: ${safeError(error)}`)
          }
        }
      }

      const selfStates = []
      for (const chatJid of chatJids.slice(0, 10)) {
        try {
          const state = this.discussion?.selfState?.refresh({ chatJid, at: now })
          if (state) selfStates.push(state)
        } catch (error) {
          log(`[otonomi] gagal memperbarui keadaan diri di ${chatJid}: ${safeError(error)}`)
        }
      }

      let socialExtractions = 0
      if (this.discussion?.socialExtractor?.enabled) {
        for (const chatJid of chatJids.slice(0, 3)) {
          try {
            const extraction = await this.discussion.socialExtractor.maybeExtract({
              chatJid,
              correlationId: newCorrelationId()
            })
            if (extraction?.ran) socialExtractions += 1
          } catch (error) {
            log(`[sosial] ekstraksi gagal di ${chatJid}: ${safeError(error)}`)
          }
        }
      }

      for (const chatJid of chatJids) {
        if (initiatives >= maxInitiatives) break
        if (!this.initiative) break
        const isGroup = chatJid.endsWith('@g.us')
        const access = evaluateGroupAccess({
          chatJid,
          isGroup,
          accessMode: this.config?.groups?.accessMode,
          allowList: this.config?.groups?.allowList,
          blockList: this.config?.groups?.blockList
        })
        const accessTag = newCorrelationId()
        const accessCid = cidTag(accessTag)
        if (!access.canInitiate) {
          log(
            `[inisiatif]${accessCid} ${chatJid}: status=lewati alasan=akses:${access.reason}`
          )
          continue
        }
        const started = Date.now()
        const initiativeCid = newCorrelationId()
        const tag = cidTag(initiativeCid)
        try {
          const sent = await this.#maybeInitiate({
            chatJid,
            isGroup,
            access,
            at: now,
            correlationId: initiativeCid
          })
          if (sent) initiatives += 1
          log(
            `[inisiatif]${tag} ${chatJid}: status=${sent ? 'terkirim' : 'tidak_terkirim'} durasi=${durationMs(started)}ms`
          )
        } catch (error) {
          log(`[inisiatif]${tag} gagal di ${chatJid}: ${safeError(error)}`)
        }
      }

      return {
        ran: true,
        chats: chatJids.length,
        initiatives,
        reviews: reviewResults.length,
        selfStates: selfStates.length,
        socialExtractions,
        prunedKnowledge
      }
    } finally {
      this.running = false
    }
  }

  async #maybeInitiate({ chatJid, isGroup, access, at, correlationId = null }) {
    if (!this.discussion || !this.send) return false
    const cid = cidTag(correlationId)
    const firstCheck = this.initiative.evaluate({ chatJid, isGroup, access, at })
    if (!firstCheck.shouldInitiate) {
      log(
        `[inisiatif]${cid} ${chatJid}: status=lewati alasan=${redactSecrets(
          firstCheck.reason || 'tidak_ada_alasan',
          100
        )}`
      )
      return false
    }

    const scheduler = this.discussion.learning?.scheduler || null
    const run = async () => {
      // Evaluasi ulang di dalam lease agar tidak ada pengiriman ganda.
      const assessment = this.initiative.evaluate({
        chatJid,
        isGroup,
        access,
        at: this.now()
      })
      if (!assessment.shouldInitiate) {
        log(
          `[inisiatif]${cid} ${chatJid}: status=lewati alasan=${redactSecrets(
            assessment.reason || 'tidak_ada_alasan',
            100
          )}`
        )
        return { sent: false, reason: assessment.reason }
      }

      const settings = isGroup ? this.groupSettings?.get?.(chatJid) : null
      const mode = settings?.mode || this.config.mode || 'dry-run'
      const metadata = isGroup
        ? await this.discussion.wa?.metadata?.(chatJid).catch(() => null)
        : null
      const groupMembers = isGroup ? membersFromMetadata(metadata) : []
      const groupDescription = isGroup ? metadata?.desc || '' : ''
      const reply = await this.discussion.generateReply({
        chatJid,
        correlationId,
        groupName: isGroup ? metadata?.subject || undefined : undefined,
        senderName: assessment.memberName || 'anggota',
        senderJid: assessment.memberJid,
        tools: [],
        allowSkip: true,
        isReplyToBot: false,
        quotedText: '',
        situation: '',
        isGroup,
        mentioned: false,
        repliedToBot: false,
        senderRole: 'member',
        canUseAdminTools: false,
        mode,
        groupMembers,
        groupDescription,
        groupSettings: settings,
        initiative: assessment
      })
      if (!reply) {
        this.initiative.record({
          chatJid,
          memberJid: assessment.memberJid,
          kind: assessment.kind,
          reason: assessment.reason,
          message: null,
          status: 'skipped',
          at: this.now()
        })
        log(
          `[inisiatif]${cid} ${chatJid}: status=skip alasan=cognitive_skip jenis=${assessment.kind}`
        )
        return { sent: false, reason: 'cognitive_skip' }
      }

      try {
        const sent = await this.send(chatJid, { text: reply })
        this.discussion.record(chatJid, {
          id: sent?.id || undefined,
          name: this.config.botName,
          text: reply,
          senderJid: this.discussion.wa?.botJid
        })
      } catch (error) {
        this.initiative.record({
          chatJid,
          memberJid: assessment.memberJid,
          kind: assessment.kind,
          reason: assessment.reason,
          message: reply,
          status: 'failed',
          at: this.now()
        })
        log(`[inisiatif]${cid} ${chatJid}: status=gagal alasan=kirim:${safeError(error)}`)
        throw error
      }

      this.initiative.record({
        chatJid,
        memberJid: assessment.memberJid,
        kind: assessment.kind,
        reason: assessment.reason,
        message: reply,
        status: 'sent',
        at: this.now()
      })
      log(
        `[inisiatif]${cid} ${chatJid}: status=terkirim jenis=${assessment.kind} alasan=${redactSecrets(
          assessment.reason || '',
          100
        )}`
      )
      return { sent: true }
    }

    if (scheduler) {
      const result = await scheduler.runExclusive(
        {
          job: LEARNING_JOBS.SOCIAL_INITIATIVE,
          chatJid,
          leaseSec: 120,
          timeoutMs: Math.max(20000, Number(this.discussion.config?.llm?.timeoutMs) || 60000),
          minIntervalSec: Number(this.initiative.settings.minGapSec) || 3600
        },
        run
      )
      return Boolean(result?.ran && result?.result?.sent)
    }
    const result = await run()
    return Boolean(result?.sent)
  }
}
