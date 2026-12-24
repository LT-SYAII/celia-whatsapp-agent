import { parseJsonLoose, sleep } from './util.js'
import { log } from './log.js'
import { cidTag, redactSecrets } from './observability.js'

const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504])
const MAX_EMPTY_RETRY_TOKENS = 4096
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

function providerError(message, code = 'LLM_PROVIDER_ERROR') {
  const error = new Error(message)
  error.isProviderError = true
  error.code = code
  return error
}

function describeError(error, timeoutMs, correlationId = null) {
  let wrapped
  if (error?.isProviderError) {
    wrapped = new Error(redactSecrets(error.message, 300))
    wrapped.code = error.code || 'LLM_PROVIDER_ERROR'
  } else if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
    wrapped = new Error(`LLM timeout setelah ${timeoutMs}ms`)
  } else {
    const cause = error?.cause?.code || error?.cause?.message
    wrapped = new Error(
      `LLM gagal terhubung${cause ? ` (${cause})` : ''}: ${redactSecrets(error?.message || 'unknown', 200)}`
    )
  }
  if (correlationId) wrapped.correlationId = correlationId
  return wrapped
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
    const correlationId = usageContext?.correlationId || null
    const cid = cidTag(correlationId)
    let effectiveMaxTokens = Math.max(1, Math.floor(Number(maxTokens) || this.maxTokens || 300))

    const attempts = Math.max(1, this.maxRetries + 1)
    let temperatureRetried = false
    let emptyRetryDone = false
    let lastError = null

    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      const baseBody = { model: this.model, messages, max_tokens: effectiveMaxTokens }
      if (tools?.length) {
        baseBody.tools = tools
        baseBody.tool_choice = toolChoice
      }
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
            log(
              `[llm]${cid} HTTP ${res.status}, percobaan ${attempt}/${attempts}, ulangi dalam ${delay}ms`
            )
            await sleep(delay)
            continue
          }

          throw providerError(
            `LLM error ${res.status}: ${redactSecrets(errorBody, 300)}`,
            'LLM_HTTP_ERROR'
          )
        }

        const data = await res.json()
        const choice = data?.choices?.[0] || null
        const assistantMessage = choice?.message
        const finishReason = choice?.finish_reason ?? null
        if (!assistantMessage) {
          throw providerError(
            `LLM mengembalikan respons tanpa message (finish_reason=${finishReason || 'unknown'})`,
            'LLM_EMPTY_RESPONSE'
          )
        }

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

        const toolCalls = (assistantMessage.tool_calls || []).map((call) => ({
          id: call.id,
          name: call.function?.name,
          arguments: call.function?.arguments || '{}'
        }))
        const content =
          typeof assistantMessage.content === 'string' && assistantMessage.content.trim()
            ? assistantMessage.content.trim()
            : null
        const reasoningTokens =
          Number(usage?.completion_tokens_details?.reasoning_tokens) || 0

        if (!content && toolCalls.length === 0) {
          if (
            finishReason === 'length' &&
            !emptyRetryDone &&
            effectiveMaxTokens < MAX_EMPTY_RETRY_TOKENS
          ) {
            emptyRetryDone = true
            const nextMaxTokens = Math.min(
              MAX_EMPTY_RETRY_TOKENS,
              Math.max(effectiveMaxTokens * 2, effectiveMaxTokens + 64)
            )
            log(
              `[llm]${cid} ${this.model}${usageContext?.purpose ? ` (${usageContext.purpose})` : ''}: konten kosong (finish_reason=length, max_tokens=${effectiveMaxTokens}${
                reasoningTokens ? `, reasoning_tokens=${reasoningTokens}` : ''
              }), ulangi dengan max_tokens=${nextMaxTokens}`
            )
            effectiveMaxTokens = nextMaxTokens
            attempt -= 1
            continue
          }
          throw providerError(
            `LLM mengembalikan konten kosong (finish_reason=${
              finishReason || 'unknown'
            }${reasoningTokens ? `, reasoning_tokens=${reasoningTokens}` : ''})`,
            'LLM_EMPTY_CONTENT'
          )
        }

        const duration = Date.now() - started
        log(
          `[llm]${cid} ${this.model}${usageContext?.purpose ? ` (${usageContext.purpose})` : ''} ${messages.length} pesan${
            tools?.length ? `, ${tools.length} tool` : ''
          } -> ${duration}ms${
            usage ? ` (${usage.prompt_tokens ?? '?'}/${usage.completion_tokens ?? '?'} token)` : ''
          }`
        )

        return {
          content,
          toolCalls,
          assistantMessage
        }
      } catch (e) {
        lastError = e
        if (isRetryableError(e) && attempt < attempts) {
          const delay = this.retryDelayMs * attempt
          log(
            `[llm]${cid} ${redactSecrets(e.message, 160)}, percobaan ${attempt}/${attempts}, ulangi dalam ${delay}ms`
          )
          await sleep(delay)
          continue
        }
        const wrapped = describeError(e, timeoutMs, correlationId)
        log(`[llm]${cid} gagal setelah ${attempt}/${attempts} percobaan: ${redactSecrets(wrapped.message, 180)}`)
        throw wrapped
      }
    }

    throw describeError(lastError, timeoutMs, correlationId)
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
