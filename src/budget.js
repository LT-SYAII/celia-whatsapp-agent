import { formatDateKey } from './timezone.js'

/**
 * Pencatat pemakaian token LLM + penjaga batas harian (global dan per chat).
 * Budget 0 berarti tanpa batas.
 */
export class BudgetGuard {
  constructor({ store, config, timezone = 'UTC', onAlert = null, now = () => Date.now() }) {
    this.store = store
    this.config = config
    this.timezone = timezone
    this.onAlert = onAlert
    this.now = now
  }

  dayKey(nowMs = this.now()) {
    return formatDateKey(new Date(nowMs), this.timezone)
  }

  record({ chatJid = 'global', promptTokens = 0, completionTokens = 0, purpose = 'reply' }) {
    const day = this.dayKey()
    this.store?.addUsage?.({ day, chatJid: chatJid || 'global', promptTokens, completionTokens })

    const total = (promptTokens || 0) + (completionTokens || 0)
    if (total <= 0) return

    const globalBudget = Number(this.config.llm?.dailyTokenBudget) || 0
    const groupBudget = Number(this.config.llm?.groupDailyTokenBudget) || 0
    if (!globalBudget && !groupBudget) return

    const usedGlobal = this.usageToday().total
    const usedChat = chatJid ? this.usageChat(chatJid).total : 0
    const warnRatio = Number(this.config.llm?.budgetWarnRatio) || 0.8

    for (const [scope, used, budget] of [
      ['global', usedGlobal, globalBudget],
      [chatJid || 'global', usedChat, groupBudget]
    ]) {
      if (!budget) continue
      const ratio = used / budget
      if (ratio >= 1) {
        this.onAlert?.(`budget_habis:${scope}:${day}`, `Budget token ${scope === 'global' ? 'harian' : `grup ${scope}`} habis (${used}/${budget}). Balasan otonom dihentikan sampai besok.`)
      } else if (ratio >= warnRatio) {
        this.onAlert?.(`budget_hampir:${scope}:${day}`, `Pemakaian token ${scope === 'global' ? 'harian' : `grup ${scope}`} sudah ${used}/${budget} (${Math.round(ratio * 100)}%).`)
      }
    }
    void purpose
  }

  usageToday() {
    const day = this.dayKey()
    const row = this.store?.getUsageDay?.(day) || { prompt: 0, completion: 0, calls: 0 }
    return { day, ...row, total: row.prompt + row.completion }
  }

  usageChat(chatJid) {
    const day = this.dayKey()
    const row = this.store?.getUsageChat?.(day, chatJid) || { prompt: 0, completion: 0, calls: 0 }
    return { day, ...row, total: row.prompt + row.completion }
  }

  /**
   * Apakah boleh memanggil LLM sekarang?
   * - Tidak ada budget → selalu boleh.
   * - Priority (DM, mention, quote ke Celia, owner) tetap boleh meski budget habis?
   *   Tidak: hanya owner yang tetap boleh. Selain itu ditolak saat budget habis.
   * - Background (refleksi, ringkasan, profil) dan moderasi LLM berhenti saat budget global habis.
   */
  check({ chatJid = null, priority = false, owner = false, purpose = 'reply' } = {}) {
    const globalBudget = Number(this.config.llm?.dailyTokenBudget) || 0
    const groupBudget = Number(this.config.llm?.groupDailyTokenBudget) || 0

    const globalUsed = this.usageToday().total
    const groupUsed = chatJid ? this.usageChat(chatJid).total : 0

    const globalExceeded = globalBudget > 0 && globalUsed >= globalBudget
    const groupExceeded = groupBudget > 0 && chatJid && groupUsed >= groupBudget

    if (purpose === 'background' || purpose === 'moderation') {
      return { allowed: !globalExceeded, reason: globalExceeded ? 'budget_global' : null }
    }
    if (owner) return { allowed: true, reason: null }
    if (globalExceeded) return { allowed: false, reason: 'budget_global' }
    if (groupExceeded) return { allowed: false, reason: 'budget_grup' }
    if (!priority && groupBudget > 0 && groupUsed >= groupBudget * 0.9) {
      return { allowed: false, reason: 'budget_grup' }
    }
    return { allowed: true, reason: null }
  }
}
