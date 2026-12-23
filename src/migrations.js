/**
 * Migration database Celia.
 *
 * Versi disimpan di PRAGMA user_version. Setiap migration berjalan berurutan
 * dalam satu transaksi; jika gagal seluruh perubahan versi itu di-rollback dan
 * user_version tidak dinaikkan.
 */

export const SCHEMA_VERSION = 8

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

export const SOCIAL_SCHEMA_V4 = `
CREATE TABLE IF NOT EXISTS member_relationships (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_jid TEXT NOT NULL,
  member_a TEXT NOT NULL,
  member_b TEXT NOT NULL,
  relation_type TEXT NOT NULL,
  description TEXT,
  source TEXT NOT NULL DEFAULT 'explicit' CHECK (source IN ('explicit', 'observed')),
  evidence_count INTEGER NOT NULL DEFAULT 1 CHECK (evidence_count >= 1),
  confidence REAL NOT NULL DEFAULT 0.5 CHECK (confidence >= 0 AND confidence <= 1),
  importance REAL NOT NULL DEFAULT 0.5 CHECK (importance >= 0 AND importance <= 1),
  first_seen_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (chat_jid, member_a, member_b, relation_type),
  CHECK (member_a != member_b)
);
CREATE INDEX IF NOT EXISTS idx_relationships_chat_a ON member_relationships(chat_jid, member_a, last_seen_at DESC);
CREATE INDEX IF NOT EXISTS idx_relationships_chat_b ON member_relationships(chat_jid, member_b, last_seen_at DESC);

CREATE TABLE IF NOT EXISTS episode_members (
  episode_id INTEGER NOT NULL REFERENCES episodic_memory(id) ON DELETE CASCADE,
  chat_jid TEXT NOT NULL,
  member_jid TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (episode_id, member_jid)
);
CREATE INDEX IF NOT EXISTS idx_episode_members_lookup ON episode_members(chat_jid, member_jid, episode_id);

INSERT OR IGNORE INTO episode_members (episode_id, chat_jid, member_jid, created_at)
SELECT ep.episode_id, e.chat_jid, ep.participant, e.created_at
FROM episodic_participants ep
JOIN episodic_memory e ON e.id = ep.episode_id;

CREATE TABLE IF NOT EXISTS interaction_patterns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_jid TEXT NOT NULL,
  member_jid TEXT NOT NULL,
  pattern_type TEXT NOT NULL,
  topic TEXT NOT NULL DEFAULT '',
  description TEXT,
  count INTEGER NOT NULL DEFAULT 1 CHECK (count >= 1),
  confidence REAL NOT NULL DEFAULT 0.5 CHECK (confidence >= 0 AND confidence <= 1),
  importance REAL NOT NULL DEFAULT 0.5 CHECK (importance >= 0 AND importance <= 1),
  first_seen_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (chat_jid, member_jid, pattern_type, topic)
);
CREATE INDEX IF NOT EXISTS idx_interactions_chat_member ON interaction_patterns(chat_jid, member_jid, updated_at DESC);

CREATE TABLE IF NOT EXISTS member_boundaries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_jid TEXT NOT NULL,
  member_jid TEXT NOT NULL,
  boundary_type TEXT NOT NULL CHECK (boundary_type IN ('topic', 'interaction', 'communication')),
  subject TEXT NOT NULL,
  action TEXT NOT NULL DEFAULT 'avoid' CHECK (action IN ('avoid', 'stop', 'prefer')),
  detail TEXT,
  source TEXT NOT NULL DEFAULT 'explicit' CHECK (source IN ('explicit', 'inferred')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (chat_jid, member_jid, boundary_type, subject)
);
CREATE INDEX IF NOT EXISTS idx_boundaries_chat_member ON member_boundaries(chat_jid, member_jid);

CREATE TABLE IF NOT EXISTS conversation_continuity (
  chat_jid TEXT NOT NULL,
  member_jid TEXT NOT NULL,
  last_topic TEXT,
  previous_topic TEXT,
  last_topic_at INTEGER,
  last_message_at INTEGER,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (chat_jid, member_jid)
);
CREATE INDEX IF NOT EXISTS idx_continuity_chat_updated ON conversation_continuity(chat_jid, updated_at DESC);
`

