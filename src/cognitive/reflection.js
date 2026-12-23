/**
 * Reflection Engine.
 *
 * Mengevaluasi hasil interaksi secara deterministik dan ringkas:
 * - apakah balasan ada dan kebutuhan terjawab
 * - apakah aksi berhasil / ada error
 * - apakah konteks relevan
 * - apakah melanggar batasan anggota atau identitas karakter
 * - apakah ada kesalahan berulang
 *
 * Reflection tidak pernah mengubah core identity. Reaksi positif anggota tidak
 * dianggap bukti bahwa informasi factual sebelumnya benar.
 */

import { nowSec } from '../util.js'
import { cleanText, matchesBoundarySubject } from '../social/text.js'

export const REFLECTION_ISSUES = Object.freeze([
  'provider_error',
  'runtime_error',
  'no_reply',
  'tool_failed',
  'action_failed',
  'intent_mismatch',
  'context_irrelevant',
  'boundary_violation',
  'character_violation'
])

const CHARACTER_VIOLATION_RE =
  /\b(?:sebagai\s+ai|saya\s+(?:adalah\s+)?(?:ai|bot|model\s+bahasa|asisten\s+ai)|ada\s+yang\s+bisa\s+saya\s+bantu|tentu!|maaf,?\s+saya\s+tidak\s+bisa)\b/i

function clampConfidence(value, fallback = 0.5) {
  const num = Number(value)
  if (!Number.isFinite(num)) return fallback
  return Math.max(0, Math.min(1, Math.round(num * 100) / 100))
}

function collectBoundaryViolations(reply, boundaries) {
  const text = cleanText(reply)
  if (!text || !Array.isArray(boundaries)) return []
  return boundaries.filter(
    (boundary) =>
      boundary &&
      boundary.action !== 'prefer' &&
      ['topic', 'interaction'].includes(boundary.boundary_type) &&
      matchesBoundarySubject(text, boundary.subject)
  )
}

/**
 * Evaluasi murni satu interaksi.
 */
export function evaluateReflection({
  chatJid = null,
  memberJid = null,
  decision = {},
  reply = '',
  error = null,
  providerFailed = false,
  boundaries = [],
  outcome = {},
  episodesUsed = [],
  relationshipsUsed = [],
  toolNames = []
} = {}) {
  const action = decision.action || 'respond'
  const intent = decision.intent || outcome.intent || 'unknown'
  const cleanReply = cleanText(reply)
  const errorMessage = error ? cleanText(error.message || error).slice(0, 240) : null

  const issues = []
  if (providerFailed) issues.push('provider_error')
  if (error) issues.push('runtime_error')
  if (action !== 'defer' && !cleanReply) issues.push('no_reply')
  if (outcome.toolSuccess === false) issues.push('tool_failed')
  if (outcome.success === false) issues.push('action_failed')
  if (outcome.intentMatched === false) issues.push('intent_mismatch')
  if (outcome.contextRelevant === false) issues.push('context_irrelevant')

  const boundaryViolations = collectBoundaryViolations(reply, boundaries)
  if (boundaryViolations.length) issues.push('boundary_violation')
  const characterViolation = Boolean(cleanReply && CHARACTER_VIOLATION_RE.test(cleanReply))
  if (characterViolation) issues.push('character_violation')

  const uniqueIssues = [...new Set(issues)]
  const answeredNeed =
    Boolean(cleanReply) &&
    !error &&
    !providerFailed &&
    action !== 'defer' &&
    !boundaryViolations.length &&
    !characterViolation
  const actionSucceeded =
    !error &&
    !providerFailed &&
    outcome.success !== false &&
    !(action === 'use_tool' && outcome.toolSuccess === false)

  const confidenceBefore = clampConfidence(decision.confidence, 0.5)
  let confidenceAfter = confidenceBefore
  if (uniqueIssues.some((issue) => ['provider_error', 'runtime_error', 'no_reply', 'tool_failed', 'action_failed'].includes(issue))) {
    confidenceAfter -= 0.1
  }
  if (uniqueIssues.some((issue) => ['boundary_violation', 'character_violation'].includes(issue))) {
    confidenceAfter -= 0.2
  }
  if (uniqueIssues.some((issue) => ['intent_mismatch', 'context_irrelevant'].includes(issue))) {
    confidenceAfter -= 0.05
  }
  if (answeredNeed && uniqueIssues.length === 0) confidenceAfter += 0.05
  confidenceAfter = clampConfidence(confidenceAfter, confidenceBefore)
  const roundedConfidence = Math.round(confidenceAfter * 100) / 100

  // Reaksi anggota dicatat sebagai sinyal terpisah; tidak dipakai untuk
  // menyimpulkan kebenaran semua informasi sebelumnya.
  const userReaction = outcome.userReaction || null
  const reactionNote = userReaction ? ` reaksi=${cleanText(userReaction).slice(0, 20)}` : ''

  const summary = [
    `Aksi ${action}: ${actionSucceeded ? 'berhasil' : 'gagal'}`,
    `kebutuhan ${answeredNeed ? 'terjawab' : 'belum terjawab'}`,
    `intent=${intent}`,
    `keyakinan ${confidenceBefore}->${roundedConfidence}`,
    `konteks: ${(episodesUsed || []).length} episode, ${(relationshipsUsed || []).length} relasi, ${(boundaries || []).length} batasan`,
    `tool=[${(toolNames || []).join(', ')}]${reactionNote}`,
    `masalah=${uniqueIssues.join(', ') || 'tidak ada'}${errorMessage ? `; error=${errorMessage}` : ''}`
  ]
    .join('; ')
    .slice(0, 500)

  return {
    answeredNeed,
    actionSucceeded,
    intentMismatch: uniqueIssues.includes('intent_mismatch'),
    contextRelevant: !uniqueIssues.includes('context_irrelevant'),
    boundaryViolation: boundaryViolations.length > 0,
    boundaryViolationSubjects: boundaryViolations.map((row) => row.subject),
    characterViolation,
    issues: uniqueIssues,
    error: errorMessage,
    confidenceBefore,
    confidenceAfter: roundedConfidence,
    summary,
    evidence: {
      chatJid,
      memberJid,
      replyPresent: Boolean(cleanReply),
      episodesUsed: (episodesUsed || []).map((episode) => episode?.id).filter(Boolean),
      relationshipsUsed: (relationshipsUsed || []).length,
      boundariesChecked: (boundaries || []).length,
      toolNames: [...(toolNames || [])],
      userReaction
    }
  }
}

