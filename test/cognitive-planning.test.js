import test from 'node:test'
import assert from 'node:assert/strict'
import {
  PlanningEngine,
  formatPlanForPrompt,
  normalizePlanSteps
} from '../src/cognitive/planner.js'

test('normalizePlanSteps mengurutkan dependency dan membatasi jumlah langkah', () => {
  const steps = normalizePlanSteps(
    [
      { id: 'c', action: 'respond', description: 'jawab', dependsOn: ['b'] },
      { id: 'a', action: 'retrieve_memory', description: 'ambil memori' },
      { id: 'b', action: 'use_tool', toolName: 'info_grup', description: 'cek grup', dependsOn: [1] }
    ],
    { maxSteps: 3, allowedTools: ['info_grup'] }
  )
  assert.deepEqual(steps.map((step) => step.id), ['a', 'b', 'c'])
  assert.deepEqual(steps.find((step) => step.id === 'b').dependsOn, ['a'])
  assert.equal(steps.find((step) => step.id === 'b').toolName, 'info_grup')
  assert.equal(steps.find((step) => step.id === 'b').risk, 'low')

  const limited = normalizePlanSteps(
    [
      { action: 'respond', description: '1' },
      { action: 'respond', description: '2' },
      { action: 'respond', description: '3' }
    ],
    { maxSteps: 2 }
  )
  assert.equal(limited.length, 2)

  // Dependency indeks 0-based juga didukung.
  const byIndex = normalizePlanSteps([
    { id: 'first', action: 'respond' },
    { id: 'second', action: 'respond', dependsOn: [0] }
  ])
  assert.deepEqual(byIndex[0].dependsOn, [])
  assert.deepEqual(byIndex[1].dependsOn, ['first'])
})

test('normalizePlanSteps menolak siklus, self-dependency, dan dependency tak dikenal', () => {
  assert.throws(
    () =>
      normalizePlanSteps([
        { id: 'a', action: 'respond', dependsOn: ['b'] },
        { id: 'b', action: 'respond', dependsOn: ['a'] }
      ]),
    /siklus dependency/
  )
  assert.throws(
    () => normalizePlanSteps([{ id: 'a', action: 'respond', dependsOn: ['a'] }]),
    /dirinya sendiri/
  )
  assert.throws(
    () => normalizePlanSteps([{ id: 'a', action: 'respond', dependsOn: ['x'] }]),
    /tidak dikenal/
  )
  assert.throws(
    () => normalizePlanSteps([{ id: 'a', action: 'respond', dependsOn: [5] }]),
    /indeks langkah tidak valid/
  )
})

test('PlanningEngine membuat rencana default dan menurunkan tool yang tidak diizinkan', () => {
  const planner = new PlanningEngine()
  const fromMemory = planner.buildPlan({
    objective: 'jawab',
    decision: { action: 'retrieve_memory' },
    allowedTools: []
  })
  assert.deepEqual(
    fromMemory.steps.map((step) => step.action),
    ['retrieve_memory', 'respond']
  )
  assert.deepEqual(fromMemory.steps[1].dependsOn, ['step-1'])
  assert.equal(fromMemory.needsMoreInfo, true)

  const fromTool = planner.buildPlan({
    objective: 'cek',
    decision: { action: 'use_tool', toolName: 'info_grup', reason: 'cek info grup' },
    allowedTools: ['info_grup']
  })
  assert.equal(fromTool.steps[0].action, 'use_tool')
  assert.equal(fromTool.steps[0].toolName, 'info_grup')
  assert.equal(fromTool.steps[1].dependsOn[0], 'step-1')
  assert.equal(fromTool.error, null)

  const blockedTool = planner.buildPlan({
    objective: 'kick',
    decision: { action: 'respond' },
    rawPlan: [{ action: 'use_tool', toolName: 'keluarkan_member', description: 'kick' }],
    allowedTools: []
  })
  assert.equal(blockedTool.steps[0].action, 'respond')
  assert.equal(blockedTool.steps[0].toolName, null)
  assert.equal(blockedTool.steps[0].blocked, true)
})

