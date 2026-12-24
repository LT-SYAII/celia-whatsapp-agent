import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { safeError } from './observability.js'

const run = promisify(execFile)

/** Emoji yang mewakili tiap emosi (dipakai untuk mencocokkan stiker Telegram). */
export const EMOTION_EMOJIS = {
  senang: ['😀', '😁', '😂', '🤣', '😊', '😄', '😎', '🤩', '🥳', '☺️', '👋'],
  sedih: ['😢', '😭', '😞', '😔', '🥺', '😿', '😧'],
  marah: ['😡', '😠', '🤬', '👿', '😤', '😼'],
  kaget: ['😱', '😨', '😮', '😲', '🤯', '😯', '😧', '😳'],
  lucu: ['😜', '😝', '🤪', '😹', '🙈', '😏', '😼'],
  sayang: ['❤️', '🥰', '😘', '🤗', '😍', '💖', '🩷', '💕', '❤', '😚', '💋'],
  bingung: ['🤔', '😕', '🙃', '😵', '😶'],
  malu: ['😳', '😅', '🙈'],
  kesal: ['😒', '😑', '🙄', '😤', '😏'],
  semangat: ['💪', '🔥', '✨', '🙌', '☺️', '😄', '👋']
}

const baseEmoji = (value) => String(value ?? '').replace(/\uFE0F/g, '')

export function emojiForEmotion(emotion) {
  const key = String(emotion ?? '').toLowerCase().trim()
  for (const [name, emojis] of Object.entries(EMOTION_EMOJIS)) {
    if (key === name || key.includes(name)) return emojis
  }
  return null
}

function weightedPick(pool, random = Math.random, setWeights = {}) {
  if (!pool.length) return null
  const weights = pool.map((entry) => {
    const raw = Number(setWeights?.[entry?.set])
    return Number.isFinite(raw) && raw > 0 ? raw : 1
  })
  const total = weights.reduce((sum, weight) => sum + weight, 0)
  if (!Number.isFinite(total) || total <= 0) return pool[0]
  const rawRandom = Number(random())
  const r = Math.max(0, Math.min(0.999999999, Number.isFinite(rawRandom) ? rawRandom : 0)) * total
  let cumulative = 0
  for (let index = 0; index < pool.length; index += 1) {
    cumulative += weights[index]
    if (r < cumulative) return pool[index]
  }
  return pool[pool.length - 1]
}

/**
 * Pilih satu stiker dari index: utamakan tag emosi, lalu emoji, fallback acak.
 * `setWeights` memberi bobot per set (mis. stiker favorit lebih sering muncul).
 */
export function pickStickerFromIndex(
  index,
  emotion,
  random = Math.random,
  { setWeights = {} } = {}
) {
  const all = index?.all || []
  if (!all.length) return null

  const key = String(emotion ?? '').toLowerCase().trim()
  if (key) {
    const tagged = all.filter(
      (entry) => entry.emotion && (entry.emotion === key || key.includes(entry.emotion))
    )
    if (tagged.length) return weightedPick(tagged, random, setWeights)
  }

  const emojis = emojiForEmotion(emotion)
  if (emojis) {
    const wanted = new Set(emojis.map(baseEmoji))
    const matches = all.filter((entry) => wanted.has(baseEmoji(entry.emoji)))
    if (matches.length) return weightedPick(matches, random, setWeights)
  }
  return weightedPick(all, random, setWeights)
}

/** Putuskan apakah perlu mengirim stiker: selalu (uji) atau saat lawan kirim stiker. */
export function shouldSendSticker({
  stickerOnEveryReply = false,
  stickerReplyToSticker = true,
  mediaKind = null
} = {}) {
  return Boolean(stickerOnEveryReply || (stickerReplyToSticker && mediaKind === 'sticker'))
}

/**
 * Momen otonom di grup yang cukup dibalas stiker saja tanpa memanggil LLM.
 * Hanya untuk obrolan grup santai yang tidak ditujukan langsung ke Celia,
 * bukan follow-up, bukan owner, dan bukan balasan ke stiker/pesan Celia.
 */
