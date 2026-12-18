import test from 'node:test'
import assert from 'node:assert/strict'
import { runAgent } from '../src/agent.js'

function toolCallResponse(id, name, args) {
  return {
    content: null,
    toolCalls: [{ id, name, arguments: JSON.stringify(args) }],
    assistantMessage: {
      role: 'assistant',
      content: null,
      tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }]
    }
  }
}

const toolSchema = (name) => ({
  type: 'function',
  function: { name, description: 'test tool', parameters: { type: 'object', properties: {} } }
})

test('runAgent mengeksekusi tool lalu memakai hasilnya', async () => {
  const calls = []
  const responses = [
    toolCallResponse('t1', 'kali_dua', { x: 2 }),
    { content: 'hasilnya 4', toolCalls: [], assistantMessage: { role: 'assistant', content: 'hasilnya 4' } }
  ]
  const llm = {
    chatMessage: async (options) => {
      calls.push(options)
      return responses.shift()
    }
  }
  const tools = [
    {
      schema: toolSchema('kali_dua'),
      handler: async ({ x }) => x * 2
    }
  ]

  const result = await runAgent({
    llm,
    messages: [{ role: 'user', content: 'hitung' }],
    tools,
    maxSteps: 3
  })

  assert.equal(result.text, 'hasilnya 4')
  assert.equal(calls.length, 2)
  assert.equal(calls[0].tools.length, 1)
  const toolMessage = calls[1].messages.at(-1)
  assert.equal(toolMessage.role, 'tool')
  assert.equal(toolMessage.tool_call_id, 't1')
  assert.equal(toolMessage.content, '4')
})

test('runAgent tanpa tool langsung mengembalikan jawaban', async () => {
  const llm = {
    chatMessage: async () => ({
      content: 'halo juga',
      toolCalls: [],
      assistantMessage: { role: 'assistant', content: 'halo juga' }
    })
  }
  const result = await runAgent({ llm, messages: [{ role: 'user', content: 'halo' }], tools: [] })
  assert.equal(result.text, 'halo juga')
  assert.equal(result.steps, 1)
})

test('runAgent mengubah error tool menjadi pesan untuk model', async () => {
  const responses = [
    toolCallResponse('t1', 'rusak', {}),
    { content: 'maaf, tool gagal', toolCalls: [], assistantMessage: { role: 'assistant', content: 'maaf, tool gagal' } }
  ]
  const seen = []
  const llm = {
    chatMessage: async (options) => {
      seen.push(options)
      return responses.shift()
    }
  }
  const tools = [
    {
      schema: toolSchema('rusak'),
      handler: async () => {
        throw new Error('boom')
      }
    }
  ]
  const result = await runAgent({ llm, messages: [{ role: 'user', content: 'x' }], tools })
  assert.equal(result.text, 'maaf, tool gagal')
  assert.match(seen[1].messages.at(-1).content, /boom/)
})
