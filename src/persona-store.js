import fs from 'node:fs'
import path from 'node:path'
import { loadPersona } from './persona.js'

export const PERSONA_LIMITS = Object.freeze({
  profileMaxChars: 20000,
  characterMaxChars: 20000,
  examplesMaxItems: 30,
  exampleMaxChars: 500
})

const RANGE_DEFAULTS = {
  replyDelayMs: { type: 'numberRange', length: 2, min: 0, max: 60000, nondecreasing: true }
}

/**
 * Whitelist field persona yang boleh diubah lewat dashboard. Semua nilai
 * divalidasi ketat sebelum menyentuh file; field asing ditolak.
 */
export const PERSONA_CONFIG_SCHEMA = Object.freeze({
  enabled: { type: 'boolean' },
  vision: { type: 'enum', values: ['humanlike', 'default'] },
  identity: { type: 'enum', values: ['character', 'mimic', 'assistant'] },
  ownerName: { type: 'string', maxLength: 80 },
  replyChance: { type: 'number', min: 0, max: 1 },
  autoChatGroups: { type: 'stringList', maxItems: 100, maxLength: 100 },
  maxContextMessages: { type: 'integer', min: 1, max: 200 },
  maxContextChars: { type: 'integer', min: 200, max: 200000 },
  memoryRecallEnabled: { type: 'boolean' },
  memoryRecallEpisodes: { type: 'integer', min: 0, max: 20 },
  socialEnabled: { type: 'boolean' },
  socialMaxItems: { type: 'integer', min: 0, max: 50 },
  groupTopics: {
    type: 'object',
    fields: {
      coolingAfterSec: { type: 'number', min: 0, max: 86400 },
      supersedeAfterSec: { type: 'number', min: 0, max: 86400 }
    }
  },
  learning: {
    type: 'object',
    fields: {
      enabled: { type: 'boolean' },
      minConfidence: { type: 'number', min: 0, max: 1 },
      maxItems: { type: 'integer', min: 1, max: 50 },
      maxItemsPerBatch: { type: 'integer', min: 1, max: 100 },
      batchSize: { type: 'integer', min: 1, max: 500 },
      maxTokens: { type: 'integer', min: 1, max: 8000 },
      timeoutMs: { type: 'integer', min: 1000, max: 120000 },
      leaseSec: { type: 'integer', min: 10, max: 3600 },
      retryBackoffSec: { type: 'integer', min: 0, max: 3600 },
      preferenceTtlSec: { type: 'integer', min: 60, max: 31536000 },
      maxProfileFacts: { type: 'integer', min: 1, max: 100 },
      retentionDays: { type: 'integer', min: 1, max: 3650 },
      socialExtraction: {
        type: 'object',
        fields: {
          enabled: { type: 'boolean' },
          every: { type: 'integer', min: 1, max: 1000 },
          maxMessages: { type: 'integer', min: 1, max: 200 },
          maxTokens: { type: 'integer', min: 1, max: 8000 },
          timeoutMs: { type: 'integer', min: 1000, max: 120000 },
          maxItemsPerKind: { type: 'integer', min: 1, max: 20 }
        }
      }
    }
  },
  cognitive: {
    type: 'object',
    fields: {
      enabled: { type: 'boolean' },
      maxReasoningIterations: { type: 'integer', min: 0, max: 10 },
      maxPlanSteps: { type: 'integer', min: 1, max: 20 },
      timeoutMs: { type: 'integer', min: 1000, max: 120000 },
      maxTokens: { type: 'integer', min: 1, max: 8000 },
      temperature: { type: 'number', min: 0, max: 2 },
      minConfidence: { type: 'number', min: 0, max: 1 },
      goalTtlSec: {
        type: 'object',
        fields: {
          conversation: { type: 'integer', min: 60, max: 31536000 },
          temporary: { type: 'integer', min: 60, max: 31536000 },
          long_term: { type: 'integer', min: 60, max: 31536000 }
        }
      }
    }
  },
  governance: {
    type: 'object',
    fields: {
      reviewEvery: { type: 'integer', min: 1, max: 1000 },
      strategyTtlSec: { type: 'integer', min: 60, max: 31536000 }
    }
  },
  evaluation: {
    type: 'object',
    fields: {
      enabled: { type: 'boolean' },
      maxTokens: { type: 'integer', min: 1, max: 8000 },
      timeoutMs: { type: 'integer', min: 1000, max: 120000 },
      minScore: { type: 'number', min: 0, max: 1 }
    }
  },
  initiative: {
    type: 'object',
    fields: {
      enabled: { type: 'boolean' },
      maxPerDay: { type: 'integer', min: 0, max: 100 },
      maxPerDayGroup: { type: 'integer', min: 0, max: 100 },
      minGapSec: { type: 'number', min: 0, max: 604800 },
      minQuietSec: { type: 'number', min: 0, max: 604800 },
      minGreetingGapSec: { type: 'number', min: 0, max: 2592000 },
      maxAgendaAgeSec: { type: 'number', min: 0, max: 604800 },
      quietHoursStart: { type: 'integer', min: 0, max: 23 },
      quietHoursEnd: { type: 'integer', min: 0, max: 23 },
      maxCandidatesPerTick: { type: 'integer', min: 1, max: 20 }
    }
  },
  replyDelayMs: RANGE_DEFAULTS.replyDelayMs,
  groupCooldownSec: { type: 'number', min: 0, max: 3600 },
  readReceipts: { type: 'boolean' },
  multiBubble: { type: 'boolean' },
  maxBubbles: { type: 'integer', min: 1, max: 5 },
  stickerOnEveryReply: { type: 'boolean' },
  stickerReplyToSticker: { type: 'boolean' },
  shortSlang: { type: 'boolean' },
  debounceMs: { type: 'number', min: 0, max: 60000 },
  debounceMaxWaitMs: { type: 'number', min: 0, max: 120000 },
  maxMessageAgeSec: { type: 'number', min: 0, max: 86400 },
  summaryEnabled: { type: 'boolean' },
  summarizeEvery: { type: 'integer', min: 1, max: 1000 },
  profilesEnabled: { type: 'boolean' },
  profileEvery: { type: 'integer', min: 1, max: 1000 },
  followUpEnabled: { type: 'boolean' },
  followUpDelaySec: { type: 'number', min: 0, max: 86400 },
  followUpMaxPerHour: { type: 'number', min: 0, max: 100 },
  reminderMaxPerDay: { type: 'number', min: 0, max: 100 },
  memoryRetentionDays: { type: 'integer', min: 1, max: 3650 },
  ownerOnlyDMs: { type: 'boolean' },
  autonomy: {
    type: 'object',
    fields: {
      enabled: { type: 'boolean' },
      level: { type: 'enum', values: ['low', 'medium', 'high'] },
      minIntervalSec: { type: 'number', min: 0, max: 86400 },
      maxRepliesPerHour: { type: 'integer', min: 1, max: 1000 },
      prefilter: { type: 'boolean' },
      mediaChance: { type: 'number', min: 0, max: 1 },
      stickerOnlyChance: { type: 'number', min: 0, max: 1 },
      keywords: { type: 'stringList', maxItems: 100, maxLength: 80 }
    }
  },
  selfLearn: {
    type: 'object',
    fields: {
      enabled: { type: 'boolean' },
      reflectEvery: { type: 'integer', min: 1, max: 1000 }
    }
  }
})

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function normalizeNewlines(value) {
  return String(value).replace(/\r\n?/g, '\n')
}

