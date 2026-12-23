/**
 * Migration database Celia.
 *
 * Versi disimpan di PRAGMA user_version. Setiap migration berjalan berurutan
 * dalam satu transaksi; jika gagal seluruh perubahan versi itu di-rollback dan
 * user_version tidak dinaikkan.
 */

export const SCHEMA_VERSION = 3

export const BASELINE_SCHEMA = `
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

export const MEMORY_SCHEMA_V2 = `
CREATE INDEX IF NOT EXISTS idx_memory_chat_sender ON chat_memory(chat_jid, sender_jid, id);

CREATE TABLE IF NOT EXISTS episodic_memory (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_jid TEXT NOT NULL,
  event_type TEXT NOT NULL,
  topic TEXT,
  description TEXT NOT NULL,
  participants TEXT NOT NULL DEFAULT '[]',
  importance REAL NOT NULL DEFAULT 0.5 CHECK (importance >= 0 AND importance <= 1),
  confidence REAL NOT NULL DEFAULT 0.5 CHECK (confidence >= 0 AND confidence <= 1),
  occurred_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  source_memory_ids TEXT NOT NULL DEFAULT '[]',
  dedupe_key TEXT NOT NULL UNIQUE
);
CREATE INDEX IF NOT EXISTS idx_episodic_chat_time ON episodic_memory(chat_jid, occurred_at, id);
CREATE INDEX IF NOT EXISTS idx_episodic_chat_type_time ON episodic_memory(chat_jid, event_type, occurred_at, id);

CREATE TABLE IF NOT EXISTS episodic_participants (
  episode_id INTEGER NOT NULL REFERENCES episodic_memory(id) ON DELETE CASCADE,
  participant TEXT NOT NULL,
  PRIMARY KEY (episode_id, participant)
);
CREATE INDEX IF NOT EXISTS idx_episodic_participants_lookup ON episodic_participants(participant, episode_id);

CREATE TABLE IF NOT EXISTS episodic_sources (
  episode_id INTEGER NOT NULL REFERENCES episodic_memory(id) ON DELETE CASCADE,
  memory_id INTEGER NOT NULL REFERENCES chat_memory(id) ON DELETE CASCADE,
  PRIMARY KEY (episode_id, memory_id)
);
CREATE INDEX IF NOT EXISTS idx_episodic_sources_memory ON episodic_sources(memory_id, episode_id);
`

export const MEMORY_SCHEMA_V3 = `
CREATE UNIQUE INDEX IF NOT EXISTS idx_memory_message_id
  ON chat_memory(chat_jid, message_id)
  WHERE message_id IS NOT NULL;
`

function hasColumn(db, table, column) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all()
  return columns.some((entry) => entry.name === column)
}

export const MIGRATIONS = [
  {
    version: 1,
    name: 'baseline_schema',
    up(db) {
      db.exec(BASELINE_SCHEMA)
    }
  },
  {
    version: 2,
    name: 'persistent_memory',
    up(db) {
      // Data lama tidak di-backfill; identitas pengirim historis tetap NULL.
      if (!hasColumn(db, 'chat_memory', 'sender_jid')) {
        db.exec('ALTER TABLE chat_memory ADD COLUMN sender_jid TEXT')
      }
      db.exec(MEMORY_SCHEMA_V2)
    }
  },
  {
    version: 3,
    name: 'memory_message_id',
    up(db) {
      // ID pesan WhatsApp untuk deduplikasi; data historis tetap NULL.
      if (!hasColumn(db, 'chat_memory', 'message_id')) {
        db.exec('ALTER TABLE chat_memory ADD COLUMN message_id TEXT')
      }
      db.exec(MEMORY_SCHEMA_V3)
    }
  }
]

export function getSchemaVersion(db) {
  const row = db.prepare('PRAGMA user_version').get()
  return Number(row?.user_version || 0)
}

/**
 * Jalankan migration yang belum diterapkan. Aman dipanggil berulang kali.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {{ migrations?: typeof MIGRATIONS }} options
 * @returns {number} versi skema setelah migration
 */
export function runMigrations(db, { migrations = MIGRATIONS } = {}) {
  const ordered = [...migrations].sort((a, b) => a.version - b.version)
  let current = getSchemaVersion(db)

  for (const migration of ordered) {
    if (!Number.isInteger(migration.version) || migration.version <= 0) {
      throw new Error(`Versi migration tidak valid: ${migration.version}`)
    }
    if (migration.version <= current) continue
    if (migration.version !== current + 1) {
      throw new Error(`Migration tidak berurutan: versi ${migration.version} setelah ${current}`)
    }
    if (typeof migration.up !== 'function') {
      throw new Error(`Migration v${migration.version} tidak memiliki fungsi up()`)
    }

    db.exec('BEGIN IMMEDIATE')
    try {
      migration.up(db)
      db.exec(`PRAGMA user_version = ${migration.version}`)
      db.exec('COMMIT')
      current = migration.version
    } catch (error) {
      try {
        db.exec('ROLLBACK')
      } catch {
        // Transaksi mungkin sudah tidak aktif; error asli tetap dilempar.
      }
      throw new Error(`Migrasi database v${migration.version} gagal: ${error.message}`, {
        cause: error
      })
    }
  }

  return current
}
