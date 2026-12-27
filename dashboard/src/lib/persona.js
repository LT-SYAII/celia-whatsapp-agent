/**
 * Metadata & helper murni untuk editor persona.
 * Bentuk config mengikuti whitelist backend (src/persona-store.js).
 */

export const PERSONA_LIMITS = Object.freeze({
  profileMaxChars: 20000,
  characterMaxChars: 20000,
  examplesMaxItems: 30,
  exampleMaxChars: 500
})

const IDENTITY_OPTIONS = [
  { value: 'character', label: 'Karakter Celia (gadis biasa, default)' },
  { value: 'mimic', label: 'Meniru gaya manusia (mimic)' },
  { value: 'assistant', label: 'Asisten AI jujur (assistant)' }
]

const VISION_OPTIONS = [
  { value: 'humanlike', label: 'Natural (humanlike)' },
  { value: 'default', label: 'Default' }
]

const AUTONOMY_LEVELS = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' }
]

const GROUPS = [
  {
    id: 'identity',
    title: 'Identitas & cara menjawab',
    description: 'Gaya Celia, nama owner, ritme balasan, dan stiker.',
    fields: [
      { path: 'enabled', label: 'Persona aktif', hint: 'Matikan untuk menonaktifkan balasan persona.', type: 'boolean', default: true },
      { path: 'identity', label: 'Identity', hint: 'Cara Celia menjawab pertanyaan identitas.', type: 'select', options: IDENTITY_OPTIONS, default: 'character' },
      { path: 'vision', label: 'Vision', hint: 'Mode pemrosesan gambar/stiker.', type: 'select', options: VISION_OPTIONS, default: 'humanlike' },
      { path: 'ownerName', label: 'Nama kamu (owner)', hint: 'Boleh dikosongkan. Hanya untuk konteks owner internal.', type: 'text', maxLength: 80, default: '' },
      { path: 'replyChance', label: 'Peluang membalas', hint: '0–1 untuk obrolan grup yang tidak menyebut Celia.', type: 'float', min: 0, max: 1, step: 0.01, default: 0.35 },
      { path: 'autoChatGroups', label: 'Grup auto-chat', hint: 'Satu JID grup per baris; maks 100 item.', type: 'lines', maxItems: 100, maxLength: 100, default: [] },
      { path: 'replyDelayMs', label: 'Jeda balasan (ms)', hint: '[min, maks] 0–60000, min ≤ maks.', type: 'pair', min: 0, max: 60000, default: [1200, 3500] },
      { path: 'groupCooldownSec', label: 'Cooldown grup (detik)', hint: '0–3600 detik.', type: 'float', min: 0, max: 3600, default: 8 },
      { path: 'debounceMs', label: 'Debounce pesan (ms)', hint: '0–60000 ms.', type: 'float', min: 0, max: 60000, default: 2500 },
      { path: 'debounceMaxWaitMs', label: 'Debounce maksimum (ms)', hint: '0–120000 ms.', type: 'float', min: 0, max: 120000, default: 6000 },
      { path: 'maxMessageAgeSec', label: 'Umur maks pesan (detik)', hint: '0–86400 detik; pesan lebih lama tidak dibalas.', type: 'float', min: 0, max: 86400, default: 120 },
      { path: 'readReceipts', label: 'Read receipt', hint: 'Kirim centang dibaca untuk pesan yang diproses.', type: 'boolean', default: true },
      { path: 'multiBubble', label: 'Multi-bubble', hint: 'Pecah balasan panjang menjadi beberapa pesan.', type: 'boolean', default: true },
      { path: 'maxBubbles', label: 'Maks bubble', hint: '1–5 pesan per balasan.', type: 'int', min: 1, max: 5, default: 2 },
      { path: 'shortSlang', label: 'Singkatan santai', hint: 'Ganti kosakata panjang dengan slang chat Indonesia.', type: 'boolean', default: true },
      { path: 'stickerOnEveryReply', label: 'Stiker tiap balasan', hint: 'Sertakan stiker di setiap balasan teks.', type: 'boolean', default: false },
      { path: 'stickerReplyToSticker', label: 'Balas stiker dengan stiker', hint: 'Saat anggota mengirim stiker.', type: 'boolean', default: true }
    ]
  },
  {
    id: 'context',
    title: 'Ingatan & konteks',
    description: 'Seberapa banyak Celia mengingat, meringkas, dan mengenali anggota.',
    fields: [
      { path: 'maxContextMessages', label: 'Maks pesan konteks', hint: '1–200 pesan.', type: 'int', min: 1, max: 200, default: 40 },
      { path: 'maxContextChars', label: 'Maks karakter konteks', hint: '200–200000 karakter.', type: 'int', min: 200, max: 200000, default: 12000 },
      { path: 'memoryRecallEnabled', label: 'Recall memori', hint: 'Gunakan episode memori saat membalas.', type: 'boolean', default: true },
      { path: 'memoryRecallEpisodes', label: 'Jumlah episode recall', hint: '0–20 episode.', type: 'int', min: 0, max: 20, default: 3 },
      { path: 'socialEnabled', label: 'Memori sosial', hint: 'Gunakan relasi & fakta sosial.', type: 'boolean', default: true },
      { path: 'socialMaxItems', label: 'Maks item sosial', hint: '0–50 item.', type: 'int', min: 0, max: 50, default: 5 },
      { path: 'summaryEnabled', label: 'Ringkasan chat', hint: 'Buat ringkasan berkala.', type: 'boolean', default: true },
      { path: 'summarizeEvery', label: 'Ringkas tiap N pesan', hint: '1–1000.', type: 'int', min: 1, max: 1000, default: 20 },
      { path: 'profilesEnabled', label: 'Profil anggota', hint: 'Simpan profil fakta anggota.', type: 'boolean', default: true },
      { path: 'profileEvery', label: 'Profil tiap N pesan', hint: '1–1000.', type: 'int', min: 1, max: 1000, default: 15 },
      { path: 'followUpEnabled', label: 'Tindak lanjut', hint: 'Jawab pertanyaan grup yang sepi.', type: 'boolean', default: true },
      { path: 'followUpDelaySec', label: 'Jeda follow-up (detik)', hint: '0–86400 detik.', type: 'float', min: 0, max: 86400, default: 180 },
      { path: 'followUpMaxPerHour', label: 'Maks follow-up/jam', hint: '0–100.', type: 'float', min: 0, max: 100, default: 2 },
      { path: 'reminderMaxPerDay', label: 'Maks pengingat/hari', hint: '0–100.', type: 'float', min: 0, max: 100, default: 5 },
      { path: 'memoryRetentionDays', label: 'Retensi memori (hari)', hint: '1–3650 hari.', type: 'int', min: 1, max: 3650, default: 90 },
      { path: 'ownerOnlyDMs', label: 'DM hanya owner', hint: 'Batasi balasan DM hanya untuk owner.', type: 'boolean', default: false },
      { path: 'groupTopics.coolingAfterSec', label: 'Topik grup cooling (detik)', hint: '0–86400 detik.', type: 'float', min: 0, max: 86400, default: 300 },
      { path: 'groupTopics.supersedeAfterSec', label: 'Topik grup supersede (detik)', hint: '0–86400 detik.', type: 'float', min: 0, max: 86400, default: 0 }
    ]
  },
  {
    id: 'autonomy',
    title: 'Kemandirian (otonomi)',
    description: 'Batas Celia ikut ngobrol sendiri, peluang media/stiker, dan kata kunci.',
    fields: [
      { path: 'autonomy.enabled', label: 'Otonomi aktif', hint: 'Izinkan inisiatif balasan otonom.', type: 'boolean', default: true },
      { path: 'autonomy.level', label: 'Level otonomi', hint: 'Rendah/sedang/tinggi.', type: 'select', options: AUTONOMY_LEVELS, default: 'high' },
      { path: 'autonomy.minIntervalSec', label: 'Interval minimum (detik)', hint: '0–86400 detik.', type: 'float', min: 0, max: 86400, default: 45 },
      { path: 'autonomy.maxRepliesPerHour', label: 'Maks balasan otonom/jam', hint: '1–1000.', type: 'int', min: 1, max: 1000, default: 12 },
      { path: 'autonomy.prefilter', label: 'Prefilter', hint: 'Saring kandidat sebelum memanggil LLM.', type: 'boolean', default: true },
      { path: 'autonomy.mediaChance', label: 'Peluang media', hint: '0–1.', type: 'float', min: 0, max: 1, step: 0.01, default: 0.25 },
      { path: 'autonomy.stickerOnlyChance', label: 'Peluang stiker saja', hint: '0–1.', type: 'float', min: 0, max: 1, step: 0.01, default: 0.35 },
      { path: 'autonomy.keywords', label: 'Kata kunci otonom', hint: 'Satu kata kunci per baris; maks 100 item.', type: 'lines', maxItems: 100, maxLength: 80, default: [] }
    ]
  },
  {
    id: 'learning',
    title: 'Belajar & berpikir',
    description: 'Pembelajaran dari obrolan, ekstraksi topik, penalaran, dan evaluasi.',
    fields: [
      { path: 'learning.enabled', label: 'Learning aktif', hint: 'Pembelajaran preferensi & kebiasaan.', type: 'boolean', default: true },
      { path: 'learning.minConfidence', label: 'Min confidence learning', hint: '0–1.', type: 'float', min: 0, max: 1, step: 0.01, default: 0.6 },
      { path: 'learning.maxItems', label: 'Maks item learning', hint: '1–50.', type: 'int', min: 1, max: 50, default: 5 },
      { path: 'learning.maxItemsPerBatch', label: 'Maks item/batch', hint: '1–100.', type: 'int', min: 1, max: 100, default: 10 },
      { path: 'learning.batchSize', label: 'Ukuran batch', hint: '1–500 pesan.', type: 'int', min: 1, max: 500, default: 30 },
      { path: 'learning.maxTokens', label: 'Maks token learning', hint: '1–8000.', type: 'int', min: 1, max: 8000, default: 450 },
      { path: 'learning.timeoutMs', label: 'Timeout learning (ms)', hint: '1000–120000 ms.', type: 'int', min: 1000, max: 120000, default: 20000 },
      { path: 'learning.leaseSec', label: 'Lease learning (detik)', hint: '10–3600 detik.', type: 'int', min: 10, max: 3600, default: 120 },
      { path: 'learning.retryBackoffSec', label: 'Retry backoff (detik)', hint: '0–3600 detik.', type: 'int', min: 0, max: 3600, default: 30 },
      { path: 'learning.preferenceTtlSec', label: 'TTL preferensi (detik)', hint: '60–31536000 detik.', type: 'int', min: 60, max: 31536000, default: 7776000 },
      { path: 'learning.maxProfileFacts', label: 'Maks fakta profil', hint: '1–100.', type: 'int', min: 1, max: 100, default: 5 },
      { path: 'learning.retentionDays', label: 'Retensi learning (hari)', hint: '1–3650 hari.', type: 'int', min: 1, max: 3650, default: 90 },
      { path: 'learning.socialExtraction.enabled', label: 'Ekstraksi sosial aktif', hint: 'Ekstraksi topik/relasi/episode dengan LLM.', type: 'boolean', default: false },
      { path: 'learning.socialExtraction.every', label: 'Ekstraksi tiap N pesan', hint: '1–1000.', type: 'int', min: 1, max: 1000, default: 20 },
      { path: 'learning.socialExtraction.maxMessages', label: 'Maks pesan ekstraksi', hint: '1–200.', type: 'int', min: 1, max: 200, default: 30 },
      { path: 'learning.socialExtraction.maxTokens', label: 'Maks token ekstraksi', hint: '1–8000.', type: 'int', min: 1, max: 8000, default: 500 },
      { path: 'learning.socialExtraction.timeoutMs', label: 'Timeout ekstraksi (ms)', hint: '1000–120000 ms.', type: 'int', min: 1000, max: 120000, default: 20000 },
      { path: 'learning.socialExtraction.maxItemsPerKind', label: 'Maks item/jenis', hint: '1–20.', type: 'int', min: 1, max: 20, default: 3 },
      { path: 'cognitive.enabled', label: 'Kognitif aktif', hint: 'Reasoning, planning, dan goals.', type: 'boolean', default: true },
      { path: 'cognitive.maxReasoningIterations', label: 'Iterasi reasoning', hint: '0–10.', type: 'int', min: 0, max: 10, default: 2 },
      { path: 'cognitive.maxPlanSteps', label: 'Maks langkah rencana', hint: '1–20.', type: 'int', min: 1, max: 20, default: 5 },
      { path: 'cognitive.timeoutMs', label: 'Timeout kognitif (ms)', hint: '1000–120000 ms.', type: 'int', min: 1000, max: 120000, default: 15000 },
      { path: 'cognitive.maxTokens', label: 'Maks token kognitif', hint: '1–8000.', type: 'int', min: 1, max: 8000, default: 350 },
      { path: 'cognitive.temperature', label: 'Temperature kognitif', hint: '0–2.', type: 'float', min: 0, max: 2, step: 0.05, default: 0.2 },
      { path: 'cognitive.minConfidence', label: 'Min confidence kognitif', hint: '0–1.', type: 'float', min: 0, max: 1, step: 0.01, default: 0.35 },
      { path: 'cognitive.goalTtlSec.conversation', label: 'TTL goal percakapan', hint: '60–31536000 detik.', type: 'int', min: 60, max: 31536000, default: 21600 },
      { path: 'cognitive.goalTtlSec.temporary', label: 'TTL goal sementara', hint: '60–31536000 detik.', type: 'int', min: 60, max: 31536000, default: 86400 },
      { path: 'cognitive.goalTtlSec.long_term', label: 'TTL goal jangka panjang', hint: '60–31536000 detik.', type: 'int', min: 60, max: 31536000, default: 2592000 },
      { path: 'selfLearn.enabled', label: 'Self-learn aktif', hint: 'Review pembelajaran mandiri.', type: 'boolean', default: true },
      { path: 'selfLearn.reflectEvery', label: 'Refleksi tiap N pesan', hint: '1–1000.', type: 'int', min: 1, max: 1000, default: 20 },
      { path: 'governance.reviewEvery', label: 'Review strategi tiap N', hint: '1–1000.', type: 'int', min: 1, max: 1000, default: 3 },
      { path: 'governance.strategyTtlSec', label: 'TTL strategi (detik)', hint: '60–31536000 detik.', type: 'int', min: 60, max: 31536000, default: 604800 }
    ]
  },
  {
    id: 'initiative',
    title: 'Mulai ngobrol & penilaian',
    description: 'Kapan Celia memulai obrolan, jam tenang, dan penilaian kualitas balasan.',
    fields: [
      { path: 'initiative.enabled', label: 'Inisiatif aktif', hint: 'Sapaan/topik proaktif sesuai batas.', type: 'boolean', default: true },
      { path: 'initiative.maxPerDay', label: 'Maks inisiatif/hari', hint: '0–100.', type: 'int', min: 0, max: 100, default: 1 },
      { path: 'initiative.maxPerDayGroup', label: 'Maks inisiatif/hari/grup', hint: '0–100.', type: 'int', min: 0, max: 100, default: 1 },
      { path: 'initiative.minGapSec', label: 'Jeda antar inisiatif (detik)', hint: '0–604800 detik.', type: 'float', min: 0, max: 604800, default: 3600 },
      { path: 'initiative.minQuietSec', label: 'Min sepi grup (detik)', hint: '0–604800 detik.', type: 'float', min: 0, max: 604800, default: 900 },
      { path: 'initiative.minGreetingGapSec', label: 'Jeda sapaan (detik)', hint: '0–2592000 detik.', type: 'float', min: 0, max: 2592000, default: 86400 },
      { path: 'initiative.maxAgendaAgeSec', label: 'Umur agenda maks (detik)', hint: '0–604800 detik.', type: 'float', min: 0, max: 604800, default: 21600 },
      { path: 'initiative.quietHoursStart', label: 'Jam tenang mulai', hint: '0–23.', type: 'int', min: 0, max: 23, default: 22 },
      { path: 'initiative.quietHoursEnd', label: 'Jam tenang selesai', hint: '0–23.', type: 'int', min: 0, max: 23, default: 7 },
      { path: 'initiative.maxCandidatesPerTick', label: 'Kandidat per tick', hint: '1–20.', type: 'int', min: 1, max: 20, default: 3 },
      { path: 'evaluation.enabled', label: 'Evaluator aktif', hint: 'Evaluator LLM opsional untuk kualitas balasan.', type: 'boolean', default: false },
      { path: 'evaluation.maxTokens', label: 'Maks token evaluator', hint: '1–8000.', type: 'int', min: 1, max: 8000, default: 512 },
      { path: 'evaluation.timeoutMs', label: 'Timeout evaluator (ms)', hint: '1000–120000 ms.', type: 'int', min: 1000, max: 120000, default: 10000 },
      { path: 'evaluation.minScore', label: 'Min skor evaluator', hint: '0–1.', type: 'float', min: 0, max: 1, step: 0.01, default: 0.6 }
    ]
  }
]

