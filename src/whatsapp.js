import fs from 'node:fs'
import path from 'node:path'
import P from 'pino'
import { createStore, WaClient } from 'zapo-js'
import { createSqliteStore } from '@zapo-js/store-sqlite'
import { log, warn } from './log.js'
import { safeError, redactSecrets } from './observability.js'
import { normalizePhone } from './util.js'

/**
 * Store persisten zapo (auth, signal, session, app-state) di SQLite.
 * Pesan/thread/contact tidak disimpan agar database tetap kecil.
 */
async function createPersistentStore(databasePath, logger) {
  fs.mkdirSync(path.dirname(databasePath), { recursive: true })
  const sqlite = createSqliteStore({
    path: databasePath,
    driver: 'auto',
    logger,
    pragmas: {
      journal_mode: 'WAL',
      synchronous: 'NORMAL',
      busy_timeout: 5000
    }
  })
  return createStore({
    backends: { sqlite },
    providers: {
      auth: 'sqlite',
      signal: 'sqlite',
      preKey: 'sqlite',
      session: 'sqlite',
      identity: 'sqlite',
      senderKey: 'sqlite',
      appState: 'sqlite',
      privacyToken: 'sqlite',
      messages: 'none',
      threads: 'none',
      contacts: 'none'
    },
    logger
  })
}

function prettyPairingCode(code) {
  return String(code || '').replace(/[^0-9A-Za-z-]/g, '')
}

function safeCall(fn, fallback = null) {
  try {
    const value = fn()
    return value === undefined ? fallback : value
  } catch {
    return fallback
  }
}

/**
 * Membuat koneksi WhatsApp memakai zapo-js.
 * Pairing QR dan pairing code diproses lewat state yang dibaca dashboard web;
 * tidak ada QR/kode yang dicetak ke terminal.
 *
 * Siklus hidup:
 * - connect() dipanggil untuk mulai terhubung;
 * - disconnect() menutup socket tanpa menghapus kredensial (bisa reconnect);
 * - logout() memutus perangkat di server lalu menyiapkan client baru;
 * - resetSession() memutus koneksi, menghapus state tersimpan, lalu menyiapkan
 *   client baru agar pairing ulang bisa dilakukan tanpa restart proses.
 * WaClient bersifat single-shot setelah logout, sehingga kedua aksi terakhir
 * selalu membuat instance client baru di atas store yang sama.
 */
