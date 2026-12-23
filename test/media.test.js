import test from 'node:test'
import assert from 'node:assert/strict'
import { detectMedia, toImageDataUrl, transcribeAudio } from '../src/media.js'

test('detectMedia mengenali gambar, audio, video, dokumen', () => {
  assert.equal(detectMedia({ imageMessage: { mimetype: 'image/png' } }).kind, 'image')
  assert.equal(detectMedia({ audioMessage: { mimetype: 'audio/ogg', ptt: true } }).kind, 'audio')
  assert.equal(detectMedia({ videoMessage: {} }).kind, 'video')
  assert.equal(detectMedia({ documentMessage: { fileName: 'a.pdf' } }).kind, 'document')
  assert.equal(detectMedia({ stickerMessage: { isAnimated: false } }).kind, 'sticker')
  assert.equal(detectMedia({ conversation: 'halo' }), null)
})

test('detectMedia membuka pesan ephemeral', () => {
  const media = detectMedia({ ephemeralMessage: { message: { imageMessage: { mimetype: 'image/jpeg' } } } })
  assert.equal(media.kind, 'image')
})

test('toImageDataUrl menghasilkan data URL base64', () => {
  const url = toImageDataUrl(Buffer.from('abc'), 'image/png')
  assert.equal(url, `data:image/png;base64,${Buffer.from('abc').toString('base64')}`)
})

test('transcribeAudio mengembalikan null bila belum dikonfigurasi', async () => {
  assert.equal(await transcribeAudio(Buffer.from('x'), {}), null)
  assert.equal(await transcribeAudio(Buffer.from('x'), { baseUrl: 'http://x', model: 'm' }), null)
})
