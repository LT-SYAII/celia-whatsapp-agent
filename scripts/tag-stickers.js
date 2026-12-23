#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { ROOT_DIR, loadConfig } from '../src/config.js'
import { LLM } from '../src/llm.js'
import { EMOTION_EMOJIS } from '../src/stickers.js'

const run = promisify(execFile)
const LABELS = [...Object.keys(EMOTION_EMOJIS), 'netral']
const indexPath = path.join(ROOT_DIR, 'data', 'stickers', 'index.json')
const tmpDir = path.join('/tmp', 'opencode', 'sticker-tags')
const batchSize = Math.max(1, Number(process.env.TAG_BATCH) || 3)

if (!fs.existsSync(indexPath)) {
  console.error('index.json stiker belum ada. Jalankan: npm run stickers')
  process.exit(1)
}

const config = loadConfig()
const llm = new LLM(config.llm)
if (!llm.enabled) {
  console.error('LLM belum dikonfigurasi (LLM_API_KEY / LLM_MODEL di .env).')
  process.exit(1)
}

const index = JSON.parse(fs.readFileSync(indexPath, 'utf8'))
const pending = index.all.filter((entry) => !entry.emotion)
console.log(`${pending.length} stiker belum punya tag emosi dari ${index.all.length} total.`)

fs.mkdirSync(tmpDir, { recursive: true })

async function jpegDataUrl(file, id) {
  const out = path.join(tmpDir, `${id}.jpg`)
  if (!fs.existsSync(out)) {
    await run('ffmpeg', [
      '-y',
      '-i',
      file,
      '-vf',
      'scale=256:256:force_original_aspect_ratio=decrease,pad=256:256:(ow-iw)/2:(oh-ih)/2:color=white',
      '-frames:v',
      '1',
      out
    ])
  }
  return `data:image/jpeg;base64,${fs.readFileSync(out).toString('base64')}`
}

function parseLabels(text) {
  const match = String(text ?? '').match(/\{[\s\S]*\}/)
  if (!match) return {}
  try {
    return JSON.parse(match[0])
  } catch {
    return {}
  }
}

function applyLabels(chunk, map, offset = 1) {
  let tagged = 0
  chunk.forEach((entry, i) => {
    const label = String(map[i + offset] ?? '').toLowerCase().trim()
    if (LABELS.includes(label)) {
      entry.emotion = label
      tagged += 1
    }
  })
  return tagged
}

function save() {
  fs.writeFileSync(indexPath, `${JSON.stringify(index, null, 2)}\n`)
}

async function tagOne(entry, id) {
  const out = await llm.chat({
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: `Tentukan emosi dominan stiker anime ini. Pilihan: ${LABELS.join(', ')}. Balas HANYA satu kata.`
          },
          { type: 'image_url', image_url: { url: await jpegDataUrl(entry.file, id) } }
        ]
      }
    ],
    maxTokens: 1500,
    temperature: 0
  })
  const raw = String(out ?? '').toLowerCase()
  const label = LABELS.find((candidate) => new RegExp(`\\b${candidate}\\b`).test(raw))
  if (label) entry.emotion = label
  return label ? 1 : 0
}

let done = 0
for (let i = 0; i < pending.length; i += batchSize) {
  const chunk = pending.slice(i, i + batchSize)
  let taggedNow = 0
  try {
    const images = []
    for (const [j, entry] of chunk.entries()) {
      images.push({
        type: 'image_url',
        image_url: { url: await jpegDataUrl(entry.file, `${i + j}`) }
      })
    }
    const out = await llm.chat({
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: `Tentukan emosi dominan tiap stiker anime berikut sesuai urutan gambar. Pilihan: ${LABELS.join(', ')}. Balas HANYA JSON: {"1":"senang","2":"sedih",...}.`
            },
            ...images
          ]
        }
      ],
      maxTokens: 3000,
      temperature: 0
    })
    taggedNow = applyLabels(chunk, parseLabels(out))
    save()
    console.log(`batch ${Math.floor(i / batchSize) + 1}: +${taggedNow} stiker bertag`)
  } catch (e) {
    console.warn(`batch ${Math.floor(i / batchSize) + 1} gagal: ${e.message}`)
  }

  if (taggedNow === 0 && chunk.length > 1) {
    for (const [j, entry] of chunk.entries()) {
      try {
        const got = await tagOne(entry, `${i + j}`)
        taggedNow += got
        save()
      } catch (singleError) {
        console.warn(`stiker ${entry.file} gagal: ${singleError.message}`)
      }
    }
  }

  done += taggedNow
}

console.log(`Selesai: ${done} stiker diberi tag emosi.`)
