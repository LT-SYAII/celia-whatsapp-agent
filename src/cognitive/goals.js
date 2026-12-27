/**
 * Goal & Intention Tracking.
 *
 * Tujuan dibedakan berdasarkan tipe (conversation/temporary/long_term) dan
 * status (active/completed/cancelled/expired/irrelevant). Setiap tujuan
 * memiliki scope chat, scope member (bila relevan), waktu, expiry, dan optional
 * tautan ke episode memori.
 *
 * Aturan:
 * - Candaan tidak pernah menjadi tujuan/komitmen.
 * - Tidak ada tujuan atas nama anggota lain tanpa dasar/identitas yang jelas.
 * - Informasi sensitif tidak disimpan otomatis.
 */

import { createHash } from 'node:crypto'
import { nowSec } from '../util.js'
import { formatDateKey } from '../timezone.js'
import { cleanText, isSensitiveInfo, normalizeMember } from '../social/text.js'

export const GOAL_TYPES = Object.freeze(['conversation', 'temporary', 'long_term'])
export const GOAL_STATUSES = Object.freeze([
  'active',
  'completed',
  'cancelled',
  'expired',
  'irrelevant'
])
export const DEFAULT_GOAL_TTL_SEC = Object.freeze({
  conversation: 6 * 60 * 60,
  temporary: 24 * 60 * 60,
  long_term: 30 * 24 * 60 * 60
})

export function goalDedupeKey({
  chatJid,
  memberJid = null,
  goalType = 'conversation',
  description = ''
}) {
  const payload = [
    cleanText(chatJid),
    cleanText(memberJid || ''),
    cleanText(goalType).toLowerCase(),
    cleanText(description).toLowerCase()
  ]
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex')
}

export class GoalTracker {
  constructor({ store, config = null, now = () => nowSec() } = {}) {
    if (!store) throw new Error('GoalTracker membutuhkan Store')
    this.store = store
    this.config = config
    this.now = now
  }

  get ttls() {
    return {
      ...DEFAULT_GOAL_TTL_SEC,
      ...(this.config?.persona?.cognitive?.goalTtlSec || {})
    }
  }

  /**
   * Buat atau perbarui tujuan aktif (dedupe per chat+member+tipe+deskripsi).
   * @returns {object|null} null bila ditolak (sensitif / candaan)
   */
  create({
    chatJid,
    memberJid = null,
    goalType = 'conversation',
    description,
    expiresAt = null,
    ttlSec = null,
    episodeId = null,
    intent = null,
    at = this.now()
  } = {}) {
    const chat = cleanText(chatJid)
    if (!chat) throw new Error('chatJid wajib diisi')
    const type = cleanText(goalType || 'conversation').toLowerCase()
    if (!GOAL_TYPES.includes(type)) throw new Error(`goalType tidak dikenal: ${goalType}`)
    if (cleanText(intent) === 'joke') return null

    const desc = cleanText(description).slice(0, 300)
    if (!desc) throw new Error('description wajib diisi')
    if (isSensitiveInfo(desc)) return null

    const member = memberJid == null ? null : normalizeMember(memberJid) || null
    let episode = null
    if (episodeId != null) {
      const id = Number(episodeId)
      const row = Number.isInteger(id) && id > 0 ? this.store.getEpisode?.(id) : null
      if (!row) throw new Error(`Episode ${episodeId} tidak ditemukan`)
      if (row.chat_jid !== chat) throw new Error(`Episode ${episodeId} bukan milik chat ${chat}`)
      episode = id
    }

    const ttl = ttlSec != null ? Number(ttlSec) : Number(this.ttls[type]) || DEFAULT_GOAL_TTL_SEC[type]
    const expires =
      expiresAt == null
        ? at + Math.max(1, Number(ttl) || DEFAULT_GOAL_TTL_SEC[type])
        : Math.floor(Number(expiresAt))
    if (!Number.isFinite(expires) || expires <= at) {
      throw new Error('expiresAt harus di masa depan (unix detik)')
    }

    const dedupeKey = goalDedupeKey({ chatJid: chat, memberJid: member, goalType: type, description: desc })
    const existing = this.store.findGoalByDedupe(chat, dedupeKey)
    if (existing) {
      this.store.updateGoal(existing.id, {
        description: desc,
        status: 'active',
        episode_id: episode ?? existing.episode_id ?? null,
        expires_at: expires,
        completed_at: null,
        cancelled_at: null,
        updated_at: at
      })
      return this.store.getGoal(existing.id)
    }

    return this.store.insertGoal({
      chatJid: chat,
      memberJid: member,
      goalType: type,
      description: desc,
      status: 'active',
      episodeId: episode,
      dedupeKey,
      expiresAt: expires,
      at
    })
  }