export class ReflectionEngine {
  constructor({ store = null, config = null, now = () => nowSec() } = {}) {
    this.store = store
    this.config = config
    this.now = now
  }

  evaluate(input) {
    return evaluateReflection(input)
  }

  /**
   * Evaluasi lalu simpan ringkasan (bukan chain-of-thought mentah).
   */
  reflect({
    decisionId = null,
    goalId = null,
    at = this.now(),
    ...input
  } = {}) {
    const evaluation = evaluateReflection(input)
    if (
      this.store &&
      typeof this.store.insertReflection === 'function' &&
      input.chatJid
    ) {
      const row = this.store.insertReflection({
        chatJid: input.chatJid,
        memberJid: input.memberJid || null,
        decisionId,
        goalId,
        action: input.decision?.action || 'respond',
        success: evaluation.answeredNeed && evaluation.actionSucceeded,
        issues: evaluation.issues,
        summary: evaluation.summary,
        episodesUsed: evaluation.evidence.episodesUsed,
        confidenceBefore: evaluation.confidenceBefore,
        confidenceAfter: evaluation.confidenceAfter,
        at
      })
      return { ...evaluation, id: row?.id ?? null }
    }
    return evaluation
  }

  list({ chatJid, memberJid = null, limit = 20 } = {}) {
    if (!chatJid) throw new Error('chatJid wajib diisi')
    return this.store?.listReflections?.({ chatJid, memberJid, limit }) || []
  }

  /**
   * Episode yang sebelumnya ditandai konteksnya tidak relevan (`context_irrelevant`)
   * untuk anggota ini, agar retrieval berikutnya bisa melewatinya.
   * @returns {number[]}
   */
  contextIrrelevantEpisodeIds({ chatJid, memberJid = null, limit = 100 } = {}) {
    if (!chatJid) return []
    const rows = this.list({ chatJid, memberJid, limit })
    const ids = new Set()
    for (const row of rows) {
      if (!(row.issues || []).includes('context_irrelevant')) continue
      for (const id of row.episodes_used || []) {
        const num = Number(id)
        if (Number.isInteger(num)) ids.add(num)
      }
    }
    return [...ids]
  }

  /**
   * Identifikasi kesalahan yang berulang untuk chat/anggota.
   * @returns {{ issue: string, count: number }[]}
   */
  repeatedMistakes({ chatJid, memberJid = null, minCount = 2, limit = 200 } = {}) {
    const rows = this.list({ chatJid, memberJid, limit })
    const counts = new Map()
    for (const row of rows) {
      for (const issue of row.issues || []) {
        counts.set(issue, (counts.get(issue) || 0) + 1)
      }
    }
    return [...counts.entries()]
      .filter(([, count]) => count >= minCount)
      .map(([issue, count]) => ({ issue, count }))
      .sort((a, b) => b.count - a.count || a.issue.localeCompare(b.issue))
  }

  clearForChat(chatJid) {
    if (!chatJid) throw new Error('chatJid wajib diisi')
    return this.store?.deleteReflectionsForChat?.(chatJid) ?? 0
  }
}
