/**
 * Autonomous Social Initiative.
 *
 * Menilai apakah Celia punya alasan kontekstual untuk memulai percakapan:
 * tujuan aktif yang belum selesai, topik yang sedang berjalan, atau hubungan
 * eksplisit yang mendukung sapaan setelah lama sepi. Semua keputusan
 * tunduk pada batasan anggota, blockList, rate limit, quiet hours, dan
 * pemeriksaan "jangan ganggu jika inisiatif sebelumnya belum dibalas".
 */

import { nowSec } from '../util.js'
import { localParts } from '../timezone.js'
import { evaluateGroupAccess } from '../group-access.js'
import { cleanText } from './text.js'

export const INITIATIVE_KINDS = Object.freeze([
  'follow_up_goal',
  'answer_open_question',
  'continue_topic',
  'greet'
])

export const DEFAULT_INITIATIVE_SETTINGS = Object.freeze({
  enabled: true,
  maxPerDay: 1,
  maxPerDayGroup: 1,
  minGapSec: 3600,
  minQuietSec: 900,
  minGreetingGapSec: 86400,
  maxAgendaAgeSec: 6 * 60 * 60,
  quietHoursStart: 22,
  quietHoursEnd: 7,
  maxCandidatesPerTick: 3
})

const NO_CONTACT_RE =
  /\b(?:hubungi|kontak|pesan|chat|spam|ganggu|diam|berhenti)\b/i

function inQuietHours(hour, start, end) {
  const s = Number(start)
  const e = Number(end)
  if (!Number.isFinite(s) || !Number.isFinite(e) || s === e) return false
  return s > e ? hour >= s || hour < e : hour >= s && hour < e
}

export class SocialInitiativeEngine {
  constructor({
    store,
    config = null,
    goals = null,
    social = null,
    topics = null,
    selfState = null,
    now = () => nowSec()
  } = {}) {
    if (!store) throw new Error('SocialInitiativeEngine membutuhkan Store')
    this.store = store
    this.config = config
    this.goals = goals
    this.social = social
    this.topics = topics
    this.selfState = selfState
    this.now = now
  }

  get settings() {
    return {
      ...DEFAULT_INITIATIVE_SETTINGS,
      ...(this.config?.persona?.initiative || {})
    }
  }

  get timezone() {
    return this.config?.timezone || 'UTC'
  }