function hasNullByte(value) {
  return String(value).includes('\0')
}

function validateText(value, field, maxLength) {
  if (typeof value !== 'string') throw new Error(`${field} harus string`)
  if (hasNullByte(value)) throw new Error(`${field} mengandung karakter tidak valid`)
  const text = normalizeNewlines(value).trim()
  if (text.length > maxLength) throw new Error(`${field} maksimal ${maxLength} karakter`)
  return text
}

function validateStringList(value, field, { maxItems, maxLength }) {
  if (!Array.isArray(value)) throw new Error(`${field} harus array string`)
  if (value.length > maxItems) throw new Error(`${field} maksimal ${maxItems} item`)
  const out = []
  const seen = new Set()
  for (const item of value) {
    if (typeof item !== 'string') throw new Error(`${field} harus berisi string`)
    if (hasNullByte(item)) throw new Error(`${field} mengandung karakter tidak valid`)
    const text = item.trim()
    if (!text) continue
    if (text.length > maxLength) throw new Error(`${field} tiap item maksimal ${maxLength} karakter`)
    if (!seen.has(text)) {
      seen.add(text)
      out.push(text)
    }
  }
  return out
}

function validateBySchema(value, field, schema) {
  switch (schema.type) {
    case 'boolean':
      if (typeof value !== 'boolean') throw new Error(`${field} harus boolean`)
      return value
    case 'string':
      return validateText(value, field, schema.maxLength)
    case 'enum':
      if (typeof value !== 'string' || !schema.values.includes(value)) {
        throw new Error(`${field} harus salah satu dari: ${schema.values.join(', ')}`)
      }
      return value
    case 'number':
    case 'integer': {
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new Error(`${field} harus angka`)
      }
      if (schema.type === 'integer' && !Number.isInteger(value)) {
        throw new Error(`${field} harus bilangan bulat`)
      }
      if (value < schema.min || value > schema.max) {
        throw new Error(`${field} harus dalam rentang ${schema.min}-${schema.max}`)
      }
      return value
    }
    case 'numberRange': {
      if (!Array.isArray(value) || value.length !== schema.length) {
        throw new Error(`${field} harus array ${schema.length} angka`)
      }
      const nums = value.map((item, index) => {
        const label = `${field}[${index}]`
        if (typeof item !== 'number' || !Number.isFinite(item)) {
          throw new Error(`${label} harus angka`)
        }
        if (item < schema.min || item > schema.max) {
          throw new Error(`${label} harus dalam rentang ${schema.min}-${schema.max}`)
        }
        return item
      })
      if (schema.nondecreasing && nums[0] > nums[1]) {
        throw new Error(`${field} harus berurutan naik`)
      }
      return nums
    }
    case 'stringList':
      return validateStringList(value, field, schema)
    case 'object':
      return validateConfigPatch(value, schema.fields, field)
    default:
      throw new Error(`schema field tidak dikenal: ${field}`)
  }
}

