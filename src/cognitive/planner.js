/**
 * Planning Engine.
 *
 * Mengubah tujuan/keputusan menjadi langkah terbatas, berurutan, dengan
 * dependency dan level risiko. Rencana bisa dihentikan atau diperbarui
 * berdasarkan hasil tiap langkah.
 */

import { cleanText } from '../social/text.js'
import { AUTONOMY_ACTIONS } from './reasoning.js'
import { isHighRiskTool } from './policy.js'

const DEFAULT_STEP_LIMIT = 5

function clampInt(value, fallback, min = 1, max = 20) {
  const num = Number(value)
  if (!Number.isFinite(num)) return fallback
  return Math.max(min, Math.min(max, Math.floor(num)))
}

function defaultDescription(action) {
  switch (action) {
    case 'clarify':
      return 'Ajukan satu pertanyaan klarifikasi singkat'
    case 'retrieve_memory':
      return 'Ambil memori/konteks yang relevan'
    case 'search_information':
      return 'Cari informasi yang tersedia'
    case 'use_tool':
      return 'Gunakan tool yang diizinkan bila perlu'
    case 'request_approval':
      return 'Minta persetujuan sebelum aksi sensitif'
    case 'defer':
      return 'Tunda balasan'
    case 'refuse':
      return 'Tolak dengan sopan'
    default:
      return 'Susun balasan sesuai konteks'
  }
}

function normalizeDeps(raw) {
  if (raw == null) return []
  if (Array.isArray(raw)) return raw
  return [raw]
}

/**
 * Normalisasi langkah mentah (dari LLM/string) menjadi langkah tervalidasi,
 * terurut secara topologis, tanpa dependency hilang atau siklus.
 */
export function normalizePlanSteps(
  rawPlan,
  { maxSteps = DEFAULT_STEP_LIMIT, allowedTools = [] } = {}
) {
  const list = Array.isArray(rawPlan)
    ? rawPlan
    : Array.isArray(rawPlan?.steps)
      ? rawPlan.steps
      : []
  const limit = clampInt(maxSteps, DEFAULT_STEP_LIMIT, 1, 20)
  const sliced = list.slice(0, limit)
  if (!sliced.length) return []
  const allowedSet = new Set(allowedTools || [])

  const initial = sliced.map((raw, index) => {
    const rawObject = raw && typeof raw === 'object' ? raw : { description: raw }
    const explicitId = cleanText(rawObject.id || '').slice(0, 40)
    const id = explicitId || `step-${index + 1}`
    const rawAction = cleanText(rawObject.action || rawObject.type || '')
    let action = AUTONOMY_ACTIONS.includes(rawAction) ? rawAction : null
    const rawTool = rawObject.toolName ?? rawObject.tool_name ?? rawObject.tool ?? null
    let toolName = rawTool == null || rawTool === '' ? null : cleanText(rawTool).slice(0, 80)
    if (!action) action = toolName ? 'use_tool' : 'respond'

    let blocked = false
    if (action === 'use_tool') {
      if (!toolName || !allowedSet.has(toolName)) {
        blocked = true
        action = 'respond'
        toolName = null
      }
    }
    if (action !== 'use_tool') toolName = null

    const description =
      cleanText(rawObject.description || rawObject.text || rawObject.reason || '').slice(0, 200) ||
      defaultDescription(action)
    const riskInput = cleanText(rawObject.risk || '').toLowerCase()
    const risk = ['low', 'medium', 'high'].includes(riskInput)
      ? riskInput
      : toolName && isHighRiskTool(toolName)
        ? 'high'
        : action === 'request_approval' || action === 'refuse'
          ? 'medium'
          : 'low'

    return {
      id,
      index,
      action,
      toolName,
      description,
      dependsOnRaw: normalizeDeps(rawObject.dependsOn ?? rawObject.depends_on),
      risk,
      blocked
    }
  })

  const ids = new Set()
  for (const entry of initial) {
    if (ids.has(entry.id)) throw new Error(`id langkah duplikat: ${entry.id}`)
    ids.add(entry.id)
  }

  const resolveRef = (ref) => {
    if (typeof ref === 'number' && Number.isInteger(ref)) {
      if (ref < 0 || ref >= initial.length) {
        throw new Error(`dependency indeks langkah tidak valid: ${ref}`)
      }
      return initial[ref].id
    }
    const text = cleanText(ref)
    if (ids.has(text)) return text
    const match = /^step-(\d+)$/i.exec(text)
    if (match) {
      const index = Number(match[1]) - 1
      if (index >= 0 && index < initial.length) return initial[index].id
    }
    throw new Error(`dependency langkah tidak dikenal: ${text}`)
  }

  for (const entry of initial) {
    const resolved = []
    for (const raw of entry.dependsOnRaw) {
      const id = resolveRef(raw)
      if (id === entry.id) throw new Error(`langkah tidak boleh bergantung pada dirinya sendiri: ${id}`)
      if (!resolved.includes(id)) resolved.push(id)
    }
    entry.dependsOn = resolved
  }

  // Kahn topological sort, mempertahankan urutan asli untuk node yang siap.
  const byId = new Map(initial.map((entry) => [entry.id, entry]))
  const indegree = new Map(initial.map((entry) => [entry.id, entry.dependsOn.length]))
  const dependents = new Map(initial.map((entry) => [entry.id, []]))
  for (const entry of initial) {
    for (const dep of entry.dependsOn) dependents.get(dep).push(entry.id)
  }
  const ready = initial.filter((entry) => indegree.get(entry.id) === 0).map((entry) => entry.id)
  const ordered = []
  while (ready.length) {
    ready.sort((a, b) => byId.get(a).index - byId.get(b).index)
    const id = ready.shift()
    ordered.push(byId.get(id))
    for (const next of dependents.get(id)) {
      indegree.set(next, indegree.get(next) - 1)
      if (indegree.get(next) === 0) ready.push(next)
    }
  }
  if (ordered.length !== initial.length) {
    throw new Error('siklus dependency pada rencana tindakan')
  }

  return ordered.map((entry) => ({
    id: entry.id,
    action: entry.action,
    toolName: entry.toolName,
    description: entry.description,
    dependsOn: entry.dependsOn,
    risk: entry.risk,
    blocked: entry.blocked,
    status: 'pending'
  }))
}

