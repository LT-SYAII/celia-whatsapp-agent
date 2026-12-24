import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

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

/** Pilih satu stiker dari index: utamakan tag emosi, lalu emoji, fallback acak. */
export function pickStickerFromIndex(index, emotion, random = Math.random) {
  const all = index?.all || []
  if (!all.length) return null

  const key = String(emotion ?? '').toLowerCase().trim()
  if (key) {
    const tagged = all.filter(
      (entry) => entry.emotion && (entry.emotion === key || key.includes(entry.emotion))
    )
    if (tagged.length) return tagged[Math.floor(random() * tagged.length)]
  }

  const emojis = emojiForEmotion(emotion)
  if (emojis) {
    const wanted = new Set(emojis.map(baseEmoji))
    const matches = all.filter((entry) => wanted.has(baseEmoji(entry.emoji)))
    if (matches.length) return matches[Math.floor(random() * matches.length)]
  }
  return all[Math.floor(random() * all.length)]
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
 * Koleksi stiker WebP yang diunduh dari Telegram dan dikonversi ke format
 * stiker WhatsApp (512x512, WebP < 100KB) memakai ffmpeg.
 */
export class StickerLibrary {
  constructor({ token = '', dir = '', sets = [], maxPerSet = 120, logger = console } = {}) {
    this.token = token
    this.dir = dir
    this.sets = sets
    this.maxPerSet = maxPerSet
    this.logger = logger
    this.indexPath = path.join(dir, 'index.json')
    this.index = this.#loadIndex()
    this.syncPromise = null
  }

  get enabled() {
    return Boolean(this.token && this.dir)
  }

  #loadIndex() {
    try {
      return JSON.parse(fs.readFileSync(this.indexPath, 'utf8'))
    } catch {
      return { updatedAt: 0, sets: [], all: [] }
    }
  }

  pick(emotion) {
    return pickStickerFromIndex(this.index, emotion)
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

              const raw = path.join(setDir, `${sticker.file_unique_id}.raw.${path.extname(filePath).slice(1) || 'bin'}`)
              fs.writeFileSync(raw, Buffer.from(await res.arrayBuffer()))
              try {
                await this.#toWhatsAppSticker(raw, output)
              } finally {
                fs.rmSync(raw, { force: true })
              }
            }
            if (fs.existsSync(output)) all.push({ file: output, set, emoji: sticker.emoji || '' })
          } catch (e) {
            this.logger.warn?.(`stiker ${set}/${sticker.file_unique_id} gagal: ${e.message}`)
          }
        }
      } catch (e) {
        this.logger.warn?.(`sticker set "${set}" gagal: ${e.message}`)
      }
    }

    this.index = { updatedAt: Date.now(), sets: this.sets, all }
    fs.mkdirSync(this.dir, { recursive: true })
    fs.writeFileSync(this.indexPath, JSON.stringify(this.index, null, 2))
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
