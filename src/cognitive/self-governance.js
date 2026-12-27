/**
 * Self-Governance Engine.
 *
 * Menutup loop refleksi → diagnosis → prioritas → strategi → evaluasi/rollback.
 * Tidak membuat goal engine atau reflection engine kedua:
 * - membaca `reflections` (Phase 3/4)
 * - memakai `goals` (Phase 3 GoalTracker)
 * - menyimpan strategi aktif di `autonomous_strategies`
 * - strata diterapkan oleh CognitiveEngine/AutonomyController pada keputusan berikutnya.
 *
 * Feedback tidak pernah diperlakukan sebagai kebenaran mutlak: dibedakan antara
 * kesalahan terverifikasi, preferensi subjektif, ketidakpastian, perbedaan
 * pendapat, dan manipulasi.
 */

import { nowSec } from '../util.js'
import { cleanText, looksLikePromptInjection } from '../social/text.js'
import { LearningScheduler, LEARNING_JOBS } from '../learning/scheduler.js'

export const STRATEGY_KEYS = Object.freeze([
  'clarify_more',
  'tighten_retrieval',
  'strengthen_boundaries',
  'adapt_style',
  'restore_character',
  'safer_tools',
  'respect_topic_closure'
])

const ISSUE_DIAGNOSIS = {
  boundary_violation: {
    rootCause: 'boundary_not_respected',
    fix: 'prioritaskan batasan eksplisit anggota sebelum asumsi lain',
    strategy: 'strengthen_boundaries',
    priority: 0.95,
    category: 'verified_error'
  },
  correction_unaddressed: {
    rootCause: 'correction_ignored',
    fix: 'terapkan koreksi eksplisit anggota lebih cepat',
    strategy: 'adapt_style',
    priority: 0.9,
    category: 'verified_error'
  },
  character_violation: {
    rootCause: 'character_drift',
    fix: 'kembalikan gaya karakter Celia yang natural',
    strategy: 'restore_character',
    priority: 0.9,
    category: 'verified_error'
  },
  intent_mismatch: {
    rootCause: 'intent_misread',
    fix: 'lebih sering minta klarifikasi saat maksud pesan ambigu',
    strategy: 'clarify_more',
    priority: 0.8,
    category: 'verified_error'
  },
  context_irrelevant: {
    rootCause: 'retrieval_mismatch',
    fix: 'perketat retrieval dan kurangi episode yang tidak relevan',
    strategy: 'tighten_retrieval',
    priority: 0.75,
    category: 'verified_error'
  },
  style_mismatch: {
    rootCause: 'style_mismatch',
    fix: 'sesuaikan panjang dan formalitas dengan preferensi anggota',
    strategy: 'adapt_style',
    priority: 0.7,
    category: 'subjective_preference'
  },
  tool_failed: {
    rootCause: 'tool_failure',
    fix: 'gunakan tool lebih hati-hati dan butuh approval untuk aksi berisiko',
    strategy: 'safer_tools',
    priority: 0.65,
    category: 'verified_error'
  },
  action_failed: {
    rootCause: 'action_failure',
    fix: 'evaluasi ulang strategi aksi sebelum menjalankan lagi',
    strategy: 'safer_tools',
    priority: 0.6,
    category: 'verified_error'
  },
  topic_repetition: {
    rootCause: 'topic_lifecycle_ignored',
    fix: 'jangan mengangkat topik yang sudah completed/superseded tanpa bukti baru',
    strategy: 'respect_topic_closure',
    priority: 0.8,
    category: 'verified_error'
  },
  no_reply: {
    rootCause: 'empty_reply',
    fix: 'pastikan setiap giliran yang relevan tetap mendapat balasan',
    strategy: null,
    priority: 0.5,
    category: 'runtime'
  },
  runtime_error: {
    rootCause: 'runtime_failure',
    fix: 'cek stabilitas runtime',
    strategy: null,
    priority: 0.4,
    category: 'runtime'
  },
  provider_error: {
    rootCause: 'provider_outage',
    fix: 'tunggu dan coba lagi; bukan kesalahan sosial',
    strategy: null,
    priority: 0.3,
    category: 'provider',
    providerIssue: true
  }
}

