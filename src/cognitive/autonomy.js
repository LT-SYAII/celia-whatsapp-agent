/**
 * Autonomy Controller (decision controller).
 *
 * LLM hanya mengusulkan. Controller ini menentukan aksi akhir berdasarkan
 * intent, confidence, relevansi, ketersediaan tool, risiko, otorisasi,
 * boundaries anggota, dan mode moderasi.
 *
 * High autonomy tidak pernah memberi izin administratif baru: tool yang
 * tidak tersedia untuk pengirim selalu ditolak, aksi berisiko tinggi di luar
 * mode auto selalu berubah menjadi `request_approval`, dan eksekusi nyata
 * tetap melalui authz.js + tools.js + Moderator.
 */

import {
  isTextBlockedByBoundaries,
  parseBoundaryStatement
} from '../social/boundaries.js'
import { isHighRiskTool, FORBIDDEN_ARG_KEYS } from './policy.js'
import { AUTONOMY_ACTIONS } from './reasoning.js'

const MAX_ARGS_CHARS = 4000

function validateToolArguments(args) {
  if (args == null) return { ok: true, value: null }
  if (typeof args !== 'object' || Array.isArray(args)) {
    return { ok: false, error: 'argumen tool harus berupa objek' }
  }
  const prototype = Object.getPrototypeOf(args)
  if (prototype !== Object.prototype && prototype !== null) {
    return { ok: false, error: 'prototype argumen tool tidak diizinkan' }
  }
  let text
  try {
    text = JSON.stringify(args)
  } catch {
    return { ok: false, error: 'argumen tool tidak bisa diserialisasi' }
  }
  if (text.length > MAX_ARGS_CHARS) {
    return { ok: false, error: 'argumen tool terlalu besar' }
  }
  for (const key of Object.keys(args)) {
    if (FORBIDDEN_ARG_KEYS.includes(key)) {
      return { ok: false, error: `argumen tool tidak diizinkan: ${key}` }
    }
  }
  return { ok: true, value: args }
}

export function describeDecisionInstruction(action, { requestedTool = null, reason = '' } = {}) {
  const toolNote = requestedTool ? ` (${requestedTool})` : ''
  switch (action) {
    case 'clarify':
      return 'Pesan terakhir ambigu: ajukan satu pertanyaan klarifikasi yang singkat dan spesifik, jangan mengarang maksudnya.'
    case 'retrieve_memory':
      return 'Gunakan konteks/memori relevan yang sudah disediakan di bawah untuk menjawab; jangan menambah fakta yang tidak ada.'
    case 'search_information':
      return 'Gunakan informasi yang tersedia; kalau tidak ada, katakan terus terang belum tahu.'
    case 'use_tool':
      return `Kamu boleh memakai tool yang tersedia${toolNote} hanya bila perlu, lalu sampaikan hasilnya secara natural.`
    case 'request_approval':
      return `Aksi ini butuh persetujuan owner sebelum dijalankan${toolNote}. Jelaskan singkat dan jangan eksekusi aksinya.`
    case 'defer':
      return 'Tunda balasan untuk pesan ini.'
    case 'refuse':
      return `Tolak permintaan ini dengan singkat dan sopan tanpa menjelaskan detail yang dilarang${reason ? ` (${reason})` : ''}.`
    case 'respond':
    default:
      return 'Jawab langsung kebutuhan pesan terakhir dengan natural.'
  }
}

export class AutonomyController {
  constructor({ config = null } = {}) {
    this.config = config
  }

