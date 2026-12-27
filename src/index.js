import path from 'node:path'
import { getContextInfo } from 'zapo-js'
import { ROOT_DIR, loadConfig } from './config.js'
import { Store } from './db.js'
import { LLM } from './llm.js'
import { loadPersona } from './persona.js'
import { createPersonaManager } from './persona-store.js'
import { Moderator } from './moderator.js'
import { Discussion } from './discuss.js'
import { WA } from './wa.js'
import { createWhatsAppConnection } from './whatsapp.js'
import { detectMedia, toImageDataUrl, transcribeAudio } from './media.js'
import { buildAgentTools } from './tools.js'
import { RealtimeHub } from './realtime.js'
import { StickerLibrary, shouldSendSticker, shouldSendStickerOnly } from './stickers.js'
import { resolveTimezone } from './timezone.js'
import { GroupSettings } from './group-settings.js'
import { BudgetGuard } from './budget.js'
import { ReminderService } from './reminders.js'
import { parseOwnerCommand, runOwnerCommand } from './owner-control.js'
import { analyzeSituation, formatSituation } from './situation.js'
import { MoodEngine } from './mood.js'
import { EpisodicMemory } from './memory/episodic.js'
import { evaluateGroupAccess } from './group-access.js'
import { canUseGroupAdminTools, resolveRequesterRole } from './authz.js'
import { AutonomousMind } from './cognitive/autonomous-mind.js'
import { GroupReporter } from './group/reporting.js'
import { membersFromMetadata } from './group/context.js'
import { resolveMentions } from './mentions.js'
import { startDashboard } from './dashboard.js'
import {
  detectReplyToBot,
  extractText,
  isStaleMessage,
  jidToPhone,
  knownMentionJids,
  looksLikeCorrection,
  messageAgeSec,
  normalizeJid,
  phoneToJid,
  resolveKnownMentionJids,
  resolveMentionJids,
  sameUser,
  sleep,
  splitBubbles,
  unwrapMessage
} from './util.js'
import { error, log, warn } from './log.js'
import { cidTag, durationMs, newCorrelationId, redactSecrets, safeError } from './observability.js'

const config = loadConfig()
const explicitTimezone = config.timezone
config.timezone = resolveTimezone({ explicit: config.timezone, phone: config.pairingPhone })
const store = new Store(path.join(ROOT_DIR, 'data', 'celia.db'))
const episodic = new EpisodicMemory({ store })

// Mode global yang diubah owner lewat chat (bertahan setelah restart).
const savedGlobalMode = store.getKV('mode_global')
if (savedGlobalMode && ['dry-run', 'approve', 'auto'].includes(savedGlobalMode)) {
  config.mode = savedGlobalMode
}

const groupSettings = new GroupSettings({ store, config })
const mood = new MoodEngine({ store })
const realtime = new RealtimeHub()
const stickerLibrary = new StickerLibrary({
  token: config.telegram.token,
  dir: path.join(ROOT_DIR, 'data', 'stickers'),
  sets: config.telegram.stickerSets,
  setWeights: config.telegram.stickerSetWeights,
  maxPerSet: config.telegram.maxPerSet
})

let connection = null
let wa = null
let moderator = null
let discussion = null
let reminderService = null
let autonomousMind = null
let autonomousTimer = null
let dashboard = null
let stopping = false
let reconnectTimer = null
let reconnectAttempts = 0

const isOwnerJid = (jid) =>
  Boolean(jid) && config.ownerNumbers.some((number) => sameUser(jid, number))

async function notifyOwnersThrottled(key, text, cooldownSec = 600) {
  if (!wa) return
  const kvKey = `alert:${key}`
  const last = Number(store.getKV(kvKey) || 0)
  if (Math.floor(Date.now() / 1000) - last < cooldownSec) return
  store.setKV(kvKey, String(Math.floor(Date.now() / 1000)))

  const targets = config.ownerNumbers.map(phoneToJid).filter(Boolean)
  if (!targets.length) {
    log(`[owner] ${redactSecrets(text, 300)}`)
    return
  }
  for (const jid of targets) {
    await wa.send(jid, { text }).catch((e) => warn(`Gagal mengirim alert ke ${jid}:`, safeError(e)))
  }
}

