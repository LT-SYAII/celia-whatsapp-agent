import path from 'node:path'
import { getContextInfo } from 'zapo-js'
import { ROOT_DIR, loadConfig } from './config.js'
import { Store } from './db.js'
import { LLM } from './llm.js'
import { loadPersona } from './persona.js'
import { Moderator } from './moderator.js'
import { Discussion } from './discuss.js'
import { WA } from './wa.js'
import { createWhatsAppConnection } from './whatsapp.js'
import { detectMedia, toImageDataUrl, transcribeAudio } from './media.js'
import { buildAgentTools } from './tools.js'
import { RealtimeHub } from './realtime.js'
import { StickerLibrary, shouldSendSticker } from './stickers.js'
import { resolveTimezone } from './timezone.js'
import {
  detectReplyToBot,
  extractText,
  jidToPhone,
  knownMentionJids,
  looksLikeCorrection,
  normalizeJid,
  resolveMentionJids,
  sleep,
  splitBubbles,
  unwrapMessage
} from './util.js'
import { error, log, warn } from './log.js'

const config = loadConfig()
const explicitTimezone = config.timezone
config.timezone = resolveTimezone({ explicit: config.timezone, phone: config.pairingPhone })
const store = new Store(path.join(ROOT_DIR, 'data', 'celia.db'))
const llm = new LLM(config.llm)
const persona = loadPersona(path.join(ROOT_DIR, 'persona'))
const allowedGroups = new Set(config.groups.allowList.map(normalizeJid).filter(Boolean))
const realtime = new RealtimeHub()
const stickerLibrary = new StickerLibrary({
  token: config.telegram.token,
  dir: path.join(ROOT_DIR, 'data', 'stickers'),
  sets: config.telegram.stickerSets,
  maxPerSet: config.telegram.maxPerSet
})

let connection = null
let wa = null
let moderator = null
let discussion = null
let stopping = false
let reconnectTimer = null
let reconnectAttempts = 0

function isGroupAdmin(metadata, senderJid) {
  const target = normalizeJid(senderJid)
  if (!metadata?.participants || !target) return false
  return metadata.participants.some((p) => {
    const variants = [p.jid, p.lid, p.phoneNumber].map(normalizeJid).filter(Boolean)
    return variants.includes(target) && Boolean(p.isAdmin || p.isSuperAdmin)
  })
}

/**
 * JID kanonik pengirim. Utamakan bentuk nomor telepon (PN) walau grup/chat
 * memakai skema LID, dengan mencocokkan metadata grup.
 */
function resolveSenderJid(event, metadata) {
  const key = event?.key || {}
  if (!key.isGroup) {
    return normalizeJid(key.remoteJidAlt) || normalizeJid(key.remoteJid) || null
  }
  const candidates = [key.participant, key.participantAlt, key.remoteJidAlt]
    .map(normalizeJid)
    .filter(Boolean)
  for (const participant of metadata?.participants || []) {
    const variants = [participant.phoneNumber, participant.jid, participant.lid]
      .map(normalizeJid)
      .filter(Boolean)
    if (variants.some((jid) => candidates.includes(jid))) return variants[0]
  }
  return candidates[0] || normalizeJid(key.remoteJid) || null
}

// ---------- debounce pesan beruntun ----------

const replyBatches = new Map()

function flushBatch(key) {
  const batch = replyBatches.get(key)
  if (!batch) return
  replyBatches.delete(key)
  clearTimeout(batch.timer)
  void respond(batch)
}

function scheduleBatch(key, payload) {
  if (config.persona.readReceipts && payload.event) {
    void wa.readReceipt(payload.event).catch(() => {})
  }

  const existing = replyBatches.get(key)
  if (existing) {
    existing.text = [existing.text, payload.text].filter(Boolean).join('\n')
    existing.mentioned = existing.mentioned || payload.mentioned
    existing.repliedToBot = existing.repliedToBot || payload.repliedToBot
    existing.quotedText = payload.quotedText || existing.quotedText
    existing.event = payload.event
    existing.metadata = payload.metadata || existing.metadata
    if (payload.media) {
      existing.media = payload.media
      existing.mediaEvent = payload.event
    }
    clearTimeout(existing.timer)
    const wait =
      Date.now() - existing.firstAt >= config.persona.debounceMaxWaitMs
        ? 0
        : config.persona.debounceMs
    existing.timer = setTimeout(() => flushBatch(key), wait)
    return
  }

  const batch = {
    ...payload,
    firstAt: Date.now(),
    timer: setTimeout(() => flushBatch(key), config.persona.debounceMs)
  }
  replyBatches.set(key, batch)
}