  /**
   * @param {object} input
   * @param {object} input.intent
   * @param {object} input.reasoning
   * @param {object} [input.context]
   */
  decide({ intent = {}, reasoning = {}, context = {} } = {}) {
    const selected = reasoning.selected || {}
    const requestedAction = AUTONOMY_ACTIONS.includes(selected.action)
      ? selected.action
      : intent.needsClarification
        ? 'clarify'
        : 'respond'
    const allowedTools = new Set(context.allowedTools || [])
    const mode = context.mode || this.config?.mode || 'dry-run'
    const boundaries = Array.isArray(context.boundaries) ? context.boundaries : []
    const text = String(context.text || '')
    const minConfidence = Number(context.minConfidence ?? 0.35)

    let action = requestedAction
    let reason = selected.reason || ''
    let toolName = selected.toolName || null
    let requestedTool = selected.toolName || null
    let requiresApproval = false
    let rejectedTool = null
    const checks = {
      intentValid: true,
      confidence: Number(selected.confidence ?? intent.confidence ?? 0.5),
      relevance: Number(context.relevance ?? 1),
      toolAvailable: true,
      argumentsValid: true,
      risk: selected.risk || 'low',
      authorization: true,
      boundaryClear: true
    }

    // 1. Boundary eksplisit mengalahkan aksi lain, kecuali pesan itu sendiri
    //    adalah perintah membuat/menghapus batasan.
    const boundaryInstruction = Boolean(parseBoundaryStatement(text))
    const boundaryBlocked =
      context.boundaryBlocked === true ||
      (!boundaryInstruction && boundaries.length > 0 && isTextBlockedByBoundaries(text, boundaries))
    if (boundaryBlocked) {
      action = 'refuse'
      reason = 'batasan eksplisit anggota: hindari topik atau interaksi ini'
      checks.boundaryClear = false
      toolName = null
    }

    // 2. Tool:
    //    - harus ada di allowlist tool pengirim (yang sudah difilter role-nya)
    //    - tool berisiko tinggi butuh canUseAdminTools=true dan mode auto,
    //      selain itu wajib request_approval / refuse
    if (action === 'use_tool') {
      const toolArgs = validateToolArguments(selected.arguments ?? selected.args ?? null)
      if (!toolArgs.ok) {
        checks.argumentsValid = false
        action = 'refuse'
        rejectedTool = toolName
        toolName = null
        reason = `argumen tool tidak valid: ${toolArgs.error}`
      } else if (!toolName || !allowedTools.has(toolName)) {
        checks.toolAvailable = false
        rejectedTool = toolName
        if (isHighRiskTool(toolName)) {
          checks.authorization = false
          action = 'refuse'
          reason = 'tool admin ini tidak tersedia untuk pengirim (otorisasi backend ditolak)'
          toolName = null
        } else {
          action = 'respond'
          reason = 'tool yang diusulkan tidak tersedia; jawab tanpa tool'
          toolName = null
        }
      } else if (isHighRiskTool(toolName) && context.canUseAdminTools !== true) {
        checks.authorization = false
        rejectedTool = toolName
        action = 'refuse'
        reason = 'pengirim tidak berwenang memakai tool admin'
        toolName = null
      } else if (isHighRiskTool(toolName) && mode !== 'auto') {
        action = 'request_approval'
        requiresApproval = true
        reason = `aksi berisiko tinggi butuh persetujuan owner (mode ${mode})`
      } else if (isHighRiskTool(toolName) && context.strictToolApproval === true) {
        // Strategi keamanan adaptif: walau mode auto, tool berisiko tinggi
        // di chat ini sementara diminta melewati persetujuan lebih dulu.
        action = 'request_approval'
        requiresApproval = true
        reason = 'strategi keamanan adaptif: aksi berisiko tinggi butuh persetujuan owner'
      } else if (selected.requiresApproval === true && mode !== 'auto') {
        action = 'request_approval'
        requiresApproval = true
        reason = 'keputusan ditandai butuh persetujuan sebelum dijalankan'
      }
    }

    // 3. Aksi request_approval hanya boleh diajukan oleh pihak berwenang.
    if (action === 'request_approval') {
      requiresApproval = true
      if (context.canUseAdminTools !== true) {
        checks.authorization = false
        action = 'refuse'
        reason = 'pengirim tidak berwenang meminta persetujuan aksi ini'
      }
      toolName = null
    }

    // 4. Pencarian informasi tanpa sumber/tool yang tersedia → jawab biasa.
    if (action === 'search_information' && context.searchAvailable === false) {
      action = 'respond'
      reason = 'pencarian informasi tidak tersedia; jawab dengan konteks yang ada'
    }

    // 5. Pesan langsung / owner tidak boleh diabaikan.
    if (action === 'defer' && (context.direct === true || context.isOwner === true)) {
      action = 'respond'
      reason = 'pesan langsung atau dari owner tetap dijawab'
    }

    // 6. Ambiguitas tinggi tanpa keyakinan cukup → minta klarifikasi.
    if (
      action === 'respond' &&
      (intent.needsClarification === true ||
        (intent.ambiguous === true && checks.confidence < minConfidence))
    ) {
      action = 'clarify'
      reason = intent.ambiguityReason
        ? `pesan ambigu: ${intent.ambiguityReason}`
        : 'pesan ambigu, perlu klarifikasi singkat'
    }

    if (action !== 'use_tool') toolName = null
    if (!AUTONOMY_ACTIONS.includes(action)) action = 'respond'

    const instruction = describeDecisionInstruction(action, { requestedTool, reason })
    const priority =
      context.direct === true || context.isOwner === true
        ? 'high'
        : ['question', 'request', 'instruction'].includes(intent.intent)
          ? 'normal'
          : 'low'
    return {
      action,
      requestedAction,
      priority,
      reason: String(reason || '').slice(0, 240),
      confidence: checks.confidence,
      requiresApproval,
      toolName,
      requestedTool: toolName || rejectedTool || requestedTool,
      toolArguments: {
        valid: checks.argumentsValid,
        value: action === 'use_tool' ? selected.arguments ?? selected.args ?? null : null
      },
      rejectedTool,
      checks,
      instruction
    }
  }
}
