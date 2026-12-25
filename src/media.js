import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { unwrapMessage } from './util.js'

const run = promisify(execFile)

/** Deteksi jenis media dari Proto.IMessage. */
export function detectMedia(message) {
  const m = unwrapMessage(message)
  if (!m) return null
  if (m.imageMessage) {
    return {
      kind: 'image',
      mimetype: m.imageMessage.mimetype || 'image/jpeg',
      caption: m.imageMessage.caption || ''
    }
  }
  if (m.audioMessage) {
    return {
      kind: 'audio',
      mimetype: m.audioMessage.mimetype || 'audio/ogg; codecs=opus',
      seconds: Number(m.audioMessage.seconds || 0),
      ptt: Boolean(m.audioMessage.ptt)
    }
  }
  if (m.videoMessage) {
    return {
      kind: 'video',
      mimetype: m.videoMessage.mimetype || 'video/mp4',
      caption: m.videoMessage.caption || ''
    }
  }
  if (m.stickerMessage) {
    return {
      kind: 'sticker',
      mimetype: 'image/webp',
      isAnimated: Boolean(m.stickerMessage.isAnimated)
    }
  }
  if (m.documentMessage) {
    return {
      kind: 'document',
      mimetype: m.documentMessage.mimetype || 'application/octet-stream',
      fileName: m.documentMessage.fileName || 'dokumen'
    }
  }
  return null
}

export function toImageDataUrl(bytes, mimetype = 'image/jpeg') {
  return `data:${mimetype};base64,${Buffer.from(bytes).toString('base64')}`
}

/**
 * Transkripsi lokal lewat perintah CLI (mis. whisper.cpp): {file} di args
 * diganti path file audio sementara.
 */
export async function transcribeAudioLocal(
  bytes,
  { command = '', args = [], timeoutMs = 60000, tmpDir = '/tmp/opencode' } = {}
) {
  if (!command) return null
  fs.mkdirSync(tmpDir, { recursive: true })
  const unique = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  const file = path.join(tmpDir, `celia-audio-${unique}.ogg`)
  fs.writeFileSync(file, Buffer.from(bytes))
  try {
    const rawArgs = Array.isArray(args) ? args.map(String) : []
    const hasPlaceholder = rawArgs.some((arg) => arg.includes('{file}'))
    const finalArgs = hasPlaceholder
      ? rawArgs.map((arg) => arg.replaceAll('{file}', file))
      : [...rawArgs, file]
    const { stdout } = await run(command, finalArgs, {
      timeout: Math.max(1000, Number(timeoutMs) || 60000),
      maxBuffer: 10 * 1024 * 1024
    })
    return String(stdout ?? '').trim() || null
  } finally {
    fs.rmSync(file, { force: true })
  }
}

/**
 * Transkripsi audio lewat endpoint bergaya OpenAI (/audio/transcriptions),
 * atau fallback ke perintah lokal (whisper.cpp) bila dikonfigurasi.
 * Mengembalikan null jika belum dikonfigurasi.
 */
export async function transcribeAudio(
  bytes,
  {
    baseUrl = '',
    apiKey = '',
    model = '',
    command = '',
    args = [],
    mimetype = 'audio/ogg',
    timeoutMs = 60000,
    tmpDir = '/tmp/opencode'
  } = {}
) {
  if (baseUrl && apiKey && model) {
    const ext = mimetype.includes('mp4')
      ? 'm4a'
      : mimetype.includes('mpeg')
        ? 'mp3'
        : mimetype.includes('wav')
          ? 'wav'
          : 'ogg'

    const form = new FormData()
    form.append('file', new Blob([bytes], { type: mimetype }), `audio.${ext}`)
    form.append('model', model)

    const res = await fetch(`${String(baseUrl).replace(/\/+$/, '')}/audio/transcriptions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
      signal: AbortSignal.timeout(timeoutMs)
    })
    if (!res.ok) {
      const body = await res.text().catch(() => '')
      throw new Error(`Transkripsi gagal ${res.status}: ${body.slice(0, 200)}`)
    }
    const data = await res.json()
    return data?.text?.trim() || null
  }
  if (command) {
    return transcribeAudioLocal(bytes, { command, args, timeoutMs, tmpDir })
  }
  return null
}