const budget = new BudgetGuard({
  store,
  config,
  timezone: config.timezone,
  onAlert: (key, text) => {
    void notifyOwnersThrottled(key, text)
  }
})

const llm = new LLM(config.llm)
llm.onUsage = (usage) => {
  budget.record({
    chatJid: usage.chatJid || 'global',
    promptTokens: usage.promptTokens || 0,
    completionTokens: usage.completionTokens || 0,
    purpose: usage.purpose || 'reply'
  })
}

const personaDir = path.join(ROOT_DIR, 'persona')
const persona = loadPersona(personaDir)
const personaManager = createPersonaManager({
  dir: personaDir,
  configFile: path.join(ROOT_DIR, 'config', 'config.json'),
  config,
  persona
})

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
    existing.mentionedJids = [
      ...new Set([...(existing.mentionedJids || []), ...(payload.mentionedJids || [])])
    ]
    existing.repliedToBot = existing.repliedToBot || payload.repliedToBot
    existing.quotedText = payload.quotedText || existing.quotedText
    existing.event = payload.event
    existing.metadata = payload.metadata || existing.metadata
    existing.groupMembers = payload.groupMembers || existing.groupMembers
    existing.replyReason = payload.replyReason || existing.replyReason
    if (payload.media) {
      existing.media = payload.media
      existing.mediaEvent = payload.mediaEvent || payload.event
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

// ---------- pengingat proaktif untuk pertanyaan yang sepi ----------

const followUps = new Map()
const followUpTimes = new Map()

function clearFollowUp(chatJid) {
  const existing = followUps.get(chatJid)
  if (existing) {
    clearTimeout(existing)
    followUps.delete(chatJid)
  }
}

function recentFollowUps(chatJid, now = Date.now()) {
  return (followUpTimes.get(chatJid) || []).filter((at) => now - at < 60 * 60 * 1000)
}

function scheduleFollowUp({ chatJid, payload, settings }) {
  clearFollowUp(chatJid)
  const cid = cidTag(payload.correlationId)
  if (!config.persona.followUpEnabled) return
  if (!settings?.autonomy?.enabled) return
  if (!payload.text || !payload.text.includes('?')) return

  const times = recentFollowUps(chatJid)
  if (times.length >= config.persona.followUpMaxPerHour) {
    log(`[tindak lanjut]${cid} ${chatJid}: dilewati alasan=batas_per_jam`)
    return
  }
  if (mood.allowsAutonomy(chatJid) === false) {
    log(`[tindak lanjut]${cid} ${chatJid}: dilewati alasan=mood`)
    return
  }

  const timer = setTimeout(async () => {
    followUps.delete(chatJid)
    if (stopping || !discussion || !wa) return
    if (store.getKV('paused') === '1') {
      log(`[tindak lanjut]${cid} ${chatJid}: dilewati alasan=paused`)
      return
    }
    if (discussion.isBusy(chatJid)) {
      log(`[tindak lanjut]${cid} ${chatJid}: dilewati alasan=sibuk`)
      return
    }

    // Masih pesan yang sama (tidak ada aktivitas baru) sebelum menindaklanjuti.
    const lastEntry = discussion.recent(chatJid, 1)[0]
    if (!lastEntry || lastEntry.id !== payload.event?.key?.id) {
      log(`[tindak lanjut]${cid} ${chatJid}: dilewati alasan=percakapan_berlanjut`)
      return
    }
    if (wa.isBot(lastEntry.senderJid)) return

    const currentSettings = groupSettings.get(chatJid)
    if (!currentSettings?.autonomy?.enabled) {
      log(`[tindak lanjut]${cid} ${chatJid}: dilewati alasan=otonomi_nonaktif`)
      return
    }
    if (mood.allowsAutonomy(chatJid) === false) {
      log(`[tindak lanjut]${cid} ${chatJid}: dilewati alasan=mood`)
      return
    }

    const budgetCheck = budget.check({ chatJid, priority: false, purpose: 'reply' })
    if (!budgetCheck.allowed) {
      log(`[tindak lanjut]${cid} ${chatJid}: dilewati alasan=budget:${budgetCheck.reason}`)
      return
    }

    const now = Date.now()
    const nextTimes = recentFollowUps(chatJid, now)
    nextTimes.push(now)
    followUpTimes.set(chatJid, nextTimes)

    log(`[tindak lanjut]${cid} ${chatJid}: pertanyaan sepi, mencoba menjawab`)
    scheduleBatch(`${chatJid}:${payload.senderJid}`, {
      ...payload,
      mentioned: false,
      repliedToBot: false,
      isFollowUp: true
    })
  }, Math.max(10000, (config.persona.followUpDelaySec || 180) * 1000))

  followUps.set(chatJid, timer)
  log(`[tindak lanjut]${cid} ${chatJid}: dijadwalkan`)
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
    mentionedJids = [],
    repliedToBot,
    quotedText,
    groupMembers: batchGroupMembers = null,
    replyReason = null,
    isFollowUp = false,
    correlationId = null
  } = batch
  const cid = cidTag(correlationId)
  const startedAt = Date.now()
  const isGroup = Boolean(event?.key?.isGroup)
  const settings = groupSettings.get(chatJid)

  // Momen otonom grup yang tidak ditujukan langsung ke Celia: sebisa mungkin
  // cukup kirim stiker saja (tanpa panggilan LLM) agar hemat token dan tidak
  // memaksa Celia ikut semua percakapan dengan teks.
  if (
    shouldSendStickerOnly({
      isGroup,
      isFollowUp,
      mentioned,
      repliedToBot,
      isOwner: isOwnerJid(senderJid),
      replyReason,
      stickerAvailable: stickerLibrary.enabled,
      stickerOnlyChance:
        settings?.autonomy?.stickerOnlyChance ?? config.persona.autonomy.stickerOnlyChance
    }) &&
    mood.allowsSticker(chatJid) &&
    discussion.feedbackMood(chatJid) !== 'kurangi'
  ) {
    const sticker = stickerLibrary.pick('')
    if (sticker) {
      try {
        await wa.sticker(chatJid, sticker.file)
        discussion.markStickerReply(chatJid)
        discussion.record(chatJid, {
          name: config.botName,
          text: '[stiker]',
          senderJid: wa.botJid
        })
        log(
          `[balas]${cid} ${chatJid}: status=terkirim mode=stiker_saja alasan=${
            replyReason || '-'
          } durasi=${durationMs(startedAt)}ms`
        )
        return
      } catch (e) {
        error(`Gagal mengirim stiker (${sticker.file}):`, safeError(e))
      }
    }
  }

  let imageDataUrl = null
  let mediaNote = ''

  if (media?.kind === 'image' || media?.kind === 'sticker') {
    if (config.llm.vision) {
      try {
        const bytes = await wa.downloadBytes(mediaEvent || event, {
          maxBytes: config.llm.maxMediaBytes
        })
        imageDataUrl = toImageDataUrl(bytes, media.mimetype)
        if (media.kind === 'sticker') {
          mediaNote =
            '[Stiker dari anggota; tanggapi konteks/emosinya secara natural, jangan mendeskripsikan gambar stiker kecuali diminta.]'
        }
      } catch (e) {
        mediaNote = `[gagal membaca ${media.kind}: ${safeError(e)}]`
        log(`[media]${cid} ${chatJid}: gagal membaca ${media.kind}: ${safeError(e)}`)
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
        command: config.llm.transcribeCommand,
        args: config.llm.transcribeArgs,
        timeoutMs: config.llm.transcribeTimeoutMs,
        mimetype: media.mimetype
      })
      mediaNote = transcript
        ? `[voice note] ${transcript}`
        : '[voice note diterima; transkripsi belum dikonfigurasi]'
    } catch (e) {
      mediaNote = `[gagal membaca voice note: ${safeError(e)}]`
      log(`[media]${cid} ${chatJid}: gagal membaca voice note: ${safeError(e)}`)
    }
  } else if (media) {
    mediaNote = `[${media.kind} diterima, belum bisa diproses]`
  }

  await wa.startTyping(chatJid)

  const toolState = {}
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
    stickerLibrary,
    groupSettings,
    state: toolState
  })

  const allowSkip = isGroup && !mentioned && !repliedToBot && !text.includes('?') && !quotedText

  const situation = formatSituation(
    analyzeSituation({
      recent: discussion.recent(chatJid, 20),
      ambient: realtime.ambient(chatJid),
      timezone: config.timezone,
      botName: config.botName,
      hasQuoted: Boolean(quotedText),
      hasMedia: Boolean(media),
      isReplyToBot: repliedToBot
    })
  )

  const senderRole = isGroup
    ? resolveRequesterRole({ metadata, senderJid, ownerNumbers: config.ownerNumbers })
    : isOwnerJid(senderJid)
      ? 'owner'
      : 'member'
  const canUseAdminTools = canUseGroupAdminTools(
    senderRole,
    settings?.groupAdminTools ?? config.moderation.groupAdminTools
  )
  const groupMembers =
    batchGroupMembers || (isGroup ? membersFromMetadata(metadata) : [])
  const groupDescription = isGroup ? metadata?.desc || '' : ''

  const reply = await discussion.generateReply({
    chatJid,
    correlationId,
    groupName: metadata?.subject,
    senderName,
    senderJid,
    tools,
    imageDataUrl,
    mediaNote,
    ambient: realtime.ambient(chatJid),
    allowSkip,
    isReplyToBot: repliedToBot,
    quotedText,
    situation,
    isGroup,
    mentioned,
    mentionedJids,
    repliedToBot,
    senderRole,
    canUseAdminTools,
    mode: settings?.mode || config.mode,
    groupMembers,
    groupDescription,
    groupSettings: settings
  })

  if (!reply) {
    await wa.stopTyping(chatJid)
    log(
      `[balas]${cid} ${chatJid}: status=tidak_ada_balasan durasi=${durationMs(startedAt)}ms`
    )
    return
  }

  const bubbles = config.persona.multiBubble
    ? splitBubbles(reply, config.persona.maxBubbles)
    : [reply]

  const mentionPool = isGroup
    ? knownMentionJids(metadata)
    : knownMentionJids(metadata, [chatJid, senderJid, ...(wa.selfJids || [])])

  for (const [index, bubble] of bubbles.entries()) {
    if (index > 0) await wa.startTyping(chatJid)
    await sleep(discussion.humanDelay(bubble))
    await wa.send(chatJid, {
      text: bubble,
      quote: index === 0 ? event : null,
      mentions: isGroup
        ? resolveKnownMentionJids(bubble, mentionPool)
        : resolveMentionJids(bubble, mentionPool)
    })
  }

  // Untuk balasan berteks: stiker (bila diaktifkan) dikirim SETELAH teks.
  // Jalur stiker-saja otonom sudah ditangani di atas sebelum LLM dipanggil.
  // Saat mood Celia sedang jengkel/kesal, stiker tidak dikirim.
  let sticker = null
  const moodAllowsSticker = mood.allowsSticker(chatJid)
  if (toolState.stickerRequested) {
    sticker = moodAllowsSticker ? stickerLibrary.pick(toolState.stickerEmotion || '') : null
  } else if (
    shouldSendSticker({
      stickerOnEveryReply: settings.stickerOnEveryReply,
      stickerReplyToSticker: settings.stickerReplyToSticker,
      mediaKind: media?.kind
    }) &&
    discussion.feedbackMood(chatJid) !== 'kurangi' &&
    moodAllowsSticker
  ) {
    sticker = stickerLibrary.pick('')
  }

  if (sticker) {
    try {
      await wa.sticker(chatJid, sticker.file)
    } catch (e) {
      error(`Gagal mengirim stiker (${sticker.file}):`, safeError(e))
    }
  }

  discussion.record(chatJid, {
    name: config.botName,
    text: reply,
    senderJid: wa.botJid
  })

  if (isFollowUp) log(`[tindak lanjut]${cid} ${chatJid}: terkirim`)
  log(
    `[balas]${cid} ${chatJid}: status=terkirim bubbles=${bubbles.length} stiker=${
      sticker ? 'ya' : 'tidak'
    } durasi=${durationMs(startedAt)}ms`
  )
}