export const PERSONA_FIELD_GROUPS = Object.freeze(GROUPS)
export const PERSONA_FIELDS = Object.freeze(GROUPS.flatMap((group) => group.fields))

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value))
}

export function getPersonaPath(source, path) {
  let current = source
  for (const part of String(path).split('.')) {
    if (!isPlainObject(current)) return undefined
    current = current[part]
  }
  return current
}

export function setPersonaPath(target, path, value) {
  const parts = String(path).split('.')
  let current = target
  for (let index = 0; index < parts.length - 1; index += 1) {
    const part = parts[index]
    if (!isPlainObject(current[part])) current[part] = {}
    current = current[part]
  }
  current[parts[parts.length - 1]] = value
  return target
}

export function ensurePersonaConfig(raw = {}) {
  const out = isPlainObject(raw) ? clone(raw) : {}
  for (const field of PERSONA_FIELDS) {
    const existing = getPersonaPath(out, field.path)
    if (field.type === 'pair') {
      const pair = Array.isArray(existing) ? existing : clone(field.default)
      setPersonaPath(out, field.path, [
        Number.isFinite(Number(pair[0])) ? Number(pair[0]) : field.default[0],
        Number.isFinite(Number(pair[1])) ? Number(pair[1]) : field.default[1]
      ])
    } else if (existing === undefined || existing === null) {
      setPersonaPath(out, field.path, clone(field.default))
    } else if (field.type === 'lines' && !Array.isArray(existing)) {
      setPersonaPath(out, field.path, [])
    }
  }
  return out
}

