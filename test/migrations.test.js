import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Store } from '../src/db.js'
import { MIGRATIONS, SCHEMA_VERSION, getSchemaVersion, runMigrations } from '../src/migrations.js'

function tempFile() {
  fs.mkdirSync('/tmp/opencode', { recursive: true })
  const dir = fs.mkdtempSync(path.join('/tmp/opencode', 'celia-migration-'))
  return path.join(dir, 'test.db')
}

function tableNames(db) {
  return new Set(
    db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all()
      .map((row) => row.name)
  )
}

test('migrasi database baru membuat skema versi terbaru', () => {
  const file = tempFile()
  const db = new DatabaseSync(file)
  try {
    const version = runMigrations(db)
    assert.equal(version, SCHEMA_VERSION)
    assert.equal(getSchemaVersion(db), SCHEMA_VERSION)
    const tables = tableNames(db)
    for (const table of [
      'chat_memory',
      'chat_style',
      'member_profile',
      'chat_mood',
      'episodic_memory',
      'episodic_participants',
      'episodic_sources',
      'member_relationships',
      'episode_members',
      'interaction_patterns',
      'member_boundaries',
      'conversation_continuity',
      'goals',
      'cognitive_decisions',
      'reflections',
      'adaptive_knowledge',
      'learning_state',
      'autonomous_strategies',
      'social_initiatives',
      'group_topics',
      'group_topic_participants',
      'group_topic_sources',
      'group_reports',
      'group_social_events'
    ]) {
      assert.ok(tables.has(table), `tabel ${table} harus ada`)
    }
    const memoryColumns = db
      .prepare('PRAGMA table_info(chat_memory)')
      .all()
      .map((column) => column.name)
    assert.ok(memoryColumns.includes('sender_jid'))
    assert.ok(memoryColumns.includes('message_id'))
    const indexes = new Set(
      db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'index'")
        .all()
        .map((row) => row.name)
    )
    assert.ok(indexes.has('idx_memory_chat_sender'))
    assert.ok(indexes.has('idx_memory_message_id'))
    assert.ok(indexes.has('idx_episodic_chat_time'))
    assert.ok(indexes.has('idx_episodic_chat_type_time'))
    assert.ok(indexes.has('idx_relationships_chat_a'))
    assert.ok(indexes.has('idx_relationships_chat_b'))
    assert.ok(indexes.has('idx_episode_members_lookup'))
    assert.ok(indexes.has('idx_interactions_chat_member'))
    assert.ok(indexes.has('idx_boundaries_chat_member'))
    assert.ok(indexes.has('idx_continuity_chat_updated'))
    assert.ok(indexes.has('idx_goals_chat_member_status'))
    assert.ok(indexes.has('idx_goals_expiry'))
    assert.ok(indexes.has('idx_cognitive_decisions_chat'))
    assert.ok(indexes.has('idx_reflections_chat_member'))
    assert.ok(indexes.has('idx_reflections_issues'))
    assert.ok(indexes.has('idx_adaptive_chat_member_status'))
    assert.ok(indexes.has('idx_adaptive_chat_key'))
    assert.ok(indexes.has('idx_adaptive_expiry'))
    assert.ok(indexes.has('idx_learning_state_lease'))
    assert.ok(indexes.has('idx_strategies_chat_status'))
    assert.ok(indexes.has('idx_initiatives_chat_time'))
    assert.ok(indexes.has('idx_group_topics_chat_status'))
    assert.ok(indexes.has('idx_group_topic_participants_member'))
    assert.ok(indexes.has('idx_group_topic_sources_memory'))
    assert.ok(indexes.has('idx_group_reports_chat_time'))
    assert.ok(indexes.has('idx_group_reports_target'))
    assert.ok(indexes.has('idx_group_social_events_chat'))
  } finally {
    db.close()
  }
})

