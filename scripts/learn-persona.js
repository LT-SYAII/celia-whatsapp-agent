#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { ROOT_DIR } from '../src/config.js'

// Format baris ekspor WhatsApp (iOS, Android, WhatsApp Business):
//   [12/31/25, 10:00:00 PM] Nama: pesan
//   12/31/25, 22.00 - Nama: pesan
//   31/12/2025 22.00 - Nama: pesan
const LINE_RE =
  /^\[?(\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4})[, ]+(\d{1,2}[.:]\d{2}(?:[.:]\d{2})?)\s*([ap]\.?m\.?)?\]?\s*(?:-\s*)?([^:]+):\s?([\s\S]*)$/i

const STOPWORDS = new Set(
  (
    'yang dan di ke dari untuk ini itu dengan tidak ada juga saya aku kamu you the a an is are was ' +
    'be to of in it on for and or but not no yes ya gak nggak ga udah sudah masih aja saja banget ' +
    'bisa akan kalau kalo jadi tapi kan sih dong deh lah nya pun atau karena karna sama dia mereka kita kami'
  ).split(/\s+/)
)

export function parseExport(content = '') {
  const messages = []
  let current = null
  for (const rawLine of String(content).split(/\r?\n/)) {
    const line = rawLine.replace(/[\u200e\u200f]/g, '').trimEnd()
    if (!line.trim()) continue
    const match = LINE_RE.exec(line)
    if (match) {
      const [, date, time, ampm, sender, text] = match
      current = { date, time, ampm: ampm || '', sender: sender.trim(), text: text || '' }
      messages.push(current)
    } else if (current) {
      current.text += `\n${line}`
    }
  }
  return messages
}

export function extractUserMessages(messages, name) {
  const wanted = String(name).trim().toLowerCase()
  return messages
    .filter((m) => m.sender.trim().toLowerCase() === wanted)
    .map((m) => m.text.trim())
    .filter(
      (text) =>
        text &&
        !/omitted/i.test(text) &&
        !/end-to-end encrypted/i.test(text) &&
        !/you changed|changed the subject|changed this group|added you|removed you/i.test(text)
    )
}

export function buildStats(texts) {
  const clean = texts.map((t) => t.trim()).filter(Boolean)
  const lengths = clean.map((t) => t.length).sort((a, b) => a - b)
  const total = clean.reduce((sum, t) => sum + t.length, 0)

  const emojiCount = new Map()
  for (const text of clean) {
    for (const match of text.matchAll(/\p{Extended_Pictographic}/gu)) {
      emojiCount.set(match[0], (emojiCount.get(match[0]) || 0) + 1)
    }
  }

  const wordCount = new Map()
  for (const text of clean) {
    for (const word of text.toLowerCase().match(/[a-zà-ÿ]+/g) || []) {
      if (word.length < 3 || STOPWORDS.has(word)) continue
      wordCount.set(word, (wordCount.get(word) || 0) + 1)
    }
  }

  const top = (map, n) => [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, n)

  return {
    count: clean.length,
    avgLength: clean.length ? Math.round(total / clean.length) : 0,
    medianLength: lengths.length ? lengths[Math.floor(lengths.length / 2)] : 0,
    questionRatio: clean.length ? clean.filter((t) => t.includes('?')).length / clean.length : 0,
    exclamationRatio: clean.length ? clean.filter((t) => t.includes('!')).length / clean.length : 0,
    topEmojis: top(emojiCount, 8),
    topWords: top(wordCount, 12)
  }
}

export function pickExamples(texts, limit = 40) {
  const unique = [...new Set(texts.map((t) => t.replace(/\s+/g, ' ').trim()))].filter(
    (t) => t.length >= 4 && t.length <= 280
  )
  if (unique.length <= limit) return unique
  const step = unique.length / limit
  return Array.from({ length: limit }, (_, i) => unique[Math.floor(i * step)])
}

function parseArgs(argv) {
  const out = {}
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (!arg.startsWith('--')) continue
    const key = arg.slice(2)
    const next = argv[i + 1]
    if (next && !next.startsWith('--')) {
      out[key] = next
      i += 1
    } else {
      out[key] = 'true'
    }
  }
  return out
}

function percentile(list, p) {
  if (!list.length) return 0
  const sorted = [...list].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length * p) / 100))]
}

function main() {
  const args = parseArgs(process.argv.slice(2))
  if (!args.file || !args.name) {
    console.error('Pemakaian: npm run learn -- --file chat-export.txt --name "Nama Anda" [--out persona]')
    process.exit(1)
  }

  const file = path.resolve(process.cwd(), args.file)
  if (!fs.existsSync(file)) {
    console.error(`File tidak ditemukan: ${file}`)
    process.exit(1)
  }

  const content = fs.readFileSync(file, 'utf8')
  const messages = parseExport(content)
  if (!messages.length) {
    console.error('Tidak ada pesan yang bisa dibaca. Pastikan ini file ekspor chat WhatsApp (.txt).')
    process.exit(1)
  }

  const userTexts = extractUserMessages(messages, args.name)
  if (!userTexts.length) {
    const senders = [...new Set(messages.map((m) => m.sender))].slice(0, 10)
    console.error(`Tidak ada pesan dari "${args.name}". Nama pengirim yang ditemukan: ${senders.join(', ')}`)
    process.exit(1)
  }

  const outDir = path.resolve(process.cwd(), args.out || path.join(ROOT_DIR, 'persona'))
  fs.mkdirSync(outDir, { recursive: true })

  const examples = pickExamples(userTexts)
  fs.writeFileSync(path.join(outDir, 'examples.json'), `${JSON.stringify(examples, null, 2)}\n`)

  const stats = buildStats(userTexts)
  const lengths = userTexts.map((t) => t.length)
  const emoji = stats.topEmojis.map(([e, n]) => `${e} (${n}x)`).join(' ') || '-'
  const words = stats.topWords.map(([w, n]) => `${w} (${n}x)`).join(', ') || '-'

  const profile = [
    '## Profil gaya menulis (hasil belajar otomatis)',
    `- Sampel: ${stats.count} pesan`,
    `- Panjang pesan: rata-rata ${stats.avgLength} karakter, median ${stats.medianLength}, p90 ${percentile(lengths, 90)}`,
    `- Rasio bertanya: ${Math.round(stats.questionRatio * 100)}%, seru: ${Math.round(stats.exclamationRatio * 100)}%`,
    `- Emoji teratas: ${emoji}`,
    `- Kata sering muncul: ${words}`
  ].join('\n')

  fs.writeFileSync(path.join(outDir, 'learned-profile.md'), `${profile}\n`)

  console.log(`Berhasil membaca ${userTexts.length} pesan dari "${args.name}".`)
  console.log(`${examples.length} contoh disimpan ke ${path.join(outDir, 'examples.json')}`)
  console.log(`Profil ringkas disimpan ke ${path.join(outDir, 'learned-profile.md')}`)
  console.log('\nSalin ringkasan berikut ke persona/persona.md lalu sesuaikan:\n')
  console.log(profile)
}

const isMain =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  try {
    main()
  } catch (e) {
    console.error('Gagal:', e.message)
    process.exit(1)
  }
}
