#!/usr/bin/env node
import path from 'node:path'
import { ROOT_DIR, loadConfig } from '../src/config.js'
import { StickerLibrary } from '../src/stickers.js'

const config = loadConfig()
const library = new StickerLibrary({
  token: config.telegram.token,
  dir: path.join(ROOT_DIR, 'data', 'stickers'),
  sets: config.telegram.stickerSets,
  maxPerSet: config.telegram.maxPerSet
})

if (!library.enabled) {
  console.error('TELEGRAM_BOT_TOKEN belum diisi di .env')
  process.exit(1)
}

const index = await library.sync()
console.log(`${index.all.length} stiker siap di ${path.join(ROOT_DIR, 'data', 'stickers')}`)
