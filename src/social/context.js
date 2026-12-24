/**
 * Facade Social Intelligence:
 * - membuat modul sosial modular di atas Store SQLite
 * - mempelajari sinyal sosial dari pesan masuk (dengan filter privasi)
 * - memformat hasil retrieval sosial untuk prompt LLM
 *
 * Tidak ada cache in-memory untuk data sosial: semua pembacaan langsung ke
 * SQLite, sehingga penghapusan data langsung berlaku pada balasan berikutnya.
 */

import { nowSec } from '../util.js'
import { isSensitiveInfo } from './text.js'
import { RelationshipMemory } from './relationships.js'
import { InteractionMemory } from './interaction.js'
import { BoundaryMemory } from './boundaries.js'
import { ConversationContinuity } from '../conversation/continuity.js'

const REQUIRED_STORE_METHODS = [
  'getRelationship',
  'saveRelationship',
  'listRelationships',
  'getInteractionPattern',
  'saveInteractionPattern',
  'listInteractionPatterns',
  'getBoundary',
  'saveBoundary',
  'listBoundaries',
  'getContinuity',
  'saveContinuity'
]

export function canUseSocialStore(store) {
  return Boolean(store) && REQUIRED_STORE_METHODS.every((method) => typeof store[method] === 'function')
}

/**
 * Buat kumpulan modul sosial bila Store mendukungnya.
 * @returns {{ relationships: RelationshipMemory, interactions: InteractionMemory, boundaries: BoundaryMemory, continuity: ConversationContinuity } | null}
 */
export function createSocialModules({
  store,
  workingMemory = null,
  episodic = null,
  retrieval = null,
  botName = 'Celia',
  now = () => nowSec()
} = {}) {
  if (!canUseSocialStore(store)) return null
  return {
    relationships: new RelationshipMemory({ store, now }),
    interactions: new InteractionMemory({ store, now }),
    boundaries: new BoundaryMemory({ store, now }),
    continuity: new ConversationContinuity({
      store,
      workingMemory,
      episodic,
      retrieval,
      botName,
      now
    })
  }
}

/**
 * Pelajari sinyal sosial dari satu pesan member.
 * - Batasan eksplisit selalu diproses (walau kalimatnya menyebut topik sensitif).
 * - Pesan yang mengandung informasi sensitif tidak dipelajari otomatis lebih jauh.
 */
export function noteSocialMessage(
  social,
  { chatJid, senderJid, senderName = null, text, messageId = null, entries = [], at = nowSec() } = {}
) {
  if (!social || !text || !senderJid) return null
  const clean = String(text)

  const boundary = social.boundaries.noteStatement({
    chatJid,
    memberJid: senderJid,
    text: clean,
    sourceMessageId: messageId,
    at
  })

  if (isSensitiveInfo(clean)) {
    return { boundary, interaction: null, relationship: null, observed: null, continuity: null }
  }

  const interaction = social.interactions.recordMessage({
    chatJid,
    memberJid: senderJid,
    text: clean,
    at
  })

  const knownMembers = []
  const seen = new Set()
  for (const entry of entries) {
    if (!entry?.senderJid || entry.role === 'assistant') continue
    if (seen.has(entry.senderJid)) continue
    seen.add(entry.senderJid)
    knownMembers.push({ jid: entry.senderJid, name: entry.name || null })
  }

  const relationship = social.relationships.noteStatement({
    chatJid,
    speaker: senderJid,
    speakerName: senderName,
    text: clean,
    knownMembers,
    at
  })

  // Sinyal "sering muncul bersama": pesan beruntun dari dua anggota berbeda
  // dalam 2 menit. Hanya dicatat sebagai observasi, bukan status hubungan.
  const history = [...entries]
  const last = history.at(-1)
  if (last && last.senderJid === senderJid && last.text === clean) history.pop()
  const previous = [...history]
    .reverse()
    .find((entry) => entry.role !== 'assistant' && entry.senderJid && entry.senderJid !== senderJid)
  let observed = null
  if (previous && (!previous.at || Date.now() - Number(previous.at) <= 2 * 60 * 1000)) {
    observed = social.relationships.observe({
      chatJid,
      memberA: previous.senderJid,
      memberB: senderJid,
      at
    })
  }

  const continuity = social.continuity.noteMessage({
    chatJid,
    senderJid,
    text: clean,
    at
  })

  return { boundary, interaction, relationship, observed, continuity }
}

function formatCountList(items, formatter) {
  return items.map(formatter).join(', ')
}

/** Format batasan eksplisit satu anggota untuk prompt. */
export function formatBoundariesPrompt(
  boundaries = [],
  { memberName = 'anggota ini', maxItems = 5 } = {}
) {
  const limit = Math.max(1, Number(maxItems) || 5)
  const list = (boundaries || []).slice(0, limit)
  if (!list.length) return ''
  const lines = [`[Batasan eksplisit dari ${memberName} - WAJIB dipatuhi]`]
  for (const boundary of list) {
    if (boundary.action === 'prefer') {
      lines.push(`- Preferensi: ${boundary.subject}`)
    } else if (boundary.boundary_type === 'topic') {
      lines.push(`- Jangan bahas topik: ${boundary.subject}`)
    } else {
      lines.push(`- Hentikan/hindari: ${boundary.subject}`)
    }
  }
  lines.push('Batasan eksplisit mengalahkan pola kebiasaan atau asumsi lain.')
  if (list.some((boundary) => boundary.action !== 'prefer')) {
    lines.push(
      'Saat menolak topik/interaksi yang dibatasi, jangan menyebut nama topik atau istilah terlarangnya; cukup sebut "itu".'
    )
  }
  return lines.join('\n')
}