// ---------- kirim balasan ----------

async function respond(batch) {
  const {
    chatJid,
    senderJid,
    senderName,
    metadata,
    text,
    media,
    mediaEvent,
    event,
    mentioned,
    repliedToBot,
    quotedText
  } = batch
  const isGroup = Boolean(event?.key?.isGroup)

  let imageDataUrl = null
  let mediaNote = ''

  if (media?.kind === 'image' || media?.kind === 'sticker') {
    if (config.llm.vision) {
      try {
        const bytes = await wa.downloadBytes(mediaEvent || event, {
          maxBytes: config.llm.maxMediaBytes
        })
        imageDataUrl = toImageDataUrl(bytes, media.mimetype)
      } catch (e) {
        mediaNote = `[gagal membaca ${media.kind}: ${e.message}]`
      }
    } else {
      mediaNote = `[${media.kind} diterima, vision nonaktif]`
    }
  } else if (media?.kind === 'audio') {
    try {
      const bytes = await wa.downloadBytes(mediaEvent || event, {
        maxBytes: config.llm.maxMediaBytes
      })
      const transcript = await transcribeAudio(bytes, {
        baseUrl: config.llm.transcribeBaseUrl,
        apiKey: config.llm.transcribeApiKey,
        model: config.llm.transcribeModel,
        mimetype: media.mimetype
      })
      mediaNote = transcript
        ? `[voice note] ${transcript}`
        : '[voice note diterima; transkripsi belum dikonfigurasi]'
    } catch (e) {
      mediaNote = `[gagal membaca voice note: ${e.message}]`
    }
  } else if (media) {
    mediaNote = `[${media.kind} diterima, belum bisa diproses]`
  }

  // Tampilkan "mengetik" selama Celia menyusun balasan, seperti manusia.
  await wa.startTyping(chatJid)

  const tools = buildAgentTools({
    wa,
    moderator,
    store,
    config,
    chatJid,
    senderJid,
    isGroup,
    metadata,
    event,
    stickerLibrary
  })

  const allowSkip = isGroup && !mentioned && !repliedToBot && !text.includes('?')

  const reply = await discussion.generateReply({
    chatJid,
    groupName: metadata?.subject,
    senderName,
    senderJid,
    tools,
    imageDataUrl,
    mediaNote,
    ambient: realtime.ambient(chatJid),
    allowSkip,
    isReplyToBot: repliedToBot,
    quotedText
  })

  if (!reply) {
    await wa.stopTyping(chatJid)
    return
  }

  const bubbles = config.persona.multiBubble
    ? splitBubbles(reply, config.persona.maxBubbles)
    : [reply]

  const mentionPool = knownMentionJids(metadata, [chatJid, senderJid, ...(wa.selfJids || [])])

  for (const [index, bubble] of bubbles.entries()) {
    if (index > 0) await wa.startTyping(chatJid)
    await sleep(discussion.humanDelay(bubble))
    await wa.send(chatJid, {
      text: bubble,
      quote: index === 0 ? event : null,
      mentions: resolveMentionJids(bubble, mentionPool)
    })
  }

  // Kirim stiker: selalu (mode uji) atau saat lawan bicara mengirim stiker,
  // supaya percakapan tidak berhenti.
  if (
    shouldSendSticker({
      stickerOnEveryReply: config.persona.stickerOnEveryReply,
      stickerReplyToSticker: config.persona.stickerReplyToSticker,
      mediaKind: media?.kind
    }) &&
    stickerLibrary.enabled
  ) {
    const sticker = stickerLibrary.pick('')
    if (sticker) {
      try {
        await wa.sticker(chatJid, sticker.file)
      } catch (e) {
        error(`Gagal mengirim stiker (${sticker.file}):`, e.message)
      }
    }
  }

  discussion.record(chatJid, {
    name: config.botName,
    text: reply,
    senderJid: wa.botJid
  })
}

