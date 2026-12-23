import test from 'node:test'
import assert from 'node:assert/strict'
import { runAgent } from '../src/agent.js'

function toolSchema(name) {
  return {
    type: 'function',
    function: { name, description: 'test', parameters: { type: 'object', properties: {} } }
  }
}

function toolCallResponse(calls) {
  return {
    content: null,
    toolCalls: calls,
    assistantMessage: {
      role: 'assistant',
      content: null,
      tool_calls: calls.map((call) => ({
        id: call.id,
        type: 'function',
        function: { name: call.name, arguments: call.arguments }
      }))
    }
  }
}

test('runAgent membatasi jumlah pemanggilan tool (maxToolCalls)', async () => {
  let executed = 0
  const llm = {
    chatMessage: async () => ({
      content: null,
      toolCalls: [
        { id: 't1', name: 'echo', arguments: '{"x":1}' },
        { id: 't2', name: 'echo', arguments: '{"x":2}' },
        { id: 't3', name: 'echo', arguments: '{"x":3}' }
      ],
      assistantMessage: { role: 'assistant', content: null, tool_calls: [] }
    }),
    chat: async () => 'jawaban akhir'
  }
  const tools = [
    {
      schema: toolSchema('echo'),
      handler: async () => {
        executed += 1
        return 'ok'
      }
    }
  ]
  const result = await runAgent({
    llm,
    messages: [{ role: 'user', content: 'halo' }],
    tools,
    maxSteps: 3,
    maxToolCalls: 2,
    toolTimeoutMs: 1000
  })
  assert.equal(executed, 2)
  assert.equal(result.text, 'jawaban akhir')
})

test('runAgent membatasi waktu eksekusi tool (toolTimeoutMs)', async () => {
  let executed = 0
  const llm = {
    chatMessage: async () => ({
      content: null,
      toolCalls: [{ id: 't1', name: 'lambat', arguments: '{}' }],
      assistantMessage: { role: 'assistant', content: null, tool_calls: [] }
    }),
    chat: async (options) => {
      const toolMessage = options.messages.find((message) => message.role === 'tool')
      assert.match(toolMessage.content, /timeout setelah 20ms/)
      return 'lanjut tanpa tool'
    }
  }
  const tools = [
    {
      schema: toolSchema('lambat'),
      handler: async () => {
        executed += 1
        return new Promise(() => {})
      }
    }
  ]
  const result = await runAgent({
    llm,
    messages: [{ role: 'user', content: 'hai' }],
    tools,
    maxSteps: 1,
    maxToolCalls: 5,
    toolTimeoutMs: 20
  })
  assert.equal(executed, 1)
  assert.equal(result.text, 'lanjut tanpa tool')
})

test('runAgent menolak argumen tool yang tidak aman atau tidak valid', async () => {
  const calls = []
  const llm = {
    chatMessage: async () => ({
      content: null,
      toolCalls: [
        { id: 't1', name: 'echo', arguments: '{"__proto__":{"polluted":true}}' },
        { id: 't2', name: 'echo', arguments: '[1,2,3]' },
        { id: 't3', name: 'echo', arguments: '{rusak' },
        { id: 't4', name: 'tidak_dikenal', arguments: '{}' },
        { id: 't5', name: 'echo', arguments: '{"ok":true}' }
      ],
      assistantMessage: { role: 'assistant', content: null, tool_calls: [] }
    }),
    chat: async () => 'selesai'
  }
  const tools = [
    {
      schema: toolSchema('echo'),
      handler: async (args) => {
        calls.push(args)
        return 'ok'
      }
    }
  ]
  const result = await runAgent({
    llm,
    messages: [{ role: 'user', content: 'tes' }],
    tools,
    maxSteps: 1,
    maxToolCalls: 10,
    toolTimeoutMs: 1000
  })
  assert.equal(result.text, 'selesai')
  assert.deepEqual(calls, [{ ok: true }])
})

test('runAgent mencegah loop tanpa akhir dengan maxSteps', async () => {
  let chatMessageCalls = 0
  let chatCalls = 0
  let executed = 0
  const llm = {
    chatMessage: async () => {
      chatMessageCalls += 1
      return {
        content: null,
        toolCalls: [{ id: `t${chatMessageCalls}`, name: 'echo', arguments: '{}' }],
        assistantMessage: { role: 'assistant', content: null, tool_calls: [] }
      }
    },
    chat: async () => {
      chatCalls += 1
      return 'stop'
    }
  }
  const tools = [
    {
      schema: toolSchema('echo'),
      handler: async () => {
        executed += 1
        return 'ok'
      }
    }
  ]
  const result = await runAgent({
    llm,
    messages: [{ role: 'user', content: 'loop' }],
    tools,
    maxSteps: 2,
    maxToolCalls: 50,
    toolTimeoutMs: 1000
  })
  assert.equal(chatMessageCalls, 2)
  assert.equal(chatCalls, 1)
  assert.equal(executed, 2)
  assert.equal(result.text, 'stop')
  assert.equal(result.steps, 2)
})
