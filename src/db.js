import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { nowSec } from './util.js'

const SCHEMA = `
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS strikes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  group_jid TEXT NOT NULL,
  member_jid TEXT NOT NULL,
  points INTEGER NOT NULL,
  reason TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_strikes_member ON strikes(group_jid, member_jid);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  group_jid TEXT,
  actor TEXT,
  action TEXT NOT NULL,
  target TEXT,
  detail TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS pending_actions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  group_jid TEXT NOT NULL,
  member_jid TEXT NOT NULL,
  action TEXT NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL,
  resolved_at INTEGER
);

CREATE TABLE IF NOT EXISTS kv (
  k TEXT PRIMARY KEY,
  v TEXT
);

CREATE TABLE IF NOT EXISTS chat_memory (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_jid TEXT NOT NULL,
  role TEXT NOT NULL,
  name TEXT,
  content TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_memory_chat ON chat_memory(chat_jid, id);

CREATE TABLE IF NOT EXISTS chat_style (
  chat_jid TEXT PRIMARY KEY,
  samples INTEGER NOT NULL DEFAULT 0,
  total_chars INTEGER NOT NULL DEFAULT 0,
  lowercase_samples INTEGER NOT NULL DEFAULT 0,
  emoji_samples INTEGER NOT NULL DEFAULT 0,
  question_samples INTEGER NOT NULL DEFAULT 0,
  slang_json TEXT NOT NULL DEFAULT '{}',
  lengths_json TEXT NOT NULL DEFAULT '[]',
  examples_json TEXT NOT NULL DEFAULT '[]',
  notes TEXT,
  notes_samples INTEGER NOT NULL DEFAULT 0,
  notes_at INTEGER,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS chat_summary (
  chat_jid TEXT PRIMARY KEY,
  summary TEXT NOT NULL,
  last_memory_id INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS member_profile (
  chat_jid TEXT NOT NULL,
  member_jid TEXT NOT NULL,
  name TEXT,
  facts TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (chat_jid, member_jid)
);

CREATE TABLE IF NOT EXISTS group_settings (
  chat_jid TEXT PRIMARY KEY,
  settings TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS llm_usage (
  day TEXT NOT NULL,
  chat_jid TEXT NOT NULL,
  prompt_tokens INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  calls INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, chat_jid)
);

CREATE TABLE IF NOT EXISTS reminders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_jid TEXT NOT NULL,
  sender_jid TEXT,
  note TEXT NOT NULL,
  remind_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL,
  sent_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_reminders_due ON reminders(status, remind_at);

CREATE TABLE IF NOT EXISTS chat_feedback (
  chat_jid TEXT PRIMARY KEY,
  positive INTEGER NOT NULL DEFAULT 0,
  negative INTEGER NOT NULL DEFAULT 0,
  last_emoji TEXT,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS chat_mood (
  chat_jid TEXT PRIMARY KEY,
  score INTEGER NOT NULL DEFAULT 55,
  last_reason TEXT,
  updated_at INTEGER NOT NULL DEFAULT 0
);
`

export class Store {
  constructor(file) {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    this.db = new DatabaseSync(file)
    this.db.exec(SCHEMA)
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

  // ---------- memori percakapan ----------

  appendMemory({ chatJid, role, name = null, content, keep = 200, at = nowSec() }) {
    // Hindari duplikat berurutan (mis. pesan yang sama masuk dua kali).
    const last = this.db
      .prepare('SELECT role, content FROM chat_memory WHERE chat_jid = ? ORDER BY id DESC LIMIT 1')
      .get(chatJid)
    if (last && last.role === role && last.content === content) return false

    this.db
      .prepare(
        'INSERT INTO chat_memory (chat_jid, role, name, content, created_at) VALUES (?, ?, ?, ?, ?)'
      )
      .run(chatJid, role, name, content, at)
    // Batasi riwayat per chat agar database tidak tumbuh tanpa batas.
    this.db
      .prepare(
        'DELETE FROM chat_memory WHERE chat_jid = ? AND id NOT IN (SELECT id FROM chat_memory WHERE chat_jid = ? ORDER BY id DESC LIMIT ?)'
      )
      .run(chatJid, chatJid, keep)
    return true
  }

  recentMemory(chatJid, limit = 40) {
    const rows = this.db
      .prepare('SELECT id, role, name, content, created_at FROM chat_memory WHERE chat_jid = ? ORDER BY id DESC LIMIT ?')
      .all(chatJid, limit)
    return rows.reverse()
  }

  memoryAfter(chatJid, afterId = 0, limit = 60) {
    return this.db
      .prepare(
        'SELECT id, role, name, content, created_at FROM chat_memory WHERE chat_jid = ? AND id > ? ORDER BY id ASC LIMIT ?'
      )
      .all(chatJid, afterId, limit)
  }

  latestMemoryId(chatJid) {
    const row = this.db.prepare('SELECT MAX(id) AS id FROM chat_memory WHERE chat_jid = ?').get(chatJid)
    return Number(row?.id || 0)
  }

  clearMemory(chatJid) {
    return Number(this.db.prepare('DELETE FROM chat_memory WHERE chat_jid = ?').run(chatJid).changes)
  }

  memoryCount(chatJid) {
    const row = this.db.prepare('SELECT COUNT(*) AS n FROM chat_memory WHERE chat_jid = ?').get(chatJid)
    return Number(row?.n || 0)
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
    return Number(this.db.prepare('DELETE FROM chat_memory WHERE created_at < ?').run(cutoffSec).changes)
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
    return {
      memory: Number(db.prepare('DELETE FROM chat_memory WHERE chat_jid = ?').run(chatJid).changes),
      summary: Number(db.prepare('DELETE FROM chat_summary WHERE chat_jid = ?').run(chatJid).changes),
      profiles: Number(db.prepare('DELETE FROM member_profile WHERE chat_jid = ?').run(chatJid).changes),
      style: Number(db.prepare('DELETE FROM chat_style WHERE chat_jid = ?').run(chatJid).changes),
      feedback: Number(db.prepare('DELETE FROM chat_feedback WHERE chat_jid = ?').run(chatJid).changes),
      reminders: Number(db.prepare('DELETE FROM reminders WHERE chat_jid = ?').run(chatJid).changes),
      mood: Number(db.prepare('DELETE FROM chat_mood WHERE chat_jid = ?').run(chatJid).changes)
    }
  }
}