function validateConfigPatch(raw, fields, prefix = 'config') {
  if (!isPlainObject(raw)) throw new Error(`${prefix} harus berupa objek`)
  const out = {}
  for (const [key, value] of Object.entries(raw)) {
    const field = `${prefix}.${key}`
    const schema = fields[key]
    if (!schema) throw new Error(`field ${field} tidak dikenal`)
    const validated = validateBySchema(value, field, schema)
    if (schema.type === 'object' && Object.keys(validated).length === 0) continue
    out[key] = validated
  }
  return out
}

export function validatePersonaConfigPatch(raw) {
  return validateConfigPatch(raw, PERSONA_CONFIG_SCHEMA)
}

function pickBySchema(source, fields) {
  const out = {}
  if (!isPlainObject(source)) return out
  for (const [key, schema] of Object.entries(fields)) {
    if (schema.type === 'object') {
      const nested = pickBySchema(source[key], schema.fields)
      if (Object.keys(nested).length) out[key] = nested
    } else if (source[key] !== undefined) {
      out[key] = Array.isArray(source[key])
        ? source[key].map((item) => (isPlainObject(item) ? { ...item } : item))
        : source[key]
    }
  }
  return out
}

/** Ambil hanya field persona yang aman ditampilkan/disimpan dari config. */
export function pickPersonaConfig(personaConfig = {}) {
  return pickBySchema(personaConfig, PERSONA_CONFIG_SCHEMA)
}

function mergeDeep(base, patch) {
  const out = { ...(isPlainObject(base) ? base : {}) }
  for (const [key, value] of Object.entries(patch || {})) {
    if (isPlainObject(value) && isPlainObject(out[key])) {
      out[key] = mergeDeep(out[key], value)
    } else if (isPlainObject(value)) {
      out[key] = mergeDeep({}, value)
    } else if (Array.isArray(value)) {
      out[key] = value.slice()
    } else {
      out[key] = value
    }
  }
  return out
}

/**
 * Merge deep ke objek target tanpa mengganti identitas target maupun nested
 * object. Ini penting agar semua layanan yang memegang referensi config tetap
 * melihat nilai terbaru setelah persona disimpan dari dashboard.
 */
function mergeDeepInPlace(target, patch) {
  const out = isPlainObject(target) ? target : {}
  for (const [key, value] of Object.entries(patch || {})) {
    if (isPlainObject(value)) {
      if (!isPlainObject(out[key])) out[key] = {}
      mergeDeepInPlace(out[key], value)
    } else if (Array.isArray(value)) {
      out[key] = value.slice()
    } else {
      out[key] = value
    }
  }
  return out
}

