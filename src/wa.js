import { jidToPhone, normalizeJid, sameUser, sleep } from './util.js'
import { log } from './log.js'

const GROUP_TEXT_LIMITS = {
  subject: 300,
  desc: 4000,
  displayName: 120,
  username: 120,
  role: 40
}

const GROUP_CACHE_TTL_MS = 5 * 60 * 1000
const GROUP_SYNC_TTL_MS = 5 * 60 * 1000
const GROUP_SYNC_RETRY_MS = 60 * 1000

function groupSummaryOf(group, groupJid) {
  return {
    jid: group.jid || groupJid,
    subject: group.subject,
    size: group.size,
    participantCount: group.participantCount,
    adminCount: group.adminCount,
    superAdminCount: group.superAdminCount,
    botIsAdmin: group.botIsAdmin,
    announce: group.announce,
    restrict: group.restrict,
    fetchedAt: group.fetchedAt
  }
}

function textOrNull(value, maxLength = 300) {
  if (value === null || value === undefined) return null
  const text = String(value).replace(/\0/g, '').trim()
  if (!text) return null
  return text.slice(0, maxLength)
}

function numberOrNull(value) {
  if (value === null || value === undefined || value === '') return null
  const num = Number(value)
  return Number.isFinite(num) ? num : null
}

function booleanOrNull(value) {
  if (value === null || value === undefined) return null
  return Boolean(value)
}

/**
 * Normalisasi metadata grup zapo menjadi bentuk JSON yang stabil dan aman.
 * Semua field WaGroupMetadata yang dikenal dipertahankan; peran admin hanya
 * berasal dari flag metadata, bukan dari nama tampilan.
 */