// ---------- router pesan masuk ----------

const seenReactions = new Set()

async function handleMessage(msg) {
  if (!msg?.message || !msg.key?.remoteJid || !wa || !discussion) return
  if (msg.key.isNewsletter || msg.key.isBroadcast) return

  const chatJid = normalizeJid(msg.key.remoteJid)
  if (!chatJid || chatJid === 'status@broadcast') return
  const correlationId = newCorrelationId()
  const cid = cidTag(correlationId)

  const isGroup = Boolean(msg.key.isGroup)
  const groupAccess = evaluateGroupAccess({
    chatJid,
    isGroup,
    accessMode: config.groups.accessMode,
    allowList: config.groups.allowList,
    blockList: config.groups.blockList
  })
  if (!groupAccess.canReceiveMessages) {
    log(`[lewati]${cid} ${chatJid}: status=ditolak alasan=${groupAccess.reason}`)
    return
  }

  const fromMe = Boolean(msg.key.fromMe)
  const botSent = fromMe && discussion.isBotSent(msg.key.id)
  const ownerSelfMessage = fromMe && !botSent
  const unwrapped = unwrapMessage(msg.message)

  // Reaksi ke pesan Celia → umpan balik untuk penyesuaian gaya.
  const reaction = unwrapped?.reactionMessage
  if (reaction && !botSent) {
    const targetId = reaction.key?.id
    const emoji = String(reaction.text || '')
    const dedupeKey = `${chatJid}:${targetId}:${emoji}`
    if (targetId && emoji && discussion.isBotSent(targetId) && !seenReactions.has(dedupeKey)) {
      seenReactions.add(dedupeKey)
      if (seenReactions.size > 500) seenReactions.delete(seenReactions.values().next().value)
      const negative = ['👎', '😡', '🤮', '💩', '😤', '🙄', '😒', '🤬'].some((e) => emoji.includes(e))
      discussion.noteReaction({ chatJid, positive: !negative, emoji, messageId: targetId })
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
  const ownerMessage = ownerSelfMessage || isOwnerJid(senderJid)

  const ctxInfo = getContextInfo(msg.message)
  const mentionedJids = (ctxInfo?.mentionedJid || []).map(normalizeJid).filter(Boolean)
  const quotedParticipant = normalizeJid(ctxInfo?.participant)
  const quotedText = ctxInfo?.quotedMessage
    ? extractText(ctxInfo.quotedMessage).trim().slice(0, 300)
    : ''
  const quotedMedia =
    !media && ctxInfo?.quotedMessage ? detectMedia(ctxInfo.quotedMessage) : null
  const effectiveMedia = media || quotedMedia
  const mediaEvent = media ? msg : ctxInfo?.quotedMessage
  const senderName = msg.pushName || jidToPhone(senderJid)
  const groupMembers = isGroup ? membersFromMetadata(metadata) : []
  const mentionResult = resolveMentions({
    text: text || '',
    mentionedJids,
    groupMembers,
    entries: [
      ...discussion.recent(chatJid, 50),
      ...(store.listMemberNames?.(chatJid) || []).map((row) => ({
        senderJid: row.jid,
        name: row.name
      })),
      { senderJid, name: senderName }
    ],
    botJids: wa.selfJids,
    isBot: (jid) => wa.isBot(jid),
    botName: config.botName
  })

  log(
    `[masuk]${cid} ${isGroup ? 'grup' : 'dm'} ${chatJid} dari ${senderName} (${senderJid}): ${
      media ? `media=${media.kind}` : 'teks'
    }${text ? ` panjang=${text.length}` : ''}`
  )

  // Simpan konteks. Pesan yang dikirim bot sendiri sudah dicatat saat dikirim.
  if (!botSent) {
    discussion.record(chatJid, {
      id: msg.key.id,
      name: ownerSelfMessage ? config.persona.ownerName || 'Pemilik akun' : senderName,
      text: text ? mentionResult.text || text : `[${media?.kind}]`,
      senderJid: ownerSelfMessage ? wa.botJid : senderJid
    })
  }

  // Pesan bot sendiri bukan input untuk diproses.
  if (botSent) return

  // Backlog offline / pesan lama tetap disimpan ke konteks di atas, tetapi
  // tidak boleh memicu balasan, moderasi, atau aksi baru karena percakapan
  // grup sudah bergerak jauh.
  const maxMessageAgeSec = Math.max(0, Number(config.persona.maxMessageAgeSec ?? 120) || 0)
  const ageSec = messageAgeSec(msg.timestampSeconds)
  const staleByAge = isStaleMessage(msg.timestampSeconds, { maxAgeSec: maxMessageAgeSec })
  const staleOffline = msg.offline === true && ageSec === null
  if (staleByAge || staleOffline) {
    log(
      `[lewati]${cid} ${chatJid}: status=pesan_terlambat alasan=${
        staleByAge ? `umur_${ageSec}s_batas_${maxMessageAgeSec}s` : 'offline_tanpa_timestamp'
      }`
    )
    return
  }

  if (!fromMe && isGroup) clearFollowUp(chatJid)

  // Kontrol owner lewat bahasa natural (diverifikasi dari pengirim, bukan LLM).
  if (ownerMessage && text) {
    const parsed = parseOwnerCommand(text)
    if (parsed) {
      const replyText = await runOwnerCommand({
        parsed,
        chatJid,
        isGroup,
        config,
        store,
        moderator,
        discussion,
        groupSettings,
        budget,
        mood
      })
      log(`[owner]${cid} ${chatJid}: perintah=${parsed.command || 'owner'} status=dijalankan`)
      await wa.send(chatJid, { text: replyText, quote: msg }).catch((e) => warn('Gagal kirim balasan owner:', safeError(e)))
      discussion.record(chatJid, { name: config.botName, text: replyText, senderJid: wa.botJid })
      return
    }
  }

  // Pesan dari perangkat owner sendiri yang bukan perintah: jangan dimoderasi/dibalas.
  if (fromMe) return

  // Paused: tetap catat konteks, berhenti di sini.
  if (store.getKV('paused') === '1') {
    log(`[pause]${cid} pesan di ${chatJid} diabaikan`)
    return
  }

  // Pengingat ("ingetin aku jam 7 ..."): DM semua orang, grup hanya owner/admin.
  if (text && reminderService) {
    const settings = groupSettings.get(chatJid)
    const role = isGroup
      ? resolveRequesterRole({ metadata, senderJid, ownerNumbers: config.ownerNumbers })
      : 'owner'
    const allowedReminder = !isGroup || canUseGroupAdminTools(role, settings.groupAdminTools)
    if (allowedReminder) {
      const reminderReply = await reminderService.maybeCreate({ chatJid, senderJid, text })
      if (reminderReply) {
        await wa.send(chatJid, { text: reminderReply, quote: msg }).catch((e) => warn('Gagal kirim konfirmasi pengingat:', safeError(e)))
        discussion.record(chatJid, { name: config.botName, text: reminderReply, senderJid: wa.botJid })
        return
      }
    }
  }

  // Moderasi berjalan per pesan, tidak di-debounce.
  if (isGroup) {
    await moderator.onGroupMessage({
      groupJid: chatJid,
      senderJid,
      senderName,
      text,
      isGroupAdmin: senderIsAdmin,
      metadata,
      quote: msg,
      correlationId
    })
  }

  // Koreksi saat Celia masih menyusun balasan: catat saja, jangan balas dobel.
  if (text && looksLikeCorrection(text) && discussion.isBusy(chatJid)) {
    log(`[koreksi]${cid} ${chatJid}: diterima saat sibuk (panjang=${text.length})`)
    return
  }

  const mentioned =
    mentionedJids.some((jid) => wa.isBot(jid)) ||
    text.toLowerCase().includes(config.botName.toLowerCase())

  const repliedToBot = detectReplyToBot({
    isGroup,
    contextInfo: ctxInfo,
    isBot: (jid) => wa.isBot(jid),
    isBotSent: (id) => discussion.isBotSent(id)
  })

  // Mood Celia naik/turun sesuai cara lawan bicara memperlakukannya.
  if (text) {
    const directedAtBot = !isGroup || mentioned || repliedToBot
    const moodChange = mood.noteTreatment({ chatJid, text, directedAtBot })
    if (moodChange.changed) {
      log(
        `[mood]${cid} ${chatJid}: ${moodChange.state.label} (${moodChange.state.score}) - ${moodChange.reason}`
      )
    }
  }

  const settings = isGroup ? groupSettings.get(chatJid) : null
  const key = `${chatJid}:${senderJid}`
  const activeBatch = replyBatches.has(key)
  const decision = discussion.explainReply({
    chatJid,
    isGroup,
    text,
    mentioned,
    quotedParticipant,
    repliedToBot,
    fromMe,
    senderJid,
    hasMedia: Boolean(effectiveMedia),
    mediaKind: effectiveMedia?.kind || null,
    settings
  })
  const eligible = decision.ok

  const priority = !isGroup || mentioned || repliedToBot
  const payload = {
    correlationId,
    chatJid,
    senderJid,
    senderName,
    metadata,
    text,
    media: effectiveMedia,
    mediaEvent,
    event: msg,
    mentioned,
    mentionedJids,
    repliedToBot,
    quotedText,
    groupMembers,
    replyReason: decision.reason
  }

  if (!eligible && !activeBatch) {
    log(`[putuskan]${cid} ${chatJid}: status=lewati alasan=${decision.reason}`)
    // Pertanyaan grup yang belum dijawab: coba tindak lanjuti setelah sepi.
    if (isGroup && text.includes('?') && !repliedToBot) {
      scheduleFollowUp({ chatJid, payload, settings })
    }
    return
  }

  const budgetCheck = budget.check({ chatJid, priority, owner: ownerMessage, purpose: 'reply' })
  if (!budgetCheck.allowed) {
    log(`[budget]${cid} balasan di ${chatJid} dihentikan: ${budgetCheck.reason}`)
    return
  }

  log(
    `[putuskan]${cid} ${chatJid}: status=${activeBatch ? 'gabung_batch' : 'balas'} alasan=${decision.reason}`
  )
  scheduleBatch(key, payload)
}

function clearReconnectTimer() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer)
    reconnectTimer = null
  }
}

