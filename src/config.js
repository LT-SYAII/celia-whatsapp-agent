import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const DEFAULTS = {
  botName: 'Celia',
  ownerNumbers: [],
  mode: 'dry-run', // dry-run | approve | auto
  pairingPhone: '',
  timezone: '', // IANA timezone; kosong = otomatis dari kode negara nomor bot
  persona: {
    enabled: true,
    vision: 'humanlike', // humanlike | default
    identity: 'character', // character | mimic | assistant (mimic/assistant tetap didukung)
    ownerName: '',
    replyChance: 0.35,
    autoChatGroups: [],
    maxContextMessages: 40,
    maxContextChars: 12000,
    memoryRecallEnabled: true,
    memoryRecallEpisodes: 3,
    socialEnabled: true,
    socialMaxItems: 5,
    groupTopics: {
      coolingAfterSec: 300,
      supersedeAfterSec: 0
    },
    learning: {
      enabled: true,
      minConfidence: 0.6,
      maxItems: 5,
      maxItemsPerBatch: 10,
      batchSize: 30,
      maxTokens: 450,
      timeoutMs: 20000,
      leaseSec: 120,
      retryBackoffSec: 30,
      preferenceTtlSec: 7776000,
      maxProfileFacts: 5,
      retentionDays: 90,
      socialExtraction: {
        // Ekstraksi LLM topik/relasi/episode grup (opsional, butuh bukti).
        enabled: false,
        every: 20,
        maxMessages: 30,
        maxTokens: 500,
        timeoutMs: 20000,
        maxItemsPerKind: 3
      }
    },
    cognitive: {
      enabled: true,
      maxReasoningIterations: 2,
      maxPlanSteps: 5,
      timeoutMs: 15000,
      maxTokens: 350,
      temperature: 0.2,
      minConfidence: 0.35,
      goalTtlSec: {
        conversation: 21600,
        temporary: 86400,
        long_term: 2592000
      }
    },
    governance: {
      reviewEvery: 3,
      strategyTtlSec: 604800
    },
    evaluation: {
      // Evaluator LLM opsional; hanya berjalan bila enabled === true.
      enabled: false,
      maxTokens: 512,
      timeoutMs: 10000,
      minScore: 0.6
    },
    initiative: {
      enabled: true,
      maxPerDay: 1,
      maxPerDayGroup: 1,
      minGapSec: 3600,
      minQuietSec: 900,
      minGreetingGapSec: 86400,
      maxAgendaAgeSec: 21600,
      quietHoursStart: 22,
      quietHoursEnd: 7,
      maxCandidatesPerTick: 3
    },
    replyDelayMs: [1200, 3500],
    groupCooldownSec: 8,
    readReceipts: true,
    multiBubble: true,
    maxBubbles: 2,
    stickerOnEveryReply: false,
    stickerReplyToSticker: true,
    // Ganti kosakata panjang jadi singkatan chat santai (gpp, knp, ak, km, ...).
    shortSlang: true,
    debounceMs: 2500,
    debounceMaxWaitMs: 6000,
    // Pesan lebih tua dari ini (mis. backlog offline saat reconnect) hanya
    // disimpan sebagai konteks, tidak dibalas/ditindak.
    maxMessageAgeSec: 120,
    summaryEnabled: true,
    summarizeEvery: 20,
    profilesEnabled: true,
    profileEvery: 15,
    followUpEnabled: true,
    followUpDelaySec: 180,
    followUpMaxPerHour: 2,
    reminderMaxPerDay: 5,
    memoryRetentionDays: 90,
    ownerOnlyDMs: false,
    autonomy: {
      enabled: true,
      level: 'high',
      minIntervalSec: 45,
      maxRepliesPerHour: 12,
      prefilter: true,
      mediaChance: 0.25,
      // Peluang momen otonom grup dibalas stiker saja (tanpa memanggil LLM).
      stickerOnlyChance: 0.35,
      keywords: []
    },
    selfLearn: {
      enabled: true,
      reflectEvery: 20
    }
  },
  moderation: {
    enabled: true,
    // Siapa yang boleh meminta tool admin/pengaturan grup: "owner+admin" | "owner" | "all"
    groupAdminTools: 'owner+admin',
    warnAt: 2,
    kickAt: 5,
    strikeExpiryDays: 7,
    maxActionsPerHour: 5,
    warnCooldownMin: 10,
    llmJudge: 'flagged', // off | flagged | all
    adminReporting: {
      enabled: true,
      onlyWhenNotAdmin: true,
      perMemberCooldownSec: 1800,
      groupCooldownSec: 300,
      maxPerDay: 5,
      maxAdminsToMention: 2,
      minConfidence: 0.7
    },
    rules: {
      links: 1,
      badWords: 1,
      flood: 2,
      maxMessagesPerMinute: 10
    },
    allowedLinkDomains: [],
    badWords: [
      'anjing',
      'bangsat',
      'bajingan',
      'goblok',
      'idiot',
      'kontol',
      'memek',
      'tolol'
    ],
    whitelist: [],
    exemptAdmins: true
  },
  groups: {
    // "invited": Celia ikut grup tempat ia diundang (kecuali blockList);
    // "allowlist": hanya grup di allowList (fail-closed).
    accessMode: 'invited',
    allowList: [],
    blockList: []
  },
  dashboard: {
    enabled: false,
    host: '127.0.0.1',
    port: 8787,
    token: '',
    allowedHosts: []
  },
  telegram: {
    token: '',
    stickerSets: [
      'marinkitagawas2',
      'p_uNBehWg2Xu0DimYicdiC_by_SigStick7Bot',
      'ws_L2B4J_by_SoylanetAI_bot',
      'FrierenAnim',
      'MeguminKS',
      'Forger_Anya',
      'GSSipm'
    ],
    // Bobot pemilihan per set; set Hiura Mihate diperbanyak (8x).
    stickerSetWeights: {
      p_uNBehWg2Xu0DimYicdiC_by_SigStick7Bot: 8,
      ws_L2B4J_by_SoylanetAI_bot: 8
    },
    maxPerSet: 120
  },
  llm: {
    baseUrl: 'https://api.openai.com/v1',
    apiKey: '',
    model: '',
    maxTokens: 2048,
    temperature: 0.8,
    timeoutMs: 60000,
    maxRetries: 2,
    retryDelayMs: 1500,
    maxConcurrent: 2,
    maxToolSteps: 4,
    maxToolCalls: 8,
    toolTimeoutMs: 15000,
    dailyTokenBudget: 0,
    groupDailyTokenBudget: 0,
    budgetWarnRatio: 0.8,
    vision: true,
    maxMediaBytes: 8388608,
    transcribeBaseUrl: '',
    transcribeApiKey: '',
    transcribeModel: '',
    transcribeTimeoutMs: 180000,
    // Transkripsi lokal opsional, mis. whisper.cpp:
    // transcribeCommand: '/usr/local/bin/whisper-cli'
    // transcribeArgs: ['-m', '/path/model.bin', '-f', '{file}', '-nt']
    transcribeCommand: '',
    transcribeArgs: []
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function deepMerge(base, override) {
  if (!isPlainObject(base) || !isPlainObject(override)) return override === undefined ? base : override
  const out = { ...base }
  for (const [key, value] of Object.entries(override)) {
    out[key] = isPlainObject(value) && isPlainObject(base[key]) ? deepMerge(base[key], value) : value
  }
  return out
}

export function loadConfig(file = path.join(ROOT_DIR, 'config', 'config.json')) {
  let userConfig = {}
  if (fs.existsSync(file)) {
    userConfig = JSON.parse(fs.readFileSync(file, 'utf8'))
  }
  const config = deepMerge(DEFAULTS, userConfig)

  // Environment mengalahkan file config untuk nilai rahasia / deployment.
  if (process.env.OWNER_NUMBERS) {
    config.ownerNumbers = process.env.OWNER_NUMBERS.split(',').map((s) => s.trim()).filter(Boolean)
  }
  if (process.env.PAIRING_PHONE) {
    config.pairingPhone = process.env.PAIRING_PHONE
  }
  if (process.env.CELIA_TIMEZONE) {
    config.timezone = process.env.CELIA_TIMEZONE
  }
  config.llm.baseUrl = process.env.LLM_BASE_URL || config.llm.baseUrl
  config.llm.apiKey = process.env.LLM_API_KEY || config.llm.apiKey
  config.llm.model = process.env.LLM_MODEL || config.llm.model
  if (process.env.LLM_TIMEOUT_MS) config.llm.timeoutMs = Number(process.env.LLM_TIMEOUT_MS) || config.llm.timeoutMs
  config.llm.transcribeBaseUrl = process.env.TRANSCRIBE_BASE_URL || config.llm.transcribeBaseUrl
  config.llm.transcribeApiKey = process.env.TRANSCRIBE_API_KEY || config.llm.transcribeApiKey
  config.llm.transcribeModel = process.env.TRANSCRIBE_MODEL || config.llm.transcribeModel
  if (process.env.TRANSCRIBE_TIMEOUT_MS) {
    config.llm.transcribeTimeoutMs =
      Number(process.env.TRANSCRIBE_TIMEOUT_MS) || config.llm.transcribeTimeoutMs
  }
  config.llm.transcribeCommand = process.env.TRANSCRIBE_COMMAND || config.llm.transcribeCommand
  if (process.env.TRANSCRIBE_ARGS) {
    try {
      const parsed = JSON.parse(process.env.TRANSCRIBE_ARGS)
      if (Array.isArray(parsed)) config.llm.transcribeArgs = parsed.map(String)
    } catch {
      // abaikan JSON tidak valid; pakai config file
    }
  }
  if (process.env.DASHBOARD_ENABLED != null) {
    config.dashboard.enabled = !/^(?:0|false|off|no)$/i.test(process.env.DASHBOARD_ENABLED)
  }
  if (process.env.DASHBOARD_HOST) config.dashboard.host = process.env.DASHBOARD_HOST
  if (process.env.DASHBOARD_PORT) config.dashboard.port = Number(process.env.DASHBOARD_PORT) || config.dashboard.port
  if (process.env.DASHBOARD_TOKEN) config.dashboard.token = process.env.DASHBOARD_TOKEN
  config.telegram.token = process.env.TELEGRAM_BOT_TOKEN || config.telegram.token

  return config
}

export { DEFAULTS }