export async function createWhatsAppConnection({
  databasePath,
  sessionId = 'celia',
  pairingPhone = '',
  onMessage,
  onOpen,
  onClose,
  onClient,
  logoutWaitMs = 8000,
  logger = P({ level: 'silent' }),
  storeFactory = createPersistentStore,
  clientFactory = null
} = {}) {
  const store = await storeFactory(databasePath, logger)

  let pairingPhoneValue = normalizePhone(pairingPhone)
  let pairingRequested = false
  const suppressedClients = new WeakSet()
  let logoutRequested = false
  let replacing = null
  let client = null
  let generation = 0
  let logoutWaiters = []

  const pairing = {
    status: 'starting',
    qr: null,
    pairingCode: null,
    pairingPhone: pairingPhoneValue || null,
    lastError: null,
    meJid: null,
    updatedAt: Date.now()
  }

  const snapshot = () => ({ ...pairing })

  const updatePairing = (patch) => {
    Object.assign(pairing, patch, { updatedAt: Date.now() })
    return snapshot()
  }

  const resetPairingState = () => {
    pairingRequested = false
    updatePairing({
      status: 'starting',
      qr: null,
      pairingCode: null,
      lastError: null,
      meJid: null
    })
  }

  const resolveLogoutWaiters = () => {
    const waiters = logoutWaiters
    logoutWaiters = []
    for (const resolve of waiters) resolve()
  }

  const createClientInstance = () => {
    if (clientFactory) return clientFactory(store)
    return new WaClient(
      {
        store,
        sessionId,
        history: { enabled: false },
        markOnlineOnConnect: false,
        recoverFromClientTooOld: true
      },
      logger
    )
  }

  const requestPairingCode = async (inputPhone = '') => {
    if (replacing) await replacing.catch(() => {})
    const phone = normalizePhone(inputPhone || pairingPhoneValue)
    if (!phone) {
      throw new Error('Nomor telepon wajib diisi untuk meminta pairing code.')
    }
    pairingPhoneValue = phone
    if (pairingRequested) {
      // Tetap kembalikan state terakhir bila permintaan sedang diproses.
      return snapshot()
    }
    pairingRequested = true
    try {
      const code = await client.auth.requestPairingCode(phone)
      const formatted = prettyPairingCode(
        code?.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code
      )
      if (!formatted) throw new Error('Provider tidak mengembalikan pairing code.')
      updatePairing({
        status: 'waiting_pairing_code',
        qr: null,
        pairingCode: formatted,
        pairingPhone: phone,
        lastError: null
      })
      return snapshot()
    } catch (e) {
      pairingRequested = false
      updatePairing({ lastError: safeError(e) })
      throw e
    }
  }

  const handleConnectionEvent = (sourceClient, event) => {
    if (sourceClient !== client) return
    if (event.status === 'open') {
      pairingRequested = false
      const meJid = safeCall(() => sourceClient.getCredentials?.()?.meJid, null)
      updatePairing({
        status: 'connected',
        qr: null,
        pairingCode: null,
        lastError: null,
        meJid: meJid || pairing.meJid || null
      })
      onOpen?.()
      return
    }
    const loggedOut = Boolean(event.isLogout)
    const intentional = suppressedClients.has(sourceClient) || logoutRequested
    if (loggedOut) pairingRequested = false
    updatePairing({
      status: loggedOut ? 'logged_out' : 'disconnected',
      qr: loggedOut ? null : pairing.qr,
      pairingCode: loggedOut ? null : pairing.pairingCode,
      lastError:
        intentional && !loggedOut
          ? null
          : `reason ${event.reason ?? '?'} code ${event.code ?? '?'}`
    })
    if (loggedOut) {
      log('Sesi WhatsApp logout; menyiapkan sesi baru untuk pairing ulang lewat dashboard.')
    } else if (!intentional) {
      log(
        `Koneksi tertutup (reason ${event.reason ?? '?'}, code ${event.code ?? '?'})`
      )
    }
    onClose?.({
      loggedOut,
      intentional,
      reason: event.reason ?? null,
      code: event.code ?? null
    })
    if (loggedOut) {
      resolveLogoutWaiters()
      void prepareFreshClient({ autoConnect: true }).catch((error) => {
        warn('Gagal menyiapkan client baru setelah logout:', safeError(error))
      })
    }
  }

  const attachHandlers = (targetClient) => {
    targetClient.on('auth_qr', ({ qr }) => {
      if (targetClient !== client) return
      // Bila nomor pairing sudah dikonfigurasi, otomatis minta kode pairing,
      // tetapi tampilkan hasilnya hanya di dashboard.
      if (pairingPhoneValue && !pairing.pairingCode) {
        void requestPairingCode(pairingPhoneValue).catch((e) =>
          updatePairing({ lastError: safeError(e) })
        )
        return
      }
      if (pairing.status === 'waiting_pairing_code') {
        // QR tetap diperbarui, tetapi status kode pairing dipertahankan.
        updatePairing({ qr })
        return
      }
      updatePairing({
        status: 'waiting_scan',
        qr,
        pairingCode: null,
        lastError: null
      })
    })

    targetClient.on('auth_pairing_required', () => {
      if (targetClient !== client) return
      if (pairingPhoneValue && !pairing.pairingCode) {
        void requestPairingCode(pairingPhoneValue).catch((e) =>
          updatePairing({ lastError: safeError(e) })
        )
      }
    })

    targetClient.on('auth_paired', ({ credentials }) => {
      if (targetClient !== client) return
      pairingRequested = false
      updatePairing({
        status: 'paired',
        qr: null,
        pairingCode: null,
        pairingPhone: pairingPhoneValue || null,
        lastError: null,
        meJid: credentials?.meJid || null
      })
    })

    targetClient.on('connection', (event) => handleConnectionEvent(targetClient, event))

    targetClient.on('stream_failure', (event) => {
      warn(
        'Stream failure:',
        redactSecrets(event.failureReason || 'unknown', 120),
        redactSecrets(event.failureMessage || '', 240)
      )
    })

    targetClient.on('stanza_error', (event) => {
      warn('Stanza error:', event.code, redactSecrets(event.text || '', 240))
    })

    targetClient.on('message', (event) => {
      Promise.resolve(onMessage(event)).catch((e) => warn('Gagal memproses pesan:', safeError(e)))
    })
  }

  const setCurrentClient = (next, { notify = true } = {}) => {
    client = next
    generation += 1
    if (notify) onClient?.(next)
  }

  const prepareFreshClient = ({ autoConnect = true } = {}) => {
    if (replacing) return replacing
    replacing = (async () => {
      const next = createClientInstance()
      attachHandlers(next)
      setCurrentClient(next, { notify: true })
      resetPairingState()
      if (!autoConnect) return snapshot()
      // connect() sengaja tidak di-await: pada pairing pertama promise baru
      // selesai setelah QR/scan atau pairing code, sedangkan endpoint dashboard
      // harus tetap responsif dan status pairing tetap bisa di-poll.
      void Promise.resolve(next.connect()).catch((error) => {
        if (next !== client) return
        updatePairing({
          status: 'disconnected',
          lastError: safeError(error)
        })
        onClose?.({
          loggedOut: false,
          intentional: false,
          reason: 'connect_error',
          code: null
        })
      })
      return snapshot()
    })().finally(() => {
      replacing = null
    })
    return replacing
  }

  const initialClient = createClientInstance()
  attachHandlers(initialClient)
  setCurrentClient(initialClient, { notify: false })

  const connect = async () => {
    if (replacing) await replacing.catch(() => {})
    suppressedClients.delete(client)
    return client.connect()
  }

  const disconnect = async () => {
    if (replacing) await replacing.catch(() => {})
    suppressedClients.add(client)
    await client.disconnect()
    return snapshot()
  }

  const reconnect = async () => {
    if (replacing) await replacing.catch(() => {})
    const state = safeCall(() => client.getState?.(), {}) || {}
    if (state.connected) return snapshot()
    suppressedClients.delete(client)
    void Promise.resolve(client.connect()).catch((error) => {
      updatePairing({
        status: 'disconnected',
        lastError: safeError(error)
      })
      onClose?.({
        loggedOut: false,
        intentional: false,
        reason: 'connect_error',
        code: null
      })
    })
    return snapshot()
  }

  const logout = async () => {
    if (replacing) await replacing.catch(() => {})
    const previous = client
    const credentials = safeCall(() => previous.getCredentials?.(), null)
    const state = safeCall(() => previous.getState?.(), {}) || {}
    if (!credentials?.meJid) {
      throw new Error(
        'Sesi belum terautentikasi; tidak ada perangkat tertaut yang bisa di-logout.'
      )
    }
    if (!state.connected) {
      throw new Error(
        'Koneksi WhatsApp belum terhubung; logout hanya bisa dijalankan saat sesi aktif.'
      )
    }
    let closeTimer = null
    let settleClose = null
    const onCloseWaiter = () => {
      if (closeTimer) clearTimeout(closeTimer)
      settleClose?.(true)
    }
    const closePromise = new Promise((resolve) => {
      settleClose = resolve
      closeTimer = setTimeout(() => {
        logoutWaiters = logoutWaiters.filter((waiter) => waiter !== onCloseWaiter)
        resolve(false)
      }, logoutWaitMs)
      logoutWaiters.push(onCloseWaiter)
    })
    logoutRequested = true
    suppressedClients.add(previous)
    try {
      await previous.logout()
    } catch (error) {
      logoutRequested = false
      suppressedClients.delete(previous)
      if (closeTimer) clearTimeout(closeTimer)
      logoutWaiters = logoutWaiters.filter((waiter) => waiter !== onCloseWaiter)
      settleClose?.(false)
      throw error
    }
    const closed = await closePromise
    logoutRequested = false

    // Bila server belum menutup socket dalam batas waktu, bersihkan state pada
    // client lama saja agar sesi tetap bisa dipasangkan ulang. Jangan pernah
    // memanggil clearStoredState pada client baru hasil prepareFreshClient.
    if (!closed && client === previous) {
      const stillAuthenticated = Boolean(
        safeCall(() => previous.getCredentials?.()?.meJid, null)
      )
      const stillConnected = Boolean(safeCall(() => previous.getState?.()?.connected, false))
      if (stillAuthenticated || stillConnected) {
        await previous.disconnect().catch((error) => {
          warn('Gagal menutup client lama saat logout timeout:', safeError(error))
        })
        await previous.clearStoredState().catch((error) => {
          warn('Gagal membersihkan state client lama saat logout timeout:', safeError(error))
        })
      }
    }
    if (client === previous) {
      await prepareFreshClient({ autoConnect: true })
    } else if (replacing) {
      await replacing.catch(() => {})
    }
    return snapshot()
  }

  const resetSession = async () => {
    if (replacing) await replacing.catch(() => {})
    const previous = client
    suppressedClients.add(previous)
    try {
      await previous.disconnect().catch(() => {})
      await previous.clearStoredState()
    } finally {
      logoutRequested = false
      resetPairingState()
    }
    await prepareFreshClient({ autoConnect: true })
    return snapshot()
  }

  const getSessionState = () => {
    const state = safeCall(() => client.getState?.(), {}) || {}
    const credentials = safeCall(() => client.getCredentials?.(), null) || {}
    const meJid = credentials?.meJid || pairing.meJid || null
    return {
      connected: Boolean(state.connected),
      registered: Boolean(state.registered),
      authenticated: Boolean(meJid || state.registered),
      hasCredentials: Boolean(credentials?.meJid),
      hasQr: Boolean(state.hasQr || pairing.qr),
      hasPairingCode: Boolean(state.hasPairingCode || pairing.pairingCode),
      canLogout: Boolean(credentials?.meJid && state.connected),
      meJid,
      clientGeneration: generation
    }
  }

  return {
    get client() {
      return client
    },
    store,
    connect,
    disconnect,
    reconnect,
    logout,
    resetSession,
    pairing,
    getPairingState: snapshot,
    getSessionState,
    requestPairingCode
  }
}