export const COGNITIVE_SCHEMA_V5 = `
CREATE TABLE IF NOT EXISTS goals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_jid TEXT NOT NULL,
  member_jid TEXT,
  goal_type TEXT NOT NULL CHECK (goal_type IN ('conversation', 'temporary', 'long_term')),
  description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'cancelled', 'expired', 'irrelevant')),
  episode_id INTEGER REFERENCES episodic_memory(id) ON DELETE SET NULL,
  dedupe_key TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  completed_at INTEGER,
  cancelled_at INTEGER,
  UNIQUE (chat_jid, dedupe_key)
);
CREATE INDEX IF NOT EXISTS idx_goals_chat_member_status ON goals(chat_jid, member_jid, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_goals_expiry ON goals(status, expires_at);

CREATE TABLE IF NOT EXISTS cognitive_decisions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_jid TEXT NOT NULL,
  member_jid TEXT,
  intent TEXT NOT NULL,
  action TEXT NOT NULL,
  confidence REAL NOT NULL DEFAULT 0.5 CHECK (confidence >= 0 AND confidence <= 1),
  reason TEXT,
  requires_approval INTEGER NOT NULL DEFAULT 0,
  tool_name TEXT,
  plan_json TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cognitive_decisions_chat ON cognitive_decisions(chat_jid, created_at DESC);

CREATE TABLE IF NOT EXISTS reflections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_jid TEXT NOT NULL,
  member_jid TEXT,
  decision_id INTEGER REFERENCES cognitive_decisions(id) ON DELETE SET NULL,
  goal_id INTEGER REFERENCES goals(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  success INTEGER NOT NULL DEFAULT 0,
  issues TEXT NOT NULL DEFAULT '[]',
  summary TEXT NOT NULL,
  episodes_used TEXT NOT NULL DEFAULT '[]',
  confidence_before REAL,
  confidence_after REAL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_reflections_chat_member ON reflections(chat_jid, member_jid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reflections_issues ON reflections(chat_jid, issues);
`

export const ADAPTIVE_SCHEMA_V6 = `
CREATE TABLE IF NOT EXISTS adaptive_knowledge (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_jid TEXT NOT NULL,
  member_jid TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('fact', 'preference', 'correction', 'hypothesis')),
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  confidence REAL NOT NULL DEFAULT 0.5 CHECK (confidence >= 0 AND confidence <= 1),
  importance REAL NOT NULL DEFAULT 0.5 CHECK (importance >= 0 AND importance <= 1),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'conflicted', 'superseded', 'expired', 'rejected')),
  provenance TEXT NOT NULL DEFAULT 'llm_extraction',
  source_message_ids TEXT NOT NULL DEFAULT '[]',
  source_message_refs TEXT NOT NULL DEFAULT '[]',
  evidence_quotes TEXT NOT NULL DEFAULT '[]',
  evidence_count INTEGER NOT NULL DEFAULT 1 CHECK (evidence_count >= 1),
  observed_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  expires_at INTEGER,
  superseded_by INTEGER,
  dedupe_key TEXT NOT NULL,
  UNIQUE (chat_jid, dedupe_key)
);
CREATE INDEX IF NOT EXISTS idx_adaptive_chat_member_status ON adaptive_knowledge(chat_jid, member_jid, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_adaptive_chat_key ON adaptive_knowledge(chat_jid, member_jid, key, status);
CREATE INDEX IF NOT EXISTS idx_adaptive_expiry ON adaptive_knowledge(status, expires_at);

CREATE TABLE IF NOT EXISTS learning_state (
  job TEXT NOT NULL,
  chat_jid TEXT NOT NULL,
  member_jid TEXT NOT NULL DEFAULT '',
  cursor INTEGER NOT NULL DEFAULT 0,
  last_run_at INTEGER,
  last_success_at INTEGER,
  lease_until INTEGER,
  lease_owner TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  retry_after INTEGER,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (job, chat_jid, member_jid)
);
CREATE INDEX IF NOT EXISTS idx_learning_state_lease ON learning_state(lease_until);
`

export const AUTONOMY_SCHEMA_V7 = `
CREATE TABLE IF NOT EXISTS autonomous_strategies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_jid TEXT NOT NULL,
  member_jid TEXT NOT NULL DEFAULT '',
  strategy_key TEXT NOT NULL,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'effective', 'ineffective', 'rolled_back', 'expired')),
  attempts INTEGER NOT NULL DEFAULT 1 CHECK (attempts >= 1),
  successes INTEGER NOT NULL DEFAULT 0 CHECK (successes >= 0),
  failures INTEGER NOT NULL DEFAULT 0 CHECK (failures >= 0),
  confidence REAL NOT NULL DEFAULT 0.5 CHECK (confidence >= 0 AND confidence <= 1),
  reason TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  expires_at INTEGER,
  UNIQUE (chat_jid, member_jid, strategy_key)
);
CREATE INDEX IF NOT EXISTS idx_strategies_chat_status ON autonomous_strategies(chat_jid, status, updated_at DESC);

CREATE TABLE IF NOT EXISTS social_initiatives (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_jid TEXT NOT NULL,
  member_jid TEXT,
  kind TEXT NOT NULL,
  reason TEXT,
  message TEXT,
  status TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('sent', 'skipped', 'failed')),
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_initiatives_chat_time ON social_initiatives(chat_jid, created_at DESC);
`