export class PlanningEngine {
  /**
   * Susun rencana dari output LLM; jika kosong/tidak valid, pakai rencana
   * default berdasarkan decision yang sudah tervalidasi.
   */
  buildPlan({
    objective = '',
    decision = null,
    rawPlan = null,
    allowedTools = [],
    maxSteps = DEFAULT_STEP_LIMIT
  } = {}) {
    const limit = clampInt(maxSteps, DEFAULT_STEP_LIMIT, 1, 20)
    let steps = []
    let error = null
    try {
      steps = normalizePlanSteps(rawPlan, { maxSteps: limit, allowedTools })
    } catch (e) {
      error = e.message
      steps = []
    }

    const action = decision?.action || 'respond'
    if (!steps.length) {
      if (action === 'retrieve_memory') {
        steps = [
          {
            id: 'step-1',
            action: 'retrieve_memory',
            toolName: null,
            description: defaultDescription('retrieve_memory'),
            dependsOn: [],
            risk: 'low',
            blocked: false,
            status: 'pending'
          },
          {
            id: 'step-2',
            action: 'respond',
            toolName: null,
            description: 'Susun balasan dari konteks yang ditemukan',
            dependsOn: ['step-1'],
            risk: 'low',
            blocked: false,
            status: 'pending'
          }
        ]
      } else if (action === 'use_tool' && decision?.toolName) {
        steps = [
          {
            id: 'step-1',
            action: 'use_tool',
            toolName: decision.toolName,
            description: `Gunakan tool ${decision.toolName} bila perlu`,
            dependsOn: [],
            risk: isHighRiskTool(decision.toolName) ? 'high' : 'low',
            blocked: false,
            status: 'pending'
          },
          {
            id: 'step-2',
            action: 'respond',
            toolName: null,
            description: 'Sampaikan hasil atau lanjutkan balasan',
            dependsOn: ['step-1'],
            risk: 'low',
            blocked: false,
            status: 'pending'
          }
        ]
      } else {
        steps = [
          {
            id: 'step-1',
            action,
            toolName: action === 'use_tool' ? decision?.toolName || null : null,
            description: decision?.reason || defaultDescription(action),
            dependsOn: [],
            risk: action === 'request_approval' || action === 'refuse' ? 'medium' : 'low',
            blocked: false,
            status: 'pending'
          }
        ]
      }
    }

    return {
      goal: cleanText(objective || decision?.reason || 'menanggapi pesan').slice(0, 200),
      steps,
      status: 'ready',
      stopped: false,
      stopReason: null,
      needsMoreInfo: action === 'clarify' || action === 'retrieve_memory',
      maxSteps: limit,
      error
    }
  }

