import { log } from './log.js'

/**
 * Loop agent: panggil LLM, jalankan tool yang diminta, ulangi sampai ada
 * jawaban final atau langkah habis.
 *
 * tools: [{ schema: { type: 'function', function: { name, description, parameters } }, handler(args) }]
 */
export async function runAgent({
  llm,
  messages,
  tools = [],
  maxSteps = 4,
  usageContext = null
}) {
  const schemas = tools.map((tool) => tool.schema)
  const byName = new Map(tools.map((tool) => [tool.schema.function.name, tool]))
  const working = [...messages]
  const toolNames = []
  let steps = 0

  while (steps < maxSteps) {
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
      log(`[tool] ${call.name}(${String(call.arguments).slice(0, 160)})`)
      if (!tool) {
        output = `Tool "${call.name}" tidak tersedia.`
      } else {
        try {
          const args = JSON.parse(call.arguments || '{}')
          output = await tool.handler(args)
        } catch (e) {
          output = `Gagal menjalankan ${call.name}: ${e.message}`
        }
      }
      log(`[tool] ${call.name} -> ${String(output ?? '').replace(/\s+/g, ' ').slice(0, 160)}`)
      working.push({
        role: 'tool',
        tool_call_id: call.id,
        content: String(output ?? '').slice(0, 4000)
      })
    }
  }

  // Langkah habis: minta rangkuman final tanpa tool.
  const final = await llm.chat({
    messages: [
      ...working,
      { role: 'user', content: 'Langkah tool sudah habis. Berikan jawaban akhir singkat ke pengguna.' }
    ],
    usageContext
  })
  return { text: final, steps, toolCalls: [], toolNames }
}
