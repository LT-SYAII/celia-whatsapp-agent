import {
  asksAboutBeingAi,
  buildSystemPrompt,
  looksLikeChatbotTemplate,
  mentionsSelfAsAi
} from './persona.js'
import { log } from './log.js'
import { jidToPhone, normalizeJid, rand } from './util.js'
import { analyzeStyle, formatStyleHint, pickStyleExamples, profileFromRow, sampleFeatures } from './style.js'
import { runAgent } from './agent.js'
import { WorkingMemory } from './memory/working.js'
import { EpisodicMemory } from './memory/episodic.js'
import { MemoryRetrieval, formatEpisodePrompt } from './memory/retrieval.js'
import {
  createSocialModules,
  formatSocialPrompt,
  noteSocialMessage
} from './social/context.js'
import { CharacterIdentity } from './cognitive/character.js'
import { CognitiveEngine } from './cognitive/core.js'
import { isHighRiskTool, isReadInfoTool } from './cognitive/policy.js'
import { LearningService, canUseLearningLayer } from './learning/service.js'
import { LEARNING_JOBS } from './learning/scheduler.js'
import { formatPreferencesForPrompt } from './learning/preferences.js'
import { SemanticExtractor } from './learning/extractor.js'
import { isSensitiveInfo } from './social/text.js'
import { analyzeSocialTone, formatTonePrompt } from './social/tone.js'
import { SocialInitiativeEngine } from './social/initiative.js'
import { SelfGovernance } from './cognitive/self-governance.js'
import { SelfState } from './cognitive/self-state.js'
import { ReplyEvaluator } from './cognitive/reply-evaluator.js'
import { SocialExtractor } from './learning/social-extractor.js'
import { GroupTopicManager } from './group/topics.js'
import { GroupSocialGraph } from './group/social-graph.js'
import { GroupContextService, formatGroupContextPrompt } from './group/context.js'
import { isTextBlockedByBoundaries } from './social/boundaries.js'
import { formatMentionPrompt, resolveMentions } from './mentions.js'
import { shortenIndonesianSlang } from './slang.js'
import { cidTag, durationMs, redactSecrets, safeError } from './observability.js'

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
    cognitive = null,
    learning = null,
    selfGovernance = null,
    initiative = null,
    groupTopics = null,
    socialGraph = null,
    groupContext = null,
    budget = null,
    replyEvaluator = null,
    socialExtractor = null
  }) {
    this.config = config
    this.llm = llm
    this.persona = persona
    this.wa = wa
    this.store = store
    this.mood = mood
    this.budget = budget
    this.workingMemory =
      workingMemory ||
      new WorkingMemory({
        store,
        config,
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
      createSocialModules({
        store,
        workingMemory: this.workingMemory,
        episodic: this.episodic,
        botName: config.botName
      })
    this.groupTopics =
      groupTopics ||
      (store &&
      typeof store.getGroupTopicByKey === 'function' &&
      typeof store.insertGroupTopic === 'function'
        ? new GroupTopicManager({ store, config: this.config })
        : null)
    this.socialGraph =
      socialGraph ||
      (store && typeof store.insertGroupSocialEvent === 'function'
        ? new GroupSocialGraph({ store, config: this.config })
        : null)
    this.groupContext =
      groupContext ||
      (this.groupTopics
        ? new GroupContextService({
            store,
            config: this.config,
            topics: this.groupTopics,
            graph: this.socialGraph,
            social: this.social
          })
        : null)
    this.learning =
      learning ||
      (canUseLearningLayer(store)
        ? new LearningService({
            store,
            llm: this.llm,
            config: this.config
          })
        : null)
    this.memoryRetrieval =
      retrieval ||
      new MemoryRetrieval({
        workingMemory: this.workingMemory,
        episodic: this.episodic,
        relationships: this.social?.relationships || null,
        interactions: this.social?.interactions || null,
        boundaries: this.social?.boundaries || null,
        continuity: this.social?.continuity || null,
        preferences: this.learning?.preferences || null
      })
    this.character = new CharacterIdentity({ name: config.botName, config })
    this.cognitive =
      cognitive ||
      new CognitiveEngine({
        llm: this.llm,
        config: this.config,
        store: this.store,
        character: this.character
      })
    this.selfState = new SelfState({
      store: this.store,
      config: this.config,
      mood: this.mood,
      goals: this.cognitive?.goals || null,
      topics: this.groupTopics
    })
    this.selfGovernance =
      selfGovernance ||
      (store && typeof store.getAutonomousStrategy === 'function'
        ? new SelfGovernance({
            store,
            config: this.config,
            goals: this.cognitive?.goals || null,
            preferences: this.learning?.preferences || null,
            scheduler: this.learning?.scheduler || null
          })
        : null)
    if (this.cognitive && this.selfGovernance) this.cognitive.governance = this.selfGovernance
    this.initiative =
      initiative ||
      (store && typeof store.insertSocialInitiative === 'function'
        ? new SocialInitiativeEngine({
            store,
            config: this.config,
            goals: this.cognitive?.goals || null,
            social: this.social,
            topics: this.groupTopics,
            selfState: this.selfState
          })
        : null)
    this.extractor =
      this.learning?.extractor ||
      new SemanticExtractor({ llm: this.llm, config: this.config })
    this.replyEvaluator =
      replyEvaluator ||
      new ReplyEvaluator({
        llm: this.llm,
        config: this.config,
        store: this.store,
        budget: this.budget
      })
    this.pendingEvaluations = new Set()
    this.socialExtractor =
      socialExtractor ||
      new SocialExtractor({
        llm: this.llm,
        config: this.config,
        store: this.store,
        groupTopics: this.groupTopics,
        relationships: this.social?.relationships || null,
        episodic: this.episodic,
        scheduler: this.learning?.scheduler || null,
        budget: this.budget
      })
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

  get socialEnabled() {
    return this.config?.persona?.socialEnabled !== false
  }

  get learningEnabled() {
    return this.config?.persona?.learning?.enabled !== false
  }

  get cognitiveEnabled() {
    return this.config?.persona?.cognitive?.enabled === true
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

    if (role !== 'assistant') {
      try {
        this.selfState?.observe({
          chatJid,
          senderJid,
          senderName: entry.name || null,
          text: entry.text || '',
          isGroup: String(chatJid).endsWith('@g.us')
        })
      } catch (e) {
        log(`[keadaan] gagal memperbarui keadaan diri: ${safeError(e)}`)
      }
    }

    if (this.socialEnabled && this.social && entry?.text && !this.wa.isBot(senderJid)) {
      try {
        noteSocialMessage(this.social, {
          chatJid,
          senderJid,
          senderName: entry.name || null,
          text: entry.text,
          messageId,
          entries: this.workingMemory.entries(chatJid)
        })
      } catch (e) {
        log(`[sosial] gagal memperbarui memori sosial: ${safeError(e)}`)
      }
    }

    if (this.store && entry?.text) {
      // Belajar gaya dari setiap pesan member (bukan pesan bot).
      if (!this.wa.isBot(senderJid)) {
        if (String(chatJid).endsWith('@g.us')) {
          try {
            const memoryId = this.store.latestMemoryId?.(chatJid) ?? null
            const at = Math.floor(Date.now() / 1000)
            this.groupTopics?.processMessage({
              chatJid,
              memberJid: senderJid,
              memberName: entry.name || null,
              text: entry.text,
              memoryId,
              messageId,
              at
            })
            if (this.socialGraph) {
              const knownMembers = this.workingMemory
                .entries(chatJid)
                .map((item) => ({ jid: item.senderJid, name: item.name }))
              this.socialGraph.noteMessage({
                chatJid,
                senderJid,
                text: entry.text,
                knownMembers,
                sourceMemoryId: memoryId,
                at
              })
            }
          } catch (e) {
            log(`[sosial] gagal memperbarui konteks grup: ${safeError(e)}`)
          }
        }
        this.store.recordStyleSample?.({
          chatJid,
          features: sampleFeatures(entry.text),
          example: isSensitiveInfo(entry.text) ? null : entry.text
        })

        const cfg = this.config.persona
        if (this.learning && this.learningEnabled) {
          this.#triggerPersistentLearning({
            chatJid,
            senderJid,
            senderName: entry.name || null
          })
        } else {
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
  }

  #triggerPersistentLearning({ chatJid, senderJid, senderName = null }) {
    const cfg = this.config.persona
    if (cfg.summaryEnabled && this.learning.hasPendingSummary({ chatJid })) {
      void this.#maybeSummarize(chatJid)
    }
    if (
      senderJid &&
      cfg.profilesEnabled &&
      this.learning.hasPendingProfile({ chatJid, memberJid: senderJid })
    ) {
      void this.#maybeProfile(chatJid, senderJid, senderName)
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

  /**
   * Jelaskan keputusan balas/tidak beserta alasannya untuk observabilitas.
   * @returns {{ ok: boolean, reason: string }}
   */
  explainReply({
    chatJid,
    isGroup,
    text = '',
    mentioned = false,
    quotedParticipant = null,
    repliedToBot = false,
    fromMe = false,
    senderJid = null,
    hasMedia = false,
    mediaKind = null,
    settings = null
  }) {
    if (fromMe) return { ok: false, reason: 'from_me' }
    if (!this.config.persona.enabled) return { ok: false, reason: 'persona_disabled' }
    if (!this.llm.enabled) return { ok: false, reason: 'llm_disabled' }
    if (settings && settings.conversationEnabled === false) {
      return { ok: false, reason: 'conversation_disabled' }
    }

    if (!isGroup) {
      if (this.config.persona.ownerOnlyDMs) {
        const allowed =
          this.config.ownerNumbers.length === 0 ||
          this.config.ownerNumbers.some((n) => this.wa.sameUser(senderJid || chatJid, n))
        return allowed ? { ok: true, reason: 'dm' } : { ok: false, reason: 'owner_only_dm' }
      }
      return { ok: true, reason: 'dm' }
    }

    const cfg = this.config.persona
    const now = Date.now()

    // Prioritas tertinggi: ada yang membalas pesan Celia → selalu tanggapi,
    // walau cooldown grup sedang aktif.
    if (repliedToBot || (quotedParticipant && this.wa.isBot(quotedParticipant))) {
      return { ok: true, reason: 'replied_to_bot' }
    }
    if (mentioned) return { ok: true, reason: 'mentioned' }

    // Saat mood sedang jengkel/kesal, Celia tidak proaktif ikut obrolan grup.
    if (this.mood?.allowsAutonomy?.(chatJid) === false) {
      return { ok: false, reason: 'mood_low' }
    }

    if (
      this.config.persona.groupCooldownSec &&
      now - (this.lastReplyAt.get(chatJid) || 0) < this.config.persona.groupCooldownSec * 1000
    ) {
      return { ok: false, reason: 'group_cooldown' }
    }

    const autoGroups = cfg.autoChatGroups.map(normalizeJid).filter(Boolean)
    if (autoGroups.includes(normalizeJid(chatJid)) && Math.random() < cfg.replyChance) {
      return { ok: true, reason: 'auto_group_chance' }
    }

    // Otonomi: ikut obrolan bila pesan terasa menarik, dengan batas laju.
    const autonomy = settings?.autonomy || cfg.autonomy
    if (!autonomy?.enabled) return { ok: false, reason: 'autonomy_disabled' }
    if (now - (this.lastAttemptAt.get(chatJid) || 0) < autonomy.minIntervalSec * 1000) {
      return { ok: false, reason: 'autonomy_interval' }
    }
    if (this.#recentReplies(chatJid, now).length >= autonomy.maxRepliesPerHour) {
      return { ok: false, reason: 'autonomy_hourly_limit' }
    }
    if (autonomy.prefilter) {
      const interesting = isInterestingMessage(text, autonomy.keywords || [])
      // Stiker bukan pemicu otonom: jangan mendeskripsikan stiker acak yang
      // tidak ditujukan ke Celia di tengah percakapan grup.
      const mediaAllows =
        hasMedia &&
        mediaKind !== 'sticker' &&
        Math.random() < (autonomy.mediaChance ?? 0.25)
      if (!interesting && !mediaAllows) {
        return { ok: false, reason: 'autonomy_prefilter' }
      }
    }

    this.lastAttemptAt.set(chatJid, now)
    return { ok: true, reason: 'autonomy' }
  }

  shouldReply(args) {
    return this.explainReply(args).ok
  }

  /**
   * Bila LLM menyebut dirinya AI/bot padahal pesan terakhir tidak
   * menanyakannya, minta satu kali tulis ulang sebagai Celia tanpa disclaimer
   * teknis. Jika masih menyebut diri AI, balasan dibatalkan. Pertanyaan
   * langsung tentang status AI tidak diubah agar tetap dijawab jujur.
   */
  async #rewriteUnpromptedAiMention({
    text,
    messages,
    usageContext,
    chatJid,
    correlationId = null,
    userText = ''
  }) {
    if (!mentionsSelfAsAi(text)) return text
    if (asksAboutBeingAi(userText)) return text
    const cid = cidTag(correlationId)
    log(`[gaya]${cid} ${chatJid}: balasan menyebut diri AI tanpa ditanya, minta ulang`)
    try {
      const rewritten = await this.llm.chat({
        messages: [
          ...messages,
          {
            role: 'user',
            content:
              'Pesan terakhir tidak menanyakan apakah kamu AI/bot. Tulis ulang sebagai Celia yang natural tanpa menyebut dirimu AI, bot, chatbot, model bahasa, atau asisten otomatis, dan tanpa disclaimer teknis. Jika membahas identitas atau biodata, gunakan profil karakter Celia secara singkat. Cukup keluarkan teks balasan barunya.'
          }
        ],
        usageContext: { ...(usageContext || {}), purpose: 'reply', correlationId }
      })
      if (rewritten && !mentionsSelfAsAi(rewritten)) return rewritten
      log(`[gaya]${cid} ${chatJid}: hasil tulis ulang masih menyebut diri AI, balasan dibatalkan`)
      return null
    } catch (e) {
      log(`[gaya]${cid} Gagal menulis ulang karena topik AI: ${safeError(e)}`)
      return null
    }
  }

  /**
   * Pengaman tambahan: bila LLM tetap mengeluarkan template chatbot/penolakan
   * generik (mis. "aku di sini buat nemenin ngobrol aja"), minta satu kali
   * penulisan ulang yang natural. Jika masih template, batalkan balasan agar
   * template tidak terkirim.
   */
  async #rewriteChatbotTemplate({ text, messages, usageContext, chatJid, correlationId = null }) {
    if (!looksLikeChatbotTemplate(text)) return text
    const cid = cidTag(correlationId)
    log(`[gaya]${cid} ${chatJid}: balasan terdeteksi seperti template chatbot, minta ulang`)
    try {
      const rewritten = await this.llm.chat({
        messages: [
          ...messages,
          {
            role: 'user',
            content:
              'Balasanmu barusan terdengar seperti template chatbot/penolakan generik. Tulis ulang sebagai Celia yang manusiawi dan natural untuk pesan terakhir. Jangan menawarkan membantu, jangan mengganti topik, dan jangan mengulang kalimat template seperti "aku di sini buat nemenin ngobrol", "aku cuma teman ngobrol", "aku siap dengerin kok", atau "aku nggak bisa jadi yang kayak gitu". Jika pesan terakhir bertanya langsung apakah kamu AI/bot, jawab jujur singkat; selain itu jangan menyebut AI, bot, atau chatbot. Cukup keluarkan teks balasan barunya.'
          }
        ],
        usageContext: { ...(usageContext || {}), purpose: 'reply', correlationId }
      })
      if (rewritten && !looksLikeChatbotTemplate(rewritten)) return rewritten
      log(`[gaya]${cid} ${chatJid}: hasil tulis ulang masih terdengar seperti template, balasan dibatalkan`)
      return null
    } catch (e) {
      log(`[gaya]${cid} Gagal menulis ulang balasan: ${safeError(e)}`)
      return null
    }
  }

  /**
   * Pengaman batasan eksplisit sebelum kirim: bila balasan menyentuh topik atau
   * interaksi yang dilarang anggota, minta satu kali tulis ulang. Jika masih
   * melanggar, batalkan balasan agar batasan tidak dilanggar di chat.
   */
  async #rewriteBoundaryViolation({
    text,
    messages,
    usageContext,
    chatJid,
    correlationId = null,
    boundaries = []
  }) {
    if (!text || !boundaries?.length) return text
    if (!isTextBlockedByBoundaries(text, boundaries)) return text
    const cid = cidTag(correlationId)
    const active = boundaries
      .filter((row) => row && row.action !== 'prefer')
      .map((row) => row.subject)
      .filter(Boolean)
    log(
      `[batasan]${cid} ${chatJid}: balasan menyentuh batasan eksplisit (${active
        .slice(0, 5)
        .join(', ')}), minta ulang`
    )
    try {
      const rewritten = await this.llm.chat({
        messages: [
          ...messages,
          {
            role: 'user',
            content:
              'Balasanmu barusan melanggar batasan eksplisit anggota pada percakapan ini. Tulis ulang sebagai Celia yang natural dan singkat tanpa membahas topik atau melakukan interaksi yang dilarang. Jangan menyebut nama topik atau istilah terlarang itu sama sekali, termasuk di kalimat penolakan; cukup sebut "itu". Jangan menyebut daftar batasan internal ini. Cukup keluarkan teks balasan barunya.'
          }
        ],
        usageContext: { ...(usageContext || {}), purpose: 'reply', correlationId }
      })
      if (rewritten && !isTextBlockedByBoundaries(rewritten, boundaries)) return rewritten
      log(`[batasan]${cid} ${chatJid}: hasil tulis ulang masih melanggar batasan, balasan dibatalkan`)
      return null
    } catch (e) {
      log(`[batasan]${cid} Gagal menulis ulang karena batasan: ${safeError(e)}`)
      return null
    }
  }

  /**
   * Catat balasan berupa stiker saja agar cooldown grup dan batas balasan per
   * jam tetap terhitung tanpa memanggil LLM.
   */
  markStickerReply(chatJid, at = Date.now()) {
    this.lastReplyAt.set(chatJid, at)
    const times = (this.replyTimes.get(chatJid) || []).filter(
      (ts) => at - Number(ts) < 60 * 60 * 1000
    )
    times.push(at)
    this.replyTimes.set(chatJid, times)
    this.selfState?.noteAction({
      chatJid,
      kind: 'sticker',
      at: Math.floor(at / 1000)
    })
  }

  #applyShortSlang(text, profile) {
    if (!text) return text
    if (this.config.persona?.shortSlang === false) return text
    if (profile?.tone === 'formal') return text
    return shortenIndonesianSlang(text)
  }

  #scheduleReplyEvaluation({ chatJid, userText, reply, memberJid = null, correlationId = null }) {
    if (!reply || !this.replyEvaluator?.enabled) return
    const cid = cidTag(correlationId)
    const task = this.replyEvaluator
      .evaluate({ chatJid, userText, reply, memberJid, correlationId })
      .catch((error) => {
        log(`[evaluasi]${cid} ${chatJid}: gagal: ${safeError(error)}`)
      })
      .finally(() => {
        this.pendingEvaluations.delete(task)
      })
    this.pendingEvaluations.add(task)
  }

  /** Tunggu evaluasi async yang masih berjalan (mis. sebelum shutdown/test cleanup). */
  async flushEvaluations(timeoutMs = 15000) {
    if (!this.pendingEvaluations.size) return
    const pending = Promise.allSettled([...this.pendingEvaluations])
    if (!timeoutMs || timeoutMs <= 0) {
      await pending
      return
    }
    let timer = null
    const timeout = new Promise((resolve) => {
      timer = setTimeout(resolve, timeoutMs)
      timer.unref?.()
    })
    try {
      await Promise.race([pending, timeout])
    } finally {
      if (timer) clearTimeout(timer)
    }
  }

  #finalizeReply(chatJid, raw, correlationId = null) {
    const cid = cidTag(correlationId)
    let reply = String(raw ?? '').replace(/^["']|["']$/g, '').trim()
    if (!reply) return null
    if (/^\[SKIP\]$/i.test(reply)) {
      log(`[llm]${cid} ${chatJid}: memilih diam ([SKIP])`)
      return null
    }
    reply = this.#sanitizeBlockedMentions({ chatJid, text: reply, correlationId })

    const times = this.#recentReplies(chatJid)
    times.push(Date.now())
    this.replyTimes.set(chatJid, times)
    const sent = this.recentSent.get(chatJid) || []
    sent.push(reply.replace(/\s+/g, ' ').slice(0, 120))
    while (sent.length > 8) sent.shift()
    this.recentSent.set(chatJid, sent)
    this.selfState?.noteAction({ chatJid, kind: 'text' })
    log(`[llm]${cid} ${chatJid}: balasan ${reply.length} karakter`)
    return reply.slice(0, 8000)
  }

  /**
   * Hapus handle @nomor untuk anggota yang secara eksplisit meminta tidak
   * di-mention/di-tag. Teks pengganti memakai nama (tetap bisa dipahami),
   * tetapi payload mentions tidak lagi menyertakan JID tersebut.
   */
  #sanitizeBlockedMentions({ chatJid, text, correlationId = null }) {
    if (!this.socialEnabled || !text || typeof this.social?.boundaries?.list !== 'function') {
      return text
    }
    let blocked = []
    try {
      blocked = this.social.boundaries
        .list({ chatJid, limit: 500 })
        .filter(
          (row) =>
            row.action !== 'prefer' &&
            /mention|tag/i.test(String(row.subject || '')) &&
            row.member_jid
        )
    } catch {
      return text
    }
    if (!blocked.length) return text
    let output = text
    const entries = this.workingMemory.entries(chatJid)
    for (const row of blocked) {
      const member = String(row.member_jid)
      const phone = jidToPhone(member)
      if (!phone) continue
      const known = entries.find(
        (entry) =>
          entry.senderJid && String(entry.senderJid).toLowerCase() === member.toLowerCase()
      )
      const replacement = known?.name || phone
      const pattern = new RegExp(`@\\s*${phone}(?:@[a-zA-Z.]+)?\\b`, 'gi')
      if (pattern.test(output)) {
        output = output.replace(pattern, replacement)
        log(`[privasi]${cidTag(correlationId)} mention untuk ${member} dihapus sesuai batasan anggota`)
      }
    }
    return output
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
    const { chatJid, correlationId = null } = args
    const pending = this.pending.get(chatJid) || 0
    if (pending >= 2) {
      log(`[llm]${cidTag(correlationId)} ${chatJid}: antrean penuh, permintaan dilewati`)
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
    mentionedJids = [],
    repliedToBot = false,
    senderRole = 'member',
    canUseAdminTools = false,
    mode = null,
    initiative = null,
    groupMembers = [],
    groupDescription = '',
    groupSettings = null,
    correlationId = null
  }) {
    const cid = cidTag(correlationId)
    const rawEntries = this.workingMemory.entries(chatJid)
    if (!rawEntries.length && !imageDataUrl && !mediaNote) return null
    const lastEntryIndex = rawEntries.length - 1
    const mentionResult = resolveMentions({
      text: lastEntryIndex >= 0 ? rawEntries[lastEntryIndex].text : '',
      mentionedJids,
      groupMembers,
      entries: [
        ...rawEntries,
        ...(this.store?.listMemberNames?.(chatJid) || []).map((row) => ({
          senderJid: row.jid,
          name: row.name
        }))
      ],
      botJids: Array.isArray(this.wa?.selfJids)
        ? this.wa.selfJids
        : [this.wa?.botJid].filter(Boolean),
      isBot: typeof this.wa?.isBot === 'function' ? (jid) => this.wa.isBot(jid) : null,
      botName: this.config.botName
    })
    const mentionPrompt = formatMentionPrompt(mentionResult.mentions)
    const entries =
      lastEntryIndex >= 0 && mentionResult.text !== rawEntries[lastEntryIndex].text
        ? rawEntries.map((entry, index) =>
            index === lastEntryIndex ? { ...entry, text: mentionResult.text } : entry
          )
        : rawEntries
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
    const selfStatePrompt = this.selfState?.formatPrompt({ chatJid }) || ''
    const recentSent = this.recentSent.get(chatJid) || []
    const usageContext = { chatJid, purpose: 'reply', correlationId }

    const lastHuman = [...entries].reverse().find((entry) => entry.role !== 'assistant')
    const recallQuery = [lastHuman?.text, quotedText].filter(Boolean).join(' ').slice(0, 1000)
    const recallEnabled = this.config.persona?.memoryRecallEnabled !== false
    const maxEpisodes = this.config.persona?.memoryRecallEpisodes || 3
    const governanceHints =
      this.selfGovernance?.getHints({ chatJid, memberJid: senderJid }) || {}
    const episodeLimit = recallEnabled
      ? Math.min(maxEpisodes, governanceHints.episodeLimit ?? maxEpisodes)
      : 0
    const avoidEpisodeIds =
      (this.cognitiveEnabled &&
        this.cognitive?.reflection?.contextIrrelevantEpisodeIds?.({
          chatJid,
          memberJid: senderJid,
          limit: 50
        })) ||
      []
    const retrievalStarted = Date.now()
    let retrievalStatus = 'ok'
    let memoryResult = {
      episodes: [],
      boundaries: [],
      relationships: [],
      interactions: null,
      continuity: null
    }
    try {
      if (this.memoryRetrieval?.retrieveForMember) {
        memoryResult =
          this.memoryRetrieval.retrieveForMember({
            chatJid,
            memberJid: senderJid,
            memberName: senderName,
            query: recallQuery,
            quotedText,
            messageLimit: 0,
            episodeLimit,
            maxItems: this.config.persona?.socialMaxItems || 5,
            avoidEpisodeIds
          }) || memoryResult
      } else if (recallEnabled) {
        memoryResult.episodes = this.recallEpisodes({
          chatJid,
          query: recallQuery,
          senderJid,
          senderName
        })
      }
    } catch (e) {
      retrievalStatus = 'error'
      log(
        `[memori]${cid} ${chatJid}: status=error durasi=${durationMs(retrievalStarted)}ms error=${safeError(e)}`
      )
      throw e
    }
    if (!this.socialEnabled && memoryResult) {
      memoryResult = {
        ...memoryResult,
        boundaries: [],
        relationships: [],
        interactions: null,
        continuity: null
      }
    }
    if (!this.learningEnabled && memoryResult) {
      memoryResult = { ...memoryResult, preferences: [], groupMemories: [] }
    }
    log(
      `[memori]${cid} ${chatJid}: status=${retrievalStatus} episode=${
        memoryResult.episodes?.length || 0
      } batasan=${memoryResult.boundaries?.length || 0} relasi=${
        memoryResult.relationships?.length || 0
      } preferensi=${memoryResult.preferences?.length || 0} durasi=${durationMs(retrievalStarted)}ms`
    )
    const recalledEpisodes = memoryResult.episodes || []
    const episodePrompt = formatEpisodePrompt(recalledEpisodes, {
      maxItems: maxEpisodes,
      timezone: this.config.timezone
    })
    const personalPreferences = !this.learningEnabled
      ? []
      : memoryResult.preferences ||
        this.learning?.effectivePreferences({
          chatJid,
          memberJid: senderJid,
          limit: this.config.persona?.socialMaxItems || 5
        }) ||
        []
    if (memoryResult) memoryResult.preferences = personalPreferences
    const socialMaxItems = this.config.persona?.socialMaxItems || 5
    const memberNames = {}
    for (const entry of entries) {
      if (entry.senderJid && entry.name) memberNames[entry.senderJid] = entry.name
    }
    for (const member of groupMembers || []) {
      if (member?.jid && member?.name) memberNames[member.jid] = member.name
    }
    if (senderJid && senderName) memberNames[senderJid] = senderName
    const socialTone = analyzeSocialTone({
      text: recallQuery,
      entries,
      isGroup,
      boundaries: memoryResult.boundaries || []
    })
    const socialTonePrompt = formatTonePrompt(socialTone, { isGroup })
    const initiativePrompt = initiative
      ? `[Inisiatif sosial]: ${initiative.promptHint}\nIni bukan balasan langsung ke pesan baru; sambungkan ke percakapan sebelumnya secara natural. Jangan mengulang sapaan generik. Jika sudah tidak relevan, jawab persis: [SKIP].`
      : ''
    const isGroupChat = Boolean(isGroup || String(chatJid).endsWith('@g.us'))
    const groupContextData =
      isGroupChat && this.groupContext
        ? this.groupContext.build({
            chatJid,
            text: recallQuery,
            memberJid: senderJid,
            memberName: senderName,
            memberNames,
            groupMembers: groupMembers || [],
            groupSettings,
            groupDescription,
            groupMemories: memoryResult.groupMemories || [],
            mentionedJids: mentionResult.mentions.map((item) => item.jid),
            limit: socialMaxItems,
            at: Math.floor(Date.now() / 1000)
          })
        : null
    const groupContextPrompt = groupContextData
      ? [
          formatGroupContextPrompt(groupContextData, {
            maxItems: socialMaxItems,
            timezone: this.config.timezone || 'Asia/Jakarta'
          }),
          governanceHints.strictTopicClosure
            ? '[Strategi topik]: Jangan mengangkat topik completed/superseded tanpa bukti baru; jika tidak ada kontribusi berarti, jawab persis: [SKIP].'
            : ''
        ]
          .filter(Boolean)
          .join('\n\n')
      : ''
    if (memoryResult) memoryResult.groupContext = groupContextData
    const governancePrompt = [
      governanceHints.strictBoundaries
        ? '[Strategi batasan]: patuhi batasan eksplisit anggota dengan ketat; jangan menyentuh topik atau interaksi yang dilarang.'
        : '',
      governanceHints.strictCharacter
        ? '[Strategi karakter]: jaga Celia tetap hangat, natural, dan konsisten sebagai karakter; hindari template chatbot.'
        : '',
      governanceHints.strictToolApproval
        ? '[Strategi tool]: aksi berisiko tinggi wajib menunggu persetujuan owner; jangan menjalankannya tanpa izin.'
        : ''
    ]
      .filter(Boolean)
      .join('\n')

    const effectiveMode = mode || this.config.mode || 'dry-run'
    const cognitiveStarted = Date.now()
    const cognitive = this.cognitive && this.cognitiveEnabled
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
          senderRole,
          isGroup,
          mentioned,
          repliedToBot,
          searchAvailable: tools.some((tool) => isReadInfoTool(tool.schema?.function?.name)),
          governanceHints,
          socialTone,
          initiative,
          mentionPrompt,
          selfStatePrompt,
          usageContext
        })
      : null

    if (cognitive) {
      log(
        `[kognitif]${cid} ${chatJid}: action=${cognitive.decision.action} intent=${
          cognitive.intent?.intent || 'unknown'
        } confidence=${cognitive.decision.confidence} fallback=${cognitive.fallback === true} governance=[${
          governanceHints.activeKeys?.join(',') || '-'
        }] security=${cognitive.security?.riskLevel || 'none'} alasan="${redactSecrets(
          cognitive.decision.reason || '',
          140
        )}" durasi=${durationMs(cognitiveStarted)}ms`
      )
    }

    if (cognitive?.decision?.action === 'defer') {
      log(
        `[kognitif]${cid} ${chatJid}: balasan ditunda - ${redactSecrets(
          cognitive.decision.reason || '',
          140
        )}`
      )
      return null
    }

    const securityPrompt =
      cognitive?.security && cognitive.security.riskLevel !== 'low'
        ? `[Penilaian keamanan]: risiko=${cognitive.security.riskLevel}; saran=${cognitive.security.recommendedAction}; alasan=${
            (cognitive.security.reasons || []).join('; ') || '-'
          }`
        : ''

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
        boundaries: memoryResult.boundaries || [],
        preferences: personalPreferences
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
        groupContextPrompt,
        episodePrompt,
        goalsPrompt,
        characterPrompt,
        socialTonePrompt,
        decision: cognitive.decision,
        planPrompt,
        initiativePrompt,
        governancePrompt,
        mentionPrompt,
        selfStatePrompt,
        securityPrompt,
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
      const preferencesPrompt = formatPreferencesForPrompt(personalPreferences, {
        maxItems: socialMaxItems
      })
      promptText = [
        initiativePrompt,
        governancePrompt,
        selfStatePrompt,
        `Transkrip percakapan terbaru di ${groupName ? `grup "${groupName}"` : 'chat pribadi'}:`,
        transcript,
        mentionPrompt,
        socialTonePrompt,
        summary ? `\n[Ringkasan percakapan sebelumnya]: ${summary}` : '',
        socialPrompt ? `\n${socialPrompt}` : '',
        preferencesPrompt ? `\n${preferencesPrompt}` : '',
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
        securityPrompt,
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

      const unobtrusive = await this.#rewriteUnpromptedAiMention({
        text: result.text,
        messages,
        usageContext,
        chatJid,
        correlationId,
        userText: recallQuery
      })
      const rewritten = await this.#rewriteChatbotTemplate({
        text: unobtrusive,
        messages,
        usageContext,
        chatJid,
        correlationId
      })
      const bounded = await this.#rewriteBoundaryViolation({
        text: rewritten,
        messages,
        usageContext,
        chatJid,
        correlationId,
        boundaries: memoryResult.boundaries || []
      })
      const finalized = this.#finalizeReply(
        chatJid,
        this.#applyShortSlang(bounded, profile),
        correlationId
      )
      const isSkip = /^\[SKIP\]$/i.test(String(result.text ?? '').trim())
      const repetition = this.#checkReplyRepetition({
        chatJid,
        reply: finalized,
        currentText: recallQuery,
        isGroupChat
      })
      if (repetition?.repeated) {
        log(`[topik]${cid} ${chatJid}: balasan dihentikan - ${repetition.reason}`)
        if (cognitive && !isSkip) {
          this.#reflectCognitive({
            chatJid,
            cognition: cognitive,
            reply: finalized,
            toolNames: result.toolNames || [],
            memoryResult,
            senderJid,
            correlationId,
            outcomePatch: { success: false, contextRelevant: false, topicRepeated: true }
          })
        }
        return null
      }
      this.#scheduleReplyEvaluation({
        chatJid,
        userText: lastHuman?.text || '',
        reply: finalized,
        memberJid: senderJid,
        correlationId
      })
      if (cognitive && !isSkip) {
        this.#reflectCognitive({
          chatJid,
          cognition: cognitive,
          reply: finalized,
          toolNames: result.toolNames || [],
          memoryResult,
          senderJid,
          correlationId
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
          const unobtrusive = await this.#rewriteUnpromptedAiMention({
            text: out,
            messages,
            usageContext,
            chatJid,
            correlationId,
            userText: recallQuery
          })
          const rewritten = await this.#rewriteChatbotTemplate({
            text: unobtrusive,
            messages,
            usageContext,
            chatJid,
            correlationId
          })
          const bounded = await this.#rewriteBoundaryViolation({
            text: rewritten,
            messages,
            usageContext,
            chatJid,
            correlationId,
            boundaries: memoryResult.boundaries || []
          })
          const finalized = this.#finalizeReply(
            chatJid,
            this.#applyShortSlang(bounded, profile),
            correlationId
          )
          const repetition = this.#checkReplyRepetition({
            chatJid,
            reply: finalized,
            currentText: recallQuery,
            isGroupChat
          })
          if (repetition?.repeated) {
            log(`[topik]${cid} ${chatJid}: balasan dihentikan - ${repetition.reason}`)
            return null
          }
          this.#scheduleReplyEvaluation({
            chatJid,
            userText: lastHuman?.text || '',
            reply: finalized,
            memberJid: senderJid,
            correlationId
          })
          if (cognitive) {
            this.#reflectCognitive({
              chatJid,
              cognition: cognitive,
              reply: finalized,
              memoryResult,
              senderJid,
              correlationId
            })
          }
          return finalized
        } catch (fallbackError) {
          log(`[llm]${cid} ${chatJid}: gagal membuat balasan (fallback vision): ${safeError(fallbackError)}`)
          if (cognitive) {
            this.#reflectCognitive({
              chatJid,
              cognition: cognitive,
              reply: null,
              error: fallbackError,
              providerFailed: true,
              memoryResult,
              senderJid,
              correlationId
            })
          }
          return null
        }
      }
      log(`[llm]${cid} ${chatJid}: gagal membuat balasan: ${safeError(e)}`)
      if (cognitive) {
        this.#reflectCognitive({
          chatJid,
          cognition: cognitive,
          reply: null,
          error: e,
          providerFailed: true,
          memoryResult,
          senderJid,
          correlationId
        })
      }
      return null
    }
  }

  #checkReplyRepetition({ chatJid, reply, currentText, isGroupChat }) {
    if (!isGroupChat || !reply || !this.groupTopics) return null
    try {
      return this.groupTopics.checkReplyRepetition({
        chatJid,
        reply,
        currentText
      })
    } catch (e) {
      log(`Gagal memeriksa pengulangan topik: ${safeError(e)}`)
      return null
    }
  }

  #reflectCognitive({
    chatJid,
    cognition,
    reply = null,
    error = null,
    providerFailed = false,
    toolNames = [],
    memoryResult = null,
    senderJid = null,
    outcomePatch = {},
    correlationId = null
  }) {
    if (!cognition) return null
    const cid = cidTag(correlationId)
    const fb = this.#feedback(chatJid)
    const feedback = fb ? { positive: fb.positif, negative: fb.negatif } : null
    const reflection = this.cognitive.reflect({
      cognition,
      reply,
      error,
      providerFailed,
      toolNames,
      memoryResult,
      feedback,
      outcome: { success: Boolean(reply), ...outcomePatch },
      chatJid,
      memberJid: senderJid,
      correlationId
    })
    if (reflection) {
      log(
        `[refleksi]${cid} ${chatJid}: status=${
          reflection.answeredNeed && reflection.actionSucceeded ? 'sukses' : 'gagal'
        } isu=[${(reflection.issues || []).join(',') || '-'}] keyakinan=${
          reflection.confidenceBefore
        }->${reflection.confidenceAfter}${
          reflection.error ? ` error="${redactSecrets(reflection.error, 140)}"` : ''
        }`
      )
      this.mood?.noteExperience?.({ chatJid, evaluation: reflection, at: Date.now() })
      if (this.selfGovernance) {
        void this.selfGovernance
          .maybeReview({ chatJid, memberJid: senderJid })
          .then((review) => {
            if (!review) return
            if (review.error) {
              log(`[strategi]${cid} ${chatJid}: status=error error="${safeError(review.error)}"`)
              return
            }
            if (review.ran) {
              const strategy = review.result?.strategy || null
              log(
                `[strategi]${cid} ${chatJid}: status=reviewed strategi=${
                  strategy?.strategy_key || '-'
                } status_strategi=${strategy?.status || '-'} goal=${
                  review.result?.goal ? 'ya' : 'tidak'
                }`
              )
            } else if (review.reason) {
              log(`[strategi]${cid} ${chatJid}: status=lewati alasan=${review.reason}`)
            }
          })
          .catch((e) => log(`[strategi]${cid} ${chatJid}: gagal review: ${safeError(e)}`))
      }
    }
    return reflection
  }

  async #generateStyleNotes({ chatJid, row }) {
    const profile = profileFromRow(row)
    const examples = parseList(row.examples_json)
    return this.llm.chat({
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
  }

  #maybeReflect(chatJid) {
    const cfg = this.config.persona.selfLearn
    if (!cfg?.enabled || !this.llm?.enabled || !this.store) return

    const row = this.store.getStyleRow(chatJid)
    if (!row || row.samples - (row.notes_samples || 0) < cfg.reflectEvery) return

    if (this.learning && this.learningEnabled) {
      void this.learning.scheduler
        .runExclusive(
          {
            job: LEARNING_JOBS.STYLE_REFLECT,
            chatJid,
            leaseSec: this.learning.leaseSec,
            timeoutMs: this.learning.timeoutMs
          },
          async () => {
            const fresh = this.store.getStyleRow(chatJid)
            if (!fresh || fresh.samples - (fresh.notes_samples || 0) < cfg.reflectEvery) return {}
            const notes = await this.#generateStyleNotes({ chatJid, row: fresh })
            const lease = this.store.getLearningState(
              LEARNING_JOBS.STYLE_REFLECT,
              chatJid,
              ''
            )
            if (!lease || lease.lease_owner !== this.learning.scheduler.owner) return {}
            if (notes) {
              if (isSensitiveInfo(notes)) {
                log(`[belajar] ${chatJid}: catatan gaya ditolak karena mengandung informasi sensitif`)
              } else {
                this.store.setStyleNotes(chatJid, notes.trim().slice(0, 500), fresh.samples)
              }
            }
            log(`[belajar] catatan gaya grup ${chatJid} diperbarui`)
            return {}
          }
        )
        .then((result) => {
          if (result?.error) log(`[belajar] gagal belajar gaya chat: ${safeError(result.error)}`)
        })
      return
    }

    if (this.reflecting.has(chatJid)) return
    this.reflecting.add(chatJid)
    this.#generateStyleNotes({ chatJid, row })
      .then((notes) => {
        if (notes) {
          if (isSensitiveInfo(notes)) {
            log(`[belajar] ${chatJid}: catatan gaya ditolak karena mengandung informasi sensitif`)
          } else {
            this.store.setStyleNotes(chatJid, notes.trim().slice(0, 500), row.samples)
          }
        }
        log(`[belajar] catatan gaya grup ${chatJid} diperbarui`)
      })
      .catch((e) => log(`[belajar] gagal belajar gaya chat: ${safeError(e)}`))
      .finally(() => this.reflecting.delete(chatJid))
  }

  async #generateSummary(chatJid) {
    const cfg = this.config.persona
    const existing = this.store.getSummary(chatJid)
    const rows = this.store.memoryAfter(
      chatJid,
      Number(existing?.last_memory_id || 0),
      cfg.summarizeEvery * 2
    )
    if (rows.length < (cfg.summarizeEvery || 40)) return null
    const transcript = rows.map((r) => `${r.name || r.role}: ${r.content}`).join('\n').slice(-6000)
    const summary = await this.llm.chat({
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
    if (!summary) return null
    if (isSensitiveInfo(summary)) {
      log(`[ringkasan] ${chatJid}: ringkasan ditolak karena mengandung informasi sensitif`)
      return null
    }
    return {
      summary: summary.trim().slice(0, 800),
      lastMemoryId: rows.at(-1).id
    }
  }

  async #maybeSummarize(chatJid) {
    const cfg = this.config.persona
    if (!cfg.summaryEnabled || !this.llm?.enabled || !this.store) return
    if (this.learning && this.learningEnabled) {
      const result = await this.learning.scheduler.runExclusive(
        {
          job: LEARNING_JOBS.SUMMARY,
          chatJid,
          leaseSec: this.learning.leaseSec,
          timeoutMs: this.learning.timeoutMs
        },
        async ({ now }) => {
          const generated = await this.#generateSummary(chatJid)
          if (!generated) return { cursor: null }
          const lease = this.store.getLearningState(LEARNING_JOBS.SUMMARY, chatJid, '')
          if (!lease || lease.lease_owner !== this.learning.scheduler.owner) {
            return { cursor: null }
          }
          this.store.setSummary(chatJid, generated.summary, generated.lastMemoryId, now)
          log(`[ringkasan] ${chatJid} diperbarui sampai pesan #${generated.lastMemoryId}`)
          return { cursor: generated.lastMemoryId }
        }
      )
      if (result?.error) log(`[ringkasan] gagal membuat ringkasan: ${safeError(result.error)}`)
      return
    }

    if (this.summarizing.has(chatJid)) return
    this.summarizing.add(chatJid)
    this.#generateSummary(chatJid)
      .then((generated) => {
        if (!generated) return
        this.store.setSummary(chatJid, generated.summary, generated.lastMemoryId)
        log(`[ringkasan] ${chatJid} diperbarui sampai pesan #${generated.lastMemoryId}`)
      })
      .catch((e) => log(`[ringkasan] gagal membuat ringkasan: ${safeError(e)}`))
      .finally(() => this.summarizing.delete(chatJid))
  }

  async #maybeProfile(chatJid, memberJid, memberName) {
    const cfg = this.config.persona
    if (!cfg.profilesEnabled || !this.llm?.enabled || !this.store) return

    if (this.learning && this.learningEnabled) {
      const result = await this.learning.learnMember({ chatJid, memberJid, memberName })
      if (result?.error) log(`[profil] gagal memperbarui profil member: ${safeError(result.error)}`)
      return
    }

    // Fallback untuk Store tiruan/test tanpa skema adaptive: tetap memakai
    // extractor yang sama, tetapi hasil tidak dipersistensikan.
    const key = `${chatJid}:${memberJid}`
    if (this.profiling.has(key)) return

    const samples = this.workingMemory
      .entries(chatJid)
      .filter((entry) => entry.senderJid === memberJid && entry.name !== this.config.botName)
      .slice(-20)
    if (samples.length < 5) return

    this.profiling.add(key)
    const messages = samples.map((sample, index) => ({
      id: sample.memoryId ?? index + 1,
      chat_jid: chatJid,
      role: 'user',
      name: sample.name || memberName || memberJid,
      content: sample.text,
      sender_jid: memberJid,
      message_id: sample.messageId || null,
      created_at: Math.floor((sample.at || Date.now()) / 1000)
    }))
    this.extractor
      .extract({ chatJid, memberJid, memberName, messages })
      .catch((e) => log(`[profil] gagal mengekstrak profil member: ${safeError(e)}`))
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
    this.reflecting.delete(chatJid)
    this.summarizing.delete(chatJid)
    for (const key of this.memberCounts.keys()) {
      if (String(key).startsWith(`${chatJid}:`)) this.memberCounts.delete(key)
    }
    for (const key of this.profiling.keys()) {
      if (String(key).startsWith(`${chatJid}:`)) this.profiling.delete(key)
    }
  }

  humanDelay(reply) {
    const [min, max] = this.config.persona.replyDelayMs
    return Math.min(rand(min, max) + reply.length * 15, 8000)
  }
}