  /**
   * Perbarui rencana berdasarkan hasil sebuah langkah.
   * - Kegagalan sebuah langkah membuat langkah turunan yang menunggu dilewati.
   * - `stop: true` menghentikan sisa rencana.
   */
  updatePlan(plan, { stepId = null, stepIndex = null, outcome = 'success', note = null, stop = false, stopReason = null } = {}) {
    if (!plan || !Array.isArray(plan.steps)) throw new Error('Rencana tidak valid')
    const next = {
      ...plan,
      steps: plan.steps.map((step) => ({ ...step, dependsOn: [...(step.dependsOn || [])] }))
    }

    if (stop) {
      for (const step of next.steps) {
        if (step.status === 'pending') step.status = 'skipped'
      }
      next.status = 'stopped'
      next.stopped = true
      next.stopReason = stopReason || 'dihentikan'
      return next
    }

    const index =
      stepId != null
        ? next.steps.findIndex((step) => step.id === stepId)
        : Number.isInteger(stepIndex)
          ? stepIndex
          : -1
    if (index < 0 || index >= next.steps.length) throw new Error('Langkah rencana tidak ditemukan')
    const target = next.steps[index]
    if (target.status !== 'pending') {
      throw new Error(`Langkah ${target.id} sudah berstatus ${target.status}`)
    }

    if (outcome === 'failure') {
      target.status = 'failed'
      const blocked = new Set([target.id])
      let changed = true
      while (changed) {
        changed = false
        for (const step of next.steps) {
          if (step.status !== 'pending') continue
          if ((step.dependsOn || []).some((dep) => blocked.has(dep))) {
            step.status = 'skipped'
            blocked.add(step.id)
            changed = true
          }
        }
      }
    } else if (outcome === 'skipped') {
      target.status = 'skipped'
    } else {
      target.status = 'completed'
    }
    if (note != null) target.note = cleanText(note).slice(0, 200)

    const pending = next.steps.filter((step) => step.status === 'pending')
    const failed = next.steps.some((step) => step.status === 'failed')
    if (!pending.length) {
      next.status = failed ? 'partial' : 'completed'
    } else {
      next.status = 'in_progress'
    }
    return next
  }
}

/** Representasi ringkas rencana untuk prompt (bukan chain-of-thought mentah). */
export function formatPlanForPrompt(plan, { maxSteps = DEFAULT_STEP_LIMIT } = {}) {
  if (!plan || !Array.isArray(plan.steps) || !plan.steps.length) return ''
  const limit = clampInt(maxSteps, DEFAULT_STEP_LIMIT, 1, 20)
  const lines = ['[Rencana tindakan saat ini]']
  for (const step of plan.steps.slice(0, limit)) {
    const tool = step.toolName ? ` (${step.toolName})` : ''
    lines.push(`- ${step.id} [${step.action}${tool}] ${step.description}${step.status !== 'pending' ? ` [${step.status}]` : ''}`)
  }
  if (plan.status !== 'ready') lines.push(`- Status rencana: ${plan.status}${plan.stopReason ? ` (${plan.stopReason})` : ''}`)
  return lines.join('\n')
}
