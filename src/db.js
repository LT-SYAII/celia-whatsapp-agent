import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { nowSec } from './util.js'
import { runMigrations } from './migrations.js'

export class Store {
  constructor(file) {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    this.db = new DatabaseSync(file)
    try {
      this.db.exec('PRAGMA foreign_keys = ON;')
      this.db.exec('PRAGMA journal_mode = WAL;')
      runMigrations(this.db)
    } catch (error) {
      this.db.close()
      throw error
    }
  }

  close() {
    this.db.close()
  }

  // ---------- strikes ----------

  addStrike({ groupJid, memberJid, points, reason, expiryDays, at = nowSec() }) {
    this.db
      .prepare(
        'INSERT INTO strikes (group_jid, member_jid, points, reason, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .run(groupJid, memberJid, points, reason, at, at + expiryDays * 86400)
  }

  activeStrikePoints(groupJid, memberJid, at = nowSec()) {
    const row = this.db
      .prepare(
        'SELECT COALESCE(SUM(points), 0) AS total FROM strikes WHERE group_jid = ? AND member_jid = ? AND expires_at > ?'
      )
      .get(groupJid, memberJid, at)
    return Number(row?.total || 0)
  }

  listStrikes(groupJid, memberJid, at = nowSec()) {
    return this.db
      .prepare(
        'SELECT id, points, reason, created_at, expires_at FROM strikes WHERE group_jid = ? AND member_jid = ? AND expires_at > ? ORDER BY created_at DESC'
      )
      .all(groupJid, memberJid, at)
  }

  clearStrikes(groupJid, memberJid) {
    const result = this.db
      .prepare('DELETE FROM strikes WHERE group_jid = ? AND member_jid = ?')
      .run(groupJid, memberJid)
    return Number(result.changes)
  }

  purgeExpiredStrikes(at = nowSec()) {
    return Number(this.db.prepare('DELETE FROM strikes WHERE expires_at <= ?').run(at).changes)
  }

  // ---------- audit ----------

  audit({ groupJid = null, actor = null, action, target = null, detail = null, at = nowSec() }) {
    this.db
      .prepare(
        'INSERT INTO audit_log (group_jid, actor, action, target, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .run(groupJid, actor, action, target, detail, at)
  }

  countActionsSince(since, actions = ['kick']) {
    const placeholders = actions.map(() => '?').join(', ')
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS total FROM audit_log WHERE action IN (${placeholders}) AND created_at >= ?`
      )
      .get(...actions, since)
    return Number(row?.total || 0)
  }

  recentAudit(limit = 20) {
    return this.db
      .prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT ?')
      .all(limit)
  }

  /** Ringkasan operasional aman (hanya angka agregat, tanpa isi pesan). */
  operationalStats({ now = nowSec(), since = now - 86400 } = {}) {
    const count = (sql, ...params) => {
      try {
        const row = this.db.prepare(sql).get(...params)
        return Number(row?.n || 0)
      } catch {
        return 0
      }
    }
    return {
      memories: count('SELECT COUNT(*) AS n FROM chat_memory'),
      episodes: count('SELECT COUNT(*) AS n FROM episodic_memory'),
      profiles: count('SELECT COUNT(*) AS n FROM member_profile'),
      activeGoals: count("SELECT COUNT(*) AS n FROM goals WHERE status = 'active'"),
      reflections: count('SELECT COUNT(*) AS n FROM reflections'),
      adaptiveKnowledge: count(
        "SELECT COUNT(*) AS n FROM adaptive_knowledge WHERE status = 'active'"
      ),
      groupTopics: count('SELECT COUNT(*) AS n FROM group_topics'),
      pendingReminders: count("SELECT COUNT(*) AS n FROM reminders WHERE status = 'pending'"),
      activeStrikes: count('SELECT COUNT(*) AS n FROM strikes WHERE expires_at > ?', now),
      auditEvents: count('SELECT COUNT(*) AS n FROM audit_log'),
      auditActions24h: count(
        'SELECT COUNT(*) AS n FROM audit_log WHERE created_at >= ?',
        since
      ),
      groupSettings: count('SELECT COUNT(*) AS n FROM group_settings')
    }
  }

  // ---------- pending actions ----------

  createPending({ groupJid, memberJid, action, reason, at = nowSec() }) {
    const result = this.db
      .prepare(
        'INSERT INTO pending_actions (group_jid, member_jid, action, reason, created_at) VALUES (?, ?, ?, ?, ?)'
      )
      .run(groupJid, memberJid, action, reason, at)
    return Number(result.lastInsertRowid)
  }

  getPending(id) {
    return this.db.prepare('SELECT * FROM pending_actions WHERE id = ?').get(id)
  }

  findPending(groupJid, memberJid, action) {
    return this.db
      .prepare(
        "SELECT * FROM pending_actions WHERE group_jid = ? AND member_jid = ? AND action = ? AND status = 'pending' LIMIT 1"
      )
      .get(groupJid, memberJid, action)
  }

  listPending() {
    return this.db
      .prepare("SELECT * FROM pending_actions WHERE status = 'pending' ORDER BY id ASC")
      .all()
  }

  resolvePending(id, status, at = nowSec()) {
    return Number(
      this.db
        .prepare('UPDATE pending_actions SET status = ?, resolved_at = ? WHERE id = ? AND status = ?')
        .run(status, at, id, 'pending').changes
    )
  }

  // ---------- key/value ----------

  getKV(key) {
    const row = this.db.prepare('SELECT v FROM kv WHERE k = ?').get(key)
    return row ? row.v : null
  }

  setKV(key, value) {
    this.db
      .prepare('INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v')
      .run(key, String(value))
  }

  deleteKV(key) {
    this.db.prepare('DELETE FROM kv WHERE k = ?').run(key)
  }

  // ---------- ringkasan metadata grup WhatsApp (cache dashboard) ----------

  setGroupSummary(chatJid, summary) {
    if (!chatJid || !summary || typeof summary !== 'object') return false
    this.setKV(`wa_group_summary:${chatJid}`, JSON.stringify(summary))
    return true
  }

  getGroupSummary(chatJid) {
    if (!chatJid) return null
    const raw = this.getKV(`wa_group_summary:${chatJid}`)
    if (!raw) return null
    try {
      const data = JSON.parse(raw)
      return data && typeof data === 'object' ? data : null
    } catch {
      return null
    }
  }

  listGroupSummaries() {
    const rows = this.db
      .prepare("SELECT k, v FROM kv WHERE k LIKE 'wa_group_summary:%'")
      .all()
    const out = {}
    for (const row of rows) {
      try {
        const data = JSON.parse(row.v)
        if (data && typeof data === 'object') {
          out[String(row.k).slice('wa_group_summary:'.length)] = data
        }
      } catch {
        // abaikan baris cache rusak
      }
    }
    return out
  }

  setGroupMetadata(chatJid, metadata) {
    if (!chatJid || !metadata || typeof metadata !== 'object') return false
    this.setKV(`wa_group_meta:${chatJid}`, JSON.stringify(metadata))
    return true
  }

  getGroupMetadata(chatJid) {
    if (!chatJid) return null
    const raw = this.getKV(`wa_group_meta:${chatJid}`)
    if (!raw) return null
    try {
      const data = JSON.parse(raw)
      return data && typeof data === 'object' ? data : null
    } catch {
      return null
    }
  }

  // ---------- memori percakapan ----------

  #episodeIdsForMemories(memoryIds) {
    if (!memoryIds.length) return []
    const ids = new Set()
    for (let i = 0; i < memoryIds.length; i += 500) {
      const chunk = memoryIds.slice(i, i + 500)
      const placeholders = chunk.map(() => '?').join(', ')
      const rows = this.db
        .prepare(`SELECT DISTINCT episode_id FROM episodic_sources WHERE memory_id IN (${placeholders})`)
        .all(...chunk)
      for (const row of rows) ids.add(Number(row.episode_id))
    }
    return [...ids]
  }

  #deleteEpisodeSourcesForMemories(memoryIds) {
    if (!memoryIds.length) return
    for (let i = 0; i < memoryIds.length; i += 500) {
      const chunk = memoryIds.slice(i, i + 500)
      const placeholders = chunk.map(() => '?').join(', ')
      this.db
        .prepare(`DELETE FROM episodic_sources WHERE memory_id IN (${placeholders})`)
        .run(...chunk)
    }
  }

  /**
   * Samakan source_memory_ids dengan tabel sumber; hapus episode yatim.
   * Harus dipanggil di dalam transaksi yang sudah berjalan.
   */
  #syncEpisodes(episodeIds = null) {
    const ids = episodeIds
      ? [...new Set(episodeIds.map(Number).filter(Number.isInteger))]
      : this.db
          .prepare('SELECT id FROM episodic_memory')
          .all()
          .map((row) => Number(row.id))
    let removed = 0
    for (const id of ids) {
      const episode = this.db
        .prepare('SELECT id, source_memory_ids FROM episodic_memory WHERE id = ?')
        .get(id)
      if (!episode) continue
      const remaining = this.db
        .prepare('SELECT memory_id FROM episodic_sources WHERE episode_id = ? ORDER BY memory_id ASC')
        .all(id)
        .map((row) => Number(row.memory_id))
      if (!remaining.length) {
        this.db.prepare('DELETE FROM episodic_memory WHERE id = ?').run(id)
        removed += 1
        continue
      }
      let current = []
      try {
        const parsed = JSON.parse(episode.source_memory_ids || '[]')
        if (Array.isArray(parsed)) current = parsed.map(Number).filter(Number.isFinite)
      } catch {
        current = []
      }
      if (JSON.stringify(current) !== JSON.stringify(remaining)) {
        this.db
          .prepare('UPDATE episodic_memory SET source_memory_ids = ? WHERE id = ?')
          .run(JSON.stringify(remaining), id)
      }
    }
    return removed
  }

  appendMemory({
    chatJid,
    role,
    name = null,
    content,
    senderJid = null,
    sender_jid = undefined,
    messageId = null,
    message_id = undefined,
    keep = 200,
    at = nowSec()
  }) {
    const sender = sender_jid !== undefined ? sender_jid : senderJid
    const normalizedSender = sender == null || sender === '' ? null : String(sender)
    const message = message_id !== undefined ? message_id : messageId
    const normalizedMessageId = message == null || message === '' ? null : String(message)

    // Deduplikasi hanya berdasarkan ID pesan WhatsApp. Pesan identik yang
    // dikirim ulang secara sengaja (tanpa ID atau ID berbeda) tetap disimpan.
    if (normalizedMessageId) {
      const existing = this.db
        .prepare('SELECT id FROM chat_memory WHERE chat_jid = ? AND message_id = ? LIMIT 1')
        .get(chatJid, normalizedMessageId)
      if (existing) return false
    }

    const maxKeep = Math.max(1, Number(keep) || 200)
    this.db.exec('BEGIN IMMEDIATE')
    try {
      this.db
        .prepare(
          'INSERT INTO chat_memory (chat_jid, role, name, content, sender_jid, message_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
        )
        .run(chatJid, role, name, content, normalizedSender, normalizedMessageId, at)

      // Batasi riwayat per chat agar database tidak tumbuh tanpa batas.
      const outdated = this.db
        .prepare('SELECT id FROM chat_memory WHERE chat_jid = ? ORDER BY id DESC LIMIT -1 OFFSET ?')
        .all(chatJid, maxKeep)
        .map((row) => Number(row.id))
      if (outdated.length) {
        const episodeIds = this.#episodeIdsForMemories(outdated)
        const placeholders = outdated.map(() => '?').join(', ')
        const topicIds = this.db
          .prepare(
            `SELECT DISTINCT topic_id FROM group_topic_sources WHERE memory_id IN (${placeholders})`
          )
          .all(...outdated)
          .map((row) => Number(row.topic_id))
        this.#deleteEpisodeSourcesForMemories(outdated)
        this.db.prepare(`DELETE FROM chat_memory WHERE id IN (${placeholders})`).run(...outdated)
        this.#syncEpisodes(episodeIds)
        if (topicIds.length) this.#cleanupOrphanGroupTopics(topicIds)
      }
      this.db.exec('COMMIT')
    } catch (error) {
      this.#rollback()
      if (normalizedMessageId && /UNIQUE constraint failed/i.test(error.message)) return false
      throw error
    }
    return true
  }

  hasMemoryMessageId(chatJid, messageId) {
    if (messageId == null || messageId === '') return false
    const row = this.db
      .prepare('SELECT id FROM chat_memory WHERE chat_jid = ? AND message_id = ? LIMIT 1')
      .get(chatJid, String(messageId))
    return Boolean(row)
  }

  recentMemory(chatJid, limit = 40) {
    const rows = this.db
      .prepare(
        'SELECT id, chat_jid, role, name, content, sender_jid, message_id, created_at FROM chat_memory WHERE chat_jid = ? ORDER BY id DESC LIMIT ?'
      )
      .all(chatJid, limit)
    return rows.reverse()
  }

  memoryAfter(chatJid, afterId = 0, limit = 60) {
    return this.db
      .prepare(
        'SELECT id, chat_jid, role, name, content, sender_jid, message_id, created_at FROM chat_memory WHERE chat_jid = ? AND id > ? ORDER BY id ASC LIMIT ?'
      )
      .all(chatJid, afterId, limit)
  }

  getMemoryById(id) {
    const memoryId = Number(id)
    if (!Number.isInteger(memoryId) || memoryId <= 0) return undefined
    return this.db
      .prepare(
        'SELECT id, chat_jid, role, name, content, sender_jid, message_id, created_at FROM chat_memory WHERE id = ?'
      )
      .get(memoryId)
  }

  getMemoriesByIds(ids = []) {
    const clean = [
      ...new Set(ids.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0))
    ]
    if (!clean.length) return []
    const placeholders = clean.map(() => '?').join(', ')
    return this.db
      .prepare(
        `SELECT id, chat_jid, role, name, content, sender_jid, message_id, created_at FROM chat_memory WHERE id IN (${placeholders}) ORDER BY id ASC`
      )
      .all(...clean)
  }

  latestMemoryId(chatJid) {
    const row = this.db.prepare('SELECT MAX(id) AS id FROM chat_memory WHERE chat_jid = ?').get(chatJid)
    return Number(row?.id || 0)
  }

  countMemoriesAfter(chatJid, afterId = 0) {
    const row = this.db
      .prepare('SELECT COUNT(*) AS n FROM chat_memory WHERE chat_jid = ? AND id > ?')
      .get(chatJid, Number(afterId) || 0)
    return Number(row?.n || 0)
  }

  memberMemoriesAfter(chatJid, memberJid, afterId = 0, limit = 50) {
    const max = Math.max(1, Math.min(200, Number(limit) || 50))
    return this.db
      .prepare(
        `SELECT id, chat_jid, role, name, content, sender_jid, message_id, created_at
         FROM chat_memory
         WHERE chat_jid = ? AND LOWER(sender_jid) = LOWER(?) AND role != 'assistant' AND id > ?
         ORDER BY id ASC LIMIT ?`
      )
      .all(chatJid, String(memberJid ?? ''), Number(afterId) || 0, max)
  }

  countMemberMemoriesAfter(chatJid, memberJid, afterId = 0) {
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS n FROM chat_memory
         WHERE chat_jid = ? AND LOWER(sender_jid) = LOWER(?) AND role != 'assistant' AND id > ?`
      )
      .get(chatJid, String(memberJid ?? ''), Number(afterId) || 0)
    return Number(row?.n || 0)
  }

  latestMemberMemoryId(chatJid, memberJid) {
    const row = this.db
      .prepare(
        `SELECT MAX(id) AS id FROM chat_memory
         WHERE chat_jid = ? AND LOWER(sender_jid) = LOWER(?) AND role != 'assistant'`
      )
      .get(chatJid, String(memberJid ?? ''))
    return Number(row?.id || 0)
  }

  listRecentChatJids(sinceSec = 0, limit = 20) {
    const max = Math.max(1, Math.min(200, Number(limit) || 20))
    return this.db
      .prepare(
        `SELECT DISTINCT chat_jid FROM (
           SELECT chat_jid FROM chat_memory WHERE created_at >= ?
           UNION
           SELECT chat_jid FROM goals WHERE status = 'active'
         ) ORDER BY chat_jid ASC LIMIT ?`
      )
      .all(Number(sinceSec) || 0, max)
      .map((row) => row.chat_jid)
  }

  clearMemory(chatJid) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const memoryIds = this.db
        .prepare('SELECT id FROM chat_memory WHERE chat_jid = ?')
        .all(chatJid)
        .map((row) => Number(row.id))
      const episodeIds = new Set([
        ...this.#episodeIdsForMemories(memoryIds),
        ...this.db
          .prepare('SELECT id FROM episodic_memory WHERE chat_jid = ?')
          .all(chatJid)
          .map((row) => Number(row.id))
      ])
      // Episode milik chat ini selalu ikut terhapus; sumber episode chat lain
      // yang menunjuk pesan chat ini dibersihkan juga.
      this.db.prepare('DELETE FROM episodic_memory WHERE chat_jid = ?').run(chatJid)
      this.#deleteEpisodeSourcesForMemories(memoryIds)
      const topicIds = this.db
        .prepare('SELECT id FROM group_topics WHERE chat_jid = ?')
        .all(chatJid)
        .map((row) => Number(row.id))
      const changes = Number(
        this.db.prepare('DELETE FROM chat_memory WHERE chat_jid = ?').run(chatJid).changes
      )
      this.#syncEpisodes([...episodeIds])
      if (topicIds.length) this.#cleanupOrphanGroupTopics(topicIds)
      this.db.exec('COMMIT')
      return changes
    } catch (error) {
      try {
        this.db.exec('ROLLBACK')
      } catch {
        // Abaikan rollback ganda; error asli tetap dilempar.
      }
      throw error
    }
  }

  memoryCount(chatJid) {
    const row = this.db.prepare('SELECT COUNT(*) AS n FROM chat_memory WHERE chat_jid = ?').get(chatJid)
    return Number(row?.n || 0)
  }

  // ---------- episodic memory ----------

  #hydrateEpisode(row) {
    if (!row) return undefined
    const episodeId = Number(row.id)
    const participants = this.db
      .prepare('SELECT participant FROM episodic_participants WHERE episode_id = ? ORDER BY participant ASC')
      .all(episodeId)
      .map((entry) => entry.participant)
    const sourceMemoryIds = this.db
      .prepare('SELECT memory_id FROM episodic_sources WHERE episode_id = ? ORDER BY memory_id ASC')
      .all(episodeId)
      .map((entry) => Number(entry.memory_id))
    return {
      id: episodeId,
      chat_jid: row.chat_jid,
      event_type: row.event_type,
      topic: row.topic ?? null,
      description: row.description,
      participants,
      importance: Number(row.importance),
      confidence: Number(row.confidence),
      occurred_at: Number(row.occurred_at),
      created_at: Number(row.created_at),
      source_memory_ids: sourceMemoryIds
    }
  }

  #rollback() {
    try {
      this.db.exec('ROLLBACK')
    } catch {
      // Transaksi mungkin sudah tidak aktif; error asli tetap dilempar.
    }
  }

  #cleanupOrphanGroupTopics(topicIds = null) {
    const ids =
      topicIds && topicIds.length
        ? [...new Set(topicIds.map(Number).filter(Number.isInteger))]
        : this.db
            .prepare('SELECT id FROM group_topics')
            .all()
            .map((row) => Number(row.id))
    let removed = 0
    for (const id of ids) {
      const hasSource = this.db
        .prepare('SELECT 1 FROM group_topic_sources WHERE topic_id = ? LIMIT 1')
        .get(id)
      if (!hasSource) {
        removed += Number(
          this.db.prepare('DELETE FROM group_topics WHERE id = ?').run(id).changes
        )
      }
    }
    return removed
  }

  getEpisode(id) {
    return this.#hydrateEpisode(
      this.db.prepare('SELECT * FROM episodic_memory WHERE id = ?').get(id)
    )
  }

  findEpisodeByDedupeKey(dedupeKey) {
    return this.#hydrateEpisode(
      this.db.prepare('SELECT * FROM episodic_memory WHERE dedupe_key = ?').get(dedupeKey)
    )
  }

  insertEpisode({
    chatJid,
    eventType,
    topic = null,
    description,
    participants = [],
    importance = 0.5,
    confidence = 0.5,
    occurredAt,
    createdAt,
    sourceMemoryIds = [],
    dedupeKey
  }) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = this.db
        .prepare(
          `INSERT INTO episodic_memory
            (chat_jid, event_type, topic, description, participants, importance, confidence, occurred_at, created_at, source_memory_ids, dedupe_key)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          chatJid,
          eventType,
          topic,
          description,
          JSON.stringify(participants),
          importance,
          confidence,
          occurredAt,
          createdAt,
          JSON.stringify(sourceMemoryIds),
          dedupeKey
        )
      const id = Number(result.lastInsertRowid)
      const addParticipant = this.db.prepare(
        'INSERT INTO episodic_participants (episode_id, participant) VALUES (?, ?)'
      )
      for (const participant of participants) addParticipant.run(id, participant)
      const addEpisodeMember = this.db.prepare(
        'INSERT OR IGNORE INTO episode_members (episode_id, chat_jid, member_jid, created_at) VALUES (?, ?, ?, ?)'
      )
      for (const participant of participants) addEpisodeMember.run(id, chatJid, participant, createdAt)
      const addSource = this.db.prepare(
        'INSERT INTO episodic_sources (episode_id, memory_id) VALUES (?, ?)'
      )
      for (const memoryId of sourceMemoryIds) addSource.run(id, memoryId)
      this.db.exec('COMMIT')
      return this.getEpisode(id)
    } catch (error) {
      this.#rollback()
      throw error
    }
  }

  addEpisodeSources(episodeId, memoryIds = []) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const exists = this.db.prepare('SELECT id FROM episodic_memory WHERE id = ?').get(episodeId)
      if (!exists) {
        this.db.exec('COMMIT')
        return undefined
      }
      const addSource = this.db.prepare(
        'INSERT OR IGNORE INTO episodic_sources (episode_id, memory_id) VALUES (?, ?)'
      )
      for (const memoryId of memoryIds) addSource.run(episodeId, memoryId)
      const remaining = this.db
        .prepare('SELECT memory_id FROM episodic_sources WHERE episode_id = ? ORDER BY memory_id ASC')
        .all(episodeId)
        .map((row) => Number(row.memory_id))
      this.db
        .prepare('UPDATE episodic_memory SET source_memory_ids = ? WHERE id = ?')
        .run(JSON.stringify(remaining), episodeId)
      this.db.exec('COMMIT')
      return this.getEpisode(episodeId)
    } catch (error) {
      this.#rollback()
      throw error
    }
  }

  listEpisodes({
    chatJid,
    participants = [],
    eventType = null,
    eventTypes = null,
    from = null,
    to = null,
    limit = 500,
    offset = 0
  } = {}) {
    if (!chatJid) throw new Error('chatJid wajib diisi untuk listEpisodes')
    const where = ['e.chat_jid = ?']
    const params = [chatJid]
    const types = [
      ...new Set(
        [
          ...(Array.isArray(eventTypes) ? eventTypes : []),
          ...(eventType ? [eventType] : [])
        ].filter(Boolean)
      )
    ]
    if (types.length) {
      where.push(`e.event_type IN (${types.map(() => '?').join(', ')})`)
      params.push(...types)
    }
    const filteredParticipants = [
      ...new Set((Array.isArray(participants) ? participants : []).filter(Boolean))
    ]
    if (filteredParticipants.length) {
      where.push(
        `EXISTS (SELECT 1 FROM episodic_participants p WHERE p.episode_id = e.id AND LOWER(p.participant) IN (${filteredParticipants.map(() => '?').join(', ')}))`
      )
      params.push(...filteredParticipants.map((value) => value.toLowerCase()))
    }
    if (from != null) {
      where.push('e.occurred_at >= ?')
      params.push(from)
    }
    if (to != null) {
      where.push('e.occurred_at <= ?')
      params.push(to)
    }
    const max = Math.max(1, Math.min(1000, Number(limit) || 500))
    const skip = Math.max(0, Number(offset) || 0)
    const rows = this.db
      .prepare(
        `SELECT e.* FROM episodic_memory e WHERE ${where.join(' AND ')}
         ORDER BY e.occurred_at DESC, e.id DESC LIMIT ? OFFSET ?`
      )
      .all(...params, max, skip)
    return rows.map((row) => this.#hydrateEpisode(row))
  }

  countEpisodes(chatJid) {
    const row = this.db
      .prepare('SELECT COUNT(*) AS n FROM episodic_memory WHERE chat_jid = ?')
      .get(chatJid)
    return Number(row?.n || 0)
  }

  deleteEpisode(id) {
    return Number(this.db.prepare('DELETE FROM episodic_memory WHERE id = ?').run(id).changes)
  }

  deleteEpisodesForChat(chatJid) {
    return Number(
      this.db.prepare('DELETE FROM episodic_memory WHERE chat_jid = ?').run(chatJid).changes
    )
  }

  // ---------- social intelligence: relationships ----------

  getRelationship(chatJid, memberA, memberB, relationType) {
    return this.db
      .prepare(
        'SELECT * FROM member_relationships WHERE chat_jid = ? AND member_a = ? AND member_b = ? AND relation_type = ?'
      )
      .get(chatJid, memberA, memberB, relationType)
  }

  saveRelationship({
    chatJid,
    memberA,
    memberB,
    relationType,
    description = null,
    source = 'explicit',
    evidenceCount = 1,
    confidence = 0.5,
    importance = 0.5,
    firstSeenAt,
    lastSeenAt,
    updatedAt
  }) {
    this.db
      .prepare(
        `INSERT INTO member_relationships
          (chat_jid, member_a, member_b, relation_type, description, source, evidence_count, confidence, importance, first_seen_at, last_seen_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(chat_jid, member_a, member_b, relation_type) DO UPDATE SET
           description = excluded.description,
           source = excluded.source,
           evidence_count = excluded.evidence_count,
           confidence = excluded.confidence,
           importance = excluded.importance,
           last_seen_at = excluded.last_seen_at,
           updated_at = excluded.updated_at`
      )
      .run(
        chatJid,
        memberA,
        memberB,
        relationType,
        description,
        source,
        evidenceCount,
        confidence,
        importance,
        firstSeenAt,
        lastSeenAt,
        updatedAt
      )
    return this.getRelationship(chatJid, memberA, memberB, relationType)
  }

  listRelationships({
    chatJid,
    members = [],
    includeObserved = true,
    minEvidence = 1,
    limit = 100
  } = {}) {
    if (!chatJid) throw new Error('chatJid wajib diisi untuk listRelationships')
    const where = ['chat_jid = ?', 'evidence_count >= ?']
    const params = [chatJid, Math.max(1, Number(minEvidence) || 1)]
    const cleanedMembers = [...new Set((members || []).map((value) => String(value ?? '').trim()).filter(Boolean))]
    if (cleanedMembers.length) {
      const clause = cleanedMembers
        .map(() => '(LOWER(member_a) = LOWER(?) OR LOWER(member_b) = LOWER(?))')
        .join(' OR ')
      where.push(`(${clause})`)
      for (const member of cleanedMembers) params.push(member, member)
    }
    if (!includeObserved) where.push("source != 'observed'")
    const max = Math.max(1, Math.min(500, Number(limit) || 100))
    return this.db
      .prepare(
        `SELECT * FROM member_relationships WHERE ${where.join(' AND ')}
         ORDER BY CASE WHEN source = 'explicit' THEN 0 ELSE 1 END, confidence DESC, evidence_count DESC, last_seen_at DESC, id ASC
         LIMIT ?`
      )
      .all(...params, max)
  }

  deleteRelationship(id) {
    return Number(this.db.prepare('DELETE FROM member_relationships WHERE id = ?').run(id).changes)
  }

  deleteRelationshipsForChat(chatJid) {
    return Number(
      this.db.prepare('DELETE FROM member_relationships WHERE chat_jid = ?').run(chatJid).changes
    )
  }

  deleteRelationshipsForMember(chatJid, memberJid) {
    return Number(
      this.db
        .prepare(
          'DELETE FROM member_relationships WHERE chat_jid = ? AND (LOWER(member_a) = LOWER(?) OR LOWER(member_b) = LOWER(?))'
        )
        .run(chatJid, memberJid, memberJid).changes
    )
  }

  // ---------- social intelligence: episode members ----------

  addEpisodeMember({ episodeId, chatJid, memberJid, at = nowSec() }) {
    return Number(
      this.db
        .prepare(
          'INSERT OR IGNORE INTO episode_members (episode_id, chat_jid, member_jid, created_at) VALUES (?, ?, ?, ?)'
        )
        .run(episodeId, chatJid, memberJid, at).changes
    )
  }

  listEpisodeMembers(episodeId) {
    return this.db
      .prepare('SELECT member_jid FROM episode_members WHERE episode_id = ? ORDER BY member_jid ASC')
      .all(episodeId)
      .map((row) => row.member_jid)
  }

  listEpisodesForMember(chatJid, memberJid, limit = 20) {
    const max = Math.max(1, Math.min(200, Number(limit) || 20))
    return this.db
      .prepare(
        `SELECT em.episode_id AS episode_id
         FROM episode_members em
         JOIN episodic_memory e ON e.id = em.episode_id
         WHERE em.chat_jid = ? AND LOWER(em.member_jid) = LOWER(?)
         ORDER BY e.occurred_at DESC, e.id DESC
         LIMIT ?`
      )
      .all(chatJid, String(memberJid ?? ''), max)
      .map((row) => Number(row.episode_id))
  }

  deleteEpisodeMembersForChat(chatJid) {
    return Number(
      this.db.prepare('DELETE FROM episode_members WHERE chat_jid = ?').run(chatJid).changes
    )
  }

  deleteEpisodeMembersForMember(chatJid, memberJid) {
    return Number(
      this.db
        .prepare('DELETE FROM episode_members WHERE chat_jid = ? AND LOWER(member_jid) = LOWER(?)')
        .run(chatJid, String(memberJid ?? '')).changes
    )
  }

  // ---------- social intelligence: interaction patterns ----------

  getInteractionPattern(chatJid, memberJid, patternType, topic = '') {
    return this.db
      .prepare(
        'SELECT * FROM interaction_patterns WHERE chat_jid = ? AND member_jid = ? AND pattern_type = ? AND topic = ?'
      )
      .get(chatJid, memberJid, patternType, topic)
  }

  saveInteractionPattern({
    chatJid,
    memberJid,
    patternType,
    topic = '',
    description = null,
    count = 1,
    confidence = 0.5,
    importance = 0.5,
    firstSeenAt,
    lastSeenAt,
    updatedAt
  }) {
    this.db
      .prepare(
        `INSERT INTO interaction_patterns
          (chat_jid, member_jid, pattern_type, topic, description, count, confidence, importance, first_seen_at, last_seen_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(chat_jid, member_jid, pattern_type, topic) DO UPDATE SET
           description = excluded.description,
           count = excluded.count,
           confidence = excluded.confidence,
           importance = excluded.importance,
           last_seen_at = excluded.last_seen_at,
           updated_at = excluded.updated_at`
      )
      .run(
        chatJid,
        memberJid,
        patternType,
        topic,
        description,
        count,
        confidence,
        importance,
        firstSeenAt,
        lastSeenAt,
        updatedAt
      )
    return this.getInteractionPattern(chatJid, memberJid, patternType, topic)
  }

  listInteractionPatterns({
    chatJid,
    memberJid = null,
    patternType = null,
    topic = null,
    minCount = 1,
    limit = 100
  } = {}) {
    if (!chatJid) throw new Error('chatJid wajib diisi untuk listInteractionPatterns')
    const where = ['chat_jid = ?', 'count >= ?']
    const params = [chatJid, Math.max(1, Number(minCount) || 1)]
    if (memberJid) {
      where.push('member_jid = ?')
      params.push(memberJid)
    }
    if (patternType) {
      where.push('pattern_type = ?')
      params.push(patternType)
    }
    if (topic != null) {
      where.push('topic = ?')
      params.push(topic)
    }
    const max = Math.max(1, Math.min(500, Number(limit) || 100))
    return this.db
      .prepare(
        `SELECT * FROM interaction_patterns WHERE ${where.join(' AND ')}
         ORDER BY count DESC, last_seen_at DESC, id ASC LIMIT ?`
      )
      .all(...params, max)
  }

  deleteInteractionPattern(id) {
    return Number(this.db.prepare('DELETE FROM interaction_patterns WHERE id = ?').run(id).changes)
  }

  deleteInteractionPatternsForMember(chatJid, memberJid) {
    return Number(
      this.db
        .prepare('DELETE FROM interaction_patterns WHERE chat_jid = ? AND member_jid = ?')
        .run(chatJid, memberJid).changes
    )
  }

  deleteInteractionPatternsForChat(chatJid) {
    return Number(
      this.db.prepare('DELETE FROM interaction_patterns WHERE chat_jid = ?').run(chatJid).changes
    )
  }

  // ---------- social intelligence: boundaries ----------

  getBoundary(chatJid, memberJid, boundaryType, subject) {
    return this.db
      .prepare(
        'SELECT * FROM member_boundaries WHERE chat_jid = ? AND member_jid = ? AND boundary_type = ? AND subject = ?'
      )
      .get(chatJid, memberJid, boundaryType, subject)
  }

  saveBoundary({
    chatJid,
    memberJid,
    boundaryType = 'topic',
    subject,
    action = 'avoid',
    detail = null,
    source = 'explicit',
    confidence = 1,
    provenance = null,
    sourceMessageId = null,
    evidenceCount = 1,
    lastSeenAt = null,
    expiresAt = null,
    createdAt,
    updatedAt
  }) {
    this.db
      .prepare(
        `INSERT INTO member_boundaries
          (chat_jid, member_jid, boundary_type, subject, action, detail, source, confidence, provenance, source_message_id, evidence_count, last_seen_at, expires_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(chat_jid, member_jid, boundary_type, subject) DO UPDATE SET
           action = excluded.action,
           detail = excluded.detail,
           source = excluded.source,
           confidence = excluded.confidence,
           provenance = excluded.provenance,
           source_message_id = excluded.source_message_id,
           evidence_count = excluded.evidence_count,
           last_seen_at = excluded.last_seen_at,
           expires_at = excluded.expires_at,
           updated_at = excluded.updated_at`
      )
      .run(
        chatJid,
        memberJid,
        boundaryType,
        subject,
        action,
        detail,
        source,
        confidence,
        provenance,
        sourceMessageId,
        evidenceCount,
        lastSeenAt ?? updatedAt,
        expiresAt,
        createdAt,
        updatedAt
      )
    return this.getBoundary(chatJid, memberJid, boundaryType, subject)
  }

  listBoundaries({ chatJid, memberJid = null, boundaryType = null, limit = 100 } = {}) {
    if (!chatJid) throw new Error('chatJid wajib diisi untuk listBoundaries')
    const where = ['chat_jid = ?']
    const params = [chatJid]
    if (memberJid) {
      where.push('member_jid = ?')
      params.push(memberJid)
    }
    if (boundaryType) {
      where.push('boundary_type = ?')
      params.push(boundaryType)
    }
    const max = Math.max(1, Math.min(500, Number(limit) || 100))
    return this.db
      .prepare(
        `SELECT * FROM member_boundaries WHERE ${where.join(' AND ')}
         ORDER BY CASE WHEN source = 'explicit' THEN 0 ELSE 1 END, CASE WHEN action = 'prefer' THEN 1 ELSE 0 END, updated_at DESC, id ASC
         LIMIT ?`
      )
      .all(...params, max)
  }

  deleteBoundary(id) {
    return Number(this.db.prepare('DELETE FROM member_boundaries WHERE id = ?').run(id).changes)
  }

  deleteBoundaryBy({ chatJid, memberJid, boundaryType, subject }) {
    return Number(
      this.db
        .prepare(
          'DELETE FROM member_boundaries WHERE chat_jid = ? AND member_jid = ? AND boundary_type = ? AND subject = ?'
        )
        .run(chatJid, memberJid, boundaryType, subject).changes
    )
  }

  deleteBoundaryBySubject(chatJid, memberJid, subject) {
    return Number(
      this.db
        .prepare(
          'DELETE FROM member_boundaries WHERE chat_jid = ? AND member_jid = ? AND subject = ?'
        )
        .run(chatJid, memberJid, subject).changes
    )
  }

  deleteBoundariesForMember(chatJid, memberJid) {
    return Number(
      this.db
        .prepare('DELETE FROM member_boundaries WHERE chat_jid = ? AND member_jid = ?')
        .run(chatJid, memberJid).changes
    )
  }

  deleteBoundariesForChat(chatJid) {
    return Number(
      this.db.prepare('DELETE FROM member_boundaries WHERE chat_jid = ?').run(chatJid).changes
    )
  }

  // ---------- social intelligence: conversation continuity ----------

  getContinuity(chatJid, memberJid) {
    return this.db
      .prepare('SELECT * FROM conversation_continuity WHERE chat_jid = ? AND member_jid = ?')
      .get(chatJid, memberJid)
  }

  saveContinuity({
    chatJid,
    memberJid,
    lastTopic = null,
    previousTopic = null,
    lastTopicAt = null,
    lastMessageAt = null,
    updatedAt
  }) {
    this.db
      .prepare(
        `INSERT INTO conversation_continuity
          (chat_jid, member_jid, last_topic, previous_topic, last_topic_at, last_message_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(chat_jid, member_jid) DO UPDATE SET
           last_topic = excluded.last_topic,
           previous_topic = excluded.previous_topic,
           last_topic_at = excluded.last_topic_at,
           last_message_at = excluded.last_message_at,
           updated_at = excluded.updated_at`
      )
      .run(chatJid, memberJid, lastTopic, previousTopic, lastTopicAt, lastMessageAt, updatedAt)
    return this.getContinuity(chatJid, memberJid)
  }

  listContinuity(chatJid, limit = 100) {
    if (!chatJid) throw new Error('chatJid wajib diisi untuk listContinuity')
    const max = Math.max(1, Math.min(500, Number(limit) || 100))
    return this.db
      .prepare(
        'SELECT * FROM conversation_continuity WHERE chat_jid = ? ORDER BY updated_at DESC, member_jid ASC LIMIT ?'
      )
      .all(chatJid, max)
  }

  deleteContinuity(chatJid, memberJid) {
    return Number(
      this.db
        .prepare('DELETE FROM conversation_continuity WHERE chat_jid = ? AND member_jid = ?')
        .run(chatJid, memberJid).changes
    )
  }

  deleteContinuityForChat(chatJid) {
    return Number(
      this.db.prepare('DELETE FROM conversation_continuity WHERE chat_jid = ?').run(chatJid).changes
    )
  }

  // ---------- cognitive engine: goals ----------

  insertGoal({
    chatJid,
    memberJid = null,
    goalType = 'conversation',
    description,
    status = 'active',
    episodeId = null,
    dedupeKey,
    expiresAt,
    at = nowSec()
  }) {
    const result = this.db
      .prepare(
        `INSERT INTO goals
          (chat_jid, member_jid, goal_type, description, status, episode_id, dedupe_key, created_at, updated_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        chatJid,
        memberJid,
        goalType,
        description,
        status,
        episodeId,
        dedupeKey,
        at,
        at,
        expiresAt
      )
    return this.getGoal(Number(result.lastInsertRowid))
  }

  getGoal(id) {
    return this.db.prepare('SELECT * FROM goals WHERE id = ?').get(id)
  }

  findGoalByDedupe(chatJid, dedupeKey) {
    return this.db
      .prepare('SELECT * FROM goals WHERE chat_jid = ? AND dedupe_key = ?')
      .get(chatJid, dedupeKey)
  }

  updateGoal(id, patch = {}) {
    const columns = {
      description: 'description',
      status: 'status',
      episode_id: 'episode_id',
      expires_at: 'expires_at',
      completed_at: 'completed_at',
      cancelled_at: 'cancelled_at',
      updated_at: 'updated_at'
    }
    const sets = []
    const values = []
    for (const [key, column] of Object.entries(columns)) {
      if (Object.prototype.hasOwnProperty.call(patch, key)) {
        sets.push(`${column} = ?`)
        values.push(patch[key])
      }
    }
    if (!sets.length) return 0
    return Number(
      this.db
        .prepare(`UPDATE goals SET ${sets.join(', ')} WHERE id = ?`)
        .run(...values, id).changes
    )
  }

  listGoals({
    chatJid,
    memberJid = null,
    includeShared = false,
    status = null,
    limit = 50
  } = {}) {
    if (!chatJid) throw new Error('chatJid wajib diisi untuk listGoals')
    const where = ['chat_jid = ?']
    const params = [chatJid]
    if (memberJid) {
      where.push(includeShared ? '(member_jid = ? OR member_jid IS NULL)' : 'member_jid = ?')
      params.push(memberJid)
    }
    if (status) {
      where.push('status = ?')
      params.push(status)
    }
    const max = Math.max(1, Math.min(500, Number(limit) || 50))
    return this.db
      .prepare(
        `SELECT * FROM goals WHERE ${where.join(' AND ')}
         ORDER BY updated_at DESC, id DESC LIMIT ?`
      )
      .all(...params, max)
  }

  expireGoals(at = nowSec()) {
    return Number(
      this.db
        .prepare("UPDATE goals SET status = 'expired', updated_at = ? WHERE status = 'active' AND expires_at <= ?")
        .run(at, at).changes
    )
  }

  deleteGoal(id) {
    return Number(this.db.prepare('DELETE FROM goals WHERE id = ?').run(id).changes)
  }

  deleteGoalsForChat(chatJid) {
    return Number(this.db.prepare('DELETE FROM goals WHERE chat_jid = ?').run(chatJid).changes)
  }

  // ---------- cognitive engine: decisions ----------

  insertCognitiveDecision({
    chatJid,
    memberJid = null,
    intent,
    action,
    confidence = 0.5,
    reason = null,
    requiresApproval = false,
    toolName = null,
    planJson = null,
    createdAt = nowSec()
  }) {
    const result = this.db
      .prepare(
        `INSERT INTO cognitive_decisions
          (chat_jid, member_jid, intent, action, confidence, reason, requires_approval, tool_name, plan_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        chatJid,
        memberJid,
        intent,
        action,
        confidence,
        reason,
        requiresApproval ? 1 : 0,
        toolName,
        planJson,
        createdAt
      )
    return this.getCognitiveDecision(Number(result.lastInsertRowid))
  }

  getCognitiveDecision(id) {
    return this.db.prepare('SELECT * FROM cognitive_decisions WHERE id = ?').get(id)
  }

  listCognitiveDecisions({ chatJid, memberJid = null, limit = 50 } = {}) {
    if (!chatJid) throw new Error('chatJid wajib diisi untuk listCognitiveDecisions')
    const where = ['chat_jid = ?']
    const params = [chatJid]
    if (memberJid) {
      where.push('member_jid = ?')
      params.push(memberJid)
    }
    const max = Math.max(1, Math.min(500, Number(limit) || 50))
    return this.db
      .prepare(
        `SELECT * FROM cognitive_decisions WHERE ${where.join(' AND ')}
         ORDER BY created_at DESC, id DESC LIMIT ?`
      )
      .all(...params, max)
  }

  deleteCognitiveDecisionsForChat(chatJid) {
    return Number(
      this.db.prepare('DELETE FROM cognitive_decisions WHERE chat_jid = ?').run(chatJid).changes
    )
  }

  // ---------- cognitive engine: reflections ----------

  #hydrateReflection(row) {
    if (!row) return undefined
    let issues = []
    try {
      const parsed = JSON.parse(row.issues || '[]')
      if (Array.isArray(parsed)) issues = parsed.map((item) => String(item))
    } catch {
      issues = []
    }
    let episodesUsed = []
    try {
      const parsed = JSON.parse(row.episodes_used || '[]')
      if (Array.isArray(parsed)) episodesUsed = parsed.map((item) => Number(item)).filter(Number.isFinite)
    } catch {
      episodesUsed = []
    }
    return { ...row, issues, episodes_used: episodesUsed }
  }

  insertReflection({
    chatJid,
    memberJid = null,
    decisionId = null,
    goalId = null,
    action,
    success = false,
    issues = [],
    summary,
    episodesUsed = [],
    confidenceBefore = null,
    confidenceAfter = null,
    at = nowSec()
  }) {
    const result = this.db
      .prepare(
        `INSERT INTO reflections
          (chat_jid, member_jid, decision_id, goal_id, action, success, issues, summary, episodes_used, confidence_before, confidence_after, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        chatJid,
        memberJid,
        decisionId,
        goalId,
        action,
        success ? 1 : 0,
        JSON.stringify([...new Set((issues || []).map((item) => String(item)))]),
        String(summary ?? '').slice(0, 500),
        JSON.stringify(
          [...new Set((episodesUsed || []).map((item) => Number(item)).filter(Number.isFinite))]
        ),
        confidenceBefore,
        confidenceAfter,
        at
      )
    return this.getReflection(Number(result.lastInsertRowid))
  }

  getReflection(id) {
    return this.#hydrateReflection(
      this.db.prepare('SELECT * FROM reflections WHERE id = ?').get(id)
    )
  }

  listReflections({ chatJid, memberJid = null, limit = 20 } = {}) {
    if (!chatJid) throw new Error('chatJid wajib diisi untuk listReflections')
    const where = ['chat_jid = ?']
    const params = [chatJid]
    if (memberJid) {
      where.push('member_jid = ?')
      params.push(memberJid)
    }
    const max = Math.max(1, Math.min(500, Number(limit) || 20))
    return this.db
      .prepare(
        `SELECT * FROM reflections WHERE ${where.join(' AND ')}
         ORDER BY created_at DESC, id DESC LIMIT ?`
      )
      .all(...params, max)
      .map((row) => this.#hydrateReflection(row))
  }

  listReflectionMembers(chatJid) {
    if (!chatJid) return []
    return this.db
      .prepare(
        'SELECT DISTINCT member_jid FROM reflections WHERE chat_jid = ? AND member_jid IS NOT NULL ORDER BY member_jid ASC'
      )
      .all(chatJid)
      .map((row) => row.member_jid)
  }

  deleteReflectionsForChat(chatJid) {
    return Number(
      this.db.prepare('DELETE FROM reflections WHERE chat_jid = ?').run(chatJid).changes
    )
  }

  // ---------- adaptive learning: structured knowledge ----------

  #hydrateAdaptiveKnowledge(row) {
    if (!row) return undefined
    const parseArray = (value) => {
      try {
        const parsed = JSON.parse(value || '[]')
        return Array.isArray(parsed) ? parsed : []
      } catch {
        return []
      }
    }
    const sourceMessageIds = parseArray(row.source_message_ids).map((id) => Number(id))
    const sourceRefs = parseArray(row.source_message_refs).map((ref) => String(ref))
    const quotes = parseArray(row.evidence_quotes).map((quote) => String(quote))
    return {
      ...row,
      source_message_ids: sourceMessageIds,
      source_message_refs: sourceRefs,
      evidence_quotes: quotes,
      fact_type: row.kind,
      subject: row.key,
      source_message_id:
        sourceRefs[0] || (sourceMessageIds.length ? String(sourceMessageIds[0]) : null),
      source_quote: quotes[0] || null
    }
  }

  insertAdaptiveKnowledge({
    chatJid,
    memberJid,
    kind,
    key,
    value,
    confidence = 0.5,
    importance = 0.5,
    status = 'active',
    provenance = 'llm_extraction',
    sourceMessageIds = [],
    sourceMessageRefs = [],
    evidenceQuotes = [],
    evidenceCount = 1,
    observedAt,
    createdAt = observedAt,
    updatedAt = createdAt,
    expiresAt = null,
    supersededBy = null,
    dedupeKey
  }) {
    const result = this.db
      .prepare(
        `INSERT INTO adaptive_knowledge
          (chat_jid, member_jid, kind, key, value, confidence, importance, status, provenance,
           source_message_ids, source_message_refs, evidence_quotes, evidence_count,
           observed_at, created_at, updated_at, expires_at, superseded_by, dedupe_key)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        chatJid,
        memberJid,
        kind,
        key,
        value,
        confidence,
        importance,
        status,
        provenance,
        JSON.stringify(sourceMessageIds || []),
        JSON.stringify(sourceMessageRefs || []),
        JSON.stringify(evidenceQuotes || []),
        evidenceCount,
        observedAt,
        createdAt,
        updatedAt,
        expiresAt,
        supersededBy,
        dedupeKey
      )
    return this.getAdaptiveKnowledge(Number(result.lastInsertRowid))
  }

  getAdaptiveKnowledge(id) {
    return this.#hydrateAdaptiveKnowledge(
      this.db.prepare('SELECT * FROM adaptive_knowledge WHERE id = ?').get(id)
    )
  }

  getAdaptiveKnowledgeByDedupe(chatJid, dedupeKey) {
    return this.#hydrateAdaptiveKnowledge(
      this.db
        .prepare('SELECT * FROM adaptive_knowledge WHERE chat_jid = ? AND dedupe_key = ?')
        .get(chatJid, dedupeKey)
    )
  }

  updateAdaptiveKnowledge(id, patch = {}) {
    const columns = {
      value: 'value',
      confidence: 'confidence',
      importance: 'importance',
      status: 'status',
      provenance: 'provenance',
      source_message_ids: 'source_message_ids',
      source_message_refs: 'source_message_refs',
      evidence_quotes: 'evidence_quotes',
      evidence_count: 'evidence_count',
      observed_at: 'observed_at',
      updated_at: 'updated_at',
      expires_at: 'expires_at',
      superseded_by: 'superseded_by'
    }
    const sets = []
    const values = []
    for (const [key, column] of Object.entries(columns)) {
      if (!Object.prototype.hasOwnProperty.call(patch, key)) continue
      let value = patch[key]
      if (['source_message_ids', 'source_message_refs', 'evidence_quotes'].includes(key)) {
        value = JSON.stringify(value || [])
      }
      sets.push(`${column} = ?`)
      values.push(value)
    }
    if (!sets.length) return 0
    return Number(
      this.db
        .prepare(`UPDATE adaptive_knowledge SET ${sets.join(', ')} WHERE id = ?`)
        .run(...values, id).changes
    )
  }

  listAdaptiveKnowledge({
    chatJid,
    memberJid = null,
    kind = null,
    kinds = null,
    key = null,
    statuses = null,
    includeExpired = false,
    now = nowSec(),
    limit = 100
  } = {}) {
    if (!chatJid) throw new Error('chatJid wajib diisi untuk listAdaptiveKnowledge')
    const where = ['chat_jid = ?']
    const params = [chatJid]
    if (memberJid) {
      where.push('LOWER(member_jid) = LOWER(?)')
      params.push(String(memberJid))
    }
    const kindList = [...new Set([...(kinds || []), ...(kind ? [kind] : [])].filter(Boolean))]
    if (kindList.length) {
      where.push(`kind IN (${kindList.map(() => '?').join(', ')})`)
      params.push(...kindList)
    }
    if (key) {
      where.push('key = ?')
      params.push(String(key))
    }
    if (Array.isArray(statuses) && statuses.length) {
      where.push(`status IN (${statuses.map(() => '?').join(', ')})`)
      params.push(...statuses)
    }
    if (!includeExpired) {
      where.push('(expires_at IS NULL OR expires_at > ?)')
      params.push(Number(now))
    }
    const max = Math.max(1, Math.min(1000, Number(limit) || 100))
    return this.db
      .prepare(
        `SELECT * FROM adaptive_knowledge WHERE ${where.join(' AND ')}
         ORDER BY updated_at DESC, id DESC LIMIT ?`
      )
      .all(...params, max)
      .map((row) => this.#hydrateAdaptiveKnowledge(row))
  }

  expireAdaptiveKnowledge(at = nowSec()) {
    return Number(
      this.db
        .prepare(
          "UPDATE adaptive_knowledge SET status = 'expired', updated_at = ? WHERE status IN ('active', 'conflicted') AND expires_at IS NOT NULL AND expires_at <= ?"
        )
        .run(at, at).changes
    )
  }

  deleteAdaptiveKnowledge(id) {
    return Number(this.db.prepare('DELETE FROM adaptive_knowledge WHERE id = ?').run(id).changes)
  }

  deleteAdaptiveKnowledgeForMember(chatJid, memberJid) {
    return Number(
      this.db
        .prepare('DELETE FROM adaptive_knowledge WHERE chat_jid = ? AND LOWER(member_jid) = LOWER(?)')
        .run(chatJid, String(memberJid ?? '')).changes
    )
  }

  deleteAdaptiveKnowledgeForChat(chatJid) {
    return Number(
      this.db.prepare('DELETE FROM adaptive_knowledge WHERE chat_jid = ?').run(chatJid).changes
    )
  }

  pruneAdaptiveKnowledge(cutoffSec) {
    return Number(
      this.db
        .prepare(
          "DELETE FROM adaptive_knowledge WHERE status IN ('expired', 'superseded', 'rejected') AND updated_at < ?"
        )
        .run(Number(cutoffSec) || 0).changes
    )
  }

  // ---------- adaptive learning: scheduler state & leases ----------

  getLearningState(job, chatJid, memberJid = '') {
    return this.db
      .prepare('SELECT * FROM learning_state WHERE job = ? AND chat_jid = ? AND member_jid = ?')
      .get(job, chatJid, String(memberJid ?? ''))
  }

  listLearningStates({ chatJid = null } = {}) {
    if (chatJid) {
      return this.db
        .prepare('SELECT * FROM learning_state WHERE chat_jid = ? ORDER BY job ASC, member_jid ASC')
        .all(chatJid)
    }
    return this.db
      .prepare('SELECT * FROM learning_state ORDER BY chat_jid ASC, job ASC, member_jid ASC')
      .all()
  }

  acquireLearningLease({
    job,
    chatJid,
    memberJid = '',
    owner,
    now = nowSec(),
    leaseSec = 120,
    minIntervalSec = 0
  }) {
    const member = String(memberJid ?? '')
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const row = this.getLearningState(job, chatJid, member)
      if (row) {
        if (row.lease_until && Number(row.lease_until) > now) {
          this.db.exec('ROLLBACK')
          return false
        }
        if (row.retry_after && Number(row.retry_after) > now) {
          this.db.exec('ROLLBACK')
          return false
        }
        if (
          minIntervalSec > 0 &&
          row.last_run_at &&
          now - Number(row.last_run_at) < minIntervalSec
        ) {
          this.db.exec('ROLLBACK')
          return false
        }
        this.db
          .prepare(
            'UPDATE learning_state SET lease_until = ?, lease_owner = ?, updated_at = ? WHERE job = ? AND chat_jid = ? AND member_jid = ?'
          )
          .run(now + Math.max(1, leaseSec), owner, now, job, chatJid, member)
      } else {
        this.db
          .prepare(
            `INSERT INTO learning_state
              (job, chat_jid, member_jid, cursor, last_run_at, last_success_at, lease_until, lease_owner, attempts, last_error, retry_after, updated_at)
             VALUES (?, ?, ?, 0, NULL, NULL, ?, ?, 0, NULL, NULL, ?)`
          )
          .run(job, chatJid, member, now + Math.max(1, leaseSec), owner, now)
      }
      this.db.exec('COMMIT')
      return true
    } catch (error) {
      try {
        this.db.exec('ROLLBACK')
      } catch {
        // abaikan rollback ganda
      }
      throw error
    }
  }

  completeLearningJob({
    job,
    chatJid,
    memberJid = '',
    cursor = null,
    now = nowSec()
  }) {
    const row = this.getLearningState(job, chatJid, memberJid)
    if (!row) return 0
    const nextCursor = cursor == null ? row.cursor : Number(cursor)
    return Number(
      this.db
        .prepare(
          `UPDATE learning_state SET
             cursor = ?, last_run_at = ?, last_success_at = ?, lease_until = NULL, lease_owner = NULL,
             attempts = 0, last_error = NULL, retry_after = NULL, updated_at = ?
           WHERE job = ? AND chat_jid = ? AND member_jid = ?`
        )
        .run(nextCursor, now, now, now, job, chatJid, String(memberJid ?? '')).changes
    )
  }

  failLearningJob({
    job,
    chatJid,
    memberJid = '',
    error = null,
    retryAfterSec = 30,
    now = nowSec()
  }) {
    const row = this.getLearningState(job, chatJid, memberJid)
    if (!row) return 0
    return Number(
      this.db
        .prepare(
          `UPDATE learning_state SET
             last_run_at = ?, lease_until = NULL, lease_owner = NULL,
             attempts = attempts + 1, last_error = ?, retry_after = ?, updated_at = ?
           WHERE job = ? AND chat_jid = ? AND member_jid = ?`
        )
        .run(
          now,
          error == null ? null : String(error).slice(0, 300),
          now + Math.max(0, Number(retryAfterSec) || 0),
          now,
          job,
          chatJid,
          String(memberJid ?? '')
        ).changes
    )
  }

  deleteLearningStatesForChat(chatJid) {
    return Number(
      this.db.prepare('DELETE FROM learning_state WHERE chat_jid = ?').run(chatJid).changes
    )
  }

  deleteLearningStatesForMember(chatJid, memberJid) {
    return Number(
      this.db
        .prepare('DELETE FROM learning_state WHERE chat_jid = ? AND member_jid = ?')
        .run(chatJid, String(memberJid ?? '')).changes
    )
  }

  // ---------- autonomy: strategies ----------

  getAutonomousStrategy(chatJid, memberJid = '', strategyKey) {
    return this.db
      .prepare(
        'SELECT * FROM autonomous_strategies WHERE chat_jid = ? AND member_jid = ? AND strategy_key = ?'
      )
      .get(chatJid, String(memberJid ?? ''), strategyKey)
  }

  saveAutonomousStrategy({
    chatJid,
    memberJid = '',
    strategyKey,
    description = null,
    status = 'active',
    attempts = 1,
    successes = 0,
    failures = 0,
    confidence = 0.5,
    reason = null,
    createdAt,
    updatedAt,
    expiresAt = null
  }) {
    this.db
      .prepare(
        `INSERT INTO autonomous_strategies
          (chat_jid, member_jid, strategy_key, description, status, attempts, successes, failures, confidence, reason, created_at, updated_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(chat_jid, member_jid, strategy_key) DO UPDATE SET
           description = excluded.description,
           status = excluded.status,
           attempts = excluded.attempts,
           successes = excluded.successes,
           failures = excluded.failures,
           confidence = excluded.confidence,
           reason = excluded.reason,
           updated_at = excluded.updated_at,
           expires_at = excluded.expires_at`
      )
      .run(
        chatJid,
        String(memberJid ?? ''),
        strategyKey,
        description,
        status,
        attempts,
        successes,
        failures,
        confidence,
        reason,
        createdAt,
        updatedAt,
        expiresAt
      )
    return this.getAutonomousStrategy(chatJid, memberJid, strategyKey)
  }

  listAutonomousStrategies({
    chatJid,
    memberJid = null,
    statuses = null,
    limit = 100
  } = {}) {
    if (!chatJid) throw new Error('chatJid wajib diisi untuk listAutonomousStrategies')
    const where = ['chat_jid = ?']
    const params = [chatJid]
    if (memberJid != null) {
      where.push('member_jid = ?')
      params.push(String(memberJid))
    }
    if (Array.isArray(statuses) && statuses.length) {
      where.push(`status IN (${statuses.map(() => '?').join(', ')})`)
      params.push(...statuses)
    }
    const max = Math.max(1, Math.min(500, Number(limit) || 100))
    return this.db
      .prepare(
        `SELECT * FROM autonomous_strategies WHERE ${where.join(' AND ')}
         ORDER BY updated_at DESC, id DESC LIMIT ?`
      )
      .all(...params, max)
  }

  deleteAutonomousStrategiesForChat(chatJid) {
    return Number(
      this.db.prepare('DELETE FROM autonomous_strategies WHERE chat_jid = ?').run(chatJid).changes
    )
  }

  deleteAutonomousStrategiesForMember(chatJid, memberJid) {
    return Number(
      this.db
        .prepare('DELETE FROM autonomous_strategies WHERE chat_jid = ? AND member_jid = ?')
        .run(chatJid, String(memberJid ?? '')).changes
    )
  }

  // ---------- autonomy: social initiative log ----------

  insertSocialInitiative({
    chatJid,
    memberJid = null,
    kind,
    reason = null,
    message = null,
    status = 'sent',
    at = nowSec()
  }) {
    const result = this.db
      .prepare(
        `INSERT INTO social_initiatives (chat_jid, member_jid, kind, reason, message, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(chatJid, memberJid, kind, reason, message, status, at)
    return this.db
      .prepare('SELECT * FROM social_initiatives WHERE id = ?')
      .get(Number(result.lastInsertRowid))
  }

  listSocialInitiatives({ chatJid, limit = 50 } = {}) {
    if (!chatJid) throw new Error('chatJid wajib diisi untuk listSocialInitiatives')
    const max = Math.max(1, Math.min(500, Number(limit) || 50))
    return this.db
      .prepare(
        'SELECT * FROM social_initiatives WHERE chat_jid = ? ORDER BY created_at DESC, id DESC LIMIT ?'
      )
      .all(chatJid, max)
  }

  latestSocialInitiative(chatJid, memberJid = null) {
    if (memberJid == null) {
      return this.db
        .prepare(
          'SELECT * FROM social_initiatives WHERE chat_jid = ? ORDER BY created_at DESC, id DESC LIMIT 1'
        )
        .get(chatJid)
    }
    return this.db
      .prepare(
        'SELECT * FROM social_initiatives WHERE chat_jid = ? AND LOWER(member_jid) = LOWER(?) ORDER BY created_at DESC, id DESC LIMIT 1'
      )
      .get(chatJid, String(memberJid))
  }

  deleteSocialInitiativesForChat(chatJid) {
    return Number(
      this.db.prepare('DELETE FROM social_initiatives WHERE chat_jid = ?').run(chatJid).changes
    )
  }

  // ---------- group social cognition: topics ----------

  getGroupTopic(id) {
    return this.db.prepare('SELECT * FROM group_topics WHERE id = ?').get(id)
  }

  getGroupTopicByKey(chatJid, topicKey) {
    return this.db
      .prepare('SELECT * FROM group_topics WHERE chat_jid = ? AND topic_key = ?')
      .get(chatJid, topicKey)
  }

  insertGroupTopic({
    chatJid,
    topicKey,
    name,
    summary = null,
    status = 'emerging',
    confidence = 0.5,
    firstSeenAt,
    lastSeenAt,
    closedAt = null,
    statusReason = null,
    at = nowSec()
  }) {
    const result = this.db
      .prepare(
        `INSERT INTO group_topics
          (chat_jid, topic_key, name, summary, status, confidence, first_seen_at, last_seen_at, closed_at, status_reason, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        chatJid,
        topicKey,
        name,
        summary,
        status,
        confidence,
        firstSeenAt,
        lastSeenAt,
        closedAt,
        statusReason,
        at,
        at
      )
    return this.getGroupTopic(Number(result.lastInsertRowid))
  }

  updateGroupTopic(id, patch = {}) {
    const columns = {
      name: 'name',
      summary: 'summary',
      status: 'status',
      confidence: 'confidence',
      first_seen_at: 'first_seen_at',
      last_seen_at: 'last_seen_at',
      closed_at: 'closed_at',
      status_reason: 'status_reason',
      updated_at: 'updated_at'
    }
    const sets = []
    const values = []
    for (const [key, column] of Object.entries(columns)) {
      if (!Object.prototype.hasOwnProperty.call(patch, key)) continue
      sets.push(`${column} = ?`)
      values.push(patch[key])
    }
    if (!sets.length) return 0
    return Number(
      this.db
        .prepare(`UPDATE group_topics SET ${sets.join(', ')} WHERE id = ?`)
        .run(...values, id).changes
    )
  }

  listGroupTopics({ chatJid, statuses = null, memberJid = null, limit = 50 } = {}) {
    if (!chatJid) throw new Error('chatJid wajib diisi untuk listGroupTopics')
    const where = ['t.chat_jid = ?']
    const params = [chatJid]
    if (Array.isArray(statuses) && statuses.length) {
      where.push(`t.status IN (${statuses.map(() => '?').join(', ')})`)
      params.push(...statuses)
    }
    if (memberJid) {
      where.push(
        'EXISTS (SELECT 1 FROM group_topic_participants p WHERE p.topic_id = t.id AND LOWER(p.member_jid) = LOWER(?))'
      )
      params.push(String(memberJid))
    }
    const max = Math.max(1, Math.min(500, Number(limit) || 50))
    return this.db
      .prepare(
        `SELECT t.* FROM group_topics t WHERE ${where.join(' AND ')}
         ORDER BY t.last_seen_at DESC, t.id DESC LIMIT ?`
      )
      .all(...params, max)
  }

  getGroupTopicParticipant(topicId, memberJid) {
    return this.db
      .prepare(
        'SELECT * FROM group_topic_participants WHERE topic_id = ? AND LOWER(member_jid) = LOWER(?)'
      )
      .get(topicId, String(memberJid ?? ''))
  }

  addGroupTopicParticipant({
    topicId,
    memberJid,
    memberName = null,
    at = nowSec()
  }) {
    const existing = this.getGroupTopicParticipant(topicId, memberJid)
    if (existing) {
      this.db
        .prepare(
          `UPDATE group_topic_participants
           SET member_name = COALESCE(?, member_name), last_seen_at = ?, message_count = message_count + 1
           WHERE topic_id = ? AND member_jid = ?`
        )
        .run(memberName, at, topicId, existing.member_jid)
      return this.getGroupTopicParticipant(topicId, memberJid)
    }
    this.db
      .prepare(
        `INSERT INTO group_topic_participants
          (topic_id, member_jid, member_name, first_seen_at, last_seen_at, message_count)
         VALUES (?, ?, ?, ?, ?, 1)`
      )
      .run(topicId, String(memberJid ?? ''), memberName, at, at)
    return this.getGroupTopicParticipant(topicId, memberJid)
  }

  listGroupTopicParticipants(topicId) {
    return this.db
      .prepare(
        `SELECT * FROM group_topic_participants WHERE topic_id = ?
         ORDER BY message_count DESC, last_seen_at DESC, member_jid ASC`
      )
      .all(topicId)
  }

  addGroupTopicSource({ topicId, memoryId, messageId = null, at = nowSec() }) {
    return Number(
      this.db
        .prepare(
          'INSERT OR IGNORE INTO group_topic_sources (topic_id, memory_id, message_id, created_at) VALUES (?, ?, ?, ?)'
        )
        .run(topicId, memoryId, messageId, at).changes
    )
  }

  listGroupTopicSources(topicId, limit = 20) {
    const max = Math.max(1, Math.min(200, Number(limit) || 20))
    return this.db
      .prepare(
        `SELECT ts.*, cm.role, cm.name, cm.content, cm.created_at AS memory_created_at
         FROM group_topic_sources ts
         LEFT JOIN chat_memory cm ON cm.id = ts.memory_id
         WHERE ts.topic_id = ?
         ORDER BY ts.created_at DESC, ts.memory_id DESC LIMIT ?`
      )
      .all(topicId, max)
  }

  deleteGroupTopicsForChat(chatJid) {
    return Number(
      this.db.prepare('DELETE FROM group_topics WHERE chat_jid = ?').run(chatJid).changes
    )
  }

  // ---------- group social cognition: admin reports ----------

  insertGroupReport({
    chatJid,
    sourceMemoryId = null,
    sourceMessageId = null,
    targetMemberJid,
    violationType,
    reason,
    excerpt = null,
    confidence = 0.7,
    adminJids = [],
    message = null,
    status = 'sent',
    at = nowSec()
  }) {
    const result = this.db
      .prepare(
        `INSERT INTO group_reports
          (chat_jid, source_memory_id, source_message_id, target_member_jid, violation_type, reason, excerpt, confidence, admin_jids, message, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        chatJid,
        sourceMemoryId,
        sourceMessageId,
        targetMemberJid,
        violationType,
        reason,
        excerpt,
        confidence,
        JSON.stringify(adminJids || []),
        message,
        status,
        at
      )
    return this.getGroupReport(Number(result.lastInsertRowid))
  }

  #hydrateGroupReport(row) {
    if (!row) return undefined
    let adminJids = []
    try {
      const parsed = JSON.parse(row.admin_jids || '[]')
      if (Array.isArray(parsed)) adminJids = parsed.map((item) => String(item))
    } catch {
      adminJids = []
    }
    return { ...row, admin_jids: adminJids }
  }

  getGroupReport(id) {
    return this.#hydrateGroupReport(
      this.db.prepare('SELECT * FROM group_reports WHERE id = ?').get(id)
    )
  }

  listGroupReports({
    chatJid,
    targetMemberJid = null,
    statuses = null,
    since = 0,
    limit = 100
  } = {}) {
    if (!chatJid) throw new Error('chatJid wajib diisi untuk listGroupReports')
    const where = ['chat_jid = ?', 'created_at >= ?']
    const params = [chatJid, Number(since) || 0]
    if (targetMemberJid) {
      where.push('LOWER(target_member_jid) = LOWER(?)')
      params.push(String(targetMemberJid))
    }
    if (Array.isArray(statuses) && statuses.length) {
      where.push(`status IN (${statuses.map(() => '?').join(', ')})`)
      params.push(...statuses)
    }
    const max = Math.max(1, Math.min(500, Number(limit) || 100))
    return this.db
      .prepare(
        `SELECT * FROM group_reports WHERE ${where.join(' AND ')}
         ORDER BY created_at DESC, id DESC LIMIT ?`
      )
      .all(...params, max)
      .map((row) => this.#hydrateGroupReport(row))
  }

  updateGroupReport(id, patch = {}) {
    const allowed = {
      status: 'status',
      message: 'message',
      admin_jids: 'admin_jids'
    }
    const sets = []
    const values = []
    for (const [key, column] of Object.entries(allowed)) {
      if (!Object.prototype.hasOwnProperty.call(patch, key)) continue
      let value = patch[key]
      if (key === 'admin_jids') value = JSON.stringify(value || [])
      sets.push(`${column} = ?`)
      values.push(value)
    }
    if (!sets.length) return 0
    return Number(
      this.db
        .prepare(`UPDATE group_reports SET ${sets.join(', ')} WHERE id = ?`)
        .run(...values, id).changes
    )
  }

  deleteGroupReportsForChat(chatJid) {
    return Number(
      this.db.prepare('DELETE FROM group_reports WHERE chat_jid = ?').run(chatJid).changes
    )
  }

  // ---------- group social cognition: social events ----------

  findGroupSocialEvent({
    chatJid,
    eventType,
    actorMemberJid,
    targetMemberJid = null,
    topic = null,
    sourceMemoryId = null
  }) {
    const rows = this.db
      .prepare(
        `SELECT * FROM group_social_events
         WHERE chat_jid = ? AND event_type = ? AND LOWER(actor_member_jid) = LOWER(?)
           AND ((target_member_jid IS NULL AND ? IS NULL) OR LOWER(target_member_jid) = LOWER(?))
           AND COALESCE(topic, '') = COALESCE(?, '')
           AND COALESCE(source_memory_id, -1) = COALESCE(?, -1)
         LIMIT 1`
      )
      .all(
        chatJid,
        eventType,
        String(actorMemberJid ?? ''),
        targetMemberJid,
        String(targetMemberJid ?? ''),
        topic,
        sourceMemoryId
      )
    return rows[0]
  }

  insertGroupSocialEvent({
    chatJid,
    eventType,
    actorMemberJid,
    targetMemberJid = null,
    topic = null,
    description = null,
    confidence = 0.6,
    sourceMemoryId = null,
    at = nowSec()
  }) {
    const result = this.db
      .prepare(
        `INSERT INTO group_social_events
          (chat_jid, event_type, actor_member_jid, target_member_jid, topic, description, confidence, source_memory_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        chatJid,
        eventType,
        actorMemberJid,
        targetMemberJid,
        topic,
        description,
        confidence,
        sourceMemoryId,
        at
      )
    return this.db
      .prepare('SELECT * FROM group_social_events WHERE id = ?')
      .get(Number(result.lastInsertRowid))
  }

  getGroupSocialEvent(id) {
    return this.db.prepare('SELECT * FROM group_social_events WHERE id = ?').get(id)
  }

  updateGroupSocialEvent(id, patch = {}) {
    const allowed = { description: 'description', confidence: 'confidence' }
    const sets = []
    const values = []
    for (const [key, column] of Object.entries(allowed)) {
      if (!Object.prototype.hasOwnProperty.call(patch, key)) continue
      sets.push(`${column} = ?`)
      values.push(patch[key])
    }
    if (!sets.length) return 0
    return Number(
      this.db
        .prepare(`UPDATE group_social_events SET ${sets.join(', ')} WHERE id = ?`)
        .run(...values, id).changes
    )
  }

  listGroupSocialEvents({
    chatJid,
    memberJid = null,
    eventTypes = null,
    limit = 100
  } = {}) {
    if (!chatJid) throw new Error('chatJid wajib diisi untuk listGroupSocialEvents')
    const where = ['chat_jid = ?']
    const params = [chatJid]
    if (Array.isArray(eventTypes) && eventTypes.length) {
      where.push(`event_type IN (${eventTypes.map(() => '?').join(', ')})`)
      params.push(...eventTypes)
    }
    if (memberJid) {
      where.push('(LOWER(actor_member_jid) = LOWER(?) OR LOWER(target_member_jid) = LOWER(?))')
      params.push(String(memberJid), String(memberJid))
    }
    const max = Math.max(1, Math.min(500, Number(limit) || 100))
    return this.db
      .prepare(
        `SELECT * FROM group_social_events WHERE ${where.join(' AND ')}
         ORDER BY created_at DESC, id DESC LIMIT ?`
      )
      .all(...params, max)
  }

  deleteGroupSocialEventsForChat(chatJid) {
    return Number(
      this.db.prepare('DELETE FROM group_social_events WHERE chat_jid = ?').run(chatJid).changes
    )
  }

  // ---------- pembelajaran gaya chat ----------

  getStyleRow(chatJid) {
    return this.db.prepare('SELECT * FROM chat_style WHERE chat_jid = ?').get(chatJid)
  }

  /**
   * Perbarui agregat gaya satu chat dari satu pesan masuk.
   * @param {{ chatJid: string, features: {length:number, lowercase:boolean, emoji:boolean, question:boolean, slang:string[]}, example?: string, at?: number }} input
   */
  recordStyleSample({ chatJid, features, example = null, at = nowSec() }) {
    const row = this.getStyleRow(chatJid)
    const parse = (value, fallback) => {
      try {
        return JSON.parse(value)
      } catch {
        return fallback
      }
    }

    const slang = { ...parse(row?.slang_json, {}) }
    for (const word of features.slang || []) slang[word] = (slang[word] || 0) + 1

    const lengths = parse(row?.lengths_json, [])
    lengths.push(features.length)
    while (lengths.length > 200) lengths.shift()

    const examples = parse(row?.examples_json, [])
    const clean = String(example ?? '').replace(/\s+/g, ' ').trim()
    if (clean && clean.length <= 120 && !examples.includes(clean)) {
      examples.push(clean)
      while (examples.length > 8) examples.shift()
    }

    const next = {
      samples: (row?.samples || 0) + 1,
      total_chars: (row?.total_chars || 0) + features.length,
      lowercase_samples: (row?.lowercase_samples || 0) + (features.lowercase ? 1 : 0),
      emoji_samples: (row?.emoji_samples || 0) + (features.emoji ? 1 : 0),
      question_samples: (row?.question_samples || 0) + (features.question ? 1 : 0),
      slang_json: JSON.stringify(slang),
      lengths_json: JSON.stringify(lengths),
      examples_json: JSON.stringify(examples),
      updated_at: at
    }

    this.db
      .prepare(
        `INSERT INTO chat_style (chat_jid, samples, total_chars, lowercase_samples, emoji_samples, question_samples, slang_json, lengths_json, examples_json, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(chat_jid) DO UPDATE SET
           samples = excluded.samples,
           total_chars = excluded.total_chars,
           lowercase_samples = excluded.lowercase_samples,
           emoji_samples = excluded.emoji_samples,
           question_samples = excluded.question_samples,
           slang_json = excluded.slang_json,
           lengths_json = excluded.lengths_json,
           examples_json = excluded.examples_json,
           updated_at = excluded.updated_at`
      )
      .run(
        chatJid,
        next.samples,
        next.total_chars,
        next.lowercase_samples,
        next.emoji_samples,
        next.question_samples,
        next.slang_json,
        next.lengths_json,
        next.examples_json,
        next.updated_at
      )
  }

  setStyleNotes(chatJid, notes, samples = null, at = nowSec()) {
    this.db
      .prepare('UPDATE chat_style SET notes = ?, notes_samples = ?, notes_at = ? WHERE chat_jid = ?')
      .run(notes, samples ?? 0, at, chatJid)
  }

  // ---------- ringkasan konteks ----------

  getSummary(chatJid) {
    return this.db.prepare('SELECT * FROM chat_summary WHERE chat_jid = ?').get(chatJid)
  }

  setSummary(chatJid, summary, lastMemoryId, at = nowSec()) {
    this.db
      .prepare(
        `INSERT INTO chat_summary (chat_jid, summary, last_memory_id, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(chat_jid) DO UPDATE SET summary = excluded.summary, last_memory_id = excluded.last_memory_id, updated_at = excluded.updated_at`
      )
      .run(chatJid, summary, lastMemoryId, at)
  }

  // ---------- profil member ----------

  getMemberProfile(chatJid, memberJid) {
    return this.db
      .prepare('SELECT * FROM member_profile WHERE chat_jid = ? AND member_jid = ?')
      .get(chatJid, memberJid)
  }

  setMemberProfile({ chatJid, memberJid, name = null, facts, at = nowSec() }) {
    // Dedupe fakta berulang dalam satu profil.
    const clean = [...new Set(String(facts || '').split(/\s*\|\s*/).map((s) => s.trim()).filter(Boolean))]
      .join(' | ')
      .slice(0, 300)
    this.db
      .prepare(
        `INSERT INTO member_profile (chat_jid, member_jid, name, facts, updated_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(chat_jid, member_jid) DO UPDATE SET name = excluded.name, facts = excluded.facts, updated_at = excluded.updated_at`
      )
      .run(chatJid, memberJid, name, clean, at)
  }

  deleteMemberProfile(chatJid, memberJid) {
    return Number(
      this.db
        .prepare('DELETE FROM member_profile WHERE chat_jid = ? AND member_jid = ?')
        .run(chatJid, memberJid).changes
    )
  }

  listMemberNames(chatJid) {
    if (!chatJid) return []
    return this.db
      .prepare(
        `SELECT sender_jid AS jid, name, MAX(id) AS last_id
         FROM chat_memory
         WHERE chat_jid = ? AND sender_jid IS NOT NULL AND role != 'assistant' AND name IS NOT NULL
         GROUP BY sender_jid
         ORDER BY last_id DESC LIMIT 100`
      )
      .all(chatJid)
      .map((row) => ({ jid: row.jid, name: row.name }))
  }

  listMemberProfiles(chatJid) {
    if (!chatJid) return []
    return this.db
      .prepare(
        'SELECT member_jid, name, facts, updated_at FROM member_profile WHERE chat_jid = ? ORDER BY updated_at DESC LIMIT 100'
      )
      .all(chatJid)
  }

  // ---------- pengaturan per grup ----------

  getGroupSettingsRow(chatJid) {
    return this.db.prepare('SELECT * FROM group_settings WHERE chat_jid = ?').get(chatJid)
  }

  setGroupSettings(chatJid, settings, at = nowSec()) {
    this.db
      .prepare(
        `INSERT INTO group_settings (chat_jid, settings, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(chat_jid) DO UPDATE SET settings = excluded.settings, updated_at = excluded.updated_at`
      )
      .run(chatJid, JSON.stringify(settings || {}), at)
  }

  listGroupSettings() {
    return this.db.prepare('SELECT * FROM group_settings ORDER BY chat_jid').all()
  }

  clearGroupSettings(chatJid) {
    return Number(this.db.prepare('DELETE FROM group_settings WHERE chat_jid = ?').run(chatJid).changes)
  }

  // ---------- pemakaian token LLM ----------

  addUsage({ day, chatJid, promptTokens = 0, completionTokens = 0, at = nowSec() }) {
    this.db
      .prepare(
        `INSERT INTO llm_usage (day, chat_jid, prompt_tokens, completion_tokens, calls) VALUES (?, ?, ?, ?, 1)
         ON CONFLICT(day, chat_jid) DO UPDATE SET
           prompt_tokens = prompt_tokens + excluded.prompt_tokens,
           completion_tokens = completion_tokens + excluded.completion_tokens,
           calls = calls + 1`
      )
      .run(day, chatJid || 'global', promptTokens || 0, completionTokens || 0)
  }

  getUsageDay(day) {
    const row = this.db
      .prepare(
        'SELECT COALESCE(SUM(prompt_tokens),0) AS prompt, COALESCE(SUM(completion_tokens),0) AS completion, COALESCE(SUM(calls),0) AS calls FROM llm_usage WHERE day = ?'
      )
      .get(day)
    return { prompt: Number(row?.prompt || 0), completion: Number(row?.completion || 0), calls: Number(row?.calls || 0) }
  }

  getUsageChat(day, chatJid) {
    const row = this.db
      .prepare('SELECT prompt_tokens, completion_tokens, calls FROM llm_usage WHERE day = ? AND chat_jid = ?')
      .get(day, chatJid)
    return {
      prompt: Number(row?.prompt_tokens || 0),
      completion: Number(row?.completion_tokens || 0),
      calls: Number(row?.calls || 0)
    }
  }

  /** Hapus catatan pemakaian token (semua bila filter kosong). */
  clearUsage({ day = null, chatJid = null } = {}) {
    const where = []
    const params = []
    if (day) {
      where.push('day = ?')
      params.push(String(day))
    }
    if (chatJid) {
      where.push('chat_jid = ?')
      params.push(String(chatJid))
    }
    const sql = where.length
      ? `DELETE FROM llm_usage WHERE ${where.join(' AND ')}`
      : 'DELETE FROM llm_usage'
    return Number(this.db.prepare(sql).run(...params).changes)
  }

  // ---------- pengingat ----------

  createReminder({ chatJid, senderJid, note, remindAt, at = nowSec() }) {
    const result = this.db
      .prepare(
        'INSERT INTO reminders (chat_jid, sender_jid, note, remind_at, created_at) VALUES (?, ?, ?, ?, ?)'
      )
      .run(chatJid, senderJid || null, note, remindAt, at)
    return Number(result.lastInsertRowid)
  }

  dueReminders(now, limit = 10) {
    return this.db
      .prepare(
        "SELECT * FROM reminders WHERE status = 'pending' AND remind_at <= ? ORDER BY remind_at ASC LIMIT ?"
      )
      .all(now, limit)
  }

  markReminder(id, status = 'sent', at = nowSec()) {
    return Number(
      this.db
        .prepare("UPDATE reminders SET status = ?, sent_at = ? WHERE id = ? AND status = 'pending'")
        .run(status, at, id).changes
    )
  }

  countReminders(chatJid, since = 0) {
    const row = this.db
      .prepare('SELECT COUNT(*) AS n FROM reminders WHERE chat_jid = ? AND created_at >= ?')
      .get(chatJid, since)
    return Number(row?.n || 0)
  }

  // ---------- umpan balik reaksi ----------

  getFeedback(chatJid) {
    return this.db.prepare('SELECT * FROM chat_feedback WHERE chat_jid = ?').get(chatJid)
  }

  addFeedback({ chatJid, positive, emoji = null, at = nowSec() }) {
    this.db
      .prepare(
        `INSERT INTO chat_feedback (chat_jid, positive, negative, last_emoji, updated_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(chat_jid) DO UPDATE SET
           positive = positive + excluded.positive,
           negative = negative + excluded.negative,
           last_emoji = excluded.last_emoji,
           updated_at = excluded.updated_at`
      )
      .run(chatJid, positive ? 1 : 0, positive ? 0 : 1, emoji, at)
    return this.getFeedback(chatJid)
  }

  // ---------- mood ----------

  getMood(chatJid) {
    return this.db.prepare('SELECT * FROM chat_mood WHERE chat_jid = ?').get(chatJid)
  }

  setMood({ chatJid, score, reason = null, at = nowSec() }) {
    this.db
      .prepare(
        `INSERT INTO chat_mood (chat_jid, score, last_reason, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(chat_jid) DO UPDATE SET
           score = excluded.score,
           last_reason = excluded.last_reason,
           updated_at = excluded.updated_at`
      )
      .run(chatJid, score, reason, at)
    return this.getMood(chatJid)
  }

  clearMood(chatJid) {
    return Number(this.db.prepare('DELETE FROM chat_mood WHERE chat_jid = ?').run(chatJid).changes)
  }

  // ---------- pemeliharaan memori ----------

  pruneOldMemory(cutoffSec) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const episodeIds = this.db
        .prepare(
          `SELECT DISTINCT es.episode_id AS id
           FROM episodic_sources es
           JOIN chat_memory cm ON cm.id = es.memory_id
           WHERE cm.created_at < ?`
        )
        .all(cutoffSec)
        .map((row) => Number(row.id))
      const topicIds = this.db
        .prepare(
          `SELECT DISTINCT ts.topic_id AS id
           FROM group_topic_sources ts
           JOIN chat_memory cm ON cm.id = ts.memory_id
           WHERE cm.created_at < ?`
        )
        .all(cutoffSec)
        .map((row) => Number(row.id))
      this.db
        .prepare('DELETE FROM episodic_sources WHERE memory_id IN (SELECT id FROM chat_memory WHERE created_at < ?)')
        .run(cutoffSec)
      const removed = Number(
        this.db.prepare('DELETE FROM chat_memory WHERE created_at < ?').run(cutoffSec).changes
      )
      this.#syncEpisodes(episodeIds)
      if (topicIds.length) this.#cleanupOrphanGroupTopics(topicIds)
      this.db.exec('COMMIT')
      return removed
    } catch (error) {
      this.#rollback()
      throw error
    }
  }

  pruneStaleSummaries(cutoffSec) {
    return Number(this.db.prepare('DELETE FROM chat_summary WHERE updated_at < ?').run(cutoffSec).changes)
  }

  pruneStaleProfiles(cutoffSec) {
    return Number(this.db.prepare('DELETE FROM member_profile WHERE updated_at < ?').run(cutoffSec).changes)
  }

  pruneOldReminders(cutoffSec) {
    return Number(
      this.db
        .prepare("DELETE FROM reminders WHERE status != 'pending' AND created_at < ?")
        .run(cutoffSec).changes
    )
  }

  clearChatData(chatJid) {
    const db = this.db
    db.exec('BEGIN IMMEDIATE')
    try {
      const memoryIds = db
        .prepare('SELECT id FROM chat_memory WHERE chat_jid = ?')
        .all(chatJid)
        .map((row) => Number(row.id))
      const chatEpisodeIds = db
        .prepare('SELECT id FROM episodic_memory WHERE chat_jid = ?')
        .all(chatJid)
        .map((row) => Number(row.id))
      const referencedEpisodeIds = this.#episodeIdsForMemories(memoryIds)
      const affectedEpisodeIds = [...new Set([...chatEpisodeIds, ...referencedEpisodeIds])]

      db.prepare('DELETE FROM episode_members WHERE chat_jid = ?').run(chatJid)
      db.prepare('DELETE FROM episodic_memory WHERE chat_jid = ?').run(chatJid)
      this.#deleteEpisodeSourcesForMemories(memoryIds)
      const memory = Number(
        db.prepare('DELETE FROM chat_memory WHERE chat_jid = ?').run(chatJid).changes
      )
      const removedOrphans = this.#syncEpisodes(affectedEpisodeIds)

      const result = {
        memory,
        episodes: chatEpisodeIds.length + removedOrphans,
        goals: Number(db.prepare('DELETE FROM goals WHERE chat_jid = ?').run(chatJid).changes),
        reflections: Number(
          db.prepare('DELETE FROM reflections WHERE chat_jid = ?').run(chatJid).changes
        ),
        decisions: Number(
          db.prepare('DELETE FROM cognitive_decisions WHERE chat_jid = ?').run(chatJid).changes
        ),
        adaptiveKnowledge: Number(
          db.prepare('DELETE FROM adaptive_knowledge WHERE chat_jid = ?').run(chatJid).changes
        ),
        learningStates: Number(
          db.prepare('DELETE FROM learning_state WHERE chat_jid = ?').run(chatJid).changes
        ),
        strategies: Number(
          db.prepare('DELETE FROM autonomous_strategies WHERE chat_jid = ?').run(chatJid).changes
        ),
        initiatives: Number(
          db.prepare('DELETE FROM social_initiatives WHERE chat_jid = ?').run(chatJid).changes
        ),
        groupTopics: Number(
          db.prepare('DELETE FROM group_topics WHERE chat_jid = ?').run(chatJid).changes
        ),
        groupReports: Number(
          db.prepare('DELETE FROM group_reports WHERE chat_jid = ?').run(chatJid).changes
        ),
        groupSocialEvents: Number(
          db.prepare('DELETE FROM group_social_events WHERE chat_jid = ?').run(chatJid).changes
        ),
        relationships: Number(
          db.prepare('DELETE FROM member_relationships WHERE chat_jid = ?').run(chatJid).changes
        ),
        interactions: Number(
          db.prepare('DELETE FROM interaction_patterns WHERE chat_jid = ?').run(chatJid).changes
        ),
        boundaries: Number(
          db.prepare('DELETE FROM member_boundaries WHERE chat_jid = ?').run(chatJid).changes
        ),
        continuity: Number(
          db.prepare('DELETE FROM conversation_continuity WHERE chat_jid = ?').run(chatJid).changes
        ),
        summary: Number(db.prepare('DELETE FROM chat_summary WHERE chat_jid = ?').run(chatJid).changes),
        profiles: Number(db.prepare('DELETE FROM member_profile WHERE chat_jid = ?').run(chatJid).changes),
        style: Number(db.prepare('DELETE FROM chat_style WHERE chat_jid = ?').run(chatJid).changes),
        feedback: Number(db.prepare('DELETE FROM chat_feedback WHERE chat_jid = ?').run(chatJid).changes),
        reminders: Number(db.prepare('DELETE FROM reminders WHERE chat_jid = ?').run(chatJid).changes),
        mood: Number(db.prepare('DELETE FROM chat_mood WHERE chat_jid = ?').run(chatJid).changes),
        selfState: Number(db.prepare('DELETE FROM kv WHERE k = ?').run(`self_state:${chatJid}`).changes)
      }
      db.exec('COMMIT')
      return result
    } catch (error) {
      this.#rollback()
      throw error
    }
  }
}