export const GROUP_SCHEMA_V8 = `
CREATE TABLE IF NOT EXISTS group_topics (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_jid TEXT NOT NULL,
  topic_key TEXT NOT NULL,
  name TEXT NOT NULL,
  summary TEXT,
  status TEXT NOT NULL DEFAULT 'emerging' CHECK (status IN ('emerging', 'active', 'cooling', 'completed', 'superseded', 'reopened')),
  confidence REAL NOT NULL DEFAULT 0.5 CHECK (confidence >= 0 AND confidence <= 1),
  first_seen_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  closed_at INTEGER,
  status_reason TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (chat_jid, topic_key)
);
CREATE INDEX IF NOT EXISTS idx_group_topics_chat_status ON group_topics(chat_jid, status, last_seen_at DESC);

CREATE TABLE IF NOT EXISTS group_topic_participants (
  topic_id INTEGER NOT NULL REFERENCES group_topics(id) ON DELETE CASCADE,
  member_jid TEXT NOT NULL,
  member_name TEXT,
  first_seen_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  message_count INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (topic_id, member_jid)
);
CREATE INDEX IF NOT EXISTS idx_group_topic_participants_member ON group_topic_participants(member_jid, topic_id);

CREATE TABLE IF NOT EXISTS group_topic_sources (
  topic_id INTEGER NOT NULL REFERENCES group_topics(id) ON DELETE CASCADE,
  memory_id INTEGER NOT NULL REFERENCES chat_memory(id) ON DELETE CASCADE,
  message_id TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (topic_id, memory_id)
);
CREATE INDEX IF NOT EXISTS idx_group_topic_sources_memory ON group_topic_sources(memory_id, topic_id);

CREATE TABLE IF NOT EXISTS group_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_jid TEXT NOT NULL,
  source_memory_id INTEGER REFERENCES chat_memory(id) ON DELETE SET NULL,
  source_message_id TEXT,
  target_member_jid TEXT NOT NULL,
  violation_type TEXT NOT NULL,
  reason TEXT NOT NULL,
  excerpt TEXT,
  confidence REAL NOT NULL DEFAULT 0.7 CHECK (confidence >= 0 AND confidence <= 1),
  admin_jids TEXT NOT NULL DEFAULT '[]',
  message TEXT,
  status TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('sent', 'skipped', 'failed', 'dismissed', 'confirmed')),
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_group_reports_chat_time ON group_reports(chat_jid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_group_reports_target ON group_reports(chat_jid, target_member_jid, created_at DESC);

CREATE TABLE IF NOT EXISTS group_social_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_jid TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK (event_type IN ('help', 'shared_project', 'shared_interest', 'topic_involved', 'avoid_topic')),
  actor_member_jid TEXT NOT NULL,
  target_member_jid TEXT,
  topic TEXT,
  description TEXT,
  confidence REAL NOT NULL DEFAULT 0.6 CHECK (confidence >= 0 AND confidence <= 1),
  source_memory_id INTEGER REFERENCES chat_memory(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_group_social_events_chat ON group_social_events(chat_jid, event_type, created_at DESC);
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
  },
  {
    version: 4,
    name: 'social_intelligence',
    up(db) {
      db.exec(SOCIAL_SCHEMA_V4)
    }
  },
  {
    version: 5,
    name: 'cognitive_engine',
    up(db) {
      db.exec(COGNITIVE_SCHEMA_V5)
    }
  },
  {
    version: 6,
    name: 'adaptive_intelligence',
    up(db) {
      const boundaryColumns = [
        ['confidence', 'REAL NOT NULL DEFAULT 1'],
        ['provenance', 'TEXT'],
        ['source_message_id', 'TEXT'],
        ['evidence_count', 'INTEGER NOT NULL DEFAULT 1'],
        ['last_seen_at', 'INTEGER'],
        ['expires_at', 'INTEGER']
      ]
      for (const [column, definition] of boundaryColumns) {
        if (!hasColumn(db, 'member_boundaries', column)) {
          db.exec(`ALTER TABLE member_boundaries ADD COLUMN ${column} ${definition}`)
        }
      }
      db.exec(ADAPTIVE_SCHEMA_V6)
    }
  },
  {
    version: 7,
    name: 'autonomous_governance',
    up(db) {
      db.exec(AUTONOMY_SCHEMA_V7)
    }
  },
  {
    version: 8,
    name: 'group_social_cognition',
    up(db) {
      db.exec(GROUP_SCHEMA_V8)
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