  /**
   * Buat tujuan dari hasil cognitive decision (bukan candaan, bukan info sensitif).
   */
  fromCognitive({
    chatJid,
    memberJid = null,
    intent = 'statement',
    goal = null,
    episodeId = null,
    at = this.now()
  } = {}) {
    if (!goal || typeof goal !== 'object') return null
    if (cleanText(intent) === 'joke') return null
    const description = cleanText(goal.description || goal.text || '')
    if (!description) return null
    return this.create({
      chatJid,
      memberJid,
      goalType: goal.goalType || goal.goal_type || 'conversation',
      description,
      episodeId: goal.episodeId ?? episodeId ?? null,
      intent,
      at
    })
  }

  get(id) {
    const goalId = Number(id)
    if (!Number.isInteger(goalId) || goalId <= 0) return undefined
    return this.store.getGoal(goalId)
  }

  /**
   * Daftar tujuan.
   * Bila memberJid diberikan, default hanya mengambil tujuan anggota itu
   * ditambah tujuan bersama (member_jid NULL) di chat yang sama.
   */
  list({
    chatJid,
    memberJid = null,
    status = null,
    includeShared = true,
    limit = 50
  } = {}) {
    const chat = cleanText(chatJid)
    if (!chat) throw new Error('chatJid wajib diisi')
    return this.store.listGoals({
      chatJid: chat,
      memberJid: memberJid == null ? null : normalizeMember(memberJid),
      includeShared: memberJid != null && includeShared,
      status: status ? cleanText(status) : null,
      limit
    })
  }

  /** Tujuan aktif yang masih berlaku untuk anggota ini (yang sudah kedaluwarsa ditandai). */
  activeFor({ chatJid, memberJid = null, at = this.now(), limit = 10 } = {}) {
    this.expireDue(at)
    return this.list({ chatJid, memberJid, status: 'active', includeShared: true, limit })
  }

  expireDue(at = this.now()) {
    return this.store.expireGoals(at)
  }

  updateStatus({ id, status, at = this.now() } = {}) {
    const goalId = Number(id)
    const nextStatus = cleanText(status)
    if (!Number.isInteger(goalId) || goalId <= 0) throw new Error('id goal tidak valid')
    if (!GOAL_STATUSES.includes(nextStatus)) throw new Error(`status goal tidak dikenal: ${status}`)
    const goal = this.store.getGoal(goalId)
    if (!goal) return null
    this.store.updateGoal(goalId, {
      status: nextStatus,
      completed_at: nextStatus === 'completed' ? at : goal.completed_at ?? null,
      cancelled_at: nextStatus === 'cancelled' ? at : goal.cancelled_at ?? null,
      updated_at: at
    })
    return this.store.getGoal(goalId)
  }

  complete(id, at = this.now()) {
    return this.updateStatus({ id, status: 'completed', at })
  }

  cancel(id, at = this.now()) {
    return this.updateStatus({ id, status: 'cancelled', at })
  }

  markIrrelevant(id, at = this.now()) {
    return this.updateStatus({ id, status: 'irrelevant', at })
  }

  /**
   * Terapkan update tujuan dari cognitive output. Menolak perubahan pada tujuan
   * milik anggota lain.
   */
  applyUpdate({ chatJid, senderJid = null, update = null, at = this.now() } = {}) {
    if (!update || typeof update !== 'object') return null
    const id = Number(update.id)
    if (!Number.isInteger(id) || id <= 0) return null
    const goal = this.store.getGoal(id)
    if (!goal) return null
    if (goal.chat_jid !== cleanText(chatJid)) return null
    if (
      goal.member_jid &&
      senderJid &&
      String(goal.member_jid).toLowerCase() !== String(senderJid).toLowerCase()
    ) {
      return null
    }
    const status = cleanText(update.status || '')
    if (!status) return goal
    if (!GOAL_STATUSES.includes(status)) throw new Error(`status goal tidak dikenal: ${status}`)
    return this.updateStatus({ id, status, at })
  }

  remove(id) {
    const goalId = Number(id)
    if (!Number.isInteger(goalId) || goalId <= 0) return 0
    return this.store.deleteGoal(goalId)
  }

  removeForChat(chatJid) {
    const chat = cleanText(chatJid)
    if (!chat) throw new Error('chatJid wajib diisi')
    return this.store.deleteGoalsForChat(chat)
  }
}

/** Format tujuan aktif untuk prompt. */
export function formatGoalsForPrompt(goals = [], { maxItems = 5, timezone = 'Asia/Jakarta' } = {}) {
  const list = Array.isArray(goals) ? goals.slice(0, Math.max(0, Number(maxItems) || 5)) : []
  if (!list.length) return ''
  const lines = ['[Tujuan aktif]']
  for (const goal of list) {
    const expiry = goal.expires_at
      ? ` (kedaluwarsa ${formatDateKey(new Date(Number(goal.expires_at) * 1000), timezone)})`
      : ''
    const scope = goal.member_jid ? '' : ' [bersama chat]'
    lines.push(`- [${goal.goal_type}] ${goal.description}${scope}${expiry}`)
  }
  return lines.join('\n')
}
