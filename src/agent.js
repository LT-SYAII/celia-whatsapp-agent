import { withTimeout } from './util.js'
import { log } from './log.js'
import { cidTag, safeError } from './observability.js'

const FORBIDDEN_TOOL_ARGS = new Set(['__proto__', 'constructor', 'prototype'])
const MAX_TOOL_ARGS_CHARS = 4000

function sanitizeToolArgs(rawArgs) {
  const text = String(rawArgs ?? '{}')
  if (text.length > MAX_TOOL_ARGS_CHARS) {
    throw new Error('argumen tool terlalu besar')
  }
  const args = JSON.parse(text || '{}')
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    throw new Error('argumen tool harus berupa objek JSON')
  }
  for (const key of Object.keys(args)) {
    if (FORBIDDEN_TOOL_ARGS.has(key)) {
      throw new Error(`argumen tool tidak diizinkan: ${key}`)
    }
  }
  return args
}

/**
 * Loop agent: panggil LLM, jalankan tool yang diminta, ulangi sampai ada
 * jawaban final atau langkah habis.
 *
 * tools: [{ schema: { type: 'function', function: { name, description, parameters } }, handler(args) }]
 *
 * Keamanan:
 * - Hanya tool yang terdaftar di `tools` yang bisa dijalankan (allowlist).
 * - Total pemanggilan tool dibatasi `maxToolCalls`.
 * - Setiap eksekusi tool dibatasi `toolTimeoutMs`.
 * - Argumen tool divalidasi sebagai objek JSON biasa sebelum handler dipanggil.
 */
export async function runAgent({
  llm,
  messages,
  tools = [],
  maxSteps = 4,
  maxToolCalls = 8,
  toolTimeoutMs = 15000,
  usageContext = null
}) {
  const schemas = tools.map((tool) => tool.schema)
  const byName = new Map(tools.map((tool) => [tool.schema.function.name, tool]))
  const working = [...messages]
  const toolNames = []
  const cid = cidTag(usageContext?.correlationId || null)
  const maxCalls = Math.max(0, Number(maxToolCalls) || 0)
  const stepLimit = Math.max(1, Number(maxSteps) || 1)
  let steps = 0
  let executedToolCalls = 0
  let toolLimitReached = false

  while (steps < stepLimit) {
    steps += 1
    const result = await llm.chatMessage({
      messages: working,
      tools: schemas.length ? schemas : null,
      usageContext
    })
    if (!result) return { text: null, steps, toolCalls: [], toolNames }

    if (!result.toolCalls.length) {
      return { text: result.content, steps, toolCalls: [], toolNames }
    }

    working.push(result.assistantMessage)
    for (const call of result.toolCalls) {
      toolNames.push(call.name)
      const tool = byName.get(call.name)
      let output

      if (executedToolCalls >= maxCalls) {
        toolLimitReached = true
        output = `Batas maksimal tool call (${maxCalls}) tercapai. Tool tidak dijalankan.`
      } else if (!tool) {
        output = `Tool "${call.name}" tidak tersedia.`
      } else {
        executedToolCalls += 1
        const toolStarted = Date.now()
        let toolStatus = 'ok'
        try {
          const args = sanitizeToolArgs(call.arguments)
          log(`[tool]${cid} ${call.name} argumen=[${Object.keys(args).slice(0, 6).join(', ')}]`)
          output = await withTimeout(
            Promise.resolve().then(() => tool.handler(args)),
            toolTimeoutMs,
            `Tool ${call.name}`
          )
        } catch (e) {
          toolStatus = 'error'
          output = `Gagal menjalankan ${call.name}: ${safeError(e)}`
        }
        log(
          `[tool]${cid} ${call.name} status=${toolStatus} durasi=${Date.now() - toolStarted}ms`
        )
      }

      working.push({
        role: 'tool',
        tool_call_id: call.id,
        content: String(output ?? '').slice(0, 4000)
      })
    }

    if (toolLimitReached) break
  }

  // Langkah habis: minta rangkuman final tanpa tool.
  const limitNote = toolLimitReached
    ? 'Batas pemanggilan tool sudah tercapai. Berikan jawaban akhir singkat ke pengguna tanpa memanggil tool.'
    : 'Langkah tool sudah habis. Berikan jawaban akhir singkat ke pengguna.'
  const final = await llm.chat({
    messages: [...working, { role: 'user', content: limitNote }],
    usageContext
  })
  return { text: final, steps, toolCalls: [], toolNames }
}
