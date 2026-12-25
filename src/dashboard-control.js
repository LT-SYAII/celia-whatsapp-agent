/**
 * Aksi kontrol dashboard (owner-only; dipanggil setelah token terverifikasi).
 *
 * Semua write action dicatat ke audit_log. Validasi input ketat, tidak pernah
 * mengembalikan API key/token/session, dan aksi admin tetap lewat Moderator
 * dengan targetGuard + mode moderasi + approval.
 */

import { normalizeJid, nowSec } from './util.js'
import { log } from './log.js'
import { redactSecrets, safeError } from './observability.js'

const MODES = ['dry-run', 'approve', 'auto']
const ADMIN_TOOL_SETTINGS = ['owner+admin', 'owner', 'all']
const MODERATION_ACTIONS = ['warn', 'kick', 'promote', 'demote']

function clean(value) {
  return String(value ?? '').trim()
}

function requireChatJid(value, { groupOnly = false } = {}) {
  const chat = normalizeJid(clean(value))
  if (!chat) throw new Error('chatJid tidak valid')
  if (groupOnly && !chat.endsWith('@g.us')) throw new Error('chatJid harus grup (@g.us)')
  return chat
}

function requireMemberJid(value) {
  const raw = clean(value)
  if (!raw) throw new Error('nomor/JID target wajib diisi')
  const jid = raw.includes('@') ? normalizeJid(raw) : normalizeJid(`${raw.replace(/\D/g, '')}@s.whatsapp.net`)
  if (!jid) throw new Error('JID target tidak valid')
  return jid
}

function asBoolean(value, field) {
  if (typeof value !== 'boolean') throw new Error(`${field} harus boolean`)
  return value
}

function asNumber(value, field, min, max) {
  const num = Number(value)
  if (!Number.isFinite(num) || num < min || num > max) {
    throw new Error(`${field} harus angka ${min}-${max}`)
  }
  return num
}

function asStringList(value, field, { maxItems = 100, maxLength = 120 } = {}) {
  const raw = Array.isArray(value)
    ? value
    : typeof value === 'string'
      ? value.split(/[\n,]+/)
      : null
  if (!raw) throw new Error(`${field} harus array string`)
  const list = [
    ...new Set(
      raw
        .map((item) => clean(item))
        .filter(Boolean)
        .map((item) => item.slice(0, maxLength))
    )
  ]
  if (list.length > maxItems) throw new Error(`${field} maksimal ${maxItems} item`)
  return list
}

