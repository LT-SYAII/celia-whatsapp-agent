import fs from 'node:fs'
import path from 'node:path'
import P from 'pino'
import qrcode from 'qrcode-terminal'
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

/**
 * Membuat koneksi WhatsApp memakai zapo-js.
 * connect() harus dipanggil untuk mulai terhubung; client yang sama bisa
 * dipakai lagi untuk reconnect setelah koneksi tertutup.
 */
export async function createWhatsAppConnection({
  databasePath,
  sessionId = 'celia',
  pairingPhone = '',
  qrTerminal = true,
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

  const phone = normalizePhone(pairingPhone)
  let pairingRequested = false
  let qrShown = false

  const requestPairing = async () => {
    if (!phone || pairingRequested) return
    pairingRequested = true
    try {
      const code = await client.auth.requestPairingCode(phone)
      const pretty = code?.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code
      log(`Kode pairing sementara (masukkan di WhatsApp > Perangkat tertaut): ${String(pretty || '').replace(/[^0-9A-Za-z-]/g, '')}`)
      log('Buka WhatsApp > Perangkat tertaut > Tautkan dengan nomor telepon, lalu masukkan kode di atas.')
    } catch (e) {
      pairingRequested = false
      warn('Gagal meminta kode pairing:', safeError(e))
    }
  }

  client.on('auth_qr', ({ qr }) => {
    if (phone) {
      void requestPairing()
      return
    }
    if (qrShown) return
    qrShown = true
    if (qrTerminal) {
      log('Scan QR berikut dengan WhatsApp (Perangkat tertaut > Tautkan perangkat):')
      qrcode.generate(qr, { small: true })
    }
  })

  client.on('auth_pairing_required', ({ forceManual }) => {
    if (!phone) return
    if (forceManual) pairingRequested = false
    void requestPairing()
  })

  client.on('auth_paired', ({ credentials }) => {
    pairingRequested = false
    log(`WhatsApp berhasil dipasangkan${credentials?.meJid ? ` sebagai ${credentials.meJid}` : ''}.`)
  })

  client.on('connection', (event) => {
    if (event.status === 'open') {
      log('Terhubung ke WhatsApp.')
      onOpen?.()
      return
    }
    const loggedOut = Boolean(event.isLogout)
    warn(
      `Koneksi tertutup (reason ${event.reason ?? '?'}, code ${event.code ?? '?'})${loggedOut ? ' - sesi logout' : ''}`
    )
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

  return { client, connect, disconnect }
}
