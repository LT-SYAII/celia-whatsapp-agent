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

/**
 * Membuat koneksi WhatsApp memakai zapo-js.
 * Pairing QR dan pairing code diproses lewat state yang dibaca dashboard web;
 * tidak ada QR/kode yang dicetak ke terminal.
 * connect() harus dipanggil untuk mulai terhubung; client yang sama bisa
 * dipakai lagi untuk reconnect setelah koneksi tertutup.
 */
export async function createWhatsAppConnection({
  databasePath,
  sessionId = 'celia',
  pairingPhone = '',
  onMessage,
  onOpen,
  onClose
}) {
  const logger = P({ level: 'silent' })
  const store = await createPersistentStore(databasePath, logger)
  const client = new WaClient(
    {
      store,
      sessionId,
      history: { enabled: false },
      markOnlineOnConnect: false,
      recoverFromClientTooOld: true
    },
    logger
  )

  let pairingPhoneValue = normalizePhone(pairingPhone)
  let pairingRequested = false
  const pairing = {
    status: 'starting',
    qr: null,
    pairingCode: null,
    pairingPhone: pairingPhoneValue || null,
    lastError: null,
    updatedAt: Date.now()
  }

  const snapshot = () => ({ ...pairing })

  const updatePairing = (patch) => {
    Object.assign(pairing, patch, { updatedAt: Date.now() })
    return snapshot()
  }

  const requestPairingCode = async (inputPhone = '') => {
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
      updatePairing({
        lastError: safeError(e)
      })
      throw e
    }
  }

  client.on('auth_qr', ({ qr }) => {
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

  client.on('auth_pairing_required', () => {
    if (pairingPhoneValue && !pairing.pairingCode) {
      void requestPairingCode(pairingPhoneValue).catch((e) =>
        updatePairing({ lastError: safeError(e) })
      )
    }
  })

  client.on('auth_paired', ({ credentials }) => {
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

  client.on('connection', (event) => {
    if (event.status === 'open') {
      updatePairing({ status: 'connected', lastError: null })
      onOpen?.()
      return
    }
    const loggedOut = Boolean(event.isLogout)
    updatePairing({
      status: loggedOut ? 'logged_out' : 'disconnected',
      qr: loggedOut ? null : pairing.qr,
      pairingCode: loggedOut ? null : pairing.pairingCode,
      lastError: `reason ${event.reason ?? '?'} code ${event.code ?? '?'}`
    })
    if (loggedOut) {
      log('Sesi WhatsApp logout; pairing ulang lewat dashboard.')
    } else {
      log(
        `Koneksi tertutup (reason ${event.reason ?? '?'}, code ${event.code ?? '?'})`
      )
    }
    onClose?.({ loggedOut, reason: event.reason, code: event.code })
  })

  client.on('stream_failure', (event) => {
    warn(
      'Stream failure:',
      redactSecrets(event.failureReason || 'unknown', 120),
      redactSecrets(event.failureMessage || '', 240)
    )
  })

  client.on('stanza_error', (event) => {
    warn('Stanza error:', event.code, redactSecrets(event.text || '', 240))
  })

  client.on('message', (event) => {
    Promise.resolve(onMessage(event)).catch((e) => warn('Gagal memproses pesan:', safeError(e)))
  })

  const connect = () => client.connect()
  const disconnect = () => client.disconnect()

  return {
    client,
    connect,
    disconnect,
    pairing,
    getPairingState: snapshot,
    requestPairingCode
  }
}
