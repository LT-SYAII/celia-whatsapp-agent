import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { Store } from '../src/db.js'
import { BudgetGuard } from '../src/budget.js'

function make(llmOverrides = {}) {
  fs.mkdirSync('/tmp/opencode', { recursive: true })
  const dir = fs.mkdtempSync(path.join('/tmp/opencode', 'celia-budget-'))
  const store = new Store(path.join(dir, 'test.db'))
  const alerts = []
  const config = {
    llm: {
      dailyTokenBudget: 1000,
      groupDailyTokenBudget: 600,
      budgetWarnRatio: 0.8,
      ...llmOverrides
    }
  }
  const budget = new BudgetGuard({
    store,
    config,
    timezone: 'Asia/Jakarta',
    onAlert: (key, text) => alerts.push({ key, text }),
    now: () => Date.UTC(2026, 11, 18, 2, 0, 0)
  })
  return { store, budget, alerts }
}

test('budget mencatat pemakaian global dan per chat', () => {
  const { store, budget } = make()
  try {
    budget.record({ chatJid: '1@g.us', promptTokens: 100, completionTokens: 50 })
    budget.record({ chatJid: '1@g.us', promptTokens: 200, completionTokens: 50 })
    budget.record({ chatJid: '2@g.us', promptTokens: 10, completionTokens: 10 })

    assert.equal(budget.usageToday().total, 420)
    assert.equal(budget.usageToday().calls, 3)
    assert.equal(budget.usageChat('1@g.us').total, 400)
    assert.equal(budget.usageChat('2@g.us').total, 20)
  } finally {
    store.close()
  }
})

test('budget mengirim alert saat mencapai rasio peringatan dan habis', () => {
  const { store, budget, alerts } = make({ groupDailyTokenBudget: 1000 })
  try {
    budget.record({ chatJid: '1@g.us', promptTokens: 800 })
    assert.ok(alerts.some((a) => a.key.startsWith('budget_hampir:global')))
    assert.equal(alerts.some((a) => a.key.startsWith('budget_habis')), false)

    budget.record({ chatJid: '1@g.us', promptTokens: 300 })
    assert.ok(alerts.some((a) => a.key.startsWith('budget_habis:global')))
    assert.ok(alerts.some((a) => a.key.startsWith('budget_habis:1@g.us')))
  } finally {
    store.close()
  }
})

test('check menghentikan balasan saat budget habis, kecuali owner', () => {
  const { store, budget } = make()
  try {
    budget.record({ chatJid: '1@g.us', promptTokens: 1100 })
    assert.equal(budget.check({ chatJid: '1@g.us', priority: true }).allowed, false)
    assert.equal(budget.check({ chatJid: '1@g.us', owner: true }).allowed, true)
    assert.equal(budget.check({ chatJid: '1@g.us', purpose: 'background' }).allowed, false)
    assert.equal(
      budget.check({ chatJid: '1@g.us', purpose: 'background' }).reason,
      'budget_global'
    )
    assert.equal(budget.check({ chatJid: '2@g.us', priority: false }).allowed, false)
  } finally {
    store.close()
  }
})

test('budget per grup habis menghentikan otonomi di grup itu saja', () => {
  const { store, budget } = make()
  try {
    budget.record({ chatJid: '1@g.us', promptTokens: 650 })
    assert.equal(budget.check({ chatJid: '1@g.us', priority: false }).allowed, false)
    assert.equal(budget.check({ chatJid: '2@g.us', priority: false }).allowed, true)
    // priority di grup yang budgetnya habis tetap ditolak? -> ditolak oleh groupExceeded
    assert.equal(budget.check({ chatJid: '1@g.us', priority: true }).allowed, false)
  } finally {
    store.close()
  }
})

test('tanpa budget (0) semua panggilan diizinkan', () => {
  const { store, budget } = make({ dailyTokenBudget: 0, groupDailyTokenBudget: 0 })
  try {
    budget.record({ chatJid: '1@g.us', promptTokens: 999999 })
    assert.equal(budget.check({ chatJid: '1@g.us', priority: false }).allowed, true)
  } finally {
    store.close()
  }
})