  #resolveTarget({ chatJid, isGroup, memberJid, memberName, rows }) {
    if (memberJid) {
      return { memberJid: cleanText(memberJid), memberName: cleanText(memberName) || null }
    }
    if (!isGroup) {
      const lastHuman = [...rows]
        .reverse()
        .find((row) => row.role !== 'assistant' && row.sender_jid)
      return {
        memberJid: lastHuman?.sender_jid || chatJid,
        memberName: cleanText(memberName) || lastHuman?.name || null
      }
    }
    const lastHuman = [...rows].reverse().find((row) => row.role !== 'assistant' && row.sender_jid)
    if (!lastHuman) return null
    return {
      memberJid: lastHuman.sender_jid,
      memberName: lastHuman.name || null
    }
  }

  #blockedByBoundary({ chatJid, memberJid, topic = null }) {
    const boundaries =
      this.social?.boundaries?.effective?.({ chatJid, memberJid, at: this.now() }) || []
    for (const boundary of boundaries) {
      if (!['active', undefined].includes(boundary.status ?? 'active')) continue
      const subject = String(boundary.subject || '').toLowerCase()
      const subjectText = subject.replace(/[_-]+/g, ' ')
      if (
        boundary.action !== 'prefer' &&
        (NO_CONTACT_RE.test(subjectText) ||
          (topic && subject && String(topic).toLowerCase().includes(subject)))
      ) {
        return boundary
      }
    }
    return null
  }

  #hasUnansweredInitiative({ chatJid, memberJid, rows }) {
    const last = this.store.latestSocialInitiative?.(chatJid, memberJid)
    if (!last || last.status !== 'sent') return false
    const lastHumanAt = [...rows]
      .reverse()
      .find((row) => row.role !== 'assistant')
      ?.created_at || 0
    return Number(last.created_at) >= Number(lastHumanAt)
  }

  /**
   * Nilai apakah Celia sebaiknya mengambil inisiatif sekarang.
   * @returns {{ shouldInitiate: boolean, reason: string, kind?: string, promptHint?: string, memberJid?: string, memberName?: string|null, topic?: string|null, chatJid: string, isGroup: boolean }}
   */
  evaluate({
    chatJid,
    isGroup = String(chatJid).endsWith('@g.us'),
    memberJid = null,
    memberName = null,
    access = null,
    at = this.now()
  } = {}) {
    const base = { shouldInitiate: false, chatJid, isGroup, reason: '' }
    if (this.settings.enabled === false) return { ...base, reason: 'initiative_disabled' }

    const effectiveAccess =
      access ||
      evaluateGroupAccess({
        chatJid,
        isGroup,
        accessMode: this.config?.groups?.accessMode,
        allowList: this.config?.groups?.allowList,
        blockList: this.config?.groups?.blockList
      })
    if (!effectiveAccess.canInitiate) {
      return { ...base, reason: `akses_ditolak: ${effectiveAccess.reason}` }
    }

    const rows = this.store.recentMemory(chatJid, 20)
    if (!rows.length) return { ...base, reason: 'belum_ada_percakapan' }
    const target = this.#resolveTarget({ chatJid, isGroup, memberJid, memberName, rows })
    if (!target?.memberJid) return { ...base, reason: 'target_tidak_diketahui' }

    const lastRow = rows.at(-1)
    const lastAt = Number(lastRow.created_at || 0)
    if (lastAt > at - Number(this.settings.minQuietSec || 0)) {
      return { ...base, reason: 'percakapan_baru_saja_aktif' }
    }

    // Hormati permintaan berhenti menghubungi / batasan kontak.
    const blocked = this.#blockedByBoundary({
      chatJid,
      memberJid: target.memberJid
    })
    if (blocked) {
      return { ...base, reason: `dibatasi_anggota: ${blocked.subject}` }
    }

    // Inisiatif sebelumnya yang belum dibalas bukan izin untuk mengirim lagi.
    if (this.#hasUnansweredInitiative({ chatJid, memberJid: target.memberJid, rows })) {
      return { ...base, reason: 'inisiatif_sebelumnya_belum_dibalas' }
    }

    const recentInitiatives = (this.store.listSocialInitiatives?.({ chatJid, limit: 100 }) || []).filter(
      (row) => row.status === 'sent' && Number(row.created_at) >= at - 86400
    )
    const dailyLimit = isGroup ? this.settings.maxPerDayGroup : this.settings.maxPerDay
    if (recentInitiatives.length >= Number(dailyLimit || 1)) {
      return { ...base, reason: 'batas_harian_inisiatif' }
    }
    const latestAny = this.store.latestSocialInitiative?.(chatJid)
    if (latestAny && at - Number(latestAny.created_at) < Number(this.settings.minGapSec || 0)) {
      return { ...base, reason: 'jeda_antar_inisiatif' }
    }

    const parts = localParts(at * 1000, this.timezone)
    if (
      inQuietHours(
        parts.hour,
        this.settings.quietHoursStart,
        this.settings.quietHoursEnd
      )
    ) {
      return { ...base, reason: 'jam_tenang' }
    }

    const targetBase = {
      chatJid,
      isGroup,
      memberJid: target.memberJid,
      memberName: target.memberName
    }

    // 1. Tujuan aktif yang belum selesai (dari GoalTracker Phase 3).
    const activeGoals = this.goals?.activeFor
      ? this.goals.activeFor({
          chatJid,
          memberJid: target.memberJid,
          at,
          limit: 3
        })
      : []
    const goal = activeGoals.find((item) => !this.#blockedByBoundary({
      chatJid,
      memberJid: target.memberJid,
      topic: item.description
    }))
    if (goal) {
      return {
        ...targetBase,
        shouldInitiate: true,
        kind: 'follow_up_goal',
        reason: `tujuan aktif: ${goal.description}`,
        topic: goal.description,
        goalId: goal.id,
        promptHint: `Lanjutkan topik/tujuan "${goal.description}" secara natural dan singkat. Tanyakan perkembangan atau lanjutkan obrolan tanpa menyebut sistem internal.`
      }
    }

    // 2. Agenda otonom persisten: pertanyaan terakhir yang belum ditanggapi.
    const agenda = this.selfState?.agendaFor?.({
      chatJid,
      at,
      maxAgeSec: Number(this.settings.maxAgendaAgeSec || 6 * 3600)
    })
    if (agenda?.question) {
      const blockedAgenda = this.#blockedByBoundary({
        chatJid,
        memberJid: target.memberJid,
        topic: agenda.question
      })
      if (!blockedAgenda) {
        return {
          ...targetBase,
          memberJid: agenda.memberJid || target.memberJid,
          memberName: agenda.memberName || target.memberName,
          shouldInitiate: true,
          kind: 'answer_open_question',
          reason: `menjawab pertanyaan terbuka: ${String(agenda.question).slice(0, 80)}`,
          topic: agenda.topic || null,
          promptHint: `Jawab pertanyaan terakhir yang belum ditanggapi: "${agenda.question}". Jawab singkat, natural, dan langsung ke inti; jangan mengulang pertanyaan lama atau menyebut sistem internal.`
        }
      }
    }

    // 3. Topik yang sedang berjalan (conversation continuity).
    const state = this.social?.continuity?.getState?.({
      chatJid,
      memberJid: target.memberJid
    })
    const topic = state?.last_topic || null
    const topicRow =
      topic && this.topics?.getTopic
        ? this.topics.getTopic({ chatJid, topicKey: topic })
        : null
    const topicClosed =
      topicRow && ['completed', 'superseded'].includes(topicRow.status)
    if (topic && !topicClosed && !this.#blockedByBoundary({ chatJid, memberJid: target.memberJid, topic })) {
      return {
        ...targetBase,
        shouldInitiate: true,
        kind: 'continue_topic',
        reason: `melanjutkan topik: ${topic}`,
        topic,
        promptHint: `Lanjutkan topik "${topic}" yang sebelumnya sedang dibicarakan. Tanyakan atau tambahkan komentar singkat yang natural, jangan mengulang pertanyaan lama.`
      }
    }

    // 4. Sapaan setelah lama sepi, hanya bila ada relasi eksplisit.
    const explicitRelations =
      this.social?.relationships?.list?.({
        chatJid,
        member: target.memberJid,
        memberName: target.memberName,
        includeObserved: false,
        limit: 5
      }) || []
    if (
      explicitRelations.length &&
      lastAt <= at - Number(this.settings.minGreetingGapSec || 0)
    ) {
      return {
        ...targetBase,
        shouldInitiate: true,
        kind: 'greet',
        reason: 'menyapa setelah lama sepi dengan relasi eksplisit',
        topic: null,
        promptHint: `Sapa ${target.memberName || 'anggota ini'} dengan hangat dan sangat singkat. Jangan mengulang pertanyaan lama atau mengganggu jika tidak perlu.`
      }
    }

    return { ...base, reason: 'tidak_ada_alasan_kontekstual' }
  }

  record({
    chatJid,
    memberJid = null,
    kind,
    reason = null,
    message = null,
    status = 'sent',
    at = this.now()
  } = {}) {
    return this.store.insertSocialInitiative({
      chatJid,
      memberJid,
      kind,
      reason,
      message,
      status,
      at
    })
  }
}