export function buildPersonaDraft(data = {}) {
  return {
    profile: String(data?.profile || ''),
    character: String(data?.character || ''),
    examplesText: Array.isArray(data?.examples) ? data.examples.join('\n') : '',
    config: ensurePersonaConfig(data?.config || {})
  }
}

export function parsePersonaExamples(text) {
  return String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
}

export function validatePersonaDraft(draft) {
  if (!draft || typeof draft !== 'object') return 'Draft persona tidak valid.'
  const profile = String(draft.profile ?? '')
  const character = String(draft.character ?? '')
  if (profile.includes('\0') || character.includes('\0')) {
    return 'Konten persona mengandung karakter yang tidak valid.'
  }
  if (profile.trim().length > PERSONA_LIMITS.profileMaxChars) {
    return `persona.md maksimal ${PERSONA_LIMITS.profileMaxChars} karakter.`
  }
  if (character.trim().length > PERSONA_LIMITS.characterMaxChars) {
    return `character.md maksimal ${PERSONA_LIMITS.characterMaxChars} karakter.`
  }
  const examples = parsePersonaExamples(draft.examplesText)
  if (examples.length > PERSONA_LIMITS.examplesMaxItems) {
    return `examples.json maksimal ${PERSONA_LIMITS.examplesMaxItems} contoh.`
  }
  if (examples.some((item) => item.length > PERSONA_LIMITS.exampleMaxChars)) {
    return `Setiap contoh maksimal ${PERSONA_LIMITS.exampleMaxChars} karakter.`
  }
  if (examples.some((item) => item.includes('\0'))) {
    return 'Contoh pesan mengandung karakter yang tidak valid.'
  }
  const config = draft.config
  if (!isPlainObject(config)) return 'Config persona harus berupa objek.'
  for (const field of PERSONA_FIELDS) {
    const value = getPersonaPath(config, field.path)
    const label = field.label || field.path
    if (field.type === 'boolean') {
      if (typeof value !== 'boolean') return `${label} harus boolean.`
    } else if (field.type === 'text') {
      if (typeof value !== 'string') return `${label} harus teks.`
      if (value.includes('\0')) return `${label} mengandung karakter tidak valid.`
      if (value.trim().length > (field.maxLength || 200)) {
        return `${label} maksimal ${field.maxLength} karakter.`
      }
    } else if (field.type === 'select') {
      if (!field.options.some((option) => option.value === value)) {
        return `${label} tidak valid.`
      }
    } else if (field.type === 'int' || field.type === 'float') {
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        return `${label} harus angka.`
      }
      if (field.type === 'int' && !Number.isInteger(value)) {
        return `${label} harus bilangan bulat.`
      }
      if (value < field.min || value > field.max) {
        return `${label} harus antara ${field.min} dan ${field.max}.`
      }
    } else if (field.type === 'pair') {
      if (!Array.isArray(value) || value.length !== 2) {
        return `${label} harus dua angka.`
      }
      for (let index = 0; index < 2; index += 1) {
        const item = value[index]
        if (typeof item !== 'number' || !Number.isFinite(item)) {
          return `${label} harus angka.`
        }
        if (item < field.min || item > field.max) {
          return `${label} harus antara ${field.min} dan ${field.max}.`
        }
      }
      if (value[0] > value[1]) return `${label} harus berurutan naik.`
    } else if (field.type === 'lines') {
      if (!Array.isArray(value)) return `${label} harus daftar baris.`
      const items = value.map((item) => String(item ?? '').trim()).filter(Boolean)
      if (items.length > field.maxItems) {
        return `${label} maksimal ${field.maxItems} item.`
      }
      if (items.some((item) => item.length > field.maxLength)) {
        return `${label} tiap item maksimal ${field.maxLength} karakter.`
      }
      if (items.some((item) => item.includes('\0'))) {
        return `${label} mengandung karakter tidak valid.`
      }
    }
  }
  return ''
}

export function buildPersonaPayload(draft) {
  const examples = parsePersonaExamples(draft?.examplesText)
  return {
    profile: String(draft?.profile || '').replace(/\r\n?/g, '\n').trim(),
    character: String(draft?.character || '').replace(/\r\n?/g, '\n').trim(),
    examples,
    config: ensurePersonaConfig(draft?.config || {})
  }
}

export function formatPersonaBytes(bytes) {
  const value = Number(bytes || 0)
  if (!Number.isFinite(value) || value <= 0) return '0 B'
  if (value < 1024) return `${value} B`
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
  return `${(value / (1024 * 1024)).toFixed(1)} MB`
}
