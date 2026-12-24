/**
 * Resolusi mention WhatsApp untuk prompt LLM.
 *
 * WhatsApp menaruh mention di teks sebagai `@<nomor>` (PN atau LID) dan
 * daftar JID-nya di `contextInfo.mentionedJid`.
 * Nama anggota diambil dari metadata grup dan riwayat chat yang sama; bila
 * nama tidak diketahui, token asli dibiarkan apa adanya (tidak pernah dikarang).
 */

import { normalizeJid } from './util.js'
import { cleanText } from './social/text.js'

const MENTION_TOKEN = /@(\d{5,20})(?:@([a-z.]+))?/gi

function localPart(jid) {
  return String(jid || '').split('@')[0].split(':')[0]
}

function normalizeList(values) {
  return [...new Set((values || []).map(normalizeJid).filter(Boolean))]
}

function participantRecords({ groupMembers = [], metadata = null } = {}) {
  const records = []
  for (const member of groupMembers || []) {
    const variants = normalizeList([
      member?.phoneNumber,
      member?.jid,
      member?.lid,
      ...(member?.variants || [])
    ])
    if (!variants.length) continue
    records.push({ variants, name: cleanText(member?.name) || null })
  }
  if (records.length) return records
  for (const participant of metadata?.participants || []) {
    const variants = normalizeList([
      participant?.phoneNumber,
      participant?.jid,
      participant?.lid
    ])
    if (!variants.length) continue
    records.push({
      variants,
      name: cleanText(participant?.displayName || participant?.username) || null
    })
  }
  return records
}

function buildEntryNames(entries = []) {
  const byJid = new Map()
  const byLocal = new Map()
  for (const entry of entries || []) {
    const jid = normalizeJid(entry?.senderJid || entry?.sender_jid)
    const name = cleanText(entry?.name)
    if (!jid || !name) continue
    byJid.set(jid, name)
    const local = localPart(jid)
    if (local) byLocal.set(local, name)
  }
  return { byJid, byLocal }
}

function findParticipant(records, jid) {
  if (!jid) return null
  const exact = records.find((record) => record.variants.includes(jid))
  if (exact) return exact
  const local = localPart(jid)
  if (!local) return null
  return records.find((record) => record.variants.some((variant) => localPart(variant) === local)) || null
}

function resolveName(jid, { records, entryNames, botSet, isBot, botName }) {
  if (botSet.has(jid) || (typeof isBot === 'function' && isBot(jid))) {
    return { name: cleanText(botName) || 'Celia', isBot: true, known: true }
  }
  const participant = findParticipant(records, jid)
  if (participant?.name) return { name: participant.name, isBot: false, known: true }
  if (participant) {
    for (const variant of participant.variants) {
      const name =
        entryNames.byJid.get(variant) || entryNames.byLocal.get(localPart(variant))
      if (name) return { name, isBot: false, known: true }
    }
  }
  const direct = entryNames.byJid.get(jid) || entryNames.byLocal.get(localPart(jid))
  if (direct) return { name: direct, isBot: false, known: true }
  return { name: null, isBot: false, known: false }
}

/**
 * Ganti token mention `@<nomor>` yang dikenal dengan `@<nama anggota>`.
 * Token yang tidak dikenali tidak diubah.
 */
export function formatMentionsInText(text, mentions = []) {
  if (text == null) return ''
  const known = (mentions || []).filter((item) => item?.known && item?.name)
  if (!known.length) return String(text)
  return String(text).replace(MENTION_TOKEN, (match, number, server) => {
    const mention = known.find((item) => {
      if (server) return item.jid === normalizeJid(`${number}@${server}`)
      return item.local === number
    })
    if (!mention) return match
    return `@${mention.name}`
  })
}

/**
 * Susun catatan prompt untuk mention di pesan terakhir.
 */
export function formatMentionPrompt(mentions = [], { maxItems = 5 } = {}) {
  const limit = Math.max(1, Number(maxItems) || 5)
  const known = (mentions || []).filter((item) => item?.known && item?.name).slice(0, limit)
  if (!known.length) return ''
  const items = known.map((item) =>
    item.isBot ? `@${item.name} (kamu)` : `@${item.name} (anggota grup ini)`
  )
  return `[Mention di pesan terakhir]: ${items.join(', ')}. Ini nama anggota yang di-tag, bukan nomor asing. Untuk men-tag, pakai handle valid di daftar Mention valid.`
}

/**
 * @returns {{ text: string, mentions: Array<{jid:string, local:string, name:string|null, isBot:boolean, known:boolean}> }}
 */
export function resolveMentions({
  text = '',
  mentionedJids = [],
  groupMembers = [],
  metadata = null,
  entries = [],
  botJids = [],
  isBot = null,
  botName = 'Celia'
} = {}) {
  const records = participantRecords({ groupMembers, metadata })
  const entryNames = buildEntryNames(entries)
  const botSet = new Set(normalizeList(botJids))
  const nameContext = { records, entryNames, botSet, isBot, botName }
  const mentions = []
  const seen = new Set()

  const addMention = (jidInput) => {
    const jid = normalizeJid(jidInput)
    if (!jid || seen.has(jid)) return null
    seen.add(jid)
    const resolved = resolveName(jid, nameContext)
    const item = {
      jid,
      local: localPart(jid),
      name: resolved.name,
      isBot: resolved.isBot,
      known: resolved.known
    }
    mentions.push(item)
    return item
  }

  for (const jid of mentionedJids || []) addMention(jid)

  // Jaga-jaga bila contextInfo.mentionedJid tidak tersedia: token nomor yang
  // sama dengan anggota grup tetap diterjemahkan namanya.
  for (const match of String(text ?? '').matchAll(MENTION_TOKEN)) {
    const number = match[1]
    const server = match[2] ? match[2].toLowerCase() : null
    if (server) {
      const jid = normalizeJid(`${number}@${server}`)
      if (jid) addMention(jid)
      continue
    }
    if (mentions.some((item) => item.local === number)) continue
    const participant = records.find((record) =>
      record.variants.some((variant) => localPart(variant) === number)
    )
    if (participant) {
      addMention(participant.variants[0])
      continue
    }
    const botJid = [...botSet].find((jid) => localPart(jid) === number)
    if (botJid) addMention(botJid)
  }

  return {
    text: formatMentionsInText(text, mentions),
    mentions
  }
}
