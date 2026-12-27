/**
 * Knowledge Consolidation.
 *
 * Menggabungkan observasi konsisten menjadi profil member (member_profile)
 * tanpa menghapus provenance di adaptive_knowledge. Deteksi duplikat dan
 * konflik memakai data yang sudah dinormalisasi di AdaptivePreferences.
 *
 * Operasi idempotent: dijalankan berulang kali tidak menambah baris atau
 * mengubah hasil bila tidak ada observasi baru.
 */

import { cleanText, normalizeMember } from '../social/text.js'
import { PREFERENCE_MIN_CONFIDENCE } from './preferences.js'

export class KnowledgeConsolidator {
  constructor({ store, preferences = null, config = null, now = () => Math.floor(Date.now() / 1000) } = {}) {
    if (!store) throw new Error('KnowledgeConsolidator membutuhkan Store')
    this.store = store
    this.preferences = preferences
    this.config = config
    this.now = now
  }

  get minConfidence() {
    const settings = this.config?.persona?.learning || {}
    return Math.max(
      0,
      Math.min(1, Number(settings.minConfidence) || PREFERENCE_MIN_CONFIDENCE)
    )
  }

  get maxProfileFacts() {
    const settings = this.config?.persona?.learning || {}
    return Math.max(1, Math.min(20, Number(settings.maxProfileFacts) || 5))
  }

  /**
   * Konsolidasikan pengetahuan aktif satu anggota di satu chat ke member_profile.
   * - Hanya kind `fact` dengan confidence memadai yang masuk profil.
   * - `hypothesis` tidak pernah menjadi fakta.
   * - Preferensi tetap tersimpan terpisah dengan provenance.
   */
  consolidate({ chatJid, memberJid, memberName = null, at = this.now() } = {}) {
    const chat = cleanText(chatJid)
    if (!chat) throw new Error('chatJid wajib diisi')
    const member = normalizeMember(memberJid)
    if (!member) throw new Error('memberJid wajib diisi')

    this.preferences?.expireDue?.(at)
    this.store.expireAdaptiveKnowledge?.(at)

    const rows = this.store.listAdaptiveKnowledge({
      chatJid: chat,
      memberJid: member,
      kinds: ['fact', 'preference', 'correction', 'hypothesis'],
      statuses: ['active'],
      includeExpired: false,
      now: at,
      limit: 500
    })

    const factCandidates = rows
      .filter((row) => row.kind === 'fact')
      .filter((row) => Number(row.confidence) >= this.minConfidence)
    const preferenceCandidates = rows.filter((row) => row.kind === 'preference' || row.kind === 'correction')
    const hypotheses = rows.filter((row) => row.kind === 'hypothesis')

    const seen = new Set()
    const factValues = []
    for (const row of factCandidates.sort((a, b) => {
      if (Number(b.confidence) !== Number(a.confidence)) {
        return Number(b.confidence) - Number(a.confidence)
      }
      if (Number(b.evidence_count) !== Number(a.evidence_count)) {
        return Number(b.evidence_count) - Number(a.evidence_count)
      }
      return Number(a.id) - Number(b.id)
    })) {
      const key = cleanText(row.value).toLowerCase()
      if (!key || seen.has(key)) continue
      seen.add(key)
      factValues.push(cleanText(row.value))
      if (factValues.length >= this.maxProfileFacts) break
    }

    const existing = this.store.getMemberProfile(chat, member)
    const allFactHistory = this.store.listAdaptiveKnowledge({
      chatJid: chat,
      memberJid: member,
      kinds: ['fact', 'correction'],
      statuses: ['active', 'conflicted', 'superseded', 'expired', 'rejected'],
      includeExpired: true,
      now: 0,
      limit: 500
    })
    let updated = false
    // Jika ada riwayat fakta/koreksi adaptif, profil harus mengikuti pengetahuan aktif
    // (termasuk mengosongkannya saat koreksi eksplisit membatalkan fakta lama).
    if (factValues.length || allFactHistory.length) {
      const facts = factValues.join(' | ').slice(0, 300)
      if (!existing || existing.facts !== facts || (memberName && existing.name !== memberName)) {
        this.store.setMemberProfile({
          chatJid: chat,
          memberJid: member,
          name: memberName || existing?.name || null,
          facts,
          at
        })
        updated = true
      }
    }

    const conflicts = this.store.listAdaptiveKnowledge({
      chatJid: chat,
      memberJid: member,
      statuses: ['conflicted'],
      includeExpired: true,
      now: 0,
      limit: 100
    })

    return {
      chatJid: chat,
      memberJid: member,
      updated,
      profileFacts: this.store.getMemberProfile(chat, member)?.facts ?? null,
      facts: factValues.length,
      preferences: preferenceCandidates.length,
      hypotheses: hypotheses.length,
      conflicts: conflicts.map((row) => ({
        id: row.id,
        key: row.key,
        value: row.value,
        confidence: row.confidence,
        sourceMessageIds: row.source_message_ids
      }))
    }
  }
}