test('migrasi database lama mempertahankan data dan sender_jid tetap NULL', () => {
  const file = tempFile()
  const oldDb = new DatabaseSync(file)
  try {
    oldDb.exec(`
      CREATE TABLE chat_memory (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        chat_jid TEXT NOT NULL,
        role TEXT NOT NULL,
        name TEXT,
        content TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      INSERT INTO chat_memory (chat_jid, role, name, content, created_at)
      VALUES ('g@g.us', 'user', 'Andi', 'pesan lama', 1234);
    `)
    assert.equal(getSchemaVersion(oldDb), 0)
  } finally {
    oldDb.close()
  }

  const store = new Store(file)
  try {
    assert.equal(getSchemaVersion(store.db), SCHEMA_VERSION)
    const oldRows = store.recentMemory('g@g.us', 10)
    assert.equal(oldRows.length, 1)
    assert.equal(oldRows[0].content, 'pesan lama')
    assert.equal(oldRows[0].sender_jid, null)
    assert.equal(oldRows[0].message_id, null)
    assert.equal(store.getKV('tidak-ada'), null)

    store.appendMemory({
      chatJid: 'g@g.us',
      role: 'user',
      name: 'Budi',
      content: 'pesan baru',
      senderJid: '628222@s.whatsapp.net',
      messageId: 'WA-LAMA-1'
    })
    const rows = store.recentMemory('g@g.us', 10)
    assert.deepEqual(
      rows.map((row) => [row.content, row.sender_jid, row.message_id]),
      [
        ['pesan lama', null, null],
        ['pesan baru', '628222@s.whatsapp.net', 'WA-LAMA-1']
      ]
    )
  } finally {
    store.close()
  }

  // Membuka ulang database tidak menjalankan ulang migration yang sudah ada.
  const reopened = new Store(file)
  try {
    assert.equal(getSchemaVersion(reopened.db), SCHEMA_VERSION)
    assert.equal(reopened.recentMemory('g@g.us', 10).length, 2)
  } finally {
    reopened.close()
  }
})

test('migration aman dijalankan berulang kali', () => {
  const file = tempFile()
  const db = new DatabaseSync(file)
  try {
    assert.equal(runMigrations(db), SCHEMA_VERSION)
    assert.equal(runMigrations(db), SCHEMA_VERSION)
    assert.equal(runMigrations(db, { migrations: MIGRATIONS }), SCHEMA_VERSION)
    assert.equal(getSchemaVersion(db), SCHEMA_VERSION)
    const columns = db
      .prepare('PRAGMA table_info(chat_memory)')
      .all()
      .filter((column) => column.name === 'sender_jid' || column.name === 'message_id')
    assert.equal(columns.length, 2)
  } finally {
    db.close()
  }
})

test('migration gagal di-rollback dan user_version tidak naik', () => {
  const db = new DatabaseSync(':memory:')
  try {
    const migrations = [
      {
        version: 1,
        name: 'aman',
        up(database) {
          database.exec('CREATE TABLE satu (id INTEGER PRIMARY KEY, nilai TEXT)')
          database.exec("INSERT INTO satu (id, nilai) VALUES (7, 'tetap')")
        }
      },
      {
        version: 2,
        name: 'gagal',
        up(database) {
          database.exec('CREATE TABLE dua (id INTEGER)')
          database.exec("UPDATE satu SET nilai = 'berubah' WHERE id = 7")
          throw new Error('boom')
        }
      }
    ]
    assert.throws(() => runMigrations(db, { migrations }), /v2 gagal.*boom/)
    assert.equal(getSchemaVersion(db), 1)
    const tables = tableNames(db)
    assert.ok(tables.has('satu'))
    assert.ok(!tables.has('dua'))
    assert.deepEqual(
      db.prepare('SELECT id, nilai FROM satu').all().map((row) => [row.id, row.nilai]),
      [[7, 'tetap']]
    )
  } finally {
    db.close()
  }
})

