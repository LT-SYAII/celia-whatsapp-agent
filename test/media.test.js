import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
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

test('transcribeAudio lewat endpoint HTTP mengirim multipart + Bearer dan membaca text', async () => {
  const requests = []
  let mode = 'ok'
  const server = http.createServer((req, res) => {
    const chunks = []
    req.on('data', (chunk) => chunks.push(chunk))
    req.on('end', () => {
      const body = Buffer.concat(chunks)
      requests.push({
        method: req.method,
        url: req.url,
        authorization: req.headers.authorization,
        contentType: req.headers['content-type'],
        body
      })
      if (mode === 'error') {
        res.writeHead(400, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ error: { message: 'audio rusak' } }))
        return
      }
      if (mode === 'blank') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ text: '   ' }))
        return
      }
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ text: '  halo dari server  ' }))
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const baseUrl = `http://127.0.0.1:${server.address().port}/v1/`

  try {
    const result = await transcribeAudio(Buffer.from('audio-bytes'), {
      baseUrl,
      apiKey: 'test-key-transcribe',
      model: 'whisper-1',
      mimetype: 'audio/ogg; codecs=opus'
    })
    assert.equal(result, 'halo dari server')

    const request = requests[0]
    assert.equal(request.method, 'POST')
    assert.equal(request.url, '/v1/audio/transcriptions')
    assert.equal(request.authorization, 'Bearer test-key-transcribe')
    assert.match(String(request.contentType), /^multipart\/form-data; boundary=/)
    const body = request.body.toString('utf8')
    assert.match(body, /name="model"/)
    assert.match(body, /whisper-1/)
    assert.match(body, /name="file"; filename="audio\.ogg"/)
    assert.match(body, /audio-bytes/)

    mode = 'blank'
    assert.equal(
      await transcribeAudio(Buffer.from('x'), {
        baseUrl,
        apiKey: 'test-key-transcribe',
        model: 'whisper-1'
      }),
      null
    )

    mode = 'error'
    await assert.rejects(
      () =>
        transcribeAudio(Buffer.from('x'), {
          baseUrl,
          apiKey: 'test-key-transcribe',
          model: 'whisper-1'
        }),
      /Transkripsi gagal 400/
    )
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
})
