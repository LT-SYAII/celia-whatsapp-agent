/**
 * Group Social Graph.
 *
 * Merepresentasikan hubungan sosial kontekstual di satu grup dengan
 * memisahkan:
 * - fakta eksplisit (member_relationships source explicit)
 * - observasi interaksi (member_relationships source observed, minimal 2 bukti)
 * - inferensi ber-confidence (shared interest/project dari bukti)
 * - informasi yang belum diketahui / tidak disimpulkan
 *
 * Tidak pernah menyimpulkan status romantis, konflik, atau kedekatan hanya
 * karena dua orang saling membalas pesan.
 */

import { nowSec } from '../util.js'
import {
  cleanText,
  isSensitiveInfo,
  looksLikePromptInjection,
  normalizeMember,
  normalizeTopic
} from '../social/text.js'

export const SOCIAL_EVENT_TYPES = Object.freeze([
  'help',
  'shared_project',
  'shared_interest',
  'topic_involved',
  'avoid_topic'
])

function clampConfidence(value, fallback = 0.6) {
  const num = Number(value)
  if (!Number.isFinite(num)) return fallback
  return Math.max(0, Math.min(1, Math.round(num * 100) / 100))
}

function normalizeValue(value) {
  return cleanText(value)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

export class GroupSocialGraph {
  constructor({ store, config = null, now = () => nowSec() } = {}) {
    if (!store) throw new Error('GroupSocialGraph membutuhkan Store')
    this.store = store
    this.config = config
    this.now = now
  }

  recordEvent({
    chatJid,
    eventType,
    actorMemberJid,
    targetMemberJid = null,
    topic = null,
    description = null,
    confidence = 0.6,
    sourceMemoryId = null,
    at = this.now()
  } = {}) {
    const chat = cleanText(chatJid)
    if (!chat) throw new Error('chatJid wajib diisi')
    const type = cleanText(eventType).toLowerCase()
    if (!SOCIAL_EVENT_TYPES.includes(type)) {
      throw new Error(`eventType tidak dikenal: ${eventType}`)
    }
    const actor = normalizeMember(actorMemberJid)
    if (!actor) throw new Error('actorMemberJid wajib diisi')
    const target = targetMemberJid ? normalizeMember(targetMemberJid) : null
    if (target && target.toLowerCase() === actor.toLowerCase()) {
      throw new Error('actor dan target tidak boleh sama')
    }
    const cleanTopic = topic ? normalizeTopic(topic) : null
    const desc = description == null ? null : cleanText(description).slice(0, 300) || null
    if (
      isSensitiveInfo(desc || '') ||
      isSensitiveInfo(cleanTopic || '') ||
      looksLikePromptInjection(desc || '')
    ) {
      return null
    }
    const confidenceValue = clampConfidence(confidence, 0.6)
    let validSourceMemoryId = null
    if (sourceMemoryId != null) {
      const sourceRow = this.store.getMemoryById?.(sourceMemoryId)
      if (sourceRow && sourceRow.chat_jid === chat) {
        validSourceMemoryId = Number(sourceRow.id)
      }
    }
    const existing = this.store.findGroupSocialEvent?.({
      chatJid: chat,
      eventType: type,
      actorMemberJid: actor,
      targetMemberJid: target,
      topic: cleanTopic,
      sourceMemoryId: validSourceMemoryId
    })
    if (existing) {
      this.store.updateGroupSocialEvent?.(existing.id, {
        description: desc || existing.description,
        confidence: Math.max(Number(existing.confidence || 0), confidenceValue)
      })
      return this.store.getGroupSocialEvent?.(existing.id)
    }
    return this.store.insertGroupSocialEvent({
      chatJid: chat,
      eventType: type,
      actorMemberJid: actor,
      targetMemberJid: target,
      topic: cleanTopic,
      description: desc,
      confidence: confidenceValue,
      sourceMemoryId: validSourceMemoryId,
      at
    })
  }

  /**
   * Deteksi pernyataan bantuan/proyek bersama yang eksplisit.
   * Konservatif: hanya pola jelas, tidak menyimpulkan dari sekadar balasan.
   */
  noteMessage({
    chatJid,
    senderJid,
    text,
    knownMembers = [],
    sourceMemoryId = null,
    at = this.now()
  } = {}) {
    const clean = cleanText(text)
    if (!clean || !senderJid || isSensitiveInfo(clean) || looksLikePromptInjection(clean)) {
      return []
    }
    const created = []
    const resolveName = (raw) => {
      const wanted = cleanText(raw).replace(/[.!?,]+$/g, '').toLowerCase()
      if (!wanted) return null
      for (const member of knownMembers || []) {
        const names = [member.jid, member.name]
          .filter(Boolean)
          .map((value) => cleanText(value).toLowerCase())
        if (names.includes(wanted)) return member.jid
      }
      return null
    }

    const helpMatch =
      /(?:makasih|makasi|thanks|thank you|terima kasih)\s+(?:ya\s+|yaa\s+)?([\p{L}\p{N}_.@-]+)\s+(?:udah|sudah|karena|atas)?\s*(?:bantu|membantu|bantuannya)/iu.exec(
        clean
      ) ||
      /([\p{L}\p{N}_.@-]+)\s+(?:udah|sudah)\s+(?:bantu|membantu)\s+(?:aku|saya|gue|gw)/iu.exec(
        clean
      )
    if (helpMatch) {
      const helper = resolveName(helpMatch[1])
      if (helper) {
        const event = this.recordEvent({
          chatJid,
          eventType: 'help',
          actorMemberJid: helper,
          targetMemberJid: senderJid,
          description: clean.slice(0, 200),
          confidence: 0.75,
          sourceMemoryId,
          at
        })
        if (event) created.push(event)
      }
    }

    const projectMatch =
      /(?:aku|saya|gue|gw)\s+(?:sama|dengan|dan)\s+([\p{L}\p{N}_.@-]+)\s+(?:lagi\s+)?(?:kerja|ngerjain|mengerjakan)\s+proyek\s+(.+)$/iu.exec(
        clean
      )
    if (projectMatch) {
      const partner = resolveName(projectMatch[1])
      const topic = cleanText(projectMatch[2])
      if (partner && topic) {
        for (const [actor, target] of [
          [senderJid, partner],
          [partner, senderJid]
        ]) {
          const event = this.recordEvent({
            chatJid,
            eventType: 'shared_project',
            actorMemberJid: actor,
            targetMemberJid: target,
            topic,
            description: clean.slice(0, 200),
            confidence: 0.7,
            sourceMemoryId,
            at
          })
          if (event) created.push(event)
        }
      }
    }
    return created
  }

  summarize({ chatJid, memberJid = null, limit = 5, at = this.now() } = {}) {
    const chat = cleanText(chatJid)
    if (!chat) throw new Error('chatJid wajib diisi')
    const max = Math.max(1, Number(limit) || 5)

    const relationshipRows = this.store.listRelationships({
      chatJid: chat,
      members: memberJid ? [memberJid] : [],
      includeObserved: true,
      minEvidence: 1,
      limit: 200
    })
    const explicitRelations = relationshipRows
      .filter((row) => row.source === 'explicit')
      .slice(0, max)
    const observations = relationshipRows
      .filter(
        (row) =>
          row.source === 'observed' &&
          Number(row.evidence_count) >= 2 &&
          Number(row.first_seen_at) <= at
      )
      .slice(0, max)

    // Minat sama berdasarkan topik yang tercatat minimal 2x per anggota.
    const topicRows = this.store.listInteractionPatterns?.({
      chatJid: chat,
      patternType: 'topic',
      minCount: 2,
      limit: 500
    }) || []
    const topicMembers = new Map()
    for (const row of topicRows) {
      const topic = row.topic || ''
      if (!topic) continue
      const list = topicMembers.get(topic) || []
      list.push({ memberJid: row.member_jid, count: row.count })
      topicMembers.set(topic, list)
    }
    const sharedInterests = [...topicMembers.entries()]
      .filter(([, members]) => new Set(members.map((item) => item.memberJid)).size >= 2)
      .map(([topic, members]) => ({
        topic,
        members: [...new Set(members.map((item) => item.memberJid))].sort(),
        evidence: members.map((item) => `${item.memberJid}:${item.count}x`),
        confidence: 0.65
      }))
      .slice(0, max)

    // Proyek bersama: event eksplisit + fakta proyek dari adaptive_knowledge.
    const events = this.store.listGroupSocialEvents?.({
      chatJid: chat,
      limit: 200
    }) || []
    const helperEvents = events
      .filter((event) => event.event_type === 'help')
      .slice(0, max)
      .map((event) => ({
        helper: event.actor_member_jid,
        helped: event.target_member_jid,
        description: event.description,
        confidence: event.confidence,
        sourceMemoryId: event.source_memory_id,
        createdAt: event.created_at
      }))
    const sharedProjects = events
      .filter((event) => event.event_type === 'shared_project')
      .slice(0, max)
      .map((event) => ({
        actor: event.actor_member_jid,
        partner: event.target_member_jid,
        topic: event.topic,
        confidence: event.confidence,
        createdAt: event.created_at
      }))

    const adaptiveRows =
      this.store.listAdaptiveKnowledge?.({
        chatJid: chat,
        kinds: ['fact'],
        statuses: ['active'],
        includeExpired: false,
        now: at,
        limit: 300
      }) || []
    const projectsByValue = new Map()
    for (const row of adaptiveRows) {
      if (!/proyek|project|usaha|bisnis/i.test(row.key || '')) continue
      const key = normalizeValue(row.value)
      if (!key) continue
      const list = projectsByValue.get(key) || []
      if (!list.includes(row.member_jid)) list.push(row.member_jid)
      projectsByValue.set(key, list)
    }
    for (const [value, members] of projectsByValue) {
      if (members.length >= 2) {
        sharedProjects.push({
          actor: members[0],
          partner: members[1],
          topic: value,
          confidence: 0.6,
          createdAt: at
        })
      }
    }

    const avoidTopics = (this.store.listBoundaries?.({ chatJid: chat, boundaryType: 'topic', limit: 500 }) || [])
      .filter((row) => row.action !== 'prefer')
      .slice(0, max * 2)
      .map((row) => ({ memberJid: row.member_jid, topic: row.subject }))

    const topicInvolvement = (this.store.listGroupTopics?.({
      chatJid: chat,
      statuses: ['emerging', 'active', 'reopened', 'cooling'],
      limit: max
    }) || []).map((topic) => ({
      id: topic.id,
      name: topic.name,
      status: topic.status,
      members: this.store.listGroupTopicParticipants(topic.id).map((row) => ({
        memberJid: row.member_jid,
        memberName: row.member_name
      }))
    }))

    return {
      chatJid: chat,
      explicitRelations,
      observations,
      sharedInterests: sharedInterests.slice(0, max),
      sharedProjects: sharedProjects.slice(0, max),
      helpers: helperEvents,
      avoidTopics,
      topicInvolvement,
      note:
        'Observasi interaksi bukan bukti kedekatan/status personal; jangan menyimpulkan hubungan tanpa bukti.'
    }
  }
}
