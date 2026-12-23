/**
 * Reasoning Engine.
 *
 * Menilai kandidat aksi yang diusulkan LLM (atau fallback heuristik),
 * memvalidasi bentuknya, dan memilih kandidat terbaik berdasarkan relevansi,
 * konsistensi, keamanan, dan kepastian. Tidak pernah mengeksekusi tool.
 */

import { cleanText } from '../social/text.js'
import { isHighRiskTool } from './policy.js'

export const AUTONOMY_ACTIONS = Object.freeze([
  'respond',
  'clarify',
  'retrieve_memory',
  'search_information',
  'use_tool',
  'request_approval',
  'defer',
  'refuse'
])

const OBJECTIVES = {
  question: 'menjawab pertanyaan',
  statement: 'menanggapi pernyataan',
  joke: 'menanggapi candaan tanpa menganggapnya serius',
  request: 'memenuhi atau menanggapi permintaan',
  instruction: 'menangani instruksi dengan aman',
  greeting: 'membalas sapaan',
  unknown: 'memahami pesan'
}

function clampConfidence(value, fallback = 0.5) {
  const num = Number(value)
  if (!Number.isFinite(num)) return fallback
  return Math.max(0, Math.min(1, Math.round(num * 100) / 100))
}

export function normalizeCandidate(candidate, { allowedTools = null } = {}) {
  if (!candidate || typeof candidate !== 'object') return null
  const action = cleanText(candidate.action)
  if (!AUTONOMY_ACTIONS.includes(action)) return null
  const allowedSet = allowedTools ? new Set(allowedTools) : null
  const rawTool = candidate.toolName ?? candidate.tool_name ?? candidate.tool ?? null
  const toolName = rawTool == null || rawTool === '' ? null : cleanText(rawTool).slice(0, 80)

  let allowed = true
  let rejection = null
  if (action === 'use_tool') {
    if (!toolName) {
      allowed = false
      rejection = 'nama tool kosong'
    } else if (allowedSet && !allowedSet.has(toolName)) {
      allowed = false
      rejection = `tool "${toolName}" tidak tersedia untuk pengirim ini`
    }
  }

  const requiresApproval =
    candidate.requiresApproval === true ||
    candidate.requires_approval === true ||
    (action === 'use_tool' && isHighRiskTool(toolName))

  return {
    action,
    toolName: action === 'use_tool' ? toolName : null,
    reason: cleanText(candidate.reason || '').slice(0, 240),
    confidence: clampConfidence(candidate.confidence, 0.5),
    requiresApproval,
    allowed,
    rejection,
    risk: action === 'use_tool' && isHighRiskTool(toolName) ? 'high' : 'low',
    score: 0
  }
}

function defaultCandidates(intent, allowedTools) {
  if (intent?.needsClarification || intent?.ambiguous) {
    return [
      {
        action: 'clarify',
        reason: 'pesan ambigu, perlu klarifikasi singkat',
        confidence: Math.max(0.45, intent?.confidence ?? 0.45),
        requiresApproval: false,
        allowed: true,
        rejection: null,
        toolName: null,
        risk: 'low',
        score: 0
      }
    ]
  }
  return [
    {
      action: 'respond',
      reason: 'menanggapi pesan secara langsung',
      confidence: Math.max(0.5, intent?.confidence ?? 0.5),
      requiresApproval: false,
      allowed: true,
      rejection: null,
      toolName: null,
      risk: 'low',
      score: 0
    }
  ]
}

function scoreCandidate(candidate, intent, context) {
  let score = candidate.confidence
  if (intent.intent === 'question' && ['respond', 'retrieve_memory', 'clarify'].includes(candidate.action)) {
    score += 0.06
  }
  if (['request', 'instruction'].includes(intent.intent) && candidate.action === 'use_tool') {
    score += 0.06
  }
  if (intent.needsClarification && candidate.action === 'clarify') {
    score += 0.12
  }
  if (intent.ambiguous && candidate.action === 'clarify') {
    score += 0.04
  }
  if (context.direct && candidate.action === 'defer') {
    score -= 0.2
  }
  if (candidate.allowed === false) {
    score -= 1
  }
  return Math.round(score * 10000) / 10000
}

export class ReasoningEngine {
  /**
   * @param {object} input
   * @param {object} input.intent hasil Intent Understanding
   * @param {object[]} [input.candidates] kandidat aksi dari LLM
   * @param {object|null} [input.preferred] pilihan LLM (selected)
   * @param {object} [input.context] { allowedTools, direct }
   */
  evaluate({ intent, candidates = [], preferred = null, context = {} } = {}) {
    const safeIntent = intent || {
      intent: 'unknown',
      confidence: 0.2,
      ambiguous: true,
      needsClarification: true
    }
    const allowedTools = Array.isArray(context.allowedTools) ? context.allowedTools : []

    const rawList = []
    if (preferred && typeof preferred === 'object') rawList.push({ ...preferred, preferred: true })
    for (const candidate of Array.isArray(candidates) ? candidates : []) rawList.push(candidate)

    const normalized = []
    for (const raw of rawList) {
      const candidate = normalizeCandidate(raw, { allowedTools })
      if (!candidate) continue
      const duplicate = normalized.some(
        (item) =>
          item.action === candidate.action &&
          item.toolName === candidate.toolName &&
          item.reason === candidate.reason
      )
      if (duplicate) continue
      if (raw.preferred || raw === preferred) {
        candidate.preferred = true
        candidate.scoreBonus = 0.15
      }
      normalized.push(candidate)
    }

    if (!normalized.length) normalized.push(...defaultCandidates(safeIntent, allowedTools))

    for (const candidate of normalized) {
      candidate.score =
        scoreCandidate(candidate, safeIntent, context) + (candidate.scoreBonus || 0)
    }

    const allowedCandidates = normalized
      .filter((candidate) => candidate.allowed)
      .sort((a, b) => b.score - a.score)
    // Jika semua kandidat ditolak, bawa kandidat teratas ke AutonomyController
    // agar penolakan (tool/otorisasi) tercatat eksplisit dan tidak dieksekusi.
    const selected = allowedCandidates[0] || normalized[0]

    const objective = OBJECTIVES[safeIntent.intent] || OBJECTIVES.unknown
    return {
      objective,
      situation: cleanText(safeIntent.summary || '').slice(0, 200),
      candidates: normalized.map(({ scoreBonus, ...rest }) => rest),
      selected: selected
        ? { ...selected, score: selected.score }
        : {
            action: 'respond',
            toolName: null,
            reason: 'fallback',
            confidence: 0.4,
            requiresApproval: false,
            allowed: true,
            risk: 'low',
            score: 0.4
          },
      confidence: selected?.confidence ?? 0.4,
      uncertainty: Math.round((1 - (selected?.confidence ?? 0.4)) * 100) / 100,
      needsApproval: Boolean(selected?.requiresApproval)
    }
  }
}
