import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {
  detectMedia,
  toImageDataUrl,
  transcribeAudio,
  transcribeAudioLocal
} from '../src/media.js'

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

test('transkripsi lokal menjalankan command dengan placeholder {file}, membersihkan file sementara, dan bisa dipanggil lewat transcribeAudio', async () => {
  const dir = fs.mkdtempSync('/tmp/opencode/celia-media-test-')
  const audioDir = path.join(dir, 'audio')
  fs.mkdirSync(audioDir, { recursive: true })
  const script = path.join(dir, 'fake-whisper.mjs')
  fs.writeFileSync(
    script,
    "import fs from 'node:fs'\nconst file = process.argv[2]\nconsole.log('transkrip:' + fs.readFileSync(file, 'utf8'))\n"
  )
  try {
    const viaPlaceholder = await transcribeAudioLocal(Buffer.from('halo suara'), {
      command: process.execPath,
      args: [script, '{file}'],
      tmpDir: audioDir
    })
    assert.equal(viaPlaceholder, 'transkrip:halo suara')
    assert.deepEqual(fs.readdirSync(audioDir), [])

    const appended = await transcribeAudioLocal(Buffer.from('hai'), {
      command: process.execPath,
      args: [script],
      tmpDir: audioDir
    })
    assert.equal(appended, 'transkrip:hai')

    const viaWrapper = await transcribeAudio(Buffer.from('dari wrapper'), {
      command: process.execPath,
      args: [script, '{file}'],
      tmpDir: audioDir
    })
    assert.equal(viaWrapper, 'transkrip:dari wrapper')
    assert.deepEqual(fs.readdirSync(audioDir), [])

    await assert.rejects(
      transcribeAudioLocal(Buffer.from('x'), {
        command: process.execPath,
        args: ['-e', 'process.exit(2)'],
        tmpDir: audioDir
      })
    )
    assert.deepEqual(fs.readdirSync(audioDir), [])
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
