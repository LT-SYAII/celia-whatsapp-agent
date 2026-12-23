import test from 'node:test'
import assert from 'node:assert/strict'
import { LLM } from '../src/llm.js'

function makeLlm(overrides = {}) {
  return new LLM({
    baseUrl: 'http://test.local/v1',
    apiKey: 'k',
    model: 'm',
    maxRetries: 0,
    retryDelayMs: 1,
    ...overrides
  })
}

function okResponse(content = 'ok') {
  return new Response(
    JSON.stringify({
      choices: [{ message: { role: 'assistant', content } }],
      usage: { prompt_tokens: 1, completion_tokens: 1 }
    }),
    { status: 200, headers: { 'content-type': 'application/json' } }
  )
}

async function withFetch(fake, fn) {
  const original = globalThis.fetch
  globalThis.fetch = fake
  try {
    return await fn()
  } finally {
    globalThis.fetch = original
  }
}

test('LLM retry saat fetch gagal lalu berhasil', async () => {
  let calls = 0
  await withFetch(
    async () => {
      calls += 1
      if (calls === 1) throw new TypeError('fetch failed')
      return okResponse('halo')
    },
    async () => {
      const llm = makeLlm({ maxRetries: 2 })
      assert.equal(await llm.chat({ messages: [{ role: 'user', content: 'hai' }] }), 'halo')
      assert.equal(calls, 2)
    }
  )
})

test('LLM retry saat HTTP 503 lalu berhasil', async () => {
  let calls = 0
  await withFetch(
    async () => {
      calls += 1
      if (calls === 1) return new Response('down', { status: 503 })
      return okResponse()
    },
    async () => {
      const llm = makeLlm({ maxRetries: 2 })
      assert.equal(await llm.chat({ messages: [] }), 'ok')
      assert.equal(calls, 2)
    }
  )
})

test('LLM tidak retry untuk error 400', async () => {
  let calls = 0
  await withFetch(
    async () => {
      calls += 1
      return new Response('bad request', { status: 400 })
    },
    async () => {
      const llm = makeLlm({ maxRetries: 2 })
      await assert.rejects(() => llm.chat({ messages: [] }), /LLM error 400/)
      assert.equal(calls, 1)
    }
  )
})

test('LLM membungkus timeout dengan pesan yang jelas', async () => {
  await withFetch(
    async () => {
      const e = new Error('The operation was aborted due to timeout')
      e.name = 'TimeoutError'
      throw e
    },
    async () => {
      const llm = makeLlm({ timeoutMs: 5000 })
      await assert.rejects(() => llm.chat({ messages: [] }), /LLM timeout setelah 5000ms/)
    }
  )
})

test('LLM mengulang tanpa temperature saat provider menolaknya', async () => {
  const bodies = []
  await withFetch(
    async (_url, init) => {
      bodies.push(JSON.parse(init.body))
      if (bodies.length === 1) return new Response('temperature must be 1', { status: 400 })
      return okResponse()
    },
    async () => {
      const llm = makeLlm({ temperature: 0.8 })
      assert.equal(await llm.chat({ messages: [] }), 'ok')
      assert.equal(bodies[0].temperature, 0.8)
      assert.equal('temperature' in bodies[1], false)
      assert.equal(llm.supportsTemperature, false)
    }
  )
})

test('LLM memanggil onUsage dengan token pemakaian', async () => {
  const usages = []
  await withFetch(
    async () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { role: 'assistant', content: 'ok' } }],
          usage: { prompt_tokens: 12, completion_tokens: 3 }
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      ),
    async () => {
      const llm = makeLlm({
        onUsage: (usage) => usages.push(usage)
      })
      await llm.chat({ messages: [], usageContext: { chatJid: '1@g.us', purpose: 'reply' } })
      assert.equal(usages.length, 1)
      assert.equal(usages[0].chatJid, '1@g.us')
      assert.equal(usages[0].purpose, 'reply')
      assert.equal(usages[0].promptTokens, 12)
      assert.equal(usages[0].completionTokens, 3)
      assert.equal(usages[0].totalTokens, 15)
    }
  )
})

test('LLM membatasi request konkuren', async () => {
  let active = 0
  let maxActive = 0
  await withFetch(
    async () => {
      active += 1
      maxActive = Math.max(maxActive, active)
      await new Promise((resolve) => setTimeout(resolve, 10))
      active -= 1
      return okResponse()
    },
    async () => {
      const llm = makeLlm({ maxConcurrent: 2 })
      await Promise.all(Array.from({ length: 6 }, () => llm.chat({ messages: [] })))
      assert.ok(maxActive <= 2, `konkurensi ${maxActive} melebihi batas`)
    }
  )
})