test('database Phase 2 (versi 4) naik ke versi terbaru tanpa kehilangan data sosial', () => {
  const file = tempFile()
  const phase2 = [
    MIGRATIONS.find((migration) => migration.version === 1),
    MIGRATIONS.find((migration) => migration.version === 2),
    MIGRATIONS.find((migration) => migration.version === 3),
    MIGRATIONS.find((migration) => migration.version === 4)
  ]
  const db = new DatabaseSync(file)
  try {
    assert.equal(runMigrations(db, { migrations: phase2 }), 4)
    db.exec(`
      INSERT INTO member_relationships
        (chat_jid, member_a, member_b, relation_type, description, source, evidence_count, confidence, importance, first_seen_at, last_seen_at, updated_at)
      VALUES ('g@g.us', '628111@s.whatsapp.net', '628222@s.whatsapp.net', 'teman', 'teman dekat', 'explicit', 1, 0.7, 0.5, 100, 100, 100);
      INSERT INTO interaction_patterns
        (chat_jid, member_jid, pattern_type, topic, description, count, confidence, importance, first_seen_at, last_seen_at, updated_at)
      VALUES ('g@g.us', '628111@s.whatsapp.net', 'humor', '', 'bercanda', 2, 0.45, 0.4, 100, 120, 120);
      INSERT INTO member_boundaries
        (chat_jid, member_jid, boundary_type, subject, action, detail, source, created_at, updated_at)
      VALUES ('g@g.us', '628111@s.whatsapp.net', 'topic', 'anime', 'avoid', 'jangan bahas', 'explicit', 100, 100);
      INSERT INTO conversation_continuity
        (chat_jid, member_jid, last_topic, previous_topic, last_topic_at, last_message_at, updated_at)
      VALUES ('g@g.us', '628111@s.whatsapp.net', 'film', 'anime', 200, 200, 200);
    `)
  } finally {
    db.close()
  }

  const store = new Store(file)
  try {
    assert.equal(getSchemaVersion(store.db), SCHEMA_VERSION)
    assert.equal(store.listRelationships({ chatJid: 'g@g.us' }).length, 1)
    assert.equal(store.listInteractionPatterns({ chatJid: 'g@g.us' }).length, 1)
    assert.equal(store.listBoundaries({ chatJid: 'g@g.us' }).length, 1)
    assert.equal(store.getContinuity('g@g.us', '628111@s.whatsapp.net').last_topic, 'film')
    assert.equal(store.listGoals({ chatJid: 'g@g.us' }).length, 0)
    assert.equal(store.listCognitiveDecisions({ chatJid: 'g@g.us' }).length, 0)
    assert.equal(store.listReflections({ chatJid: 'g@g.us' }).length, 0)
  } finally {
    store.close()
  }
})

test('database Phase 1 (versi 3) naik ke versi 4 tanpa kehilangan data', () => {
  const file = tempFile()
  const phase1 = [
    MIGRATIONS.find((migration) => migration.version === 1),
    MIGRATIONS.find((migration) => migration.version === 2),
    MIGRATIONS.find((migration) => migration.version === 3)
  ]
  const db = new DatabaseSync(file)
  try {
    assert.equal(runMigrations(db, { migrations: phase1 }), 3)
    db.exec(`
      INSERT INTO chat_memory (chat_jid, role, name, content, sender_jid, message_id, created_at)
      VALUES ('g@g.us', 'user', 'Andi', 'pesan phase 1', '628111@s.whatsapp.net', 'WA-1', 100);
      INSERT INTO episodic_memory (chat_jid, event_type, topic, description, participants, importance, confidence, occurred_at, created_at, source_memory_ids, dedupe_key)
      VALUES ('g@g.us', 'rencana', 'anime', 'rencana nonton', '["628111@s.whatsapp.net"]', 0.8, 0.7, 100, 100, '[1]', 'kunci-1');
      INSERT INTO episodic_participants (episode_id, participant)
      VALUES (1, '628111@s.whatsapp.net');
    `)
  } finally {
    db.close()
  }

  const store = new Store(file)
  try {
    assert.equal(getSchemaVersion(store.db), SCHEMA_VERSION)
    assert.equal(store.recentMemory('g@g.us', 5)[0].content, 'pesan phase 1')
    assert.equal(store.recentMemory('g@g.us', 5)[0].sender_jid, '628111@s.whatsapp.net')
    assert.equal(store.recentMemory('g@g.us', 5)[0].message_id, 'WA-1')
    assert.equal(store.getEpisode(1).description, 'rencana nonton')
    assert.deepEqual(store.listEpisodeMembers(1), ['628111@s.whatsapp.net'])
    assert.equal(store.listRelationships({ chatJid: 'g@g.us' }).length, 0)
  } finally {
    store.close()
  }
})