function flattenKeys(value, prefix = '', out = []) {
  if (!isPlainObject(value)) {
    if (prefix) out.push(prefix)
    return out
  }
  for (const [key, item] of Object.entries(value)) {
    const next = prefix ? `${prefix}.${key}` : key
    if (isPlainObject(item)) flattenKeys(item, next, out)
    else out.push(next)
  }
  return out
}

function normalizeFilePatch(raw) {
  if (!isPlainObject(raw)) throw new Error('payload persona harus berupa objek')
  const allowed = new Set(['profile', 'character', 'examples'])
  for (const key of Object.keys(raw)) {
    if (!allowed.has(key)) throw new Error(`field file persona tidak dikenal: ${key}`)
  }
  const out = {}
  if ('profile' in raw) {
    out.profile = validateText(raw.profile, 'profile', PERSONA_LIMITS.profileMaxChars)
  }
  if ('character' in raw) {
    out.character = validateText(raw.character, 'character', PERSONA_LIMITS.characterMaxChars)
  }
  if ('examples' in raw) {
    out.examples = validateStringList(raw.examples, 'examples', {
      maxItems: PERSONA_LIMITS.examplesMaxItems,
      maxLength: PERSONA_LIMITS.exampleMaxChars
    })
  }
  return out
}

function stageWrite(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  let mode = 0o600
  try {
    mode = fs.statSync(filePath).mode & 0o777
  } catch {
    // file baru memakai mode 0600
  }
  const tmp = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`
  fs.writeFileSync(tmp, content, { encoding: 'utf8', mode })
  return { tmp, filePath }
}

function commitStaged(staged) {
  const committed = []
  try {
    for (const item of staged) {
      fs.renameSync(item.tmp, item.filePath)
      committed.push(item.filePath)
    }
  } catch (error) {
    for (const item of staged) {
      try {
        if (fs.existsSync(item.tmp)) fs.unlinkSync(item.tmp)
      } catch {
        // abaikan pembersihan file sementara
      }
    }
    throw error
  }
  return committed
}

function fileMeta(filePath) {
  try {
    const stat = fs.statSync(filePath)
    return { exists: true, size: stat.size, updatedAt: Math.round(stat.mtimeMs) }
  } catch {
    return { exists: false, size: 0, updatedAt: null }
  }
}

/**
 * Penyimpan persona + config persona yang tervalidasi dan atomik.
 * File config asli dipertahankan apa adanya untuk field lain (termasuk rahasia);
 * hanya `persona` yang di-merge, dan isi mentah config tidak pernah dikembalikan.
 */
export class PersonaManager {
  constructor({ dir, configFile = null, config = null, persona = null } = {}) {
    if (!dir) throw new Error('direktori persona wajib diisi')
    this.dir = dir
    this.configFile = configFile
    this.config = config
    this.persona = persona
  }

  #paths() {
    return {
      profile: path.join(this.dir, 'persona.md'),
      character: path.join(this.dir, 'character.md'),
      examples: path.join(this.dir, 'examples.json')
    }
  }

  read() {
    const loaded = loadPersona(this.dir)
    const paths = this.#paths()
    const filesMeta = {}
    let updatedAt = null
    for (const key of ['profile', 'character', 'examples']) {
      filesMeta[key] = fileMeta(paths[key])
      if (filesMeta[key].updatedAt && (!updatedAt || filesMeta[key].updatedAt > updatedAt)) {
        updatedAt = filesMeta[key].updatedAt
      }
    }
    const configMeta = this.configFile ? fileMeta(this.configFile) : null
    if (configMeta?.updatedAt && (!updatedAt || configMeta.updatedAt > updatedAt)) {
      updatedAt = configMeta.updatedAt
    }
    return {
      ...loaded,
      config: pickPersonaConfig(this.config?.persona || {}),
      meta: {
        updatedAt,
        files: filesMeta,
        configFile: configMeta ? { exists: configMeta.exists, updatedAt: configMeta.updatedAt } : null,
        limits: { ...PERSONA_LIMITS }
      }
    }
  }

  #refreshRuntimePersona() {
    const freshPersona = loadPersona(this.dir)
    if (this.persona && typeof this.persona === 'object') {
      for (const key of Object.keys(this.persona)) delete this.persona[key]
      Object.assign(this.persona, freshPersona)
    }
    return freshPersona
  }

  #readConfigPersonaFromDisk() {
    if (!this.configFile || !fs.existsSync(this.configFile)) return null
    const rawText = fs.readFileSync(this.configFile, 'utf8')
    let rawConfig
    try {
      rawConfig = JSON.parse(rawText)
    } catch {
      throw new Error('config/config.json tidak valid; perbaiki manual sebelum memuat ulang')
    }
    if (!isPlainObject(rawConfig)) {
      throw new Error('config/config.json harus berupa objek')
    }
    if (!isPlainObject(rawConfig.persona)) return null
    const picked = pickPersonaConfig(rawConfig.persona)
    if (!Object.keys(picked).length) return null
    return validatePersonaConfigPatch(picked)
  }

  /**
   * Muat ulang file persona + config.persona dari disk ke runtime. Field config
   * lain (termasuk rahasia) tidak dibaca/disentuh.
   */
  reload() {
    const configPatch = this.#readConfigPersonaFromDisk()
    if (this.config && configPatch) {
      if (!isPlainObject(this.config.persona)) this.config.persona = {}
      mergeDeepInPlace(this.config.persona, configPatch)
    }
    this.#refreshRuntimePersona()
    return {
      ...this.read(),
      reloadedAt: Date.now()
    }
  }

  save(payload = {}) {
    if (!isPlainObject(payload)) throw new Error('payload persona harus berupa objek')
    const allowed = new Set(['profile', 'character', 'examples', 'config'])
    for (const key of Object.keys(payload)) {
      if (!allowed.has(key)) throw new Error(`field persona tidak dikenal: ${key}`)
    }

    const fileInput = {}
    for (const key of ['profile', 'character', 'examples']) {
      if (key in payload) fileInput[key] = payload[key]
    }
    const files = normalizeFilePatch(fileInput)
    const configPatch = 'config' in payload ? validatePersonaConfigPatch(payload.config) : null
    const configChanged = Boolean(configPatch && Object.keys(configPatch).length > 0)
    const fileKeys = Object.keys(files)
    if (!fileKeys.length && !configChanged) {
      throw new Error('tidak ada perubahan persona yang dikirim')
    }

    const paths = this.#paths()
    const staged = []
    const push = (filePath, content) => staged.push(stageWrite(filePath, content))
    try {
      if ('profile' in files) push(paths.profile, files.profile ? `${files.profile}\n` : '')
      if ('character' in files) push(paths.character, files.character ? `${files.character}\n` : '')
      if ('examples' in files) push(paths.examples, `${JSON.stringify(files.examples, null, 2)}\n`)

      if (configChanged) {
        if (!this.configFile) throw new Error('file config tidak tersedia untuk menyimpan persona')
        let rawConfig = {}
        if (fs.existsSync(this.configFile)) {
          const rawText = fs.readFileSync(this.configFile, 'utf8')
          try {
            rawConfig = JSON.parse(rawText)
          } catch {
            throw new Error('config/config.json tidak valid; perbaiki manual sebelum menyimpan')
          }
          if (!isPlainObject(rawConfig)) {
            throw new Error('config/config.json harus berupa objek')
          }
        }
        const currentPersona = isPlainObject(rawConfig.persona) ? rawConfig.persona : {}
        rawConfig.persona = mergeDeep(currentPersona, configPatch)
        push(this.configFile, `${JSON.stringify(rawConfig, null, 2)}\n`)
      }
      commitStaged(staged)
    } catch (error) {
      for (const item of staged) {
        try {
          if (fs.existsSync(item.tmp)) fs.unlinkSync(item.tmp)
        } catch {
          // abaikan
        }
      }
      throw error
    }

    if (this.config && configChanged) {
      if (!isPlainObject(this.config.persona)) this.config.persona = {}
      mergeDeepInPlace(this.config.persona, configPatch)
    }

    this.#refreshRuntimePersona()

    return {
      ...this.read(),
      reloadedAt: Date.now(),
      updated: {
        files: fileKeys,
        config: configChanged ? flattenKeys(configPatch) : []
      }
    }
  }
}

export function createPersonaManager(options) {
  return new PersonaManager(options)
}
