import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { Store } from '../src/db.js'
import { LEARNING_JOBS, LearningScheduler } from '../src/learning/scheduler.js'

const ANDI = '628111@s.whatsapp.net'

function tempStore() {
  fs.mkdirSync('/tmp/opencode', { recursive: true })
  const dir = fs.mkdtempSync(path.join('/tmp/opencode', 'celia-sched-'))
  return new Store(path.join(dir, 'test.db'))
}

test('lease SQLite mencegah dua proses menjalankan job sama dan cursor bertahan', async () => {
  const store = tempStore()
  try {
    let now = 1000
    const workerA = new LearningScheduler({
      store,
      now: () => now,
      owner: 'worker-a',
      defaultLeaseSec: 60,
      defaultTimeoutMs: 1000,
      retryBackoffSec: 60
    })
    const workerB = new LearningScheduler({
      store,
      now: () => now,
      owner: 'worker-b',
      defaultLeaseSec: 60,
      defaultTimeoutMs: 1000,
      retryBackoffSec: 60
    })

    let release
    const gate = new Promise((resolve) => {
      release = resolve
    })
    const first = workerA.runExclusive(
      { job: LEARNING_JOBS.PROFILE, chatJid: 'g@g.us', memberJid: ANDI },
      async () => {
        await gate
        return { cursor: 5 }
      }
    )
    const second = await workerB.runExclusive(
      { job: LEARNING_JOBS.PROFILE, chatJid: 'g@g.us', memberJid: ANDI },
      async () => ({ cursor: 9 })
    )
    assert.deepEqual(second, { ran: false, reason: 'lease_active' })

    release()
    const firstResult = await first
    assert.equal(firstResult.ran, true)
    assert.equal(firstResult.result.cursor, 5)

    const state = store.getLearningState(LEARNING_JOBS.PROFILE, 'g@g.us', ANDI)
    assert.equal(state.cursor, 5)
    assert.equal(state.lease_until, null)
    assert.equal(state.lease_owner, null)
    assert.equal(state.last_success_at, 1000)

    // Instance baru (simulasi restart) membaca cursor yang sama.
    const restarted = new LearningScheduler({ store, now: () => now, owner: 'worker-c' })
    assert.equal(
      restarted.cursor({ job: LEARNING_JOBS.PROFILE, chatJid: 'g@g.us', memberJid: ANDI }),
      5
    )
    const third = await restarted.runExclusive(
      { job: LEARNING_JOBS.PROFILE, chatJid: 'g@g.us', memberJid: ANDI },
      async () => ({ cursor: 8 })
    )
    assert.equal(third.ran, true)
    assert.equal(
      restarted.cursor({ job: LEARNING_JOBS.PROFILE, chatJid: 'g@g.us', memberJid: ANDI }),
      8
    )
  } finally {
    store.close()
  }
})

test('job gagal tidak memajukan cursor dan dicoba ulang setelah backoff', async () => {
  const store = tempStore()
  try {
    let now = 2000
    const scheduler = new LearningScheduler({
      store,
      now: () => now,
      owner: 'worker-a',
      retryBackoffSec: 60,
      defaultTimeoutMs: 1000
    })
    const base = { job: LEARNING_JOBS.PROFILE, chatJid: 'g@g.us', memberJid: ANDI }

    const first = await scheduler.runExclusive(base, async () => ({ cursor: 3 }))
    assert.equal(first.ran, true)

    const failed = await scheduler.runExclusive(base, async () => {
      throw new Error('boom')
    })
    assert.equal(failed.ran, true)
    assert.match(failed.error.message, /boom/)
    let state = store.getLearningState(base.job, base.chatJid, base.memberJid)
    assert.equal(state.cursor, 3)
    assert.equal(state.attempts, 1)
    assert.equal(state.last_error, 'boom')
    assert.equal(state.retry_after, 2060)
    assert.equal(state.lease_until, null)

    now = 2030
    const skipped = await scheduler.runExclusive(base, async () => ({ cursor: 99 }))
    assert.deepEqual(skipped, { ran: false, reason: 'retry_wait' })

    now = 2061
    const retry = await scheduler.runExclusive(base, async () => ({ cursor: 7 }))
    assert.equal(retry.ran, true)
    state = store.getLearningState(base.job, base.chatJid, base.memberJid)
    assert.equal(state.cursor, 7)
    assert.equal(state.attempts, 0)
    assert.equal(state.last_error, null)
    assert.equal(state.retry_after, null)
  } finally {
    store.close()
  }
})

test('job yang melewati batas waktu dihentikan dan dicatat gagal', async () => {
  const store = tempStore()
  try {
    let now = 3000
    const scheduler = new LearningScheduler({
      store,
      now: () => now,
      owner: 'worker-a',
      retryBackoffSec: 30,
      defaultTimeoutMs: 1000
    })
    const result = await scheduler.runExclusive(
      {
        job: LEARNING_JOBS.SUMMARY,
        chatJid: 'g@g.us',
        timeoutMs: 30
      },
      () => new Promise(() => {})
    )
    assert.equal(result.ran, true)
    assert.equal(result.error.name, 'TimeoutError')
    const state = store.getLearningState(LEARNING_JOBS.SUMMARY, 'g@g.us', '')
    assert.equal(state.cursor, 0)
    assert.equal(state.attempts, 1)
    assert.match(state.last_error, /timeout setelah 30ms/)
    assert.equal(state.lease_until, null)
  } finally {
    store.close()
  }
})

test('state scheduler terisolasi per chat dan per member', async () => {
  const store = tempStore()
  try {
    let now = 4000
    const scheduler = new LearningScheduler({ store, now: () => now })
    await scheduler.runExclusive(
      { job: LEARNING_JOBS.PROFILE, chatJid: 'g@g.us', memberJid: '628111@s.whatsapp.net' },
      async () => ({ cursor: 11 })
    )
    await scheduler.runExclusive(
      { job: LEARNING_JOBS.PROFILE, chatJid: 'g@g.us', memberJid: '628222@s.whatsapp.net' },
      async () => ({ cursor: 22 })
    )
    await scheduler.runExclusive(
      { job: LEARNING_JOBS.PROFILE, chatJid: 'h@g.us', memberJid: '628111@s.whatsapp.net' },
      async () => ({ cursor: 33 })
    )
    assert.equal(scheduler.cursor({ job: 'profile', chatJid: 'g@g.us', memberJid: '628111@s.whatsapp.net' }), 11)
    assert.equal(scheduler.cursor({ job: 'profile', chatJid: 'g@g.us', memberJid: '628222@s.whatsapp.net' }), 22)
    assert.equal(scheduler.cursor({ job: 'profile', chatJid: 'h@g.us', memberJid: '628111@s.whatsapp.net' }), 33)
    assert.equal(store.listLearningStates({ chatJid: 'g@g.us' }).length, 2)
    assert.equal(store.listLearningStates({ chatJid: 'h@g.us' }).length, 1)
  } finally {
    store.close()
  }
})