test('database Phase 3 (versi 5) naik ke versi terbaru tanpa kehilangan data', () => {
  const file = tempFile()
  const phase3 = [1, 2, 3, 4, 5].map((version) =>
    MIGRATIONS.find((migration) => migration.version === version)
  )
  const db = new DatabaseSync(file)
  try {
    assert.equal(runMigrations(db, { migrations: phase3 }), 5)
    db.exec(`
      INSERT INTO chat_memory (chat_jid, role, name, content, sender_jid, message_id, created_at)
      VALUES ('g@g.us', 'user', 'Andi', 'aku suka anime', '628111@s.whatsapp.net', 'WA-5', 100);
      INSERT INTO episodic_memory (chat_jid, event_type, topic, description, participants, importance, confidence, occurred_at, created_at, source_memory_ids, dedupe_key)
      VALUES ('g@g.us', 'rencana', 'anime', 'rencana nonton', '["628111@s.whatsapp.net"]', 0.8, 0.7, 100, 100, '[1]', 'kunci-5');
      INSERT INTO member_boundaries (chat_jid, member_jid, boundary_type, subject, action, detail, source, created_at, updated_at)
      VALUES ('g@g.us', '628111@s.whatsapp.net', 'topic', 'anime', 'avoid', 'lama', 'explicit', 100, 100);
      INSERT INTO goals (chat_jid, member_jid, goal_type, description, status, episode_id, dedupe_key, created_at, updated_at, expires_at)
      VALUES ('g@g.us', '628111@s.whatsapp.net', 'temporary', 'cari anime', 'active', 1, 'goal-5', 100, 100, 5000);
      INSERT INTO cognitive_decisions (chat_jid, member_jid, intent, action, confidence, reason, requires_approval, tool_name, plan_json, created_at)
      VALUES ('g@g.us', '628111@s.whatsapp.net', 'question', 'respond', 0.8, 'jawab', 0, NULL, '[]', 100);
      INSERT INTO reflections (chat_jid, member_jid, decision_id, goal_id, action, success, issues, summary, episodes_used, confidence_before, confidence_after, created_at)
      VALUES ('g@g.us', '628111@s.whatsapp.net', 1, 1, 'respond', 1, '[]', 'ok', '[1]', 0.8, 0.85, 100);
    `)
  } finally {
    db.close()
  }

  const store = new Store(file)
  try {
    assert.equal(getSchemaVersion(store.db), SCHEMA_VERSION)
    assert.equal(store.recentMemory('g@g.us', 5)[0].content, 'aku suka anime')
    assert.equal(store.getEpisode(1).description, 'rencana nonton')
    assert.equal(store.getGoal(1).description, 'cari anime')
    assert.equal(store.listCognitiveDecisions({ chatJid: 'g@g.us' }).length, 1)
    assert.equal(store.listReflections({ chatJid: 'g@g.us' }).length, 1)

    const boundary = store.getBoundary(
      'g@g.us',
      '628111@s.whatsapp.net',
      'topic',
      'anime'
    )
    assert.equal(boundary.detail, 'lama')
    assert.equal(boundary.confidence, 1)
    assert.equal(boundary.evidence_count, 1)
    assert.equal(boundary.provenance, null)

    assert.equal(store.listAdaptiveKnowledge({ chatJid: 'g@g.us', includeExpired: true }).length, 0)
    assert.equal(store.listLearningStates({ chatJid: 'g@g.us' }).length, 0)
  } finally {
    store.close()
  }
})

test('database Phase 4 (versi 6) naik ke versi terbaru tanpa kehilangan data adaptif', () => {
  const file = tempFile()
  const phase4 = [1, 2, 3, 4, 5, 6].map((version) =>
    MIGRATIONS.find((migration) => migration.version === version)
  )
  const db = new DatabaseSync(file)
  try {
    assert.equal(runMigrations(db, { migrations: phase4 }), 6)
    db.exec(`
      INSERT INTO chat_memory (chat_jid, role, name, content, sender_jid, message_id, created_at)
      VALUES ('g@g.us', 'user', 'Andi', 'aku suka anime', '628111@s.whatsapp.net', 'WA-6', 100);
      INSERT INTO member_profile (chat_jid, member_jid, name, facts, updated_at)
      VALUES ('g@g.us', '628111@s.whatsapp.net', 'Andi', 'suka anime', 100);
      INSERT INTO adaptive_knowledge
        (chat_jid, member_jid, kind, key, value, confidence, importance, status, provenance, source_message_ids, source_message_refs, evidence_quotes, evidence_count, observed_at, created_at, updated_at, dedupe_key)
      VALUES ('g@g.us', '628111@s.whatsapp.net', 'fact', 'suka_anime', 'suka anime', 0.9, 0.7, 'active', 'stated_in_chat', '[1]', '["WA-6"]', '["suka anime"]', 1, 100, 100, 100, 'dedupe-6');
      INSERT INTO learning_state (job, chat_jid, member_jid, cursor, last_run_at, last_success_at, lease_until, lease_owner, attempts, last_error, retry_after, updated_at)
      VALUES ('profile', 'g@g.us', '628111@s.whatsapp.net', 1, 100, 100, NULL, NULL, 0, NULL, NULL, 100);
    `)
  } finally {
    db.close()
  }

  const store = new Store(file)
  try {
    assert.equal(getSchemaVersion(store.db), SCHEMA_VERSION)
    assert.equal(store.getMemberProfile('g@g.us', '628111@s.whatsapp.net').facts, 'suka anime')
    assert.equal(store.listAdaptiveKnowledge({ chatJid: 'g@g.us', includeExpired: true }).length, 1)
    assert.equal(store.getLearningState('profile', 'g@g.us', '628111@s.whatsapp.net').cursor, 1)
    assert.equal(store.listAutonomousStrategies({ chatJid: 'g@g.us' }).length, 0)
    assert.equal(store.listSocialInitiatives({ chatJid: 'g@g.us' }).length, 0)
  } finally {
    store.close()
  }
})