export function normalizeGroupMetadata(raw = {}, { selfJids = [], fetchedAt = Date.now() } = {}) {
  const self = new Set(
    (Array.isArray(selfJids) ? selfJids : []).map(normalizeJid).filter(Boolean)
  )
  const participants = (Array.isArray(raw?.participants) ? raw.participants : []).map((p) => {
    const jid = normalizeJid(p?.jid || p?.id) || null
    const lid = normalizeJid(p?.lid) || null
    const phoneNumber = normalizeJid(p?.phoneNumber) || null
    const isAdmin = Boolean(p?.isAdmin)
    const isSuperAdmin = Boolean(p?.isSuperAdmin)
    const variants = [jid, lid, phoneNumber].filter(Boolean)
    return {
      jid,
      type: textOrNull(p?.type, GROUP_TEXT_LIMITS.role),
      isAdmin,
      isSuperAdmin,
      role: isSuperAdmin ? 'superadmin' : isAdmin ? 'admin' : 'member',
      lid,
      phoneNumber,
      displayName: textOrNull(p?.displayName, GROUP_TEXT_LIMITS.displayName),
      username: textOrNull(p?.username, GROUP_TEXT_LIMITS.username),
      expirationSeconds: numberOrNull(p?.expirationSeconds),
      isBot: variants.some((jidValue) => self.has(jidValue))
    }
  })
  const selfParticipant = participants.find((p) => p.isBot)
  const adminCount = participants.filter((p) => p.isAdmin || p.isSuperAdmin).length
  const superAdminCount = participants.filter((p) => p.isSuperAdmin).length

  return {
    jid: normalizeJid(raw?.jid) || null,
    subject: textOrNull(raw?.subject, GROUP_TEXT_LIMITS.subject),
    subjectOwner: normalizeJid(raw?.subjectOwner) || null,
    subjectTime: numberOrNull(raw?.subjectTime),
    owner: normalizeJid(raw?.owner) || null,
    ownerPhoneNumber: normalizeJid(raw?.ownerPhoneNumber) || null,
    ownerUsername: textOrNull(raw?.ownerUsername, GROUP_TEXT_LIMITS.username),
    ownerCountryCode: textOrNull(raw?.ownerCountryCode, 8),
    creation: numberOrNull(raw?.creation),
    desc: textOrNull(raw?.desc, GROUP_TEXT_LIMITS.desc),
    descId: textOrNull(raw?.descId, 120),
    descOwner: normalizeJid(raw?.descOwner) || null,
    descTime: numberOrNull(raw?.descTime),
    restrict: booleanOrNull(raw?.restrict),
    announce: booleanOrNull(raw?.announce),
    ephemeral: numberOrNull(raw?.ephemeral),
    ephemeralTrigger: numberOrNull(raw?.ephemeralTrigger),
    size: numberOrNull(raw?.size) ?? participants.length,
    addressingMode: textOrNull(raw?.addressingMode, 16),
    isParentGroup: booleanOrNull(raw?.isParentGroup),
    isClosedCommunity: booleanOrNull(raw?.isClosedCommunity),
    defaultSubgroup: booleanOrNull(raw?.defaultSubgroup ?? raw?.isDefaultSubgroup),
    generalSubgroup: booleanOrNull(raw?.generalSubgroup ?? raw?.isGeneralSubgroup),
    hiddenSubgroup: booleanOrNull(raw?.hiddenSubgroup ?? raw?.isHiddenSubgroup),
    allowNonAdminSubGroupCreation: booleanOrNull(raw?.allowNonAdminSubGroupCreation),
    membershipApprovalEnabled: booleanOrNull(raw?.membershipApprovalEnabled),
    noFrequentlyForwarded: booleanOrNull(raw?.noFrequentlyForwarded),
    support: booleanOrNull(raw?.support),
    suspended: booleanOrNull(raw?.suspended),
    incognito: booleanOrNull(raw?.incognito),
    allowAdminReports: booleanOrNull(raw?.allowAdminReports),
    autoAddDisabled: booleanOrNull(raw?.autoAddDisabled),
    groupHistory: booleanOrNull(raw?.groupHistory),
    capi: booleanOrNull(raw?.capi),
    groupSafetyCheck: booleanOrNull(raw?.groupSafetyCheck),
    participantLabelEnabled: booleanOrNull(raw?.participantLabelEnabled),
    limitSharingEnabled: booleanOrNull(raw?.limitSharingEnabled),
    evolutionVersion: numberOrNull(raw?.evolutionVersion),
    memberAddMode: textOrNull(raw?.memberAddMode, GROUP_TEXT_LIMITS.role),
    memberLinkMode: textOrNull(raw?.memberLinkMode, GROUP_TEXT_LIMITS.role),
    memberShareGroupHistoryMode: textOrNull(
      raw?.memberShareGroupHistoryMode,
      GROUP_TEXT_LIMITS.role
    ),
    growthLockedExpiration: numberOrNull(raw?.growthLockedExpiration),
    appealStatus: textOrNull(raw?.appealStatus, 40),
    appealUpdateTime: numberOrNull(raw?.appealUpdateTime),
    linkedParentJid: normalizeJid(raw?.linkedParentJid) || null,
    participants,
    participantCount: participants.length,
    adminCount,
    superAdminCount,
    botIsAdmin: Boolean(selfParticipant?.isAdmin || selfParticipant?.isSuperAdmin),
    fetchedAt
  }
}

/** Pembungkus tipis di atas WaClient (zapo-js) agar mudah dimock. */
export class WA {
  constructor(client, { onSent, store = null } = {}) {
    this.onSent = onSent
    this.store = store
    this.groupCache = new Map()
    this.lastSent = new Map()
    this.groupSync = null
    this.lastGroupSyncAt = 0
    this.lastGroupSyncAttemptAt = 0
    this.setClient(client)
  }

  /** Ganti client setelah sesi di-reset/logout tanpa membuang wrapper WA. */
  setClient(client) {
    this.client = client
    this.groupCache.clear()
    this.lastSent.clear()
    this.groupSync = null
  }

