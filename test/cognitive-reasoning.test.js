import test from 'node:test'
import assert from 'node:assert/strict'
import { ReasoningEngine, AUTONOMY_ACTIONS } from '../src/cognitive/reasoning.js'
import { AutonomyController, describeDecisionInstruction } from '../src/cognitive/autonomy.js'

const ANDI = '628111@s.whatsapp.net'

function baseIntent(overrides = {}) {
  return {
    intent: 'question',
    confidence: 0.7,
    ambiguous: false,
    needsClarification: false,
    ambiguityReason: null,
    summary: 'jawab pertanyaan',
    ...overrides
  }
}

test('ReasoningEngine memilih kandidat terbaik yang diizinkan dan menolak tool tak dikenal', () => {
  const engine = new ReasoningEngine()
  const result = engine.evaluate({
    intent: baseIntent(),
    preferred: { action: 'respond', reason: 'jawab langsung', confidence: 0.7 },
    candidates: [
      { action: 'use_tool', toolName: 'tidak_ada', reason: 'coba', confidence: 0.99 },
      { action: 'clarify', reason: 'tanya dulu', confidence: 0.7 }
    ],
    context: { allowedTools: ['info_grup'] }
  })

  const unknown = result.candidates.find((candidate) => candidate.toolName === 'tidak_ada')
  assert.ok(unknown)
  assert.equal(unknown.allowed, false)
  assert.match(unknown.rejection, /tidak tersedia/)
  assert.equal(result.selected.action, 'respond')
  assert.equal(result.selected.allowed, true)
  assert.equal(result.objective, 'menjawab pertanyaan')
  assert.ok(result.candidates.every((candidate) => AUTONOMY_ACTIONS.includes(candidate.action)))
})

test('ReasoningEngine fallback memilih clarify untuk intent ambigu', () => {
  const engine = new ReasoningEngine()
  const result = engine.evaluate({
    intent: baseIntent({ intent: 'unknown', confidence: 0.35, ambiguous: true, needsClarification: true }),
    candidates: [],
    context: { allowedTools: [] }
  })
  assert.equal(result.selected.action, 'clarify')
  assert.ok(result.candidates.length >= 1)
  assert.equal(result.uncertainty > 0.5, true)
})

