/**
 * Group Rule Awareness.
 *
 * Sumber aturan:
 * - konfigurasi aplikasi/global (`config.moderation`)
 * - override per grup (`group_settings` via GroupSettings)
 * - deskripsi grup dari metadata WhatsApp HANYA sebagai data konteks, bukan
 *   dasar otorisasi atau klaim pelanggaran otomatis.
 *
 * Admin selalu ditentukan dari metadata peserta grup (JID + flag isAdmin/
 * isSuperAdmin), bukan dari klaim teks atau displayName.
 */

import { normalizeJid } from '../util.js'
import { resolveRequesterRole, canUseGroupAdminTools } from '../authz.js'

/**
 * Gabungkan aturan global dengan override grup.
 */
export function resolveGroupRules({ config = null, settings = null } = {}) {
  const base = config?.moderation || {}
  const rules = { ...(base.rules || {}), ...(settings?.rules || {}) }
  const allowedLinkDomains =
    settings?.allowedLinkDomains ?? base.allowedLinkDomains ?? []
  const badWords = settings?.badWords ?? base.badWords ?? []
  const whitelist = settings?.whitelist ?? base.whitelist ?? []
  const groupAdminTools = settings?.groupAdminTools ?? base.groupAdminTools ?? 'owner+admin'
  return {
    rules,
    allowedLinkDomains,
    badWords,
    whitelist,
    groupAdminTools
  }
}

/**
 * Ambil JID admin terverifikasi dari metadata WhatsApp.
 * Admin super didahulukan, lalu admin biasa; bot sendiri tidak dimasukkan.
 * @returns {{ jid: string, name: string|null, isSuperAdmin: boolean }[]}
 */
export function verifiedAdminJids({
  metadata = null,
  max = 2,
  isBot = null
} = {}) {
  const limit = Math.max(0, Math.min(10, Number(max) || 2))
  if (!metadata?.participants || limit === 0) return []
  const rows = []
  metadata.participants.forEach((participant, index) => {
    if (!participant || (!participant.isAdmin && !participant.isSuperAdmin)) return
    const jid =
      normalizeJid(participant.phoneNumber) ||
      normalizeJid(participant.jid) ||
      normalizeJid(participant.lid)
    if (!jid) return
    if (typeof isBot === 'function' && isBot(jid)) return
    rows.push({
      jid,
      name: participant.displayName || participant.username || null,
      isSuperAdmin: Boolean(participant.isSuperAdmin),
      index
    })
  })
  rows.sort((a, b) => {
    if (a.isSuperAdmin !== b.isSuperAdmin) return a.isSuperAdmin ? -1 : 1
    return a.index - b.index
  })
  const seen = new Set()
  const result = []
  for (const row of rows) {
    if (seen.has(row.jid)) continue
    seen.add(row.jid)
    result.push({ jid: row.jid, name: row.name, isSuperAdmin: row.isSuperAdmin })
    if (result.length >= limit) break
  }
  return result
}

/**
 * Rapikan aturan grup untuk prompt. Tidak memuat aturan yang tidak ada.
 */
export function describeGroupRules(groupRules, { maxChars = 400 } = {}) {
  if (!groupRules) return ''
  const rules = groupRules.rules || {}
  const parts = []
  if (rules.links != null) parts.push(`link=${rules.links}`)
  if (rules.badWords != null) parts.push(`kata_kasar=${rules.badWords}`)
  if (rules.flood != null) parts.push(`flood=${rules.flood}`)
  if (rules.maxMessagesPerMinute != null) {
    parts.push(`maks_pesan_per_menit=${rules.maxMessagesPerMinute}`)
  }
  const domains = (groupRules.allowedLinkDomains || []).join(', ')
  if (domains) parts.push(`domain_diizinkan=${domains}`)
  return parts.join('; ').slice(0, maxChars)
}

/**
 * Tentukan apakah pesan melanggar aturan terverifikasi (tanpa LLM).
 * @returns {{ violationTypes: string[], reasons: string[], points: number, confidence: number }}
 */
export function evaluateRuleViolations({
  ruleResult = null,
  floodCount = 0,
  groupRules = null
} = {}) {
  const violationTypes = []
  const reasons = []
  let points = Number(ruleResult?.points || 0)

  if (ruleResult?.links?.length) {
    violationTypes.push('link')
    reasons.push(`mengirim link (${ruleResult.links[0].slice(0, 60)})`)
  }
  if (ruleResult?.badWords?.length) {
    violationTypes.push('bad_words')
    reasons.push(`menggunakan kata kasar: ${ruleResult.badWords.join(', ')}`)
  }
  const maxPerMinute = Number(groupRules?.rules?.maxMessagesPerMinute) || 0
  if (maxPerMinute > 0 && floodCount > maxPerMinute) {
    violationTypes.push('flood')
    reasons.push(`flood (${floodCount} pesan dalam 1 menit)`)
    points += Number(groupRules?.rules?.flood) || 0
  }

  return {
    violationTypes: [...new Set(violationTypes)],
    reasons: [...new Set(reasons)],
    points,
    confidence: violationTypes.length ? 0.85 : 0
  }
}

/** Apakah pengirim boleh memakai tool admin (berdasarkan metadata, bukan teks). */
export function isGroupAdminOrOwner({
  metadata = null,
  senderJid = null,
  ownerNumbers = []
} = {}) {
  const role = resolveRequesterRole({ metadata, senderJid, ownerNumbers })
  return {
    role,
    isAdmin: role === 'admin' || role === 'owner',
    canUseAdminTools: canUseGroupAdminTools(role, 'owner+admin')
  }
}
