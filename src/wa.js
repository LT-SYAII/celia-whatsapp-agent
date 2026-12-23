import { jidToPhone, normalizeJid, sameUser, sleep } from './util.js'
import { log } from './log.js'

/** Pembungkus tipis di atas WaClient (zapo-js) agar mudah dimock. */
export class WA {
  constructor(client, { onSent } = {}) {
    this.client = client
    this.onSent = onSent
    this.groupCache = new Map()
    this.lastSent = new Map()
  }

  /** Semua JID milik akun bot (PN dan LID). */
  get selfJids() {
    const credentials = this.client.auth?.getCurrentCredentials?.()
    const seen = new Set()
    const result = []
    for (const candidate of [credentials?.meJid, credentials?.meLid]) {
      const jid = normalizeJid(candidate)
      if (!jid || seen.has(jid)) continue
      seen.add(jid)
      result.push(jid)
    }
    return result
  }

  get botJid() {
    return this.selfJids[0] || ''
  }

  isBot(jid) {
    const target = normalizeJid(jid)
    return Boolean(target) && this.selfJids.includes(target)
  }

  sameUser(jid, number) {
    return sameUser(jid, number)
  }

  /**
   * Kirim pesan teks. `quote` untuk membalas pesan tertentu, `mentions` untuk tag.
   * @param {string} jid
   * @param {{ text: string, mentions?: string[], quote?: object }} content
   */
  async send(jid, { text, mentions = [], quote = null } = {}) {
    const message = { type: 'text', text: String(text ?? '') }
    const mentionedJids = (mentions || []).map(normalizeJid).filter(Boolean)
    const options = {
      ...(quote ? { quote } : {}),
      ...(mentionedJids.length ? { mentions: mentionedJids } : {})
    }

    const sent = await this.client.message.send(jid, message, options)
    log(
      `[kirim] ${jid}${mentionedJids.length ? ` (tag ${mentionedJids.length})` : ''}${quote ? ' (reply)' : ''}: ${String(text).replace(/\s+/g, ' ').slice(0, 160)}`
    )
    if (sent?.id) this.lastSent.set(jid, { id: sent.id, at: Date.now() })
    this.onSent?.(sent)
    return sent
  }

  lastSentFor(jid) {
    return this.lastSent.get(jid) || null
  }

  async startTyping(jid) {
    await this.client.presence?.sendChatstate?.(jid, { state: 'composing' }).catch?.(() => {})
  }

  async stopTyping(jid) {
    await this.client.presence?.sendChatstate?.(jid, { state: 'paused' }).catch?.(() => {})
  }

  async typing(jid, ms) {
    log(`[mengetik] ${jid} (${ms} ms)`)
    await this.startTyping(jid)
    await sleep(ms)
    await this.stopTyping(jid)
  }

  async kick(groupJid, memberJid) {
    const result = await this.client.group.removeParticipants(groupJid, [memberJid])
    log(`[admin] kick ${jidToPhone(memberJid)} dari ${groupJid}`)
    return result
  }

  async promote(groupJid, memberJid) {
    const result = await this.client.group.promoteParticipants(groupJid, [memberJid])
    log(`[admin] promote ${jidToPhone(memberJid)} di ${groupJid}`)
    return result
  }

  async demote(groupJid, memberJid) {
    const result = await this.client.group.demoteParticipants(groupJid, [memberJid])
    log(`[admin] demote ${jidToPhone(memberJid)} di ${groupJid}`)
    return result
  }

  async revoke(groupJid, key) {
    log(`[hapus] pesan ${key?.id} di ${groupJid}`)
    return this.client.message.send(groupJid, { type: 'revoke', target: key })
  }

  async react(jid, emoji, target) {
    log(`[reaksi] ${emoji} ke pesan ${target?.id} di ${jid}`)
    return this.client.message.send(jid, {
      type: 'reaction',
      emoji: String(emoji ?? '').slice(0, 8),
      target
    })
  }

  async poll(jid, { name, options, selectableCount = 1 }) {
    log(`[poll] ${jid}: ${name} (${options?.length} opsi)`)
    return this.client.message.send(jid, {
      type: 'poll',
      name,
      options,
      selectableCount
    })
  }

  async sticker(jid, filePath) {
    const sent = await this.client.message.send(jid, {
      type: 'sticker',
      media: filePath,
      mimetype: 'image/webp'
    })
    log(`[stiker] ${jid}: ${filePath}`)
    if (sent?.id) this.lastSent.set(jid, { id: sent.id, at: Date.now() })
    this.onSent?.(sent)
    return sent
  }

  async readReceipt(event) {
    const jid = event?.key?.remoteJid
    log(`[dibaca] ${jid} pesan ${event?.key?.id}`)
    return this.client.message.sendReceipt(event, { type: 'read' })
  }

  async downloadBytes(event, { maxBytes } = {}) {
    return this.client.message.downloadBytes(event, maxBytes ? { maxBytes } : undefined)
  }

  async metadata(groupJid, { fresh = false } = {}) {
    const cached = this.groupCache.get(groupJid)
    if (!fresh && cached && Date.now() - cached.at < 60000) return cached.data
    const data = await this.client.group.queryGroupMetadata(groupJid)
    this.groupCache.set(groupJid, { at: Date.now(), data })
    return data
  }

  async isBotAdmin(groupJid) {
    const meta = await this.metadata(groupJid).catch(() => null)
    const self = new Set(this.selfJids)
    const me = (meta?.participants || []).find((p) =>
      [p.jid, p.lid, p.phoneNumber]
        .map(normalizeJid)
        .filter(Boolean)
        .some((jid) => self.has(jid))
    )
    return Boolean(me?.isAdmin || me?.isSuperAdmin)
  }
}