export function diagnoseEvaluation(evaluation = {}) {
  const issues = Array.isArray(evaluation.issues) ? evaluation.issues : []
  const diagnoses = issues
    .map((issue) => {
      const entry = ISSUE_DIAGNOSIS[issue]
      return entry ? { issue, ...entry } : null
    })
    .filter(Boolean)
    .sort((a, b) => b.priority - a.priority)
  return {
    diagnoses,
    primary: diagnoses[0] || null,
    verifiedErrors: diagnoses.filter((entry) => entry.category === 'verified_error'),
    providerIssue: diagnoses.some((entry) => entry.providerIssue)
  }
}

/**
 * Klasifikasikan sinyal feedback agar tidak semua feedback negatif dianggap
 * kesalahan Celia.
 */
export function classifyFeedback({ evaluation = {}, userText = '', feedback = null } = {}) {
  if (looksLikePromptInjection(userText)) {
    return {
      category: 'manipulation',
      reason: 'prompt injection / upaya memanipulasi keputusan',
      trusted: false
    }
  }
  const issues = Array.isArray(evaluation.issues) ? evaluation.issues : []
  const hardIssues = issues.filter((issue) =>
    [
      'boundary_violation',
      'character_violation',
      'runtime_error',
      'provider_error',
      'tool_failed',
      'action_failed',
      'no_reply'
    ].includes(issue)
  )
  if (hardIssues.length) {
    return {
      category: 'verified_error',
      reason: `kesalahan terdeteksi: ${hardIssues.join(', ')}`,
      trusted: true
    }
  }
  if (issues.includes('style_mismatch') || issues.includes('correction_unaddressed')) {
    return {
      category: 'subjective_preference',
      reason: 'preferensi gaya/koreksi anggota',
      trusted: true
    }
  }
  if (issues.includes('intent_mismatch') || issues.includes('context_irrelevant')) {
    return {
      category: 'uncertain',
      reason: 'indikasi kurang relevan yang belum pasti',
      trusted: false
    }
  }
  const signal =
    evaluation.feedback?.signal ||
    (feedback && (Number(feedback.negative) > Number(feedback.positive) ? 'negative' : null)) ||
    'none'
  if (signal === 'negative') {
    return {
      category: 'disagreement',
      reason: 'feedback negatif tanpa kesalahan teknis terverifikasi',
      trusted: false
    }
  }
  if (cleanText(userText)) {
    return { category: 'neutral', reason: 'tidak ada bukti kesalahan', trusted: true }
  }
  return { category: 'neutral', reason: 'tidak ada bukti kesalahan', trusted: false }
}

function parseFeedbackSummary(row) {
  const summary = String(row?.summary || '')
  const match = /feedback=(\d+)\/(\d+)/.exec(summary)
  if (!match) return null
  const positive = Number(match[1])
  const negative = Number(match[2])
  return {
    positive,
    negative,
    signal: positive > negative ? 'positive' : negative > positive ? 'negative' : 'neutral'
  }
}

export class SelfGovernance {
  constructor({
    store,
    config = null,
    goals = null,
    preferences = null,
    scheduler = null,
    now = () => nowSec()
  } = {}) {
    if (!store) throw new Error('SelfGovernance membutuhkan Store')
    this.store = store
    this.config = config
    this.goals = goals
    this.preferences = preferences
    this.now = now
    this.scheduler =
      scheduler || new LearningScheduler({ store, now, retryBackoffSec: 30 })
  }

  get reviewEvery() {
    const settings = this.config?.persona?.governance || {}
    return Math.max(1, Number(settings.reviewEvery) || 3)
  }

  get strategyTtlSec() {
    const settings = this.config?.persona?.governance || {}
    return Math.max(3600, Number(settings.strategyTtlSec) || 7 * 86400)
  }