test('database Phase 5 (versi 7) naik ke versi terbaru tanpa kehilangan data', () => {
  const file = tempFile()
  const phase5 = [1, 2, 3, 4, 5, 6, 7].map((version) =>
    MIGRATIONS.find((migration) => migration.version === version)
  )
  const db = new DatabaseSync(file)
  try {
    assert.equal(runMigrations(db, { migrations: phase5 }), 7)
    db.exec(`
      INSERT INTO chat_memory (chat_jid, role, name, content, sender_jid, message_id, created_at)
      VALUES ('g@g.us', 'user', 'Andi', 'aku suka anime', '628111@s.whatsapp.net', 'WA-7', 100);
      INSERT INTO member_boundaries (chat_jid, member_jid, boundary_type, subject, action, detail, source, created_at, updated_at, confidence)
      VALUES ('g@g.us', '628111@s.whatsapp.net', 'topic', 'anime', 'avoid', 'lama', 'explicit', 100, 100, 1);
      INSERT INTO adaptive_knowledge
        (chat_jid, member_jid, kind, key, value, confidence, importance, status, provenance, source_message_ids, source_message_refs, evidence_quotes, evidence_count, observed_at, created_at, updated_at, dedupe_key)
      VALUES ('g@g.us', '628111@s.whatsapp.net', 'fact', 'suka_anime', 'suka anime', 0.9, 0.7, 'active', 'stated_in_chat', '[1]', '["WA-7"]', '["suka anime"]', 1, 100, 100, 100, 'dedupe-7');
      INSERT INTO learning_state (job, chat_jid, member_jid, cursor, last_run_at, last_success_at, lease_until, lease_owner, attempts, last_error, retry_after, updated_at)
      VALUES ('profile', 'g@g.us', '628111@s.whatsapp.net', 1, 100, 100, NULL, NULL, 0, NULL, NULL, 100);
      INSERT INTO autonomous_strategies (chat_jid, member_jid, strategy_key, description, status, attempts, successes, failures, confidence, reason, created_at, updated_at, expires_at)
      VALUES ('g@g.us', '628111@s.whatsapp.net', 'clarify_more', 'lebih jelas', 'active', 1, 0, 0, 0.55, 'intent_misread', 100, 100, 5000);
      INSERT INTO social_initiatives (chat_jid, member_jid, kind, reason, message, status, created_at)
      VALUES ('g@g.us', '628111@s.whatsapp.net', 'continue_topic', 'topik film', 'filmnya gimana?', 'sent', 100);
    `)
  } finally {
    db.close()
  }

  const store = new Store(file)
  try {
    assert.equal(getSchemaVersion(store.db), SCHEMA_VERSION)
    assert.equal(store.recentMemory('g@g.us', 5)[0].content, 'aku suka anime')
    assert.equal(store.listAdaptiveKnowledge({ chatJid: 'g@g.us', includeExpired: true }).length, 1)
    assert.equal(store.getLearningState('profile', 'g@g.us', '628111@s.whatsapp.net').cursor, 1)
    assert.equal(store.listAutonomousStrategies({ chatJid: 'g@g.us' }).length, 1)
    assert.equal(store.listSocialInitiatives({ chatJid: 'g@g.us' }).length, 1)
    assert.equal(store.listGroupTopics({ chatJid: 'g@g.us' }).length, 0)
    assert.equal(store.listGroupReports({ chatJid: 'g@g.us' }).length, 0)
    assert.equal(store.listGroupSocialEvents({ chatJid: 'g@g.us' }).length, 0)
  } finally {
    store.close()
  }
})

test('migration pertama yang gagal tidak meninggalkan perubahan', () => {
  const db = new DatabaseSync(':memory:')
  try {
    assert.throws(
      () =>
        runMigrations(db, {
          migrations: [
            {
              version: 1,
              name: 'gagal',
              up(database) {
                database.exec('CREATE TABLE sisa (id INTEGER)')
                throw new Error('gagal awal')
              }
            }
          ]
        }),
      /v1 gagal.*gagal awal/
    )
    assert.equal(getSchemaVersion(db), 0)
    assert.equal(tableNames(db).has('sisa'), false)
  } finally {
    db.close()
  }
})
