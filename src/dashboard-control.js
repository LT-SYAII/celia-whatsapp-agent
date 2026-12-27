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
import { normalizeGroupMetadata } from './wa.js'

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
  session = null,
  personaManager = null,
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
        detail: result.ok ? `#${pendingId}` : `#${pendingId} ${result.message || 'gagal'}`,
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
        detail: result.ok ? `#${pendingId}` : `#${pendingId} ${result.message || 'gagal'}`,
        actor,
        ok: result.ok !== false
      })
      return result
    },

    async moderationAction(
      { chatJid, memberJid, moderationType, reason, confirm = null },
      actor = 'dashboard-owner'
    ) {
      const chat = requireChatJid(chatJid, { groupOnly: true })
      const target = requireMemberJid(memberJid)
      if (!MODERATION_ACTIONS.includes(moderationType)) {
        throw new Error('aksi moderasi tidak dikenal')
      }
      if (moderationType === 'kick' && confirm !== 'YA') {
        throw new Error('konfirmasi kick wajib: kirim confirm "YA"')
      }
      const cleanReason = clean(reason).slice(0, 200) || 'permintaan moderasi lewat dashboard'
      const mode = moderator?.getMode?.(chat) || config?.mode || 'dry-run'
      let result
      if (moderationType === 'warn') {
        if (mode === 'dry-run') {
          result = {
            ok: true,
            message: 'Mode dry-run: peringatan hanya dicatat di audit log, tidak dikirim.'
          }
        } else if (mode === 'approve') {
          const existing = store.findPending?.(chat, target, 'warn')
          if (existing) {
            result = {
              ok: true,
              message: `Menunggu persetujuan owner (#${existing.id}).`
            }
          } else {
            const id = store.createPending({
              groupJid: chat,
              memberJid: target,
              action: 'warn',
              reason: cleanReason
            })
            result = { ok: true, message: `Menunggu persetujuan owner (#${id}).` }
          }
        } else {
          if (!moderator?.warn) throw new Error('moderator tidak tersedia')
          const botAdmin = await wa?.isBotAdmin?.(chat).catch(() => false)
          if (!botAdmin) {
            result = { ok: false, message: 'Gagal: akun bot bukan admin grup.' }
          } else {
            const total = Number(store.activeStrikePoints?.(chat, target) || 0) + 1
            await moderator.warn({
              groupJid: chat,
              senderJid: target,
              total,
              reason: cleanReason,
              correlationId: `dash-${Date.now()}`
            })
            result = { ok: true, message: 'Peringatan dikirim.' }
          }
        }
      } else {
        if (!moderator?.ownerAction) throw new Error('moderator tidak tersedia')
        result = await moderator.ownerAction({
          groupJid: chat,
          memberJid: target,
          action: moderationType,
          reason: cleanReason,
          correlationId: `dash-${Date.now()}`,
          actor
        })
      }
      audit({
        chatJid: chat,
        action: `moderation-${moderationType}`,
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

    // ------------------------------------------------------------- sesi WhatsApp

    async sessionReconnect(_, actor = 'dashboard-owner') {
      if (!session || typeof session.reconnect !== 'function') {
        throw new Error('kontrol sesi WhatsApp belum tersedia')
      }
      try {
        await session.reconnect()
        audit({ action: 'session-reconnect', detail: 'permintaan reconnect', actor })
        return { ok: true, message: 'Permintaan reconnect WhatsApp dikirim.' }
      } catch (error) {
        audit({
          action: 'session-reconnect',
          detail: safeError(error),
          actor,
          ok: false
        })
        throw error
      }
    },

    async sessionDisconnect(_, actor = 'dashboard-owner') {
      if (!session || typeof session.disconnect !== 'function') {
        throw new Error('kontrol sesi WhatsApp belum tersedia')
      }
      try {
        await session.disconnect()
        audit({ action: 'session-disconnect', detail: 'koneksi ditutup manual', actor })
        return {
          ok: true,
          message: 'Koneksi WhatsApp diputus. Kredensial tetap disimpan dan bisa di-reconnect.'
        }
      } catch (error) {
        audit({ action: 'session-disconnect', detail: safeError(error), actor, ok: false })
        throw error
      }
    },

    async sessionLogout({ confirm }, actor = 'dashboard-owner') {
      if (confirm !== 'YA') {
        throw new Error('konfirmasi logout wajib: kirim confirm "YA"')
      }
      if (!session || typeof session.logout !== 'function') {
        throw new Error('kontrol sesi WhatsApp belum tersedia')
      }
      try {
        await session.logout()
        audit({
          action: 'session-logout',
          detail: 'perangkat di-logout dan sesi baru disiapkan',
          actor
        })
        return {
          ok: true,
          message:
            'Perangkat WhatsApp di-logout. Sesi baru disiapkan; scan QR atau minta pairing code untuk menautkan ulang.'
        }
      } catch (error) {
        audit({ action: 'session-logout', detail: safeError(error), actor, ok: false })
        throw error
      }
    },

    async sessionReset({ confirm }, actor = 'dashboard-owner') {
      if (confirm !== 'YA') {
        throw new Error('konfirmasi reset sesi wajib: kirim confirm "YA"')
      }
      if (!session || typeof session.resetSession !== 'function') {
        throw new Error('kontrol sesi WhatsApp belum tersedia')
      }
      try {
        await session.resetSession()
        audit({
          action: 'session-reset',
          detail: 'state sesi lokal dihapus dan client baru disiapkan',
          actor
        })
        return {
          ok: true,
          message:
            'Sesi WhatsApp direset. State lokal dihapus dan sesi baru siap untuk pairing ulang.'
        }
      } catch (error) {
        audit({ action: 'session-reset', detail: safeError(error), actor, ok: false })
        throw error
      }
    },

    // ----------------------------------------------------------- detail grup

    async syncGroups(_, actor = 'dashboard-owner') {
      if (typeof wa?.syncGroups !== 'function') {
        throw new Error('sinkronisasi daftar grup tidak tersedia')
      }
      try {
        const result = await wa.syncGroups({ force: true })
        audit({ action: 'sync-groups', detail: `${result?.fetched ?? 0} grup`, actor })
        return {
          ok: true,
          message: `Daftar grup disinkronkan (${result?.fetched ?? 0} grup).`,
          ...result
        }
      } catch (error) {
        audit({ action: 'sync-groups', detail: safeError(error), actor, ok: false })
        throw error
      }
    },

    async getGroupDetails({ chatJid, fresh = false }) {
      const chat = requireChatJid(chatJid, { groupOnly: true })
      if (!wa) throw new Error('koneksi WhatsApp belum siap')
      const freshFlag = fresh === true || fresh === '1' || fresh === 'true'
      let group = null
      if (typeof wa.groupDetails === 'function') {
        group = await wa.groupDetails(chat, { fresh: freshFlag })
      } else if (typeof wa.metadata === 'function') {
        const raw = await wa.metadata(chat, { fresh: freshFlag })
        group = normalizeGroupMetadata(raw, {
          selfJids: wa.selfJids || [],
          fetchedAt: Date.now()
        })
      } else {
        throw new Error('metadata grup tidak tersedia dari koneksi WhatsApp')
      }
      return {
        ok: true,
        chatJid: chat,
        fresh: freshFlag,
        group,
        settings: groupSettings?.get?.(chat) || null
      }
    },

    // --------------------------------------------------------------- persona

    getPersona() {
      if (!personaManager) throw new Error('penyimpan persona belum dikonfigurasi')
      return { ok: true, ...personaManager.read() }
    },

    savePersona(payload = {}, actor = 'dashboard-owner') {
      if (!personaManager) throw new Error('penyimpan persona belum dikonfigurasi')
      const allowed = new Set(['profile', 'character', 'examples', 'config'])
      const input = {}
      for (const key of Object.keys(payload || {})) {
        if (!allowed.has(key)) throw new Error(`field persona tidak dikenal: ${key}`)
        input[key] = payload[key]
      }
      try {
        const result = personaManager.save(input)
        const updated = result?.updated || { files: [], config: [] }
        const detailParts = []
        if (updated.files?.length) detailParts.push(`files=${updated.files.join(',')}`)
        if (updated.config?.length) {
          detailParts.push(`config=${updated.config.slice(0, 20).join(',')}`)
        }
        audit({
          action: 'save-persona',
          detail: detailParts.join('; ') || '-',
          actor
        })
        return {
          ok: true,
          message: 'Persona disimpan dan dimuat ulang ke runtime.',
          ...result
        }
      } catch (error) {
        audit({
          action: 'save-persona',
          detail: safeError(error),
          actor,
          ok: false
        })
        throw error
      }
    },

    reloadPersona(_, actor = 'dashboard-owner') {
      if (!personaManager) throw new Error('penyimpan persona belum dikonfigurasi')
      try {
        const result =
          typeof personaManager.reload === 'function'
            ? personaManager.reload()
            : personaManager.read()
        audit({
          action: 'reload-persona',
          detail: 'muat ulang file persona + config.persona',
          actor
        })
        return {
          ok: true,
          message: 'Persona dan config.persona dimuat ulang dari file.',
          ...result
        }
      } catch (error) {
        audit({ action: 'reload-persona', detail: safeError(error), actor, ok: false })
        throw error
      }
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
        sessionReconnect: () => methods.sessionReconnect(payload, actor),
        sessionDisconnect: () => methods.sessionDisconnect(payload, actor),
        sessionLogout: () => methods.sessionLogout(payload, actor),
        sessionReset: () => methods.sessionReset(payload, actor),
        syncGroups: () => methods.syncGroups(payload, actor),
        getGroupDetails: () => methods.getGroupDetails(payload),
        getPersona: () => methods.getPersona(),
        savePersona: () => methods.savePersona(payload, actor),
        reloadPersona: () => methods.reloadPersona(payload, actor),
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