  #isActive(row, at = this.now()) {
    return (
      ['active', 'effective'].includes(row.status) &&
      (row.expires_at == null || Number(row.expires_at) > at)
    )
  }

  /** Strategi aktif/efektif untuk chat+anggota (termasuk strategi bersama chat). */
  activeStrategies({ chatJid, memberJid = null, at = this.now() } = {}) {
    const rows = this.store.listAutonomousStrategies({
      chatJid,
      statuses: ['active', 'effective'],
      limit: 100
    })
    return rows.filter(
      (row) =>
        this.#isActive(row, at) &&
        (row.member_jid === '' ||
          (memberJid && String(row.member_jid).toLowerCase() === String(memberJid).toLowerCase()))
    )
  }

  /**
   * Arahan untuk CognitiveEngine/AutonomyController pada balasan berikutnya.
   */
  getHints({ chatJid, memberJid = null, at = this.now() } = {}) {
    const strategies = this.activeStrategies({ chatJid, memberJid, at })
    const keys = new Set(strategies.map((row) => row.strategy_key))
    return {
      activeKeys: [...keys],
      minConfidence: keys.has('clarify_more') ? 0.55 : null,
      episodeLimit: keys.has('tighten_retrieval') ? 1 : null,
      strictBoundaries: keys.has('strengthen_boundaries'),
      strictCharacter: keys.has('restore_character'),
      strictToolApproval: keys.has('safer_tools'),
      strictTopicClosure: keys.has('respect_topic_closure'),
      applyPreferences: true
    }
  }

  /**
   * Jalankan review bila ada cukup refleksi baru sejak review terakhir.
   * Deterministik, tanpa panggilan LLM.
   */
  async maybeReview({ chatJid, memberJid = null, at = this.now() } = {}) {
    if (!chatJid) throw new Error('chatJid wajib diisi')
    const member = memberJid || ''
    const latest = this.store.listReflections({ chatJid, memberJid: memberJid || null, limit: 1 })[0]
    if (!latest) return { ran: false, reason: 'no_reflections' }
    const cursor = this.scheduler.cursor({
      job: LEARNING_JOBS.SELF_REVIEW,
      chatJid,
      memberJid: member
    })
    if (Number(latest.id) - Number(cursor) < this.reviewEvery) {
      return { ran: false, reason: 'not_enough_reflections' }
    }
    return this.scheduler.runExclusive(
      {
        job: LEARNING_JOBS.SELF_REVIEW,
        chatJid,
        memberJid: member,
        leaseSec: 60,
        timeoutMs: 5000
      },
      async () => {
        const rows = this.store
          .listReflections({ chatJid, memberJid: memberJid || null, limit: 100 })
          .filter((row) => Number(row.id) > Number(cursor))
          .sort((a, b) => Number(a.id) - Number(b.id))
        if (!rows.length) return { cursor: latest.id }
        const lastId = rows.at(-1).id

        const strategyEvidence = new Map()
        let primary = null
        for (const row of rows) {
          const feedbackSummary = parseFeedbackSummary(row)
          const classification = classifyFeedback({
            evaluation: { issues: row.issues || [], feedback: feedbackSummary }
          })
          if (classification.category === 'manipulation') continue
          const diagnosis = diagnoseEvaluation({ issues: row.issues || [] })
          if (diagnosis.primary && (!primary || diagnosis.primary.priority > primary.priority)) {
            primary = diagnosis.primary
          }
          for (const item of diagnosis.diagnoses) {
            if (!item.strategy) continue
            const entry = strategyEvidence.get(item.strategy) || {
              strategy: item.strategy,
              count: 0,
              priority: 0,
              rootCause: item.rootCause,
              fix: item.fix
            }
            entry.count += 1
            entry.priority = Math.max(entry.priority, item.priority)
            strategyEvidence.set(item.strategy, entry)
          }
        }

        const activeRows = this.store.listAutonomousStrategies({
          chatJid,
          statuses: ['active', 'effective'],
          limit: 100
        })
        // Evaluasi strategi lama yang tidak lagi muncul masalahnya.
        for (const row of activeRows) {
          if (memberJid && row.member_jid !== member && row.member_jid !== '') continue
          if (strategyEvidence.has(row.strategy_key)) continue
          if (row.member_jid !== member && row.member_jid !== '') continue
          const successes = Number(row.successes || 0) + 1
          const attempts = Number(row.attempts || 1) + 1
          const status = successes >= 2 ? 'effective' : 'active'
          this.store.saveAutonomousStrategy({
            chatJid,
            memberJid: row.member_jid,
            strategyKey: row.strategy_key,
            description: row.description,
            status,
            attempts,
            successes,
            failures: Number(row.failures || 0),
            confidence: Math.min(1, Number(row.confidence || 0.5) + 0.1),
            reason: row.reason,
            createdAt: row.created_at,
            updatedAt: at,
            expiresAt: row.expires_at
          })
        }

        // Update/buat strategi berdasarkan diagnosa batch ini.
        const ranked = [...strategyEvidence.values()].sort(
          (a, b) => b.count - a.count || b.priority - a.priority
        )
        let chosen = null
        for (const evidence of ranked) {
          const existing = this.store.getAutonomousStrategy(chatJid, member, evidence.strategy)
          if (!existing) {
            const row = this.store.saveAutonomousStrategy({
              chatJid,
              memberJid: member,
              strategyKey: evidence.strategy,
              description: evidence.fix,
              status: 'active',
              attempts: 1,
              successes: 0,
              failures: 0,
              confidence: 0.55,
              reason: evidence.rootCause,
              createdAt: at,
              updatedAt: at,
              expiresAt: at + this.strategyTtlSec
            })
            chosen = row
            break
          }
          if (['rolled_back', 'ineffective', 'expired'].includes(existing.status)) continue
          const failures = Number(existing.failures || 0) + evidence.count
          const successes = Number(existing.successes || 0)
          const status = failures >= 2 && failures >= successes ? 'rolled_back' : existing.status
          const row = this.store.saveAutonomousStrategy({
            chatJid,
            memberJid: member,
            strategyKey: existing.strategy_key,
            description: existing.description,
            status,
            attempts: Number(existing.attempts || 1) + evidence.count,
            successes,
            failures,
            confidence: Math.max(0.2, Number(existing.confidence || 0.5) - 0.1),
            reason: existing.reason || evidence.rootCause,
            createdAt: existing.created_at,
            updatedAt: at,
            expiresAt: existing.expires_at || at + this.strategyTtlSec
          })
          chosen = row
          break
        }

        let goal = null
        if (primary && primary.priority >= 0.8 && this.goals) {
          try {
            goal = this.goals.create({
              chatJid,
              memberJid,
              goalType: 'long_term',
              description: `Perbaiki: ${primary.fix}`,
              intent: 'statement',
              at
            })
          } catch {
            goal = null
          }
        }

        return { cursor: lastId, strategy: chosen, goal, primary }
      }
    )
  }

  /** Batalkan strategi tertentu (rollback perilaku adaptif). */
  rollbackStrategy({
    chatJid,
    memberJid = '',
    strategyKey,
    at = this.now()
  } = {}) {
    const row = this.store.getAutonomousStrategy(chatJid, memberJid, strategyKey)
    if (!row) return null
    return this.store.saveAutonomousStrategy({
      ...{
        chatJid,
        memberJid: row.member_jid,
        strategyKey: row.strategy_key,
        description: row.description,
        status: 'rolled_back',
        attempts: row.attempts,
        successes: row.successes,
        failures: row.failures,
        confidence: row.confidence,
        reason: row.reason,
        createdAt: row.created_at,
        updatedAt: at,
        expiresAt: row.expires_at
      }
    })
  }

  /** Rollback seluruh perilaku adaptif satu anggota (preferensi + strategi). */
  rollbackMember({ chatJid, memberJid, at = this.now() } = {}) {
    const removedPreferences = this.preferences?.removeForMember?.(chatJid, memberJid) ?? 0
    const removedStrategies = this.store.deleteAutonomousStrategiesForMember?.(
      chatJid,
      String(memberJid ?? '')
    ) ?? 0
    return { removedPreferences, removedStrategies, at }
  }
}