export function shouldSendStickerOnly({
  isGroup = false,
  isFollowUp = false,
  mentioned = false,
  repliedToBot = false,
  isOwner = false,
  replyReason = null,
  stickerAvailable = true,
  stickerOnlyChance = 0,
  random = Math.random
} = {}) {
  if (!isGroup || isFollowUp || mentioned || repliedToBot || isOwner) return false
  if (!stickerAvailable) return false
  if (!['autonomy', 'auto_group_chance'].includes(String(replyReason || ''))) return false
  const chance = Math.max(0, Math.min(1, Number(stickerOnlyChance) || 0))
  if (chance <= 0) return false
  const roll = Number(random())
  return (Number.isFinite(roll) ? roll : 0) < chance
}

/**
 * Koleksi stiker WebP yang diunduh dari Telegram dan dikonversi ke format
 * stiker WhatsApp (512x512, WebP < 100KB) memakai ffmpeg.
 */
export class StickerLibrary {
  constructor({
    token = '',
    dir = '',
    sets = [],
    setWeights = {},
    maxPerSet = 120,
    logger = console
  } = {}) {
    this.token = token
    this.dir = dir
    this.sets = sets
    this.setWeights = setWeights || {}
    this.maxPerSet = maxPerSet
    this.logger = logger
    this.indexPath = path.join(dir, 'index.json')
    this.index = this.#loadIndex()
    this.indexMtimeMs = this.#indexMtime()
    this.syncPromise = null
  }

  get enabled() {
    return Boolean(this.token && this.dir)
  }

