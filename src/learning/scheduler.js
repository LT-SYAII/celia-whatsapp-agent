/**
 * Persistent Learning Scheduler.
 *
 * Trigger pembelajaran tidak bergantung pada counter RAM. State cursor, lease,
 * dan retry disimpan di tabel `learning_state` (SQLite), sehingga aman saat
 * restart dan antar proses.
 *
 * - Lease mencegah dua proses menjalankan job yang sama bersamaan.
 * - Setiap job dibatasi waktu (`timeoutMs`).
 * - Kegagalan tidak memajukan cursor dan dijadwalkan ulang (exponential backoff
 *   terbatas) sehingga bisa dicoba lagi dengan aman.
 */

import { nowSec, withTimeout } from '../util.js'

export const LEARNING_JOBS = Object.freeze({
  PROFILE: 'profile',
  SUMMARY: 'summary',
  STYLE_REFLECT: 'style_reflect',
  SELF_REVIEW: 'self_review',
  SOCIAL_INITIATIVE: 'social_initiative',
  SOCIAL_EXTRACTION: 'social_extraction'
})

function resolveErrorRetry(error, baseBackoffSec, attempts) {
  const base = Math.max(0, Number(baseBackoffSec) || 0)
  if (!base) return 0
  const attempt = Math.max(1, Number(attempts) || 1)
  return Math.min(900, base * 2 ** Math.min(attempt - 1, 5))
}

export class LearningScheduler {
  constructor({
    store,
    config = null,
    now = () => nowSec(),
    owner = `pid-${process.pid}-${Math.random().toString(36).slice(2, 8)}`,
    defaultLeaseSec = 120,
    defaultTimeoutMs = 20000,
    retryBackoffSec = 30
  } = {}) {
    if (!store) throw new Error('LearningScheduler membutuhkan Store')
    this.store = store
    this.config = config
    this.now = now
    this.owner = owner
    this.staticDefaultLeaseSec = Math.max(5, Number(defaultLeaseSec) || 120)
    this.staticDefaultTimeoutMs = Math.max(1000, Number(defaultTimeoutMs) || 20000)
    this.staticRetryBackoffSec = Math.max(0, Number(retryBackoffSec) || 0)
  }

  get defaultLeaseSec() {
    const live = Number(this.config?.persona?.learning?.leaseSec)
    if (Number.isFinite(live) && live > 0) return Math.max(5, live)
    return this.staticDefaultLeaseSec
  }

  get defaultTimeoutMs() {
    const live = Number(this.config?.persona?.learning?.timeoutMs)
    if (Number.isFinite(live) && live > 0) return Math.max(1000, live)
    return this.staticDefaultTimeoutMs
  }

  get retryBackoffSec() {
    const patch = this.config?.persona?.learning || {}
    const selfLearn = this.config?.persona?.selfLearn || {}
    const live = patch.retryBackoffSec ?? selfLearn.retryBackoffSec
    if (live !== undefined && Number.isFinite(Number(live))) {
      return Math.max(0, Number(live))
    }
    return this.staticRetryBackoffSec
  }

  state({ job, chatJid, memberJid = '' } = {}) {
    if (!job || !chatJid) throw new Error('job dan chatJid wajib diisi')
    return this.store.getLearningState(job, chatJid, memberJid)
  }

  cursor({ job, chatJid, memberJid = '' } = {}) {
    return Number(this.state({ job, chatJid, memberJid })?.cursor || 0)
  }

  isDue({ job, chatJid, memberJid = '', minIntervalSec = 0, at = this.now() } = {}) {
    const state = this.state({ job, chatJid, memberJid })
    if (!state) return true
    if (state.lease_until && Number(state.lease_until) > at) return false
    if (state.retry_after && Number(state.retry_after) > at) return false
    if (minIntervalSec > 0 && state.last_run_at && at - Number(state.last_run_at) < minIntervalSec) {
      return false
    }
    return true
  }

  /**
   * Jalankan tugas secara eksklusif.
   * @param {{ job: string, chatJid: string, memberJid?: string, leaseSec?: number, timeoutMs?: number, minIntervalSec?: number }} options
   * @param {(context: { now: number }) => Promise<any>} task
   * @returns {Promise<{ ran: boolean, reason?: string, result?: any, error?: Error }>}
   */
  async runExclusive(
    {
      job,
      chatJid,
      memberJid = '',
      leaseSec = this.defaultLeaseSec,
      timeoutMs = this.defaultTimeoutMs,
      minIntervalSec = 0
    } = {},
    task
  ) {
    if (!job || !chatJid) throw new Error('job dan chatJid wajib diisi')
    if (typeof task !== 'function') throw new Error('task harus berupa fungsi')
    const now = this.now()
    const currentState = this.store.getLearningState(job, chatJid, memberJid)
    if (currentState?.lease_until && Number(currentState.lease_until) > now) {
      return { ran: false, reason: 'lease_active' }
    }
    if (currentState?.retry_after && Number(currentState.retry_after) > now) {
      return { ran: false, reason: 'retry_wait' }
    }
    if (
      minIntervalSec > 0 &&
      currentState?.last_run_at &&
      now - Number(currentState.last_run_at) < minIntervalSec
    ) {
      return { ran: false, reason: 'not_due' }
    }
    const acquired = this.store.acquireLearningLease({
      job,
      chatJid,
      memberJid,
      owner: this.owner,
      now,
      leaseSec,
      minIntervalSec
    })
    if (!acquired) return { ran: false, reason: 'lease_active' }

    try {
      const result = await withTimeout(
        Promise.resolve().then(() => task({ now })),
        timeoutMs,
        `Learning job ${job}`
      )
      this.store.completeLearningJob({
        job,
        chatJid,
        memberJid,
        cursor: result?.cursor ?? null,
        now: this.now()
      })
      return { ran: true, result }
    } catch (error) {
      const attempts = (this.state({ job, chatJid, memberJid })?.attempts || 0) + 1
      this.store.failLearningJob({
        job,
        chatJid,
        memberJid,
        error: error?.message || String(error),
        retryAfterSec: resolveErrorRetry(error, this.retryBackoffSec, attempts),
        now: this.now()
      })
      return { ran: true, error }
    }
  }
}

export function canUseLearningStore(store) {
  if (!store) return false
  return [
    'getLearningState',
    'acquireLearningLease',
    'completeLearningJob',
    'failLearningJob',
    'listAdaptiveKnowledge',
    'insertAdaptiveKnowledge',
    'getAdaptiveKnowledgeByDedupe',
    'updateAdaptiveKnowledge'
  ].every((method) => typeof store[method] === 'function')
}
