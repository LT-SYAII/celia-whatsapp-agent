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
  }

  recentMemory(chatJid, limit = 40) {
    const rows = this.db
      .prepare('SELECT role, name, content, created_at FROM chat_memory WHERE chat_jid = ? ORDER BY id DESC LIMIT ?')
      .all(chatJid, limit)
    return rows.reverse()
  }

  clearMemory(chatJid) {
    return Number(this.db.prepare('DELETE FROM chat_memory WHERE chat_jid = ?').run(chatJid).changes)
  }

  memoryCount(chatJid) {
    const row = this.db.prepare('SELECT COUNT(*) AS n FROM chat_memory WHERE chat_jid = ?').get(chatJid)
    return Number(row?.n || 0)
  }
}