function normalizeGroupPatch(rawPatch) {
  if (!rawPatch || typeof rawPatch !== 'object' || Array.isArray(rawPatch)) {
    throw new Error('settings harus berupa objek')
  }
  const allowed = new Set([
    'mode',
    'conversationEnabled',
    'stickerOnEveryReply',
    'stickerReplyToSticker',
    'groupAdminTools',
    'autonomy',
    'rules',
    'allowedLinkDomains',
    'badWords',
    'whitelist'
  ])
  for (const key of Object.keys(rawPatch)) {
    if (!allowed.has(key)) throw new Error(`field pengaturan tidak dikenal: ${key}`)
  }
  const out = {}
  if ('mode' in rawPatch) {
    if (!MODES.includes(rawPatch.mode)) throw new Error('mode tidak valid')
    out.mode = rawPatch.mode
  }
  for (const key of [
    'conversationEnabled',
    'stickerOnEveryReply',
    'stickerReplyToSticker'
  ]) {
    if (key in rawPatch) out[key] = asBoolean(rawPatch[key], key)
  }
  if ('groupAdminTools' in rawPatch) {
    if (!ADMIN_TOOL_SETTINGS.includes(rawPatch.groupAdminTools)) {
      throw new Error('groupAdminTools tidak valid')
    }
    out.groupAdminTools = rawPatch.groupAdminTools
  }
  if ('autonomy' in rawPatch) {
    if (!rawPatch.autonomy || typeof rawPatch.autonomy !== 'object' || Array.isArray(rawPatch.autonomy)) {
      throw new Error('autonomy harus berupa objek')
    }
    const allowAutonomy = new Set([
      'enabled',
      'minIntervalSec',
      'maxRepliesPerHour',
      'mediaChance',
      'stickerOnlyChance'
    ])
    for (const key of Object.keys(rawPatch.autonomy)) {
      if (!allowAutonomy.has(key)) throw new Error(`field autonomy tidak dikenal: ${key}`)
    }
    const autonomy = {}
    if ('enabled' in rawPatch.autonomy) {
      autonomy.enabled = asBoolean(rawPatch.autonomy.enabled, 'autonomy.enabled')
    }
    if ('minIntervalSec' in rawPatch.autonomy) {
      autonomy.minIntervalSec = asNumber(rawPatch.autonomy.minIntervalSec, 'autonomy.minIntervalSec', 0, 86400)
    }
    if ('maxRepliesPerHour' in rawPatch.autonomy) {
      autonomy.maxRepliesPerHour = asNumber(rawPatch.autonomy.maxRepliesPerHour, 'autonomy.maxRepliesPerHour', 1, 1000)
    }
    if ('mediaChance' in rawPatch.autonomy) {
      autonomy.mediaChance = asNumber(rawPatch.autonomy.mediaChance, 'autonomy.mediaChance', 0, 1)
    }
    if ('stickerOnlyChance' in rawPatch.autonomy) {
      autonomy.stickerOnlyChance = asNumber(rawPatch.autonomy.stickerOnlyChance, 'autonomy.stickerOnlyChance', 0, 1)
    }
    out.autonomy = autonomy
  }
  if ('rules' in rawPatch) {
    if (!rawPatch.rules || typeof rawPatch.rules !== 'object' || Array.isArray(rawPatch.rules)) {
      throw new Error('rules harus berupa objek')
    }
    const allowRules = new Set(['links', 'badWords', 'flood', 'maxMessagesPerMinute'])
    for (const key of Object.keys(rawPatch.rules)) {
      if (!allowRules.has(key)) throw new Error(`field rules tidak dikenal: ${key}`)
    }
    const rules = {}
    for (const key of ['links', 'badWords', 'flood']) {
      if (key in rawPatch.rules) rules[key] = asNumber(rawPatch.rules[key], `rules.${key}`, 0, 100)
    }
    if ('maxMessagesPerMinute' in rawPatch.rules) {
      rules.maxMessagesPerMinute = asNumber(rawPatch.rules.maxMessagesPerMinute, 'rules.maxMessagesPerMinute', 1, 1000)
    }
    out.rules = rules
  }
  if ('allowedLinkDomains' in rawPatch) {
    out.allowedLinkDomains = asStringList(rawPatch.allowedLinkDomains, 'allowedLinkDomains', {
      maxItems: 50,
      maxLength: 120
    })
  }
  if ('badWords' in rawPatch) {
    out.badWords = asStringList(rawPatch.badWords, 'badWords', { maxItems: 200, maxLength: 80 })
  }
  if ('whitelist' in rawPatch) {
    out.whitelist = asStringList(rawPatch.whitelist, 'whitelist', { maxItems: 200, maxLength: 40 })
  }
  return out
}

