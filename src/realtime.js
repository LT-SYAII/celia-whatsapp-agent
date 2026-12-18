import { jidToPhone, normalizeJid } from './util.js'

/**
 * Menyimpan sinyal realtime dari event socket zapo (chatstate, presence,
 * perubahan grup) agar bisa disisipkan ke konteks percakapan Celia.
 */
export class RealtimeHub {
  constructor({ typingMaxAgeMs = 45000, groupMaxAgeMs = 10 * 60 * 1000, maxEntries = 30 } = {}) {
    this.typingMaxAgeMs = typingMaxAgeMs
    this.groupMaxAgeMs = groupMaxAgeMs
    this.maxEntries = maxEntries
    this.chatstates = new Map()
    this.presence = new Map()
    this.groupActivity = new Map()
  }

  #push(map, key, entry) {
    const list = map.get(key) || []
    list.push(entry)
    while (list.length > this.maxEntries) list.shift()
    map.set(key, list)
  }

  noteChatstate(event) {
    const chatJid = normalizeJid(event?.chatJid || event?.key?.remoteJid)
    const participant = normalizeJid(event?.participantJid || event?.key?.participant)
    if (!chatJid || !participant || !event?.state) return
    this.#push(this.chatstates, chatJid, {
      jid: participant,
      name: event.pushName || jidToPhone(participant),
      state: event.state,
      at: Date.now()
    })
  }

  notePresence(event) {
    const chatJid = normalizeJid(event?.chatJid || event?.key?.remoteJid)
    if (!chatJid) return
    if (typeof event?.groupOnlineCount === 'number') {
      this.presence.set(chatJid, { online: event.groupOnlineCount, at: Date.now() })
    }
  }

  noteGroup(event) {
    const chatJid = normalizeJid(event?.groupJid || event?.chatJid || event?.key?.remoteJid)
    if (!chatJid) return

    const actionLabels = {
      add: 'bergabung ke grup',
      remove: 'keluar/dikeluarkan dari grup',
      promote: 'menjadi admin',
      demote: 'bukan admin lagi',
      invite: 'diundang'
    }

    const names = (event.participants || [])
      .map((p) => p.displayName || jidToPhone(p.phoneJid || p.jid))
      .filter(Boolean)

    let text
    if (event.action === 'subject' && event.subject) {
      text = `subjek grup diubah menjadi "${event.subject}"`
    } else {
      const label = actionLabels[event.action] || event.action
      text = `${names.join(', ') || 'seseorang'} ${label}`
    }

    this.#push(this.groupActivity, chatJid, { text, at: Date.now() })
  }

  /** Ringkasan singkat kejadian realtime yang masih segar, untuk prompt LLM. */
  ambient(chatJid, now = Date.now()) {
    const jid = normalizeJid(chatJid)
    if (!jid) return ''
    const lines = []

    const typing = new Map()
    for (const item of this.chatstates.get(jid) || []) {
      if (now - item.at > this.typingMaxAgeMs) continue
      typing.set(item.jid, item)
    }
    if (typing.size) {
      const parts = [...typing.values()].slice(0, 4).map((item) => {
        if (item.state === 'recording') return `${item.name} sedang merekam voice note`
        if (item.state === 'composing') return `${item.name} sedang mengetik`
        return `${item.name} ${item.state}`
      })
      lines.push(`[Realtime] ${parts.join(', ')}.`)
    }

    const presence = this.presence.get(jid)
    if (presence && now - presence.at < this.typingMaxAgeMs && presence.online > 0) {
      lines.push(`[Realtime] ${presence.online} anggota sedang online.`)
    }

    for (const item of (this.groupActivity.get(jid) || []).filter((e) => now - e.at < this.groupMaxAgeMs).slice(-4)) {
      lines.push(`[Realtime grup] ${item.text}.`)
    }

    return lines.join('\n')
  }
}