test('updatePlan menghentikan langkah turunan saat gagal dan bisa stop total', () => {
  const planner = new PlanningEngine()
  const plan = planner.buildPlan({
    objective: 'tugas',
    decision: { action: 'retrieve_memory' },
    rawPlan: [
      { id: 'a', action: 'retrieve_memory', description: 'ambil' },
      { id: 'b', action: 'use_tool', toolName: 'info_grup', description: 'cek', dependsOn: ['a'] },
      { id: 'c', action: 'respond', description: 'jawab', dependsOn: ['a'] },
      { id: 'd', action: 'respond', description: 'tambahan' }
    ],
    allowedTools: ['info_grup']
  })
  assert.equal(plan.steps.length, 4)

  const afterA = planner.updatePlan(plan, { stepId: 'a', outcome: 'success' })
  assert.equal(afterA.status, 'in_progress')
  assert.equal(afterA.steps.find((step) => step.id === 'a').status, 'completed')

  const afterB = planner.updatePlan(afterA, { stepId: 'b', outcome: 'failure', note: 'tool error' })
  assert.equal(afterB.steps.find((step) => step.id === 'b').status, 'failed')
  assert.equal(afterB.steps.find((step) => step.id === 'b').note, 'tool error')
  // c bergantung pada b? c depends on a (sukses) → tetap pending; b tidak punya dependent.
  assert.equal(afterB.steps.find((step) => step.id === 'c').status, 'pending')
  assert.equal(afterB.status, 'in_progress')

  const stopped = planner.updatePlan(afterB, { stop: true, stopReason: 'tujuan tidak relevan' })
  assert.equal(stopped.status, 'stopped')
  assert.equal(stopped.stopped, true)
  assert.equal(stopped.stopReason, 'tujuan tidak relevan')
  assert.ok(stopped.steps.filter((step) => ['c', 'd'].includes(step.id)).every((step) => step.status === 'skipped'))

  // Kegagalan dependency melewati langkah turunan.
  const chain = planner.buildPlan({
    objective: 'rantai',
    decision: { action: 'respond' },
    rawPlan: [
      { id: 'a', action: 'respond' },
      { id: 'b', action: 'respond', dependsOn: ['a'] },
      { id: 'c', action: 'respond', dependsOn: ['b'] },
      { id: 'd', action: 'respond' }
    ]
  })
  const failedA = planner.updatePlan(chain, { stepId: 'a', outcome: 'failure' })
  assert.equal(failedA.steps.find((step) => step.id === 'b').status, 'skipped')
  assert.equal(failedA.steps.find((step) => step.id === 'c').status, 'skipped')
  assert.equal(failedA.steps.find((step) => step.id === 'd').status, 'pending')
  assert.equal(failedA.status, 'in_progress')

  const allDone = planner.updatePlan(planner.updatePlan(chain, { stepId: 'a', outcome: 'success' }), { stepId: 'b', outcome: 'success' })
  const final = planner.updatePlan(
    planner.updatePlan(allDone, { stepId: 'c', outcome: 'success' }),
    { stepId: 'd', outcome: 'success' }
  )
  assert.equal(final.status, 'completed')
  assert.throws(() => planner.updatePlan(plan, { stepId: 'tidak-ada' }), /tidak ditemukan/)
})

test('formatPlanForPrompt menyusun ringkasan langkah tanpa detail internal', () => {
  const planner = new PlanningEngine()
  const plan = planner.buildPlan({
    objective: 'cek',
    decision: { action: 'use_tool', toolName: 'info_grup', reason: 'lihat grup' },
    allowedTools: ['info_grup']
  })
  const text = formatPlanForPrompt(plan)
  assert.match(text, /\[Rencana tindakan saat ini\]/)
  assert.match(text, /use_tool \(info_grup\)/)
  assert.match(text, /step-2 \[respond\]/)
  assert.equal(formatPlanForPrompt(null), '')
})
