import { unwrapMessage } from './util.js'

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
 * Transkripsi audio lewat endpoint bergaya OpenAI (/audio/transcriptions).
 * Mengembalikan null jika belum dikonfigurasi.
 */
export async function transcribeAudio(
  bytes,
  { baseUrl = '', apiKey = '', model = '', mimetype = 'audio/ogg', timeoutMs = 60000 } = {}
) {
  if (!baseUrl || !apiKey || !model) return null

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