const sessionController = {
  async reconnect() {
    clearReconnectTimer()
    reconnectAttempts = 0
    if (!connection) throw new Error('koneksi WhatsApp belum siap')
    return connection.reconnect()
  },
  async disconnect() {
    clearReconnectTimer()
    if (!connection) throw new Error('koneksi WhatsApp belum siap')
    return connection.disconnect()
  },
  async logout() {
    clearReconnectTimer()
    if (!connection) throw new Error('koneksi WhatsApp belum siap')
    return connection.logout()
  },
  async resetSession() {
    clearReconnectTimer()
    reconnectAttempts = 0
    if (!connection) throw new Error('koneksi WhatsApp belum siap')
    return connection.resetSession()
  },
  getSessionState() {
    return connection?.getSessionState?.() || null
  }
}

function bindClientRealtime(client) {
  // Sinyal realtime zapo → konteks ambient Celia.
  client.on('chatstate', (event) => realtime.noteChatstate(event))
  client.on('presence', (event) => realtime.notePresence(event))
  client.on('group', (event) => realtime.noteGroup(event))
  client.on('call', (event) => {
    log(`[panggilan] ${event.type} dari ${event.callerPnJid || event.callCreatorJid || '-'}`)
  })
}

function syncGroupList() {
  if (!wa || typeof wa.syncGroups !== 'function') return
  void wa
    .syncGroups()
    .then((result) => {
      if (result?.fetched) log(`Daftar grup disinkronkan: ${result.fetched} grup.`)
    })
    .catch((e) => warn('Gagal sinkronisasi daftar grup:', safeError(e)))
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
    error('Koneksi gagal:', safeError(e))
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
      syncGroupList()
    },
    onClose: ({ loggedOut, intentional }) => {
      // Logout dan reset sesi ditangani createWhatsAppConnection dengan
      // menyiapkan client baru; disconnect manual tidak boleh auto-reconnect.
      if (loggedOut || intentional) return
      scheduleReconnect()
    },
    onClient: (nextClient) => {
      wa?.setClient(nextClient)
      bindClientRealtime(nextClient)
    }
  })

  wa = new WA(connection.client, { store })
  bindClientRealtime(connection.client)
  discussion = new Discussion({ config, llm, persona, wa, store, mood, episodic, budget })
  wa.onSent = (sent) => discussion.markBotSent(sent?.id)
  const reporter = new GroupReporter({ store, config, wa })
  moderator = new Moderator({
    config,
    store,
    llm,
    wa,
    recentProvider: (jid) => discussion.recent(jid, 10),
    groupSettings,
    reporter
  })
  reminderService = new ReminderService({
    store,
    config,
    wa,
    timezone: config.timezone,
    discussion
  })
  autonomousMind = new AutonomousMind({
    store,
    config,
    discussion,
    groupSettings,
    send: (jid, content) => wa.send(jid, content)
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
  if (store.getKV('paused') === '1') warn('Celia sedang PAUSED (kirim "lanjut" dari owner untuk melanjutkan).')

  if (stickerLibrary.enabled) {
    stickerLibrary
      .ensureSynced()
      .then((index) => log(`Stiker siap: ${index.all.length} (dari ${index.sets?.length || 0} set Telegram).`))
      .catch((e) => warn('Gagal sinkron stiker:', safeError(e)))
  } else {
    warn('Stiker nonaktif: TELEGRAM_BOT_TOKEN kosong.')
  }

  try {
    await setupConnection()
  } catch (e) {
    error('Gagal menyiapkan koneksi:', safeError(e))
    process.exitCode = 1
    return
  }

  if (config.dashboard?.enabled) {
    try {
      dashboard = await startDashboard({
        store,
        config,
        budget,
        groupSettings,
        stickerLibrary,
        moderator,
        discussion,
        wa,
        mood,
        personaManager,
        session: sessionController,
        pairingProvider: () => connection?.getPairingState?.() || null,
        sessionProvider: () => sessionController.getSessionState(),
        connectionProvider: () => connection,
        statusProvider: () => ({
          connected: Boolean(connection?.client?.getState?.().connected),
          botJid: wa?.botJid || null
        })
      })
      log(`Dashboard operasional aktif di ${dashboard.url}`)
    } catch (e) {
      warn('Dashboard gagal dimulai:', safeError(e))
      dashboard = null
    }
  }

  // Pengingat: cek setiap 15 detik.
  const reminderTimer = setInterval(() => {
    reminderService
      ?.tick()
      .then((count) => {
        if (count) log(`[pengingat] ${count} pengingat terkirim`)
      })
      .catch((e) => warn('Gagal memproses pengingat:', safeError(e)))
  }, 15000)
  reminderTimer.unref?.()

  // Siklus otonom (review pembelajaran + inisiatif sosial) tiap 5 menit.
  // Batch/lease/rate limit ada di AutonomousMind, LearningScheduler, dan
  // SocialInitiativeEngine; timer hanya pemicu berkala yang dibatasi.
  autonomousTimer = setInterval(() => {
    autonomousMind
      ?.tick()
      .then((result) => {
        if (
          result?.initiatives ||
          result?.reviews ||
          result?.selfStates ||
          result?.socialExtractions ||
          result?.prunedKnowledge
        ) {
          log(
            `[otonomi] tick: ${result.initiatives} inisiatif, ${result.reviews} review, ${result.socialExtractions ?? 0} ekstraksi sosial, ${result.selfStates ?? 0} state, ${result.prunedKnowledge} data lama dibersihkan`
          )
        }
      })
      .catch((e) => warn('Gagal menjalankan tick otonom:', safeError(e)))
  }, 5 * 60 * 1000)
  autonomousTimer.unref?.()

  // Pemeliharaan memori: setiap jam.
  const maintenanceTimer = setInterval(() => {
    try {
      const cutoff = Math.floor(Date.now() / 1000) - config.persona.memoryRetentionDays * 86400
      const removed = {
        memory: store.pruneOldMemory(cutoff),
        summaries: store.pruneStaleSummaries(cutoff),
        profiles: store.pruneStaleProfiles(cutoff),
        reminders: store.pruneOldReminders(cutoff)
      }
      const total = Object.values(removed).reduce((sum, n) => sum + n, 0)
      if (total) log(`[pemeliharaan] ${total} data lama dihapus: ${JSON.stringify(removed)}`)
    } catch (e) {
      warn('Gagal menjalankan pemeliharaan memori:', safeError(e))
    }
  }, 60 * 60 * 1000)
  maintenanceTimer.unref?.()

  await doConnect()
}

process.on('unhandledRejection', (reason) => error('Unhandled rejection:', safeError(reason)))
process.on('SIGINT', async () => {
  stopping = true
  clearReconnectTimer()
  if (autonomousTimer) clearInterval(autonomousTimer)
  for (const batch of replyBatches.values()) clearTimeout(batch.timer)
  replyBatches.clear()
  for (const timer of followUps.values()) clearTimeout(timer)
  followUps.clear()
  log('Berhenti...')
  await discussion?.flushEvaluations?.(3000).catch(() => {})
  if (dashboard) {
    try {
      await dashboard.close()
    } catch {
      // abaikan error penutupan dashboard
    }
  }
  await connection?.disconnect?.().catch(() => {})
  store.close()
  process.exit(0)
})

main()
