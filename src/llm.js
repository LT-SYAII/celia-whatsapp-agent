import { parseJsonLoose, sleep } from './util.js'
import { log } from './log.js'

const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504])
const RETRYABLE_CAUSES = new Set([
  'ECONNRESET',
  'ECONNREFUSED',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EAI_AGAIN',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_SOCKET'
])

function isRetryableError(error) {
  if (!error) return false
  if (error.name === 'TimeoutError' || error.name === 'AbortError') return true
  if (/fetch failed/i.test(String(error.message))) return true
  return RETRYABLE_CAUSES.has(error.cause?.code)
}

function describeError(error, timeoutMs) {
  if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
    return new Error(`LLM timeout setelah ${timeoutMs}ms`)
  }
  const cause = error?.cause?.code || error?.cause?.message
  return new Error(`LLM gagal terhubung${cause ? ` (${cause})` : ''}: ${error.message}`)
}

/**
 * Klien LLM generik untuk API bergaya OpenAI chat completions.
 * Provider apa pun yang kompatibel bisa dipakai lewat LLM_BASE_URL.
 * Mendukung tool calling, konten multimodal, retry, dan batas konkurensi.
 */
export class LLM {
  constructor({
    baseUrl = '',
    apiKey = '',
    model = '',
    maxTokens = 300,
    temperature = 0.8,
    timeoutMs = 60000,
    maxRetries = 2,
    retryDelayMs = 1500,
    maxConcurrent = 2,
    onUsage = null
  } = {}) {
    this.baseUrl = baseUrl
    this.apiKey = apiKey
    this.model = model
    this.maxTokens = maxTokens
    this.temperature = temperature
    this.timeoutMs = timeoutMs
    this.maxRetries = maxRetries
    this.retryDelayMs = retryDelayMs
    this.maxConcurrent = Math.max(1, maxConcurrent)
    this.onUsage = onUsage
    // Sebagian provider hanya menerima temperature 1 atau menolaknya sama sekali.
    this.supportsTemperature = true
    this.active = 0
    this.queue = []
  }

  get enabled() {
    return Boolean(this.baseUrl && this.apiKey && this.model)
  }

  #acquire() {
    if (this.active < this.maxConcurrent) {
      this.active += 1
      return Promise.resolve()
    }
    return new Promise((resolve) => this.queue.push(resolve))
  }

  #release() {
    const next = this.queue.shift()
    if (next) next()
    else this.active -= 1
  }

  #post(url, body, timeoutMs) {
    return fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs)
    })
  }

  /**
   * Satu request chat completion.
   * @returns {Promise<{content: string|null, toolCalls: Array<{id: string, name: string, arguments: string}>, assistantMessage: object} | null>}
   */
  async chatMessage(options) {
    if (!this.enabled) return null
    await this.#acquire()
    try {
      return await this.#chatMessageInner(options)
    } finally {
      this.#release()
    }
  }

  async #chatMessageInner({
    messages,
    temperature = this.temperature,
    maxTokens = this.maxTokens,
    timeoutMs = this.timeoutMs,
    tools = null,
    toolChoice = 'auto',
    usageContext = null
  }) {
    const url = `${String(this.baseUrl).replace(/\/+$/, '')}/chat/completions`
    const started = Date.now()
    const baseBody = { model: this.model, messages, max_tokens: maxTokens }
    if (tools?.length) {
      baseBody.tools = tools
      baseBody.tool_choice = toolChoice
    }

    const attempts = Math.max(1, this.maxRetries + 1)
    let temperatureRetried = false
    let lastError = null

    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      const body =
        temperature !== null && temperature !== undefined && this.supportsTemperature
          ? { ...baseBody, temperature }
          : baseBody

      try {
        const res = await this.#post(url, body, timeoutMs)

        if (!res.ok) {
          const errorBody = await res.text().catch(() => '')

          // Provider menolak temperature selain 1: ulangi sekali tanpa temperature.
          if (
            res.status === 400 &&
            /temperature/i.test(errorBody) &&
            'temperature' in body &&
            !temperatureRetried
          ) {
            temperatureRetried = true
            this.supportsTemperature = false
            attempt -= 1
            continue
          }

          if (RETRYABLE_STATUS.has(res.status) && attempt < attempts) {
            const delay = this.retryDelayMs * attempt
            log(`[llm] HTTP ${res.status}, percobaan ${attempt}/${attempts}, ulangi dalam ${delay}ms`)
            await sleep(delay)
            continue
          }

          throw new Error(`LLM error ${res.status}: ${errorBody.slice(0, 300)}`)
        }

        const data = await res.json()
        const assistantMessage = data?.choices?.[0]?.message
        if (!assistantMessage) return null

        const usage = data?.usage
        if (this.onUsage) {
          try {
            await this.onUsage({
              ...(usageContext || {}),
              model: this.model,
              promptTokens: Number(usage?.prompt_tokens) || 0,
              completionTokens: Number(usage?.completion_tokens) || 0,
              totalTokens:
                (Number(usage?.prompt_tokens) || 0) + (Number(usage?.completion_tokens) || 0)
            })
          } catch {
            // pencatatan usage tidak boleh menggagalkan balasan
          }
        }
        log(
          `[llm] ${this.model} ${messages.length} pesan${tools?.length ? `, ${tools.length} tool` : ''} -> ${Date.now() - started}ms${
            usage ? ` (${usage.prompt_tokens ?? '?'}/${usage.completion_tokens ?? '?'} token)` : ''
          }`
        )

        const toolCalls = (assistantMessage.tool_calls || []).map((call) => ({
          id: call.id,
          name: call.function?.name,
          arguments: call.function?.arguments || '{}'
        }))

        return {
          content: assistantMessage.content?.trim() ?? null,
          toolCalls,
          assistantMessage
        }
      } catch (e) {
        lastError = e
        if (isRetryableError(e) && attempt < attempts) {
          const delay = this.retryDelayMs * attempt
          log(`[llm] ${e.message}, percobaan ${attempt}/${attempts}, ulangi dalam ${delay}ms`)
          await sleep(delay)
          continue
        }
        throw describeError(e, timeoutMs)
      }
    }

    throw describeError(lastError, timeoutMs)
  }

  async chat(options) {
    const result = await this.chatMessage(options)
    return result?.content ?? null
  }

  async chatJSON(options) {
    const out = await this.chat(options)
    return parseJsonLoose(out)
  }
}