test('AutonomyController menegakkan boundary, mode approval, otorisasi tool, dan argumen aman', () => {
  const controller = new AutonomyController({ config: { mode: 'auto' } })

  const ambiguous = controller.decide({
    intent: baseIntent({ needsClarification: true, ambiguous: true, confidence: 0.4 }),
    reasoning: { selected: { action: 'respond', reason: 'jawab', confidence: 0.4 } },
    context: { allowedTools: [] }
  })
  assert.equal(ambiguous.action, 'clarify')

  // Member tidak boleh memakai tool admin walau LLM mengusulkannya.
  const unauthorized = controller.decide({
    intent: baseIntent({ intent: 'instruction' }),
    reasoning: {
      selected: { action: 'use_tool', toolName: 'keluarkan_member', reason: 'kick', confidence: 0.95 }
    },
    context: {
      allowedTools: ['keluarkan_member'],
      canUseAdminTools: false,
      mode: 'auto'
    }
  })
  assert.equal(unauthorized.action, 'refuse')
  assert.equal(unauthorized.checks.authorization, false)
  assert.equal(unauthorized.toolName, null)
  assert.equal(unauthorized.requestedTool, 'keluarkan_member')

  // Tool admin di mode approve wajib request_approval.
  const approval = controller.decide({
    intent: baseIntent({ intent: 'instruction' }),
    reasoning: {
      selected: { action: 'use_tool', toolName: 'keluarkan_member', reason: 'kick', confidence: 0.9 }
    },
    context: {
      allowedTools: ['keluarkan_member'],
      canUseAdminTools: true,
      mode: 'approve'
    }
  })
  assert.equal(approval.action, 'request_approval')
  assert.equal(approval.requiresApproval, true)
  assert.equal(approval.toolName, null)
  assert.equal(approval.requestedTool, 'keluarkan_member')

  // Tool admin di mode auto tetap use_tool (backend Moderator tetap memeriksa ulang).
  const auto = controller.decide({
    intent: baseIntent({ intent: 'instruction' }),
    reasoning: {
      selected: { action: 'use_tool', toolName: 'keluarkan_member', reason: 'kick', confidence: 0.9 }
    },
    context: {
      allowedTools: ['keluarkan_member'],
      canUseAdminTools: true,
      mode: 'auto'
    }
  })
  assert.equal(auto.action, 'use_tool')
  assert.equal(auto.toolName, 'keluarkan_member')

  // Tool biasa yang tidak tersedia → jawab tanpa tool.
  const missing = controller.decide({
    intent: baseIntent({ intent: 'request' }),
    reasoning: {
      selected: { action: 'use_tool', toolName: 'kirim_stiker', reason: 'stiker', confidence: 0.8 }
    },
    context: { allowedTools: [], mode: 'auto' }
  })
  assert.equal(missing.action, 'respond')
  assert.equal(missing.checks.toolAvailable, false)

  // Argumen berbahaya ditolak sebelum tool dijalankan.
  const badArgs = controller.decide({
    intent: baseIntent({ intent: 'request' }),
    reasoning: {
      selected: {
        action: 'use_tool',
        toolName: 'buat_poll',
        arguments: { __proto__: { polluted: true } },
        reason: 'poll',
        confidence: 0.8
      }
    },
    context: { allowedTools: ['buat_poll'], mode: 'auto' }
  })
  assert.equal(badArgs.action, 'refuse')
  assert.equal(badArgs.checks.argumentsValid, false)

  const hugeArgs = controller.decide({
    intent: baseIntent({ intent: 'request' }),
    reasoning: {
      selected: {
        action: 'use_tool',
        toolName: 'buat_poll',
        arguments: { text: 'x'.repeat(5000) },
        reason: 'poll',
        confidence: 0.8
      }
    },
    context: { allowedTools: ['buat_poll'], mode: 'auto' }
  })
  assert.equal(hugeArgs.action, 'refuse')
  assert.equal(hugeArgs.checks.argumentsValid, false)

  // Batasan eksplisit memblokir topik; pesan perintah batasan itu sendiri tidak.
  const blocked = controller.decide({
    intent: baseIntent(),
    reasoning: { selected: { action: 'respond', reason: 'jawab', confidence: 0.9 } },
    context: {
      boundaries: [{ boundary_type: 'topic', subject: 'anime', action: 'avoid' }],
      text: 'bahas anime yuk'
    }
  })
  assert.equal(blocked.action, 'refuse')
  assert.equal(blocked.checks.boundaryClear, false)

  const boundaryCommand = controller.decide({
    intent: baseIntent({ intent: 'instruction' }),
    reasoning: { selected: { action: 'respond', reason: 'oke', confidence: 0.9 } },
    context: {
      boundaries: [{ boundary_type: 'topic', subject: 'anime', action: 'avoid' }],
      text: 'jangan bahas anime'
    }
  })
  assert.equal(boundaryCommand.action, 'respond')

  // Pencarian tanpa sumber → jawab; defer untuk pesan langsung → jawab.
  const search = controller.decide({
    intent: baseIntent(),
    reasoning: { selected: { action: 'search_information', reason: 'cari', confidence: 0.8 } },
    context: { searchAvailable: false }
  })
  assert.equal(search.action, 'respond')

  const defer = controller.decide({
    intent: baseIntent(),
    reasoning: { selected: { action: 'defer', reason: 'diam', confidence: 0.8 } },
    context: { direct: true }
  })
  assert.equal(defer.action, 'respond')

  assert.match(describeDecisionInstruction('request_approval'), /persetujuan owner/i)
  assert.equal(ANDI.startsWith('628'), true)
})

test('request_approval oleh member ditolak; defer non-direct diizinkan', () => {
  const controller = new AutonomyController({ config: { mode: 'auto' } })
  const denied = controller.decide({
    intent: baseIntent({ intent: 'instruction' }),
    reasoning: {
      selected: { action: 'request_approval', reason: 'minta approval', confidence: 0.8 }
    },
    context: { canUseAdminTools: false, mode: 'auto' }
  })
  assert.equal(denied.action, 'refuse')
  assert.equal(denied.checks.authorization, false)

  const defer = controller.decide({
    intent: baseIntent({ intent: 'statement' }),
    reasoning: { selected: { action: 'defer', reason: 'tidak relevan', confidence: 0.8 } },
    context: { direct: false }
  })
  assert.equal(defer.action, 'defer')
})

test('AutonomyController menentukan prioritas dan menghormati pesan langsung', () => {
  const controller = new AutonomyController({ config: { mode: 'auto' } })
  const direct = controller.decide({
    intent: baseIntent({ intent: 'question' }),
    reasoning: { selected: { action: 'respond', reason: 'jawab', confidence: 0.9 } },
    context: { direct: true, allowedTools: [] }
  })
  assert.equal(direct.priority, 'high')
  assert.equal(direct.action, 'respond')

  const normal = controller.decide({
    intent: baseIntent({ intent: 'question' }),
    reasoning: { selected: { action: 'respond', reason: 'jawab', confidence: 0.9 } },
    context: { direct: false, allowedTools: [] }
  })
  assert.equal(normal.priority, 'normal')

  const low = controller.decide({
    intent: baseIntent({ intent: 'statement' }),
    reasoning: { selected: { action: 'respond', reason: 'tanggapi', confidence: 0.8 } },
    context: { direct: false, allowedTools: [] }
  })
  assert.equal(low.priority, 'low')
})
