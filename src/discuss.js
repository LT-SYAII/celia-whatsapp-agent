import { buildSystemPrompt } from './persona.js'
import { log } from './log.js'
import { jidToPhone, normalizeJid, rand } from './util.js'
import { analyzeStyle, formatStyleHint, pickStyleExamples, profileFromRow, sampleFeatures } from './style.js'
import { runAgent } from './agent.js'
import { WorkingMemory } from './memory/working.js'
import { EpisodicMemory } from './memory/episodic.js'
import { MemoryRetrieval, formatEpisodePrompt } from './memory/retrieval.js'
import { scoreImportance } from './memory/importance.js'
import {
  createSocialModules,
  formatSocialPrompt,
  noteSocialMessage
} from './social/context.js'
import { CharacterIdentity } from './cognitive/character.js'
import { CognitiveEngine } from './cognitive/core.js'
import { isHighRiskTool, isReadInfoTool } from './cognitive/policy.js'

function parseList(value) {
  try {
    const parsed = JSON.parse(value)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

/**
 * Prefilter murah sebelum Celia memutuskan ikut obrolan secara otonom.
 * Model tetap bisa menolak dengan [SKIP] setelah melihat konteks.
 */
export function isInterestingMessage(text, keywords = []) {
  const clean = String(text ?? '').trim()
  if (clean.length < 8) return false
  if (/^(ok|oke|sip|wkwk|haha|lol|mantap|👍|🙏|😂)+$/i.test(clean)) return false
  const lower = clean.toLowerCase()
  if (keywords.some((keyword) => lower.includes(String(keyword).toLowerCase()))) return true
  if (clean.includes('?')) return true
  return clean.length >= 25
}

/**
 * Menyimpan konteks percakapan per chat (memori + SQLite) dan menghasilkan
 * balasan persona, dengan tool calling bila tool tersedia.
 */
export class Discussion {
  constructor({
    config,
    llm,
    persona,
    wa,
    store = null,
    mood = null,
    workingMemory = null,
    episodic = null,
    retrieval = null,
    social = null,
    cognitive = null
  }) {
    this.config = config
    this.llm = llm
    this.persona = persona
    this.wa = wa
    this.store = store
    this.mood = mood
    this.workingMemory =
      workingMemory ||
      new WorkingMemory({
        store,
        maxMessages: config.persona?.maxContextMessages,
        maxChars: config.persona?.maxContextChars,
        botName: config.botName
      })
    this.episodic =
      episodic ||
      (store &&
      typeof store.getMemoriesByIds === 'function' &&
      typeof store.findEpisodeByDedupeKey === 'function' &&
      typeof store.insertEpisode === 'function' &&
      typeof store.listEpisodes === 'function'
        ? new EpisodicMemory({ store })
        : null)
    this.social =
      social ||
      (config.persona?.socialEnabled === false
        ? null
        : createSocialModules({
            store,
            workingMemory: this.workingMemory,
            episodic: this.episodic,
            botName: config.botName
          }))
    this.memoryRetrieval =
      retrieval ||
      new MemoryRetrieval({
        workingMemory: this.workingMemory,
        episodic: this.episodic,
        relationships: this.social?.relationships || null,
        interactions: this.social?.interactions || null,
        boundaries: this.social?.boundaries || null,
        continuity: this.social?.continuity || null
      })
    this.character = new CharacterIdentity({ name: config.botName, config })
    this.cognitive =
      cognitive ||
      (config.persona?.cognitive?.enabled === true
        ? new CognitiveEngine({
            llm: this.llm,
            config: this.config,
            store: this.store,
            character: this.character
          })
        : null)
    this.botSentIds = new Set()
    this.lastReplyAt = new Map()
    this.lastAttemptAt = new Map()
    this.replyTimes = new Map()
    this.chains = new Map()
    this.pending = new Map()
    this.reflecting = new Set()
    this.summarizing = new Set()
    this.profiling = new Set()
    this.memberCounts = new Map()
    this.messageCounts = new Map()
    this.recentSent = new Map()
    this.seenReactions = new Set()
  }

  // Facade lama agar pemanggil yang membaca map konteks tetap kompatibel.
  get contexts() {
    return this.workingMemory.contexts
  }

  get loaded() {
    return this.workingMemory.loaded
  }

  record(chatJid, entry) {
    const senderJid = entry?.senderJid ?? entry?.sender_jid ?? null
    const role = entry?.role || (this.wa.isBot(senderJid) ? 'assistant' : 'user')
    const messageId = entry?.messageId ?? entry?.message_id ?? entry?.id ?? null
    if (messageId && this.workingMemory.hasMessage(chatJid, messageId)) {
      // Pengiriman ulang pesan WhatsApp yang sama: jangan catat dua kali.
      return
    }
    this.workingMemory.append(chatJid, { ...entry, senderJid, role })

    if (this.social && entry?.text && !this.wa.isBot(senderJid)) {
      try {
        noteSocialMessage(this.social, {
          chatJid,
          senderJid,
          senderName: entry.name || null,
          text: entry.text,
          entries: this.workingMemory.entries(chatJid)
        })
      } catch (e) {
        log('Gagal memperbarui memori sosial:', e.message)
      }
    }

    if (this.store && entry?.text) {
      // Belajar gaya dari setiap pesan member (bukan pesan bot).
      if (!this.wa.isBot(senderJid)) {
        this.store.recordStyleSample?.({
          chatJid,
          features: sampleFeatures(entry.text),
          example: entry.text
        })

        const cfg = this.config.persona
        const total = (this.messageCounts.get(chatJid) || 0) + 1
        this.messageCounts.set(chatJid, total)
        if (cfg.summaryEnabled && total % (cfg.summarizeEvery || 40) === 0) {
          this.#maybeSummarize(chatJid)
        }

        if (senderJid) {
          const memberKey = `${chatJid}:${senderJid}`
          const memberCount = (this.memberCounts.get(memberKey) || 0) + 1
          this.memberCounts.set(memberKey, memberCount)
          if (cfg.profilesEnabled && memberCount % (cfg.profileEvery || 40) === 0) {
            this.#maybeProfile(chatJid, senderJid, entry.name)
          }
        }
      }
    }
  }

  recent(chatJid, n = 10) {
    return this.workingMemory.recent(chatJid, n)
  }

  markBotSent(id) {
    if (!id) return
    this.botSentIds.add(id)
    if (this.botSentIds.size > 500) {
      const first = this.botSentIds.values().next().value
      this.botSentIds.delete(first)
    }
  }

  isBotSent(id) {
    return this.botSentIds.has(id)
  }

  isBusy(chatJid) {
    return (this.pending.get(chatJid) || 0) > 0 || this.chains.has(chatJid)
  }

  /**
   * Umpan balik dari reaksi member ke pesan Celia.
   * Disimpan di SQLite dan dipakai untuk menyesuaikan gaya.
   */
  noteReaction({ chatJid, positive, emoji = '', messageId = '' }) {
    const dedupeKey = messageId ? `${chatJid}:${messageId}:${emoji}` : null
    if (dedupeKey) {
      if (this.seenReactions.has(dedupeKey)) return
      this.seenReactions.add(dedupeKey)
      if (this.seenReactions.size > 500) {
        this.seenReactions.delete(this.seenReactions.values().next().value)
      }
    }

    if (this.store?.addFeedback) {
      this.store.addFeedback({ chatJid, positive, emoji: emoji || null })
    } else if (this.store?.getKV) {
      const current = this.#feedback(chatJid) || { positif: 0, negatif: 0 }
      if (positive) current.positif += 1
      else current.negatif += 1
      this.store.setKV(`feedback:${chatJid}`, JSON.stringify(current))
    }
    const f = this.#feedback(chatJid)
    log(`[feedback] ${chatJid}: ${positive ? 'positif' : 'negatif'} ${emoji} (${f?.positif || 0}/${f?.negatif || 0})`)

    const moodChange = this.mood?.noteReaction?.({ chatJid, positive, emoji })
    if (moodChange?.changed) {
      log(
        `[mood] ${chatJid}: ${moodChange.state.label} (${moodChange.state.score}) - ${moodChange.reason}`
      )
    }
  }

  #feedback(chatJid) {
    if (this.store?.getFeedback) {
      const row = this.store.getFeedback(chatJid)
      if (row && (row.positive || row.negative)) {
        return { positif: Number(row.positive), negatif: Number(row.negative) }
      }
    }
    try {
      const data = JSON.parse(this.store?.getKV?.(`feedback:${chatJid}`) || '{}')
      if (!data.positif && !data.negatif) return null
      return { positif: data.positif || 0, negatif: data.negatif || 0 }
    } catch {
      return null
    }
  }

  /** @returns 'kurangi' bila reaksi negatif mendominasi, selain itu 'normal' */
  feedbackMood(chatJid) {
    const f = this.#feedback(chatJid)
    if (!f) return 'normal'
    if (f.negatif >= 2 && f.negatif > f.positif) return 'kurangi'
    return 'normal'
  }

  #recentReplies(chatJid, now = Date.now()) {
    return (this.replyTimes.get(chatJid) || []).filter((at) => now - at < 60 * 60 * 1000)
  }

  shouldReply({
    chatJid,
    isGroup,
    text = '',
    mentioned = false,
    quotedParticipant = null,
    repliedToBot = false,
    fromMe = false,
    senderJid = null,
    hasMedia = false,
    settings = null
  }) {
    if (fromMe) return false
    if (!this.config.persona.enabled || !this.llm.enabled) return false
    if (settings && settings.conversationEnabled === false) return false

    if (!isGroup) {
      if (this.config.persona.ownerOnlyDMs) {
        return (
          this.config.ownerNumbers.length === 0 ||
          this.config.ownerNumbers.some((n) => this.wa.sameUser(senderJid || chatJid, n))
        )
      }
      return true
    }

    const cfg = this.config.persona
    const now = Date.now()

    // Prioritas tertinggi: ada yang membalas pesan Celia → selalu tanggapi,
    // walau cooldown grup sedang aktif.
    if (repliedToBot || (quotedParticipant && this.wa.isBot(quotedParticipant))) return true
    if (mentioned) return true

    // Saat mood sedang jengkel/kesal, Celia tidak proaktif ikut obrolan grup.
    if (this.mood?.allowsAutonomy?.(chatJid) === false) return false

    if (
      this.config.persona.groupCooldownSec &&
      now - (this.lastReplyAt.get(chatJid) || 0) < this.config.persona.groupCooldownSec * 1000
    ) {
      return false
    }

    const autoGroups = cfg.autoChatGroups.map(normalizeJid).filter(Boolean)
    if (autoGroups.includes(normalizeJid(chatJid)) && Math.random() < cfg.replyChance) return true

    // Otonomi: ikut obrolan bila pesan terasa menarik, dengan batas laju.
    const autonomy = settings?.autonomy || cfg.autonomy
    if (!autonomy?.enabled) return false
    if (now - (this.lastAttemptAt.get(chatJid) || 0) < autonomy.minIntervalSec * 1000) return false
    if (this.#recentReplies(chatJid, now).length >= autonomy.maxRepliesPerHour) return false
    if (autonomy.prefilter) {
      const interesting = isInterestingMessage(text, autonomy.keywords || [])
      const mediaAllows = hasMedia && Math.random() < (autonomy.mediaChance ?? 0.25)
      if (!interesting && !mediaAllows) return false
    }

    this.lastAttemptAt.set(chatJid, now)
    return true
  }

  #finalizeReply(chatJid, raw) {
    const reply = String(raw ?? '').replace(/^["']|["']$/g, '').trim()
    if (!reply) return null
    if (/^\[SKIP\]$/i.test(reply)) {
      log(`[llm] ${chatJid}: memilih diam ([SKIP])`)
      return null
    }

    const times = this.#recentReplies(chatJid)
    times.push(Date.now())
    this.replyTimes.set(chatJid, times)

    const sent = this.recentSent.get(chatJid) || []
    sent.push(reply.replace(/\s+/g, ' ').slice(0, 120))
    while (sent.length > 8) sent.shift()
    this.recentSent.set(chatJid, sent)

    log(`[llm] ${chatJid}: balasan ${reply.length} karakter`)
    return reply.slice(0, 8000)
  }

  /**
   * Cari episode relevan untuk chat ini. Bila identitas pengirim diketahui,
   * hanya episode yang melibatkan pengirim itu yang diambil agar tidak bocor
   * ke anggota lain.
   */
  recallEpisodes({ chatJid, query = '', senderJid = null, senderName = null, limit = null } = {}) {
    const cfg = this.config.persona || {}
    if (cfg.memoryRecallEnabled === false) return []
    if (!this.memoryRetrieval) return []
    const participants = [senderJid, senderName].filter(Boolean)
    const max = Math.max(1, Number(limit || cfg.memoryRecallEpisodes) || 3)
    return this.memoryRetrieval.relevantEpisodes({
      chatJid,
      query,
      participants,
      limit: max
    })
  }

  /**
   * Antrekan generasi per chat agar balasan berurutan dan tidak ada yang
   * dibuang saat satu permintaan masih berjalan. Maksimal 2 antrean.
   */
  async generateReply(args) {
    const { chatJid } = args
    const pending = this.pending.get(chatJid) || 0
    if (pending >= 2) {
      log(`[llm] ${chatJid}: antrean penuh, permintaan dilewati`)
      return null
    }
    this.pending.set(chatJid, pending + 1)

    const previous = this.chains.get(chatJid) || Promise.resolve()
    const run = previous.then(() => this.#generateReplyInner(args))
    this.chains.set(chatJid, run.catch(() => {}))

    return run.finally(() => {
      const left = (this.pending.get(chatJid) || 1) - 1
      if (left <= 0) {
        this.pending.delete(chatJid)
        this.chains.delete(chatJid)
      } else {
        this.pending.set(chatJid, left)
      }
    })
  }

  async #generateReplyInner({
    chatJid,
    groupName,
    senderName,
    tools = [],
    imageDataUrl = null,
    mediaNote = '',
    ambient = '',
    allowSkip = false,
    isReplyToBot = false,
    quotedText = '',
    senderJid = null,
    situation = '',
    isGroup = false,
    mentioned = false,
    repliedToBot = false,
    senderRole = 'member',
    canUseAdminTools = false,
    mode = null
  }) {
    const entries = this.workingMemory.entries(chatJid)
    if (!entries.length && !imageDataUrl && !mediaNote) return null

    const transcript = entries.map((e) => `${e.name}: ${e.text}`).join('\n').slice(-6000)
    const styleEntries = entries.filter((entry) => entry.name !== this.config.botName).slice(-20)
    const styleRow = this.store?.getStyleRow?.(chatJid) ?? null
    const learned = profileFromRow(styleRow)
    const profile = learned && learned.sampleSize >= 2 ? learned : analyzeStyle(styleEntries)
    const examples = styleRow
      ? parseList(styleRow.examples_json)
      : pickStyleExamples(styleEntries.slice(-25), 5)
    const styleHint = formatStyleHint(profile, examples.slice(-5), styleRow?.notes || '')
    this.#maybeReflect(chatJid)

    const summary = this.store?.getSummary?.(chatJid)?.summary || ''
    const memberProfile = senderJid ? this.store?.getMemberProfile?.(chatJid, senderJid) : null
    const feedback = this.#feedback(chatJid)
    const feedbackMood = this.feedbackMood(chatJid)
    const moodPrompt = this.mood?.formatPrompt?.(chatJid) || ''
    const recentSent = this.recentSent.get(chatJid) || []
    const usageContext = { chatJid, purpose: 'reply' }

    const lastHuman = [...entries].reverse().find((entry) => entry.role !== 'assistant')
    const recallQuery = [lastHuman?.text, quotedText].filter(Boolean).join(' ').slice(0, 1000)
    const recallEnabled = this.config.persona?.memoryRecallEnabled !== false
    const maxEpisodes = this.config.persona?.memoryRecallEpisodes || 3
    const avoidEpisodeIds =
      this.cognitive?.reflection?.contextIrrelevantEpisodeIds?.({
        chatJid,
        memberJid: senderJid,
        limit: 50
      }) || []
    const memoryResult = this.memoryRetrieval?.retrieveForMember
      ? this.memoryRetrieval.retrieveForMember({
          chatJid,
          memberJid: senderJid,
          memberName: senderName,
          query: recallQuery,
          quotedText,
          messageLimit: 0,
          episodeLimit: recallEnabled ? maxEpisodes : 0,
          maxItems: this.config.persona?.socialMaxItems || 5,
          avoidEpisodeIds
        })
      : {
          episodes: recallEnabled
            ? this.recallEpisodes({ chatJid, query: recallQuery, senderJid, senderName })
            : [],
          boundaries: [],
          relationships: [],
          interactions: null,
          continuity: null
        }
    const recalledEpisodes = memoryResult.episodes || []
    const episodePrompt = formatEpisodePrompt(recalledEpisodes, {
      maxItems: maxEpisodes,
      timezone: this.config.timezone
    })
    const socialMaxItems = this.config.persona?.socialMaxItems || 5
    const memberNames = {}
    for (const entry of entries) {
      if (entry.senderJid && entry.name) memberNames[entry.senderJid] = entry.name
    }
    if (senderJid && senderName) memberNames[senderJid] = senderName

    const effectiveMode = mode || this.config.mode || 'dry-run'
    const cognitive = this.cognitive
      ? await this.cognitive.analyze({
          chatJid,
          groupName: groupName || '',
          senderJid,
          senderName,
          text: lastHuman?.text || '',
          quotedText,
          entries,
          memoryResult,
          toolNames: tools.map((tool) => tool.schema?.function?.name).filter(Boolean),
          mode: effectiveMode,
          canUseAdminTools,
          isOwner: senderRole === 'owner',
          isGroup,
          mentioned,
          repliedToBot,
          searchAvailable: tools.some((tool) => isReadInfoTool(tool.schema?.function?.name)),
          usageContext
        })
      : null

    if (cognitive?.decision?.action === 'defer') {
      log(`[kognitif] ${chatJid}: balasan ditunda - ${cognitive.decision.reason}`)
      return null
    }

    let promptText
    if (cognitive) {
      const socialPromptNoBoundaries =
        this.config.persona?.socialEnabled === false
          ? ''
          : formatSocialPrompt(memoryResult, {
              maxItems: socialMaxItems,
              memberNames,
              includeBoundaries: false
            })
      const activeGoals = this.cognitive.goals
        ? this.cognitive.goals.activeFor({
            chatJid,
            memberJid: senderJid,
            at: this.cognitive.now(),
            limit: 5
          })
        : cognitive.activeGoals || []
      const goalsPrompt = this.cognitive.formatActiveGoals(activeGoals, {
        maxItems: 5,
        timezone: this.config.timezone || 'Asia/Jakarta'
      })
      const characterPrompt = this.cognitive.buildCharacterPrompt({
        text: recallQuery,
        isGroup,
        mood: moodPrompt,
        boundaries: memoryResult.boundaries || []
      })
      const planPrompt = this.cognitive.formatPlan(cognitive.plan)
      promptText = this.cognitive.contextBuilder.build({
        senderName,
        groupName: groupName || '',
        transcript,
        summary,
        quotedText,
        ambient,
        mediaNote,
        styleHint,
        memberProfile,
        feedback,
        feedbackMood,
        recentSent,
        boundaries: memoryResult.boundaries || [],
        socialPrompt: socialPromptNoBoundaries,
        episodePrompt,
        goalsPrompt,
        characterPrompt,
        decision: cognitive.decision,
        planPrompt,
        allowSkip,
        isReplyToBot,
        maxItems: socialMaxItems,
        maxChars: this.config.persona?.maxContextChars
      }).prompt
    } else {
      const socialPrompt =
        this.config.persona?.socialEnabled === false
          ? ''
          : formatSocialPrompt(memoryResult, {
              maxItems: socialMaxItems,
              memberNames
            })
      promptText = [
        `Transkrip percakapan terbaru di ${groupName ? `grup "${groupName}"` : 'chat pribadi'}:`,
        transcript,
        summary ? `\n[Ringkasan percakapan sebelumnya]: ${summary}` : '',
        socialPrompt ? `\n${socialPrompt}` : '',
        episodePrompt ? `\n${episodePrompt}` : '',
        styleHint,
        memberProfile?.facts ? `\n[Profil ${senderName}]: ${memberProfile.facts}` : '',
        feedback
          ? `\n[Reaksi member ke pesanmu]: ${feedback.positif} positif, ${feedback.negatif} negatif${
              feedbackMood === 'kurangi'
                ? ' - reaksi negatif mendominasi: kurangi stiker, emoji, dan gaya berlebihan, lebih singkat dan sopan'
                : ''
            }.`
          : '',
        recentSent.length
          ? `\n[Jangan ulang gaya ini]: ${recentSent.map((s) => `"${s}"`).join(' ')}`
          : '',
        quotedText ? `\n[Pesan yang dibalas]: "${quotedText}"` : '',
        quotedText
          ? 'Jawab pesan yang dibalas itu, nyambung dengan pesan terakhir. Jangan bahas topik lain.'
          : '',
        'Fokus ke pesan terakhir. Jangan mengarang topik, nama, atau detail yang tidak ada di transkrip.',
        'Kalau pesan terakhir adalah koreksi/ralat dari pesan sebelumnya, jawab versi yang benar saja, jangan mengulang yang salah.',
        ambient ? `\n${ambient}` : '',
        mediaNote ? `\nCatatan media: ${mediaNote}` : '',
        '',
        `Balas sebagai Celia untuk pesan terakhir dari ${senderName}. Keluarkan hanya teks balasannya, tanpa nama pengirim. Untuk obrolan biasa cukup singkat; kalau perlu penjelasan, jawab lengkap sampai selesai.`,
        isReplyToBot
          ? 'Ini balasan untuk pesanmu sendiri: jawab langsung, lanjutkan obrolan, jangan menyapa ulang atau mengulang pertanyaannya.'
          : '',
        allowSkip
          ? 'Kalau pesan ini JELAS tidak relevan untukmu (spam, basa-basi kosong, bukan untukmu), jawab persis: [SKIP]. Selain itu, ikutlah nimbrung.'
          : ''
      ]
        .filter(Boolean)
        .join('\n')
    }

    const messages = [
      {
        role: 'system',
        content: buildSystemPrompt({
          persona: this.persona,
          config: this.config,
          chat: { groupName, situation, mood: moodPrompt }
        })
      },
      {
        role: 'user',
        content: imageDataUrl
          ? [
              { type: 'text', text: promptText },
              { type: 'image_url', image_url: { url: imageDataUrl } }
            ]
          : promptText
      }
    ]

    this.lastReplyAt.set(chatJid, Date.now())

    let effectiveTools = tools
    if (cognitive) {
      if (['refuse', 'clarify'].includes(cognitive.decision.action)) {
        effectiveTools = []
      } else if (cognitive.decision.action === 'request_approval') {
        effectiveTools = tools.filter(
          (tool) => !isHighRiskTool(tool.schema?.function?.name)
        )
      }
    }

    try {
      const useAgent = effectiveTools.length > 0
      const result = useAgent
        ? await runAgent({
            llm: this.llm,
            messages,
            tools: effectiveTools,
            maxSteps: this.config.llm.maxToolSteps,
            maxToolCalls: this.config.llm.maxToolCalls ?? 8,
            toolTimeoutMs: this.config.llm.toolTimeoutMs ?? 15000,
            usageContext
          })
        : { text: await this.llm.chat({ messages, usageContext }), toolNames: [] }

      const finalized = this.#finalizeReply(chatJid, result.text)
      const isSkip = /^\[SKIP\]$/i.test(String(result.text ?? '').trim())
      if (cognitive && !isSkip) {
        this.cognitive.reflect({
          cognition: cognitive,
          reply: finalized,
          error: null,
          providerFailed: false,
          toolNames: result.toolNames || [],
          memoryResult,
          outcome: { success: Boolean(finalized) },
          chatJid,
          memberJid: senderJid
        })
      }
      return finalized
    } catch (e) {
      // Provider tanpa dukungan vision: ulang tanpa gambar.
      if (imageDataUrl && /image|vision|media|content/i.test(e.message)) {
        try {
          const fallbackMessages = [
            messages[0],
            {
              role: 'user',
              content: `${promptText}\n\n[Gambar tidak bisa dibaca model ini; jawab berdasarkan teks.]`
            }
          ]
          const out = await this.llm.chat({ messages: fallbackMessages, usageContext })
          const finalized = this.#finalizeReply(chatJid, out)
          if (cognitive) {
            this.cognitive.reflect({
              cognition: cognitive,
              reply: finalized,
              error: null,
              providerFailed: false,
              memoryResult,
              outcome: { success: Boolean(finalized) },
              chatJid,
              memberJid: senderJid
            })
          }
          return finalized
        } catch (fallbackError) {
          log('LLM gagal membuat balasan:', fallbackError.message)
          if (cognitive) {
            this.cognitive.reflect({
              cognition: cognitive,
              reply: null,
              error: fallbackError,
              providerFailed: true,
              memoryResult,
              outcome: { success: false },
              chatJid,
              memberJid: senderJid
            })
          }
          return null
        }
      }
      log('LLM gagal membuat balasan:', e.message)
      if (cognitive) {
        this.cognitive.reflect({
          cognition: cognitive,
          reply: null,
          error: e,
          providerFailed: true,
          memoryResult,
          outcome: { success: false },
          chatJid,
          memberJid: senderJid
        })
      }
      return null
    }
  }

  #maybeReflect(chatJid) {
    const cfg = this.config.persona.selfLearn
    if (!cfg?.enabled || !this.llm.enabled || !this.store) return
    if (this.reflecting.has(chatJid)) return

    const row = this.store.getStyleRow(chatJid)
    if (!row || row.samples - (row.notes_samples || 0) < cfg.reflectEvery) return

    this.reflecting.add(chatJid)
    const profile = profileFromRow(row)
    const examples = parseList(row.examples_json)

    this.llm
      .chat({
        messages: [
          {
            role: 'system',
            content:
              'Kamu mengamati gaya sebuah grup WhatsApp. Tulis maksimal 3 poin pendek dipisah " | " tentang cara membalas yang natural di grup ini: panjang pesan, slang, humor, topik yang disukai. Bahasa Indonesia, tanpa markdown.'
          },
          {
            role: 'user',
            content: `Statistik: ${JSON.stringify(profile)}\nContoh pesan member: ${examples.join(' || ')}`
          }
        ],
        maxTokens: 200,
        temperature: 0.3,
        usageContext: { chatJid, purpose: 'background' }
      })
      .then((notes) => {
        if (notes) this.store.setStyleNotes(chatJid, notes.trim().slice(0, 500), row.samples)
        log(`[belajar] catatan gaya grup ${chatJid} diperbarui`)
      })
      .catch((e) => log('Gagal belajar gaya chat:', e.message))
      .finally(() => this.reflecting.delete(chatJid))
  }

  #maybeSummarize(chatJid) {
    const cfg = this.config.persona
    if (!cfg.summaryEnabled || !this.llm.enabled || !this.store) return
    if (this.summarizing.has(chatJid)) return

    const existing = this.store.getSummary(chatJid)
    const rows = this.store.memoryAfter(chatJid, Number(existing?.last_memory_id || 0), cfg.summarizeEvery * 2)
    if (rows.length < (cfg.summarizeEvery || 40)) return

    this.summarizing.add(chatJid)
    const transcript = rows.map((r) => `${r.name || r.role}: ${r.content}`).join('\n').slice(-6000)

    this.llm
      .chat({
        messages: [
          {
            role: 'system',
            content:
              'Kamu merangkum percakapan grup WhatsApp. Tulis ringkasan padat maksimal 120 kata: topik, orang, kejadian, dan hal yang masih berlanjut. Jangan catat atribut sensitif (agama, kesehatan, orientasi seksual, politik, suku, ekonomi pribadi, nomor identitas). Bahasa Indonesia, tanpa markdown.'
          },
          {
            role: 'user',
            content: `${existing?.summary ? `Ringkasan sebelumnya:\n${existing.summary}\n\n` : ''}Percakapan baru:\n${transcript}`
          }
        ],
        maxTokens: 250,
        temperature: 0.2,
        usageContext: { chatJid, purpose: 'background' }
      })
      .then((summary) => {
        if (!summary) return
        const lastMemoryId = rows.at(-1).id
        this.store.setSummary(chatJid, summary.trim().slice(0, 800), lastMemoryId)
        log(`[ringkasan] ${chatJid} diperbarui sampai pesan #${lastMemoryId}`)
      })
      .catch((e) => log('Gagal membuat ringkasan:', e.message))
      .finally(() => this.summarizing.delete(chatJid))
  }

  #maybeProfile(chatJid, memberJid, memberName) {
    const cfg = this.config.persona
    if (!cfg.profilesEnabled || !this.llm.enabled || !this.store) return

    const key = `${chatJid}:${memberJid}`
    if (this.profiling.has(key)) return

    const samples = this.workingMemory
      .entries(chatJid)
      .filter((entry) => entry.senderJid === memberJid && entry.name !== this.config.botName)
      .slice(-20)
    if (samples.length < 5) return

    const existing = this.store.getMemberProfile(chatJid, memberJid)?.facts || ''
    this.profiling.add(key)

    this.llm
      .chat({
        messages: [
          {
            role: 'system',
            content:
              'Kamu mencatat profil singkat anggota grup dari pesan-pesannya. Tulis 1-2 kalimat fakta yang tahan lama (minat, pekerjaan, sifat, kebiasaan bicara). Abaikan basa-basi. Jangan menulis atribut sensitif seperti agama, kesehatan, orientasi seksual, politik, suku, ekonomi pribadi, atau nomor identitas. Bahasa Indonesia, tanpa markdown. Kalau tidak ada info berguna, balas "-".'
          },
          {
            role: 'user',
            content: `Nama: ${memberName || memberJid}\nProfil sebelumnya: ${existing || '-'}\nPesan terbaru:\n${samples
              .map((sample) => `- ${sample.text}`)
              .join('\n')
              .slice(-3000)}`
          }
        ],
        maxTokens: 150,
        temperature: 0.2,
        usageContext: { chatJid, purpose: 'background' }
      })
      .then((facts) => {
        const clean = String(facts || '').trim()
        if (clean && clean !== '-') {
          const evaluation = scoreImportance({
            text: clean,
            explicit: false,
            relevance: 0.7,
            consistency: 0.8,
            memberRelated: true
          })
          if (!evaluation.allowed) {
            log(
              `[profil] fakta untuk ${jidToPhone(memberJid)} tidak disimpan: ${evaluation.reason}`
            )
            return
          }
          this.store.setMemberProfile({
            chatJid,
            memberJid,
            name: memberName || null,
            facts: clean.slice(0, 300)
          })
          log(`[profil] ${jidToPhone(memberJid)} diperbarui`)
        }
      })
      .catch((e) => log('Gagal memperbarui profil member:', e.message))
      .finally(() => this.profiling.delete(key))
  }

  /** Lupakan konteks di memori (dipakai setelah data chat dihapus). */
  resetContext(chatJid) {
    this.workingMemory.reset(chatJid)
    this.recentSent.delete(chatJid)
    this.replyTimes.delete(chatJid)
    this.lastReplyAt.delete(chatJid)
    this.lastAttemptAt.delete(chatJid)
    this.messageCounts.delete(chatJid)
    for (const key of this.memberCounts.keys()) {
      if (String(key).startsWith(`${chatJid}:`)) this.memberCounts.delete(key)
    }
  }

  humanDelay(reply) {
    const [min, max] = this.config.persona.replyDelayMs
    return Math.min(rand(min, max) + reply.length * 15, 8000)
  }
}