/**
 * Format konteks sosial hasil retrieval menjadi teks prompt yang ringkas.
 * Hanya bagian yang ada datanya yang ditampilkan.
 */
export function formatSocialPrompt(
  result,
  { maxItems = 5, memberNames = {}, includeBoundaries = true } = {}
) {
  if (!result) return ''
  const limit = Math.max(1, Number(maxItems) || 5)
  const labels = {}
  for (const [key, value] of Object.entries(memberNames || {})) {
    if (!key || !value) continue
    labels[String(key).toLowerCase()] = value
  }
  const labelFor = (identity) => labels[String(identity).toLowerCase()] || identity
  const memberIdentity = result.memberJid || result.memberName || ''
  const identity = String(memberIdentity).toLowerCase()
  const name = result.memberName || labelFor(memberIdentity) || 'anggota ini'
  const lines = []

  if (includeBoundaries) {
    const boundaryPrompt = formatBoundariesPrompt(result.boundaries || [], {
      memberName: name,
      maxItems: limit
    })
    if (boundaryPrompt) lines.push(boundaryPrompt)
  }

  const relationships = (result.relationships || []).slice(0, limit)
  if (relationships.length) {
    if (lines.length) lines.push('')
    lines.push('[Relasi sosial yang tercatat (berdasarkan percakapan, bukan kepastian)]')
    for (const row of relationships) {
      const a = String(row.member_a || '')
      const b = String(row.member_b || '')
      const otherJid =
        a.toLowerCase() === identity ? b : b.toLowerCase() === identity ? a : null
      const other = otherJid ? labelFor(otherJid) : `${labelFor(a)} ↔ ${labelFor(b)}`
      const label = String(row.relation_type || '').replace(/_/g, ' ')
      const sourceLabel =
        row.source === 'explicit'
          ? 'dinyatakan langsung'
          : `pola ${row.evidence_count}x`
      const confidence = Math.round(Number(row.confidence || 0) * 100)
      let line = `- ${other}: ${label} [${sourceLabel}, keyakinan ${confidence}%]`
      if (row.conflict) {
        const others = (row.conflicting || [])
          .map((item) => String(item.relation_type || '').replace(/_/g, ' '))
          .join(', ')
        line += ` [ADA INFORMASI BERTENTANGAN: ${others}; jangan menyimpulkan salah satu]`
      }
      lines.push(line)
    }
    lines.push(
      'Jangan menyebut status hubungan sebagai fakta pasti tanpa dasar yang cukup, dan jangan mengarang hubungan yang tidak tercatat.'
    )
  }

  const interaction = result.interactions || {}
  const patterns = (interaction.patterns || []).slice(0, limit)
  const topics = (interaction.topics || []).slice(0, limit)
  const changes = interaction.changes || {}
  const hasChanges =
    (changes.newPatterns || []).length > 0 || (changes.droppedPatterns || []).length > 0
  if (patterns.length || topics.length) {
    if (lines.length) lines.push('')
    lines.push(`[Pola interaksi ${name} (kebiasaan dari beberapa pesan, bukan sifat permanen)]`)
    if (patterns.length) {
      lines.push(
        `- Pola komunikasi: ${formatCountList(
          patterns,
          (row) => `${String(row.pattern_type).replace(/_/g, ' ')} (${row.count}x)`
        )}`
      )
    }
    if (topics.length) {
      lines.push(
        `- Topik sering dibicarakan: ${formatCountList(
          topics,
          (row) => `${row.topic} (${row.count}x)`
        )}`
      )
    }
    if (hasChanges) {
      const parts = []
      if ((changes.newPatterns || []).length) {
        parts.push(`baru: ${changes.newPatterns.join(', ')}`)
      }
      if ((changes.droppedPatterns || []).length) {
        parts.push(`tidak muncul lagi: ${changes.droppedPatterns.join(', ')}`)
      }
      lines.push(`- Perubahan pola terdeteksi: ${parts.join('; ')}`)
    }
  }

  const continuity = result.continuity
  if (continuity) {
    const contLines = []
    if ((continuity.ongoingTopics || []).length) {
      contLines.push(
        `- Topik yang sedang berlangsung di chat ini: ${continuity.ongoingTopics
          .map((item) => item.topic)
          .join(', ')}`
      )
    }
    if (continuity.activeTopic) {
      contLines.push(`- Topik aktif anggota ini: ${continuity.activeTopic}`)
    }
    if (continuity.topicSwitched && continuity.lastTopic) {
      contLines.push(
        `- Pergantian topik: ${continuity.previousTopic || '-'} → ${continuity.lastTopic}`
      )
    }
    if (continuity.alreadyAnswered) {
      contLines.push(
        `- Pertanyaan serupa sudah dijawab sebelumnya: "${continuity.alreadyAnswered.question}"`,
        `  Jawaban sebelumnya: "${continuity.alreadyAnswered.answer}"`,
        '  Jangan ulang jawaban panjang; lanjutkan atau jawab singkat.'
      )
    }
    if (continuity.speakerChanged) {
      contLines.push('- Pembicara berganti dari anggota lain di chat ini.')
    }
    if ((continuity.episodes || []).length) {
      contLines.push(
        `- Episode terkait: ${continuity.episodes
          .map((episode) => episode.topic || `#${episode.id}`)
          .join(', ')}`
      )
    }
    if (contLines.length) {
      if (lines.length) lines.push('')
      lines.push('[Kesinambungan percakapan]', ...contLines)
    }
  }

  return lines.join('\n')
}
