/**
 * Pengaturan efektif per chat: default dari config, ditimpa oleh override
 * per grup yang disimpan di tabel group_settings.
 */
export class GroupSettings {
  constructor({ store = null, config }) {
    this.store = store
    this.config = config
  }

  defaults() {
    return {
      enabled: true,
      mode: this.config.mode,
      conversationEnabled: this.config.persona.enabled,
      autonomy: {
        enabled: this.config.persona.autonomy.enabled,
        minIntervalSec: this.config.persona.autonomy.minIntervalSec,
        maxRepliesPerHour: this.config.persona.autonomy.maxRepliesPerHour,
        mediaChance: this.config.persona.autonomy.mediaChance,
        stickerOnlyChance: this.config.persona.autonomy.stickerOnlyChance
      },
      stickerOnEveryReply: this.config.persona.stickerOnEveryReply,
      stickerReplyToSticker: this.config.persona.stickerReplyToSticker,
      groupAdminTools: this.config.moderation.groupAdminTools,
      whitelist: this.config.moderation.whitelist,
      badWords: this.config.moderation.badWords,
      rules: { ...(this.config.moderation.rules || {}) },
      allowedLinkDomains: [...(this.config.moderation.allowedLinkDomains || [])]
    }
  }

  #overrides(chatJid) {
    if (!chatJid || !this.store?.getGroupSettingsRow) return {}
    const row = this.store.getGroupSettingsRow(chatJid)
    if (!row) return {}
    try {
      const data = JSON.parse(row.settings)
      return data && typeof data === 'object' ? data : {}
    } catch {
      return {}
    }
  }

  /** @returns pengaturan efektif untuk chatJid */
  get(chatJid = null) {
    const base = this.defaults()
    const override = this.#overrides(chatJid)
    const result = { ...base, ...override }
    if (override.autonomy && typeof override.autonomy === 'object') {
      result.autonomy = { ...base.autonomy, ...override.autonomy }
    }
    return result
  }

  /** Simpan override parsial untuk satu chat. */
  set(chatJid, patch = {}) {
    if (!chatJid || !this.store?.setGroupSettings) return null
    const current = this.#overrides(chatJid)
    const next = { ...current, ...patch }
    if (patch.autonomy && current.autonomy) {
      next.autonomy = { ...current.autonomy, ...patch.autonomy }
    }
    if (patch.rules && current.rules) {
      next.rules = { ...current.rules, ...patch.rules }
    }
    this.store.setGroupSettings(chatJid, next)
    return this.get(chatJid)
  }

  reset(chatJid) {
    return this.store?.clearGroupSettings?.(chatJid) ?? 0
  }

  list() {
    const rows = this.store?.listGroupSettings?.() ?? []
    return rows.map((row) => {
      let settings = {}
      try {
        settings = JSON.parse(row.settings)
      } catch {
        settings = {}
      }
      return { chatJid: row.chat_jid, overrides: settings, updatedAt: row.updated_at }
    })
  }
}