// ---------- router pesan masuk ----------

async function handleMessage(msg) {
  if (!msg?.message || !msg.key?.remoteJid || !wa || !discussion) return
  if (msg.key.isNewsletter || msg.key.isBroadcast) return

  const chatJid = normalizeJid(msg.key.remoteJid)
  if (!chatJid || chatJid === 'status@broadcast') return

  const isGroup = Boolean(msg.key.isGroup)
  if (isGroup && allowedGroups.size && !allowedGroups.has(chatJid)) {
    log(`[lewati] grup ${chatJid} tidak ada di allowList`)
    return
  }

  const fromMe = Boolean(msg.key.fromMe)
  const unwrapped = unwrapMessage(msg.message)

  // Reaksi ke pesan Celia → umpan balik untuk penyesuaian gaya.
  const reaction = unwrapped?.reactionMessage
  if (reaction && !fromMe) {
    const targetId = reaction.key?.id
    if (targetId && discussion.isBotSent(targetId)) {
      const emoji = String(reaction.text || '')
      const negative = ['👎', '😡', '🤮', '💩', '😤', '🙄'].some((e) => emoji.includes(e))
      discussion.noteReaction({ chatJid, positive: Boolean(emoji) && !negative })
    }
    return
  }

  const text = extractText(msg.message).trim()
  const media = detectMedia(msg.message)
  if (!text && !media) return

  const metadata = isGroup ? await wa.metadata(chatJid).catch(() => null) : null
  const senderJid = resolveSenderJid(msg, metadata)
  if (!senderJid) return
  const senderIsAdmin = isGroup && isGroupAdmin(metadata, senderJid)

  const ctxInfo = getContextInfo(msg.message)
  const mentionedJid = (ctxInfo?.mentionedJid || []).map(normalizeJid).filter(Boolean)
  const quotedParticipant = normalizeJid(ctxInfo?.participant)
  const quotedText = ctxInfo?.quotedMessage
    ? extractText(ctxInfo.quotedMessage).trim().slice(0, 300)
    : ''
  const senderName = msg.pushName || jidToPhone(senderJid)

  log(
    `[masuk] ${isGroup ? 'grup' : 'dm'} ${chatJid} dari ${senderName} (${senderJid}): ${
      text ? text.replace(/\s+/g, ' ').slice(0, 160) : `[${media?.kind}]`
    }`
  )

  // Simpan konteks. Pesan yang dikirim bot sendiri sudah dicatat saat dikirim.
  if (!(fromMe && discussion.isBotSent(msg.key.id))) {
    discussion.record(chatJid, {
      id: msg.key.id,
      name: fromMe ? config.persona.ownerName || 'Pemilik akun' : senderName,
      text: text || `[${media.kind}]`,
      senderJid
    })
  }

  if (fromMe) return

  // Moderasi berjalan per pesan, tidak di-debounce.
  if (isGroup) {
    await moderator.onGroupMessage({
      groupJid: chatJid,
      senderJid,
      senderName,
      text,
      isGroupAdmin: senderIsAdmin,
      metadata,
      quote: msg
    })
  }

  // Koreksi saat Celia masih menyusun balasan: catat saja, jangan balas dobel.
  if (text && looksLikeCorrection(text) && discussion.isBusy(chatJid)) {
    log(`[koreksi] ${chatJid}: ${text.slice(0, 120)}`)
    return
  }

  const mentioned =
    mentionedJid.some((jid) => wa.isBot(jid)) ||
    text.toLowerCase().includes(config.botName.toLowerCase())

  const repliedToBot = detectReplyToBot({
    isGroup,
    contextInfo: ctxInfo,
    isBot: (jid) => wa.isBot(jid),
    isBotSent: (id) => discussion.isBotSent(id)
  })

  const key = `${chatJid}:${senderJid}`
  const activeBatch = replyBatches.has(key)
  const eligible = discussion.shouldReply({
    chatJid,
    isGroup,
    text,
    mentioned,
    quotedParticipant,
    repliedToBot,
    fromMe,
    senderJid,
    hasMedia: Boolean(media)
  })

  if (!eligible && !activeBatch) return

  log(`[putuskan] ikut obrolan di ${chatJid}${activeBatch ? ' (gabung batch)' : ''}`)
  scheduleBatch(key, {
    chatJid,
    senderJid,
    senderName,
    metadata,
    text,
    media,
    event: msg,
    mentioned,
    repliedToBot,
    quotedText
  })
}

