import { buildSystemPrompt } from './persona.js'
import { log } from './log.js'
import { normalizeJid, rand } from './util.js'
import { analyzeStyle, formatStyleHint, pickStyleExamples, profileFromRow, sampleFeatures } from './style.js'
import { runAgent } from './agent.js'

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
  constructor({ config, llm, persona, wa, store = null }) {
    this.config = config
    this.llm = llm
    this.persona = persona
    this.wa = wa
    this.store = store
    this.contexts = new Map()
    this.loaded = new Set()
    this.botSentIds = new Set()
    this.lastReplyAt = new Map()
    this.lastAttemptAt = new Map()
    this.replyTimes = new Map()
    this.chains = new Map()
    this.pending = new Map()
    this.reflecting = new Set()
  }

  /** Muat riwayat dari SQLite sekali per chat (bertahan setelah restart). */
  #hydrate(chatJid) {
    if (this.loaded.has(chatJid)) return
    this.loaded.add(chatJid)
    if (!this.store) return
    const rows = this.store.recentMemory(chatJid, this.config.persona.maxContextMessages)
    if (!rows.length) return
    this.contexts.set(
      chatJid,
      rows.map((row) => ({
        name: row.name || (row.role === 'assistant' ? this.config.botName : 'pengguna'),
        text: row.content,
        at: row.created_at * 1000
      }))
    )
  }

  record(chatJid, entry) {
    this.#hydrate(chatJid)
    const arr = this.contexts.get(chatJid) || []
    arr.push({ ...entry, at: Date.now() })
    const max = this.config.persona.maxContextMessages
    while (arr.length > max) arr.shift()
    this.contexts.set(chatJid, arr)

    if (this.store && entry.text) {
      this.store.appendMemory({
        chatJid,
        role: this.wa.isBot(entry.senderJid) ? 'assistant' : 'user',
        name: entry.name || null,
        content: entry.text,
        keep: 200
      })
      // Belajar gaya dari setiap pesan member (bukan pesan bot).
      if (!this.wa.isBot(entry.senderJid)) {
        this.store.recordStyleSample?.({
          chatJid,
          features: sampleFeatures(entry.text),
          example: entry.text
        })
      }
    }
  }

  recent(chatJid, n = 10) {
    this.#hydrate(chatJid)
    return (this.contexts.get(chatJid) || []).slice(-n)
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

  #recentReplies(chatJid, now = Date.now()) {
    return (this.replyTimes.get(chatJid) || []).filter((at) => now - at < 60 * 60 * 1000)
  }

  shouldReply({ chatJid, isGroup, text = '', mentioned = false, quotedParticipant = null, repliedToBot = false, fromMe = false, senderJid = null }) {
    if (fromMe) return false
    if (!this.config.persona.enabled || !this.llm.enabled) return false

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

    if (now - (this.lastReplyAt.get(chatJid) || 0) < cfg.groupCooldownSec * 1000) return false

    const autoGroups = cfg.autoChatGroups.map(normalizeJid).filter(Boolean)
    if (autoGroups.includes(normalizeJid(chatJid)) && Math.random() < cfg.replyChance) return true

    // Otonomi: ikut obrolan bila pesan terasa menarik, dengan batas laju.
    const autonomy = cfg.autonomy
    if (!autonomy?.enabled) return false
    if (now - (this.lastAttemptAt.get(chatJid) || 0) < autonomy.minIntervalSec * 1000) return false
    if (this.#recentReplies(chatJid, now).length >= autonomy.maxRepliesPerHour) return false
    if (autonomy.prefilter && !isInterestingMessage(text, autonomy.keywords)) return false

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
    log(`[llm] ${chatJid}: balasan ${reply.length} karakter`)
    return reply.slice(0, 8000)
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
    quotedText = ''
  }) {
    this.#hydrate(chatJid)
    const entries = this.contexts.get(chatJid) || []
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
    const promptText = [
      `Transkrip percakapan terbaru di ${groupName ? `grup "${groupName}"` : 'chat pribadi'}:`,
      transcript,
      styleHint,
      quotedText ? `\n[Pesan yang dibalas]: "${quotedText}"` : '',
      quotedText
        ? 'Jawab pesan yang dibalas itu, nyambung dengan pesan terakhir. Jangan bahas topik lain.'
        : '',
      'Fokus ke pesan terakhir. Jangan mengarang topik, nama, atau detail yang tidak ada di transkrip.',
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

    const messages = [
      {
        role: 'system',
        content: buildSystemPrompt({ persona: this.persona, config: this.config, chat: { groupName } })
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

    try {
      const useAgent = tools.length > 0
      const result = useAgent
        ? await runAgent({
            llm: this.llm,
            messages,
            tools,
            maxSteps: this.config.llm.maxToolSteps
          })
        : { text: await this.llm.chat({ messages }) }

      return this.#finalizeReply(chatJid, result.text)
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
          const out = await this.llm.chat({ messages: fallbackMessages })
          return this.#finalizeReply(chatJid, out)
        } catch (fallbackError) {
          log('LLM gagal membuat balasan:', fallbackError.message)
          return null
        }
      }
      log('LLM gagal membuat balasan:', e.message)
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
        temperature: 0.3
      })
      .then((notes) => {
        if (notes) this.store.setStyleNotes(chatJid, notes.trim().slice(0, 500), row.samples)
        log(`[belajar] catatan gaya grup ${chatJid} diperbarui`)
      })
      .catch((e) => log('Gagal belajar gaya chat:', e.message))
      .finally(() => this.reflecting.delete(chatJid))
  }

  humanDelay(reply) {
    const [min, max] = this.config.persona.replyDelayMs
    return Math.min(rand(min, max) + reply.length * 15, 8000)
  }
}