export function createDashboardControl({
  store,
  config,
  groupSettings,
  moderator,
  discussion = null,
  wa = null,
  stickerLibrary = null,
  mood = null,
  now = () => nowSec()
} = {}) {
  const audit = ({ chatJid = null, action, target = null, detail = null, actor = 'dashboard-owner', ok = true }) => {
    try {
      store?.audit?.({
        groupJid: chatJid && String(chatJid).endsWith('@g.us') ? chatJid : null,
        actor,
        action: `dashboard-${action}`,
        target,
        detail: redactSecrets(
          `${ok ? 'ok' : 'gagal'}${detail ? `: ${detail}` : ''}`,
          300
        ),
        at: now()
      })
    } catch {
      // audit tidak boleh menggagalkan aksi dashboard
    }
  }

  const methods = {
    setPaused({ paused }, actor = 'dashboard-owner') {
      const value = asBoolean(paused, 'paused')
      if (value) store.setKV('paused', '1')
      else store.deleteKV('paused')
      audit({ action: value ? 'pause' : 'resume', actor })
      return {
        ok: true,
        message: value ? 'Celia dipause.' : 'Celia dilanjutkan.',
        paused: value
      }
    },

    setMode({ chatJid = null, mode }, actor = 'dashboard-owner') {
      if (!MODES.includes(mode)) throw new Error('mode tidak valid')
      if (chatJid) {
        const chat = requireChatJid(chatJid, { groupOnly: true })
        groupSettings.set(chat, { mode })
        audit({ chatJid: chat, action: 'set-mode', detail: mode, actor })
        return { ok: true, message: `Mode grup diubah ke ${mode}.`, settings: groupSettings.get(chat) }
      }
      config.mode = mode
      store.setKV('mode_global', mode)
      audit({ action: 'set-mode-global', detail: mode, actor })
      return { ok: true, message: `Mode global diubah ke ${mode}.` }
    },

    setGroupSettings({ chatJid, settings }, actor = 'dashboard-owner') {
      const chat = requireChatJid(chatJid, { groupOnly: true })
      const patch = normalizeGroupPatch(settings)
      const current = groupSettings.get(chat)
      const nextPatch = { ...patch }
      if (patch.rules) nextPatch.rules = { ...(current.rules || {}), ...patch.rules }
      if (patch.autonomy) nextPatch.autonomy = { ...(current.autonomy || {}), ...patch.autonomy }
      const updated = groupSettings.set(chat, nextPatch)
      audit({
        chatJid: chat,
        action: 'set-group-settings',
        detail: Object.keys(patch).join(',') || '-',
        actor
      })
      return { ok: true, message: 'Pengaturan grup disimpan.', settings: updated }
    },

    resetGroupSettings({ chatJid }, actor = 'dashboard-owner') {
      const chat = requireChatJid(chatJid, { groupOnly: true })
      const cleared = groupSettings.reset(chat)
      audit({ chatJid: chat, action: 'reset-group-settings', detail: `dihapus=${cleared}`, actor })
      return { ok: true, message: 'Pengaturan grup dikembalikan ke default.', settings: groupSettings.get(chat) }
    },

    resetUsage({ chatJid = null }, actor = 'dashboard-owner') {
      const chat = chatJid ? requireChatJid(chatJid) : null
      const deleted = store.clearUsage?.({ chatJid: chat }) ?? 0
      audit({ chatJid: chat, action: 'reset-usage', detail: `baris=${deleted}`, actor })
      return {
        ok: true,
        message: chat
          ? `Pemakaian token untuk ${chat} di-reset.`
          : 'Semua pemakaian token di-reset.',
        deleted
      }
    },

    listPending() {
      return {
        ok: true,
        pending: (store.listPending?.() || []).map((row) => ({
          id: row.id,
          groupJid: row.group_jid,
          memberJid: row.member_jid,
          action: row.action,
          reason: row.reason,
          createdAt: row.created_at,
          status: row.status
        }))
      }
    },

    async approvePending({ id }, actor = 'dashboard-owner') {
      const pendingId = Number(id)
      if (!Number.isInteger(pendingId) || pendingId <= 0) throw new Error('id pending tidak valid')
      if (!moderator?.approvePending) throw new Error('moderator tidak tersedia')
      const result = await moderator.approvePending({ pendingId, actor })
      audit({
        chatJid: store.getPending?.(pendingId)?.group_jid || null,
        action: 'approve-pending',
        target: store.getPending?.(pendingId)?.member_jid || null,
        detail: `#${pendingId} ${result.ok ? 'ok' : result.message || 'gagal'}`,
        actor,
        ok: result.ok !== false
      })
      return result
    },

    async rejectPending({ id, note = null }, actor = 'dashboard-owner') {
      const pendingId = Number(id)
      if (!Number.isInteger(pendingId) || pendingId <= 0) throw new Error('id pending tidak valid')
      if (!moderator?.rejectPending) throw new Error('moderator tidak tersedia')
      const pending = store.getPending?.(pendingId)
      const result = await moderator.rejectPending({ pendingId, actor, note })
      audit({
        chatJid: pending?.group_jid || null,
        action: 'reject-pending',
        target: pending?.member_jid || null,
        detail: `#${pendingId} ${result.ok ? 'ok' : result.message || 'gagal'}`,
        actor,
        ok: result.ok !== false
      })
      return result
    },

    async moderationAction(
      { chatJid, memberJid, action, reason, confirm = null },
      actor = 'dashboard-owner'
    ) {
      const chat = requireChatJid(chatJid, { groupOnly: true })
      const target = requireMemberJid(memberJid)
      if (!MODERATION_ACTIONS.includes(action)) throw new Error('aksi moderasi tidak dikenal')
      if (action === 'kick' && confirm !== 'YA') {
        throw new Error('konfirmasi kick wajib: kirim confirm "YA"')
      }
      const cleanReason = clean(reason).slice(0, 200) || 'permintaan moderasi lewat dashboard'
      let result
      if (action === 'warn') {
        if (!moderator?.warn) throw new Error('moderator tidak tersedia')
        const botAdmin = await wa?.isBotAdmin?.(chat).catch(() => false)
        if (!botAdmin) return { ok: false, message: 'Gagal: akun bot bukan admin grup.' }
        const total = Number(store.activeStrikePoints?.(chat, target) || 0) + 1
        await moderator.warn({
          groupJid: chat,
          senderJid: target,
          total,
          reason: cleanReason,
          correlationId: `dash-${Date.now()}`
        })
        result = { ok: true, message: 'Peringatan dikirim.' }
      } else {
        if (!moderator?.ownerAction) throw new Error('moderator tidak tersedia')
        result = await moderator.ownerAction({
          groupJid: chat,
          memberJid: target,
          action,
          reason: cleanReason,
          correlationId: `dash-${Date.now()}`,
          actor
        })
      }
      audit({
        chatJid: chat,
        action: `moderation-${action}`,
        target,
        detail: result?.ok === false ? clean(result.message) : cleanReason,
        actor,
        ok: result?.ok !== false
      })
      return result
    },

    async sendMessage({ chatJid, text }, actor = 'dashboard-owner') {
      const chat = requireChatJid(chatJid)
      const content = String(text ?? '').trim()
      if (!content) throw new Error('teks pesan wajib diisi')
      if (content.length > 4000) throw new Error('teks pesan maksimal 4000 karakter')
      if (!wa?.send) throw new Error('koneksi WhatsApp belum siap')
      const sent = await wa.send(chat, { text: content })
      discussion?.record?.(chat, {
        id: sent?.id || undefined,
        name: config?.botName || 'Celia',
        text: content,
        senderJid: wa.botJid
      })
      audit({
        chatJid: chat,
        action: 'send-message',
        detail: `panjang=${content.length}`,
        actor
      })
      return { ok: true, message: 'Pesan terkirim.', id: sent?.id || null }
    },

    async sendSticker({ chatJid, emotion = '' }, actor = 'dashboard-owner') {
      const chat = requireChatJid(chatJid)
      if (!wa?.sticker) throw new Error('koneksi WhatsApp belum siap')
      if (!stickerLibrary?.enabled) throw new Error('stiker belum dikonfigurasi')
      const sticker = stickerLibrary.pick(clean(emotion))
      if (!sticker) throw new Error('stiker tidak tersedia')
      await wa.sticker(chat, sticker.file)
      discussion?.record?.(chat, {
        name: config?.botName || 'Celia',
        text: '[stiker]',
        senderJid: wa.botJid
      })
      audit({
        chatJid: chat,
        action: 'send-sticker',
        detail: clean(emotion) || 'acak',
        actor
      })
      return { ok: true, message: 'Stiker terkirim.' }
    },

    forgetChat({ chatJid, confirm }, actor = 'dashboard-owner') {
      const chat = requireChatJid(chatJid)
      if (confirm !== 'YA') throw new Error('konfirmasi wajib: kirim confirm "YA"')
      const result = store.clearChatData?.(chat) || {}
      mood?.reset?.(chat)
      discussion?.resetContext?.(chat)
      audit({ chatJid: chat, action: 'forget-chat', detail: 'data chat dihapus', actor })
      return { ok: true, message: 'Data chat dilupakan.', result }
    },

    getDiagnostics({ chatJid }) {
      const chat = requireChatJid(chatJid)
      return {
        ok: true,
        chatJid: chat,
        selfState: discussion?.selfState?.load?.(chat) || null,
        topics:
          discussion?.groupTopics?.listTopics?.({ chatJid: chat, limit: 30 }) || [],
        goals: store.listGoals?.({ chatJid: chat, limit: 30 }) || [],
        strategies:
          store.listAutonomousStrategies?.({
            chatJid: chat,
            statuses: ['active', 'effective', 'rolled_back', 'expired'],
            limit: 30
          }) || [],
        reflections: store.listReflections?.({ chatJid: chat, limit: 10 }) || [],
        lastInitiative: store.latestSocialInitiative?.(chat) || null,
        initiatives: store.listSocialInitiatives?.({ chatJid: chat, limit: 10 }) || [],
        pending: (store.listPending?.() || [])
          .filter((row) => row.group_jid === chat)
          .map((row) => ({ id: row.id, action: row.action, memberJid: row.member_jid })),
        audit: (store.recentAudit?.(200) || [])
          .filter((row) => row.group_jid === chat)
          .slice(0, 15)
          .map((row) => ({
            id: row.id,
            actor: row.actor,
            action: row.action,
            target: row.target,
            detail: redactSecrets(row.detail || '', 200),
            createdAt: row.created_at
          }))
      }
    },

    getAudit({ limit = 50 } = {}) {
      const max = Math.max(1, Math.min(200, Number(limit) || 50))
      return {
        ok: true,
        audit: (store.recentAudit?.(max) || []).map((row) => ({
          id: row.id,
          groupJid: row.group_jid,
          actor: row.actor,
          action: row.action,
          target: row.target,
          detail: redactSecrets(row.detail || '', 250),
          createdAt: row.created_at
        }))
      }
    }
  }

  return {
    ...methods,
    async handleAction(action, payload = {}, { actor = 'dashboard-owner' } = {}) {
      const map = {
        pause: () => methods.setPaused({ paused: true }, actor),
        resume: () => methods.setPaused({ paused: false }, actor),
        setPaused: () => methods.setPaused(payload, actor),
        setMode: () => methods.setMode(payload, actor),
        setGroupSettings: () => methods.setGroupSettings(payload, actor),
        resetGroupSettings: () => methods.resetGroupSettings(payload, actor),
        resetUsage: () => methods.resetUsage(payload, actor),
        listPending: () => methods.listPending(),
        approvePending: () => methods.approvePending(payload, actor),
        rejectPending: () => methods.rejectPending(payload, actor),
        moderationAction: () => methods.moderationAction(payload, actor),
        sendMessage: () => methods.sendMessage(payload, actor),
        sendSticker: () => methods.sendSticker(payload, actor),
        forgetChat: () => methods.forgetChat(payload, actor),
        getDiagnostics: () => methods.getDiagnostics(payload),
        getAudit: () => methods.getAudit(payload)
      }
      const runner = map[action]
      if (!runner) return { ok: false, message: `aksi tidak dikenal: ${action}` }
      try {
        return await runner()
      } catch (error) {
        log(`[dashboard] aksi ${action} gagal: ${safeError(error)}`)
        return { ok: false, message: safeError(error) }
      }
    }
  }
}