  #indexMtime() {
    try {
      return fs.statSync(this.indexPath).mtimeMs
    } catch {
      return 0
    }
  }

  #loadIndex() {
    try {
      return JSON.parse(fs.readFileSync(this.indexPath, 'utf8'))
    } catch {
      return { updatedAt: 0, sets: [], all: [] }
    }
  }

  /** Baca ulang index bila file di disk berubah (mis. sync dari proses lain). */
  refresh() {
    const mtime = this.#indexMtime()
    if (mtime && mtime !== this.indexMtimeMs) {
      this.index = this.#loadIndex()
      this.indexMtimeMs = mtime
    }
    return this.index
  }

  pick(emotion) {
    return pickStickerFromIndex(this.refresh(), emotion, Math.random, {
      setWeights: this.setWeights
    })
  }

  async ensureSynced({ maxAgeMs = 24 * 60 * 60 * 1000 } = {}) {
    if (!this.enabled) return this.index
    const configured = [...(this.sets || [])].map(String).sort()
    const indexed = [...(this.index?.sets || [])].map(String).sort()
    const sameSets =
      configured.length === indexed.length &&
      configured.every((set, index) => set === indexed[index])
    // Kalau daftar set di config berubah, segera sync agar set baru terunduh
    // tanpa menunggu cache 24 jam.
    if (!sameSets) return this.sync()
    if (this.index.updatedAt && Date.now() - this.index.updatedAt < maxAgeMs) return this.index
    return this.sync()
  }

  async sync() {
    if (!this.enabled) return this.index
    if (this.syncPromise) return this.syncPromise
    this.syncPromise = this.#sync().finally(() => {
      this.syncPromise = null
    })
    return this.syncPromise
  }

  async #sync() {
    fs.mkdirSync(this.dir, { recursive: true })
    const all = []

    for (const set of this.sets) {
      try {
        const data = await this.#telegram('getStickerSet', { name: set })
        const setDir = path.join(this.dir, String(set).replace(/[^a-zA-Z0-9_-]/g, '_'))
        fs.mkdirSync(setDir, { recursive: true })

        for (const sticker of data.result?.stickers || []) {
          const setStickerCount = all.filter((entry) => entry.set === set).length
          if (setStickerCount >= this.maxPerSet) break
          // .tgs (Lottie) tidak bisa dikonversi ffmpeg.
          if (sticker.is_animated && !sticker.is_video) continue
          let raw = null
          let tempOutput = null
          try {
            const output = path.join(setDir, `${sticker.file_unique_id}.webp`)
            if (!fs.existsSync(output)) {
              const file = await this.#telegram('getFile', { file_id: sticker.file_id })
              const filePath = file.result?.file_path
              if (!filePath || filePath.endsWith('.tgs')) continue
              const res = await fetch(`https://api.telegram.org/file/bot${this.token}/${filePath}`, {
                signal: AbortSignal.timeout(30000)
              })
              if (!res.ok) throw new Error(`unduh ${res.status}`)

              const unique = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
              raw = path.join(
                setDir,
                `${sticker.file_unique_id}.raw.${unique}.${path.extname(filePath).slice(1) || 'bin'}`
              )
              tempOutput = path.join(setDir, `${sticker.file_unique_id}.tmp.${unique}.webp`)
              fs.writeFileSync(raw, Buffer.from(await res.arrayBuffer()))
              await this.#toWhatsAppSticker(raw, tempOutput)
              // Rename atomik supaya proses sync lain / pembaca tidak melihat file setengah jadi.
              fs.renameSync(tempOutput, output)
              tempOutput = null
            }
            if (fs.existsSync(output)) all.push({ file: output, set, emoji: sticker.emoji || '' })
          } catch (e) {
            this.logger.warn?.(`stiker ${set}/${sticker.file_unique_id} gagal: ${safeError(e)}`)
          } finally {
            if (raw) fs.rmSync(raw, { force: true })
            if (tempOutput) fs.rmSync(tempOutput, { force: true })
          }
        }
      } catch (e) {
        this.logger.warn?.(`sticker set "${set}" gagal: ${safeError(e)}`)
      }
    }

    // Gabungkan dengan index lama yang masih valid untuk set aktif agar sync
    // paralel/partial tidak menghilangkan entri yang sudah terunduh.
    let merged = all
    try {
      const existing = JSON.parse(fs.readFileSync(this.indexPath, 'utf8'))
      const configured = new Set(this.sets.map(String))
      const map = new Map()
      if (Array.isArray(existing?.all)) {
        for (const entry of existing.all) {
          if (!entry?.file || !configured.has(String(entry.set))) continue
          if (fs.existsSync(entry.file)) map.set(entry.file, entry)
        }
      }
      for (const entry of all) map.set(entry.file, entry)
      merged = [...map.values()].sort((a, b) => {
        const sa = String(a.set || '')
        const sb = String(b.set || '')
        if (sa !== sb) return sa.localeCompare(sb)
        return String(a.file).localeCompare(String(b.file))
      })
    } catch {
      merged = all
    }

    const payload = { updatedAt: Date.now(), sets: this.sets, all: merged }
    fs.mkdirSync(this.dir, { recursive: true })
    const tempIndex = `${this.indexPath}.tmp.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}`
    fs.writeFileSync(tempIndex, JSON.stringify(payload, null, 2))
    fs.renameSync(tempIndex, this.indexPath)
    this.index = payload
    this.indexMtimeMs = this.#indexMtime()
    return this.index
  }

  async #telegram(method, params = {}) {
    const query = new URLSearchParams(params).toString()
    const res = await fetch(
      `https://api.telegram.org/bot${this.token}/${method}${query ? `?${query}` : ''}`,
      { signal: AbortSignal.timeout(30000) }
    )
    const data = await res.json()
    if (!data.ok) throw new Error(data.description || `Telegram ${method} gagal`)
    return data
  }

  /** Konversi apa pun (webp/webm/png) ke stiker WhatsApp 512x512 WebP < 100KB. */
  async #toWhatsAppSticker(input, output) {
    for (const quality of [80, 60, 40, 20]) {
      await run('ffmpeg', [
        '-y',
        '-i',
        input,
        '-vf',
        'scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000',
        '-frames:v',
        '1',
        '-c:v',
        'libwebp',
        '-quality',
        String(quality),
        output
      ])
      if (fs.statSync(output).size <= 100 * 1024) return
    }
  }
}
