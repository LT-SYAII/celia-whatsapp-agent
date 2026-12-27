/**
 * Learning service: menghubungkan SemanticExtractor, AdaptivePreferences,
 * KnowledgeConsolidator, dan LearningScheduler untuk job per anggota.
 *
 * Semua trigger berbasis cursor persisten di `learning_state`; tidak ada
 * counter RAM yang menentukan apakah learning jalan atau tidak.
 */

import { nowSec } from '../util.js'
import { log } from '../log.js'
import { cidTag, newCorrelationId, redactSecrets } from '../observability.js'
import { SemanticExtractor } from './extractor.js'
import { AdaptivePreferences } from './preferences.js'
import { KnowledgeConsolidator } from './consolidation.js'
import {
  LEARNING_JOBS,
  LearningScheduler,
  canUseLearningStore
} from './scheduler.js'

export class LearningService {
  constructor({
    store,
    llm = null,
    config = null,
    now = () => nowSec(),
    scheduler = null,
    extractor = null,
    preferences = null,
    consolidator = null
  } = {}) {
    if (!store) throw new Error('LearningService membutuhkan Store')
    this.store = store
    this.llm = llm
    this.config = config
    this.now = now
    this.scheduler =
      scheduler ||
      new LearningScheduler({
        store,
        config,
        now
      })
    this.extractor =
      extractor ||
      new SemanticExtractor({
        llm,
        config,
        now
      })
    this.preferences =
      preferences ||
      new AdaptivePreferences({
        store,
        config,
        now
      })
    this.consolidator =
      consolidator ||
      new KnowledgeConsolidator({
        store,
        preferences: this.preferences,
        config,
        now
      })
  }

  get batchSize() {
    const settings = this.config?.persona?.learning || {}
    return Math.max(1, Math.min(100, Number(settings.batchSize) || 30))
  }

  get profileEvery() {
    return Math.max(1, Number(this.config?.persona?.profileEvery) || 40)
  }

  get summarizeEvery() {
    return Math.max(1, Number(this.config?.persona?.summarizeEvery) || 40)
  }

  get timeoutMs() {
    const settings = this.config?.persona?.learning || {}
    return Math.max(1000, Number(settings.timeoutMs) || 20000)
  }

  get leaseSec() {
    const settings = this.config?.persona?.learning || {}
    return Math.max(5, Number(settings.leaseSec) || 120)
  }

  get retryBackoffSec() {
    const settings = this.config?.persona?.learning || {}
    const selfLearn = this.config?.persona?.selfLearn || {}
    return Math.max(
      0,
      Number(settings.retryBackoffSec ?? selfLearn.retryBackoffSec ?? 30)
    )
  }

  /** Apakah batch pesan anggota ini sudah mencapai ambang profil. */
  hasPendingProfile({ chatJid, memberJid }) {
    if (!chatJid || !memberJid) return false
    const cursor = this.scheduler.cursor({
      job: LEARNING_JOBS.PROFILE,
      chatJid,
      memberJid
    })
    return this.store.countMemberMemoriesAfter(chatJid, memberJid, cursor) >= this.profileEvery
  }

  /** Apakah batch ringkasan chat ini sudah mencapai ambang. */
  hasPendingSummary({ chatJid }) {
    if (!chatJid) return false
    const summary = this.store.getSummary(chatJid)
    const after = Number(summary?.last_memory_id || 0)
    return this.store.countMemoriesAfter(chatJid, after) >= this.summarizeEvery
  }

  /**
   * Jalankan pembelajaran terstruktur untuk satu anggota secara eksklusif.
   * Jika provider gagal / output schema invalid, cursor tidak maju dan job
   * dijadwalkan ulang (retry aman).
   */
  async learnMember({ chatJid, memberJid, memberName = null, correlationId = null } = {}) {
    const cid = cidTag(correlationId || newCorrelationId())
    return this.scheduler.runExclusive(
      {
        job: LEARNING_JOBS.PROFILE,
        chatJid,
        memberJid,
        leaseSec: this.leaseSec,
        timeoutMs: this.timeoutMs,
        minIntervalSec: 0
      },
      async ({ now }) => {
        const cursor = this.scheduler.cursor({
          job: LEARNING_JOBS.PROFILE,
          chatJid,
          memberJid
        })
        const messages = this.store.memberMemoriesAfter(
          chatJid,
          memberJid,
          cursor,
          this.batchSize
        )
        if (!messages.length) return { cursor, extracted: 0, saved: 0 }

        const extraction = await this.extractor.extract({
          chatJid,
          memberJid,
          memberName,
          messages
        })
        if (extraction.providerFailed) {
          throw new Error(extraction.error || 'Ekstraksi semantik gagal')
        }
        if (extraction.rejected.some((entry) => entry.index === -1)) {
          throw new Error('Output ekstraksi tidak valid')
        }

        // Hormati penghapusan chat yang terjadi selama panggilan LLM berjalan.
        const lease = this.store.getLearningState(
          LEARNING_JOBS.PROFILE,
          chatJid,
          memberJid
        )
        if (!lease || lease.lease_owner !== this.scheduler.owner) {
          return { cursor, abandoned: true }
        }

        let saved = 0
        for (const item of extraction.items) {
          const row = this.preferences.record({
            chatJid,
            memberJid,
            kind: item.kind,
            key: item.key,
            value: item.value,
            confidence: item.confidence,
            provenance: item.provenance,
            sourceMessageIds: item.sourceMessageIds,
            sourceMessageRefs: item.sourceMessageRefs,
            evidenceQuotes: item.quotes,
            observedAt: item.observedAt,
            expiresAt: item.expiresAt ?? null,
            importance: item.importance
          })
          if (row) saved += 1
        }

        const consolidation = this.consolidator.consolidate({
          chatJid,
          memberJid,
          memberName,
          at: now
        })
        const nextCursor = Math.max(...messages.map((row) => Number(row.id) || 0))
        if (extraction.rejected.length) {
          log(
            `[belajar]${cid} ${chatJid}: ${extraction.rejected.length} item ekstraksi ditolak validasi`
          )
        }
        log(
          `[belajar]${cid} ${chatJid}: profil ${redactSecrets(
            memberName || memberJid,
            80
          )} diproses dari ${messages.length} pesan (${saved} item tersimpan)`
        )
        return {
          cursor: nextCursor,
          extracted: extraction.items.length,
          saved,
          rejected: extraction.rejected.length,
          consolidation
        }
      }
    )
  }

  effectivePreferences({ chatJid, memberJid, limit = null, at = this.now() } = {}) {
    return this.preferences.effectiveFor({ chatJid, memberJid, limit, at })
  }

  forgetMember({ chatJid, memberJid } = {}) {
    this.preferences.removeForMember(chatJid, memberJid)
    this.store.deleteMemberProfile?.(chatJid, memberJid)
    this.store.deleteLearningStatesForMember?.(chatJid, memberJid)
    return {
      chatJid,
      memberJid
    }
  }

  forgetChat(chatJid) {
    this.preferences.removeForChat(chatJid)
    this.store.deleteLearningStatesForChat?.(chatJid)
  }
}

export function canUseLearningLayer(store) {
  return canUseLearningStore(store)
}