  #persistGroupSummary(summary) {
    if (!summary?.jid) return
    try {
      this.store?.setGroupSummary?.(summary.jid, summary)
    } catch {
      // cache metadata tidak boleh menggagalkan alur utama
    }
  }

  #persistGroupMetadata(group, groupJid) {
    if (!group) return
    try {
      this.store?.setGroupMetadata?.(group.jid || groupJid, group)
    } catch {
      // cache metadata tidak boleh menggagalkan alur utama
    }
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
    if (!fresh && cached && Date.now() - cached.at < GROUP_CACHE_TTL_MS) return cached.data
    const data = await this.client.group.queryGroupMetadata(groupJid)
    this.groupCache.set(groupJid, { at: Date.now(), data })
    return data
  }

  /**
   * Ambil daftar semua grup yang diikuti bot dalam satu request IQ lalu isi
   * cache metadata + ringkasan persisten. Dipakai saat koneksi terbuka agar
   * daftar grup di dashboard tidak kosong setelah restart.
   */
  async syncGroups({ force = false } = {}) {
    if (typeof this.client?.group?.queryAllGroups !== 'function') {
      throw new Error('daftar grup tidak tersedia dari koneksi WhatsApp')
    }
    if (this.groupSync) return this.groupSync
    const now = Date.now()
    if (!force) {
      if (this.lastGroupSyncAt && now - this.lastGroupSyncAt < GROUP_SYNC_TTL_MS) {
        return { fetched: 0, skipped: true, at: this.lastGroupSyncAt }
      }
      if (
        this.lastGroupSyncAttemptAt &&
        now - this.lastGroupSyncAttemptAt < GROUP_SYNC_RETRY_MS
      ) {
        return { fetched: 0, skipped: true, at: this.lastGroupSyncAttemptAt }
      }
    }
    this.lastGroupSyncAttemptAt = now
    const sourceClient = this.client
    this.groupSync = (async () => {
      const list = await sourceClient.group.queryAllGroups()
      if (sourceClient !== this.client) return { fetched: 0, stale: true }
      const at = Date.now()
      let fetched = 0
      for (const raw of Array.isArray(list) ? list : []) {
        const jid = normalizeJid(raw?.jid)
        if (!jid) continue
        this.groupCache.set(jid, { at, data: raw })
        const group = normalizeGroupMetadata(raw, {
          selfJids: this.selfJids,
          fetchedAt: at
        })
        this.#persistGroupSummary(groupSummaryOf(group, jid))
        this.#persistGroupMetadata(group, jid)
        fetched += 1
      }
      this.lastGroupSyncAt = Date.now()
      return { fetched, at }
    })().finally(() => {
      this.groupSync = null
    })
    return this.groupSync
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

  /** Metadata grup lengkap & ternormalisasi (peserta, peran, status admin bot). */
  async groupDetails(groupJid, { fresh = false } = {}) {
    let raw
    try {
      raw = await this.metadata(groupJid, { fresh })
    } catch (error) {
      if (fresh) throw error
      const stored = this.store?.getGroupMetadata?.(groupJid) || null
      if (stored) return stored
      throw error
    }
    const cached = this.groupCache.get(groupJid)
    const group = normalizeGroupMetadata(raw, {
      selfJids: this.selfJids,
      fetchedAt: cached?.at || Date.now()
    })
    this.#persistGroupSummary(groupSummaryOf(group, groupJid))
    this.#persistGroupMetadata(group, groupJid)
    return group
  }

  /**
   * Ringkasan metadata grup tanpa request jaringan: dari cache proses, lalu
   * fallback ke cache persisten di SQLite (agar tidak kosong setelah restart).
   */
  getCachedGroupSummary(groupJid) {
    const cached = this.groupCache.get(groupJid)
    if (cached) {
      const group = normalizeGroupMetadata(cached.data, {
        selfJids: this.selfJids,
        fetchedAt: cached.at
      })
      return groupSummaryOf(group, groupJid)
    }
    const persisted = this.store?.getGroupSummary?.(groupJid) || null
    if (!persisted || typeof persisted !== 'object') return null
    return { ...persisted, jid: persisted.jid || groupJid }
  }
}