function scheduleReconnect() {
  if (stopping || reconnectTimer) return
  reconnectAttempts += 1
  const delay = Math.min(30000, 2000 * 2 ** (reconnectAttempts - 1))
  log(`Reconnect dalam ${Math.round(delay / 1000)} detik (percobaan ${reconnectAttempts})...`)
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null
    void doConnect()
  }, delay)
}

async function doConnect() {
  if (stopping || !connection) return
  try {
    await connection.connect()
  } catch (e) {
    error('Koneksi gagal:', e.message)
    scheduleReconnect()
  }
}

async function setupConnection() {
  connection = await createWhatsAppConnection({
    databasePath: path.join(ROOT_DIR, 'data', 'zapo.sqlite'),
    sessionId: 'celia',
    pairingPhone: config.pairingPhone,
    onMessage: handleMessage,
    onOpen: () => {
      reconnectAttempts = 0
      if (!explicitTimezone) {
        const resolved = resolveTimezone({ phone: wa?.botJid || config.pairingPhone })
        if (resolved !== config.timezone) {
          config.timezone = resolved
          log(`Timezone disesuaikan ke ${resolved}`)
        }
      }
      log('Celia siap menerima pesan.')
    },
    onClose: ({ loggedOut }) => {
      if (loggedOut) {
        warn('Sesi logout. Hapus data/zapo.sqlite lalu jalankan ulang untuk pairing baru.')
        return
      }
      scheduleReconnect()
    }
  })

  wa = new WA(connection.client)
  discussion = new Discussion({ config, llm, persona, wa, store })
  wa.onSent = (sent) => discussion.markBotSent(sent?.id)
  moderator = new Moderator({
    config,
    store,
    llm,
    wa,
    recentProvider: (jid) => discussion.recent(jid, 10)
  })

  // Sinyal realtime zapo → konteks ambient Celia.
  connection.client.on('chatstate', (event) => realtime.noteChatstate(event))
  connection.client.on('presence', (event) => realtime.notePresence(event))
  connection.client.on('group', (event) => realtime.noteGroup(event))
  connection.client.on('call', (event) => {
    log(`[panggilan] ${event.type} dari ${event.callerPnJid || event.callCreatorJid || '-'}`)
  })
}

async function main() {
  if (!config.ownerNumbers.length) {
    warn('ownerNumbers kosong. Isi di config/config.json atau env OWNER_NUMBERS agar perintah owner & notifikasi jalan.')
  }
  if (!llm.enabled) {
    warn('LLM belum dikonfigurasi (LLM_API_KEY / LLM_MODEL). Balasan persona nonaktif; moderasi aturan tetap jalan.')
  }
  log(`Mode moderasi: ${config.mode}`)
  log(
    `Timezone: ${config.timezone} (${config.pairingPhone ? `dari nomor +${config.pairingPhone}` : 'dari sistem'})`
  )

  if (stickerLibrary.enabled) {
    stickerLibrary
      .ensureSynced()
      .then((index) => log(`Stiker siap: ${index.all.length} (dari ${index.sets?.length || 0} set Telegram).`))
      .catch((e) => warn('Gagal sinkron stiker:', e.message))
  } else {
    warn('Stiker nonaktif: TELEGRAM_BOT_TOKEN kosong.')
  }

  try {
    await setupConnection()
  } catch (e) {
    error('Gagal menyiapkan koneksi:', e.message)
    process.exitCode = 1
    return
  }
  await doConnect()
}

process.on('unhandledRejection', (reason) => error('Unhandled rejection:', reason?.message || reason))
process.on('SIGINT', async () => {
  stopping = true
  if (reconnectTimer) clearTimeout(reconnectTimer)
  for (const batch of replyBatches.values()) clearTimeout(batch.timer)
  replyBatches.clear()
  log('Berhenti...')
  await connection?.disconnect?.().catch(() => {})
  store.close()
  process.exit(0)
})

main()
