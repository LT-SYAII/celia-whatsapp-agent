import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { createWhatsAppConnection } from '../src/whatsapp.js'

function createFakeClientFactory(options = {}) {
  const clients = []
  const factory = (store) => {
    const index = clients.length + 1
    const client = new EventEmitter()
    client.index = index
    client.store = store
    client.calls = []
    client.state = {
      connected: false,
      registered: false,
      hasQr: false,
      hasPairingCode: false
    }
    client.credentials = null
    client.connect = async () => {
      client.calls.push('connect')
      if (options.connect) return options.connect(client, index)
    }
    client.disconnect = async () => {
      client.calls.push('disconnect')
      client.state.connected = false
      if (options.disconnect) await options.disconnect(client, index)
    }
    client.logout = async () => {
      client.calls.push('logout')
      if (options.logout) return options.logout(client, index)
    }
    client.clearStoredState = async () => {
      client.calls.push('clearStoredState')
      client.credentials = null
      client.state.registered = false
      if (options.clearStoredState) return options.clearStoredState(client, index)
    }
    client.getState = () => ({ ...client.state })
    client.getCredentials = () => client.credentials
    client.auth = {
      requestPairingCode: async (phone) => {
        client.calls.push(`requestPairingCode:${phone}`)
        if (options.requestPairingCode) return options.requestPairingCode(client, phone)
        return 'ABCD1234'
      }
    }
    clients.push(client)
    return client
  }
  return { clients, factory }
}

const fakeStoreFactory = async () => ({ name: 'fake-store' })

test('whatsapp connection: pairing QR, pairing code, dan state sesi', async () => {
  const fake = createFakeClientFactory()
  const opened = []
  const conn = await createWhatsAppConnection({
    databasePath: '/tmp/opencode/celia-zapo-uji.sqlite',
    storeFactory: fakeStoreFactory,
    clientFactory: fake.factory,
    onOpen: () => opened.push('open')
  })
  assert.equal(fake.clients.length, 1)
  const client = fake.clients[0]
  assert.equal(conn.client, client)
  assert.equal(conn.getPairingState().status, 'starting')
  assert.equal(conn.getSessionState().clientGeneration, 1)
  assert.equal(conn.getSessionState().canLogout, false)
  await assert.rejects(() => conn.requestPairingCode(''), /wajib diisi/)

  client.emit('auth_qr', { qr: '2@qr-uji' })
  assert.equal(conn.getPairingState().status, 'waiting_scan')
  assert.equal(conn.getPairingState().qr, '2@qr-uji')

  const codeState = await conn.requestPairingCode('0812-3456-7890')
  assert.equal(codeState.status, 'waiting_pairing_code')
  assert.equal(codeState.pairingCode, 'ABCD-1234')
  assert.equal(codeState.pairingPhone, '6281234567890')
  assert.equal(client.calls.includes('requestPairingCode:6281234567890'), true)

  // QR yang datang saat menunggu pairing code tidak menimpa status kode.
  client.emit('auth_qr', { qr: '2@qr-baru' })
  assert.equal(conn.getPairingState().status, 'waiting_pairing_code')
  assert.equal(conn.getPairingState().qr, '2@qr-baru')
  assert.equal(conn.getPairingState().pairingCode, 'ABCD-1234')

  client.emit('auth_paired', {
    credentials: { meJid: '628111:3@s.whatsapp.net' }
  })
  assert.equal(conn.getPairingState().status, 'paired')
  assert.equal(conn.getPairingState().meJid, '628111:3@s.whatsapp.net')
  assert.equal(conn.getPairingState().pairingCode, null)

  client.state = { connected: true, registered: true, hasQr: false, hasPairingCode: false }
  client.credentials = { meJid: '628111:3@s.whatsapp.net' }
  client.emit('connection', { status: 'open' })
  assert.equal(conn.getPairingState().status, 'connected')
  assert.deepEqual(opened, ['open'])

  const session = conn.getSessionState()
  assert.equal(session.connected, true)
  assert.equal(session.registered, true)
  assert.equal(session.authenticated, true)
  assert.equal(session.hasCredentials, true)
  assert.equal(session.canLogout, true)
  assert.equal(session.meJid, '628111:3@s.whatsapp.net')
  assert.equal(session.clientGeneration, 1)
})

test('whatsapp connection: pairingPhone otomatis meminta pairing code saat QR muncul', async () => {
  const fake = createFakeClientFactory({
    requestPairingCode: async () => 'WXYZ1234'
  })
  const conn = await createWhatsAppConnection({
    databasePath: '/tmp/opencode/celia-zapo-uji.sqlite',
    storeFactory: fakeStoreFactory,
    clientFactory: fake.factory,
    pairingPhone: '0812-3456-7890'
  })
  const client = fake.clients[0]
  client.emit('auth_qr', { qr: '2@qr-otomatis' })
  await new Promise((resolve) => setTimeout(resolve, 5))
  assert.equal(conn.getPairingState().status, 'waiting_pairing_code')
  assert.equal(conn.getPairingState().pairingCode, 'WXYZ-1234')
  assert.equal(conn.getPairingState().pairingPhone, '6281234567890')
  assert.equal(client.calls.includes('requestPairingCode:6281234567890'), true)
})

test('whatsapp connection: disconnect tidak menghapus kredensial dan reconnect memakai client yang sama', async () => {
  const fake = createFakeClientFactory({
    disconnect: async (client) => {
      client.emit('connection', {
        status: 'close',
        reason: 'client_disconnected',
        code: null,
        isLogout: false
      })
    }
  })
  const closes = []
  const conn = await createWhatsAppConnection({
    databasePath: '/tmp/opencode/celia-zapo-uji.sqlite',
    storeFactory: fakeStoreFactory,
    clientFactory: fake.factory,
    onClose: (event) => closes.push(event)
  })
  const client = fake.clients[0]
  client.state = { connected: true, registered: true }
  client.credentials = { meJid: '628111@s.whatsapp.net' }
  await conn.connect()
  client.emit('connection', { status: 'open' })

  await conn.disconnect()
  assert.equal(conn.getPairingState().status, 'disconnected')
  assert.equal(conn.getPairingState().lastError, null)
  assert.equal(closes.length, 1)
  assert.equal(closes[0].intentional, true)
  assert.equal(closes[0].loggedOut, false)
  assert.equal(fake.clients.length, 1)
  assert.equal(client.calls.includes('clearStoredState'), false)
  assert.equal(client.calls.includes('logout'), false)

  await conn.reconnect()
  assert.equal(client.calls.filter((call) => call === 'connect').length, 2)
  assert.equal(fake.clients.length, 1)

  // Saat sudah connected, reconnect tidak memanggil connect lagi.
  client.state.connected = true
  await conn.reconnect()
  assert.equal(client.calls.filter((call) => call === 'connect').length, 2)
})

test('whatsapp connection: resetSession menghapus state, membuat client baru, dan mengabaikan event client lama', async () => {
  const fake = createFakeClientFactory()
  const created = []
  const conn = await createWhatsAppConnection({
    databasePath: '/tmp/opencode/celia-zapo-uji.sqlite',
    storeFactory: fakeStoreFactory,
    clientFactory: fake.factory,
    onClient: (client) => created.push(client)
  })
  const oldClient = fake.clients[0]
  oldClient.state = { connected: true, registered: true }
  oldClient.credentials = { meJid: '628111@s.whatsapp.net' }
  oldClient.emit('connection', { status: 'open' })
  assert.equal(conn.getPairingState().status, 'connected')

  await conn.resetSession()
  assert.equal(fake.clients.length, 2)
  const next = fake.clients[1]
  assert.equal(conn.client, next)
  assert.deepEqual(created, [next])
  assert.equal(oldClient.calls.includes('disconnect'), true)
  assert.equal(oldClient.calls.includes('clearStoredState'), true)
  assert.equal(next.calls.filter((call) => call === 'connect').length, 1)
  assert.equal(conn.getPairingState().status, 'starting')
  assert.equal(conn.getSessionState().clientGeneration, 2)

  oldClient.emit('auth_qr', { qr: '2@qr-lama' })
  oldClient.emit('connection', {
    status: 'close',
    reason: 'old_client',
    code: 1,
    isLogout: false
  })
  assert.equal(conn.getPairingState().status, 'starting')
  assert.equal(conn.getPairingState().qr, null)

  next.state = { connected: true, registered: true }
  next.credentials = { meJid: '628222@s.whatsapp.net' }
  next.emit('connection', { status: 'open' })
  assert.equal(conn.getPairingState().status, 'connected')
  assert.equal(conn.getPairingState().meJid, '628222@s.whatsapp.net')
  assert.equal(conn.getSessionState().meJid, '628222@s.whatsapp.net')
})

test('whatsapp connection: logout menolak sesi belum aktif, memutus perangkat, dan menyiapkan client baru', async () => {
  const fake = createFakeClientFactory({
    logout: async (client) => {
      client.state = { connected: false, registered: false }
      client.credentials = null
      client.emit('connection', {
        status: 'close',
        reason: 'user_initiated',
        code: null,
        isLogout: true
      })
    }
  })
  const closes = []
  const created = []
  const conn = await createWhatsAppConnection({
    databasePath: '/tmp/opencode/celia-zapo-uji.sqlite',
    storeFactory: fakeStoreFactory,
    clientFactory: fake.factory,
    logoutWaitMs: 100,
    onClose: (event) => closes.push(event),
    onClient: (client) => created.push(client)
  })
  const first = fake.clients[0]

  await assert.rejects(() => conn.logout(), /belum terautentikasi/)
  first.credentials = { meJid: '628111@s.whatsapp.net' }
  first.state = { connected: false, registered: true }
  await assert.rejects(() => conn.logout(), /belum terhubung/)
  assert.equal(first.calls.includes('logout'), false)

  first.state = { connected: true, registered: true }
  first.emit('connection', { status: 'open' })
  const state = await conn.logout()
  assert.equal(first.calls.includes('logout'), true)
  assert.equal(first.calls.includes('clearStoredState'), false)
  assert.equal(fake.clients.length, 2)
  const second = fake.clients[1]
  assert.equal(conn.client, second)
  assert.deepEqual(created, [second])
  assert.equal(second.calls.filter((call) => call === 'connect').length, 1)
  assert.equal(state.status, 'starting')
  assert.equal(closes.length, 1)
  assert.equal(closes[0].loggedOut, true)
  assert.equal(closes[0].intentional, true)
  assert.equal(conn.getSessionState().clientGeneration, 2)
})

test('whatsapp connection: logout timeout membersihkan client lama tanpa menyentuh client baru', async () => {
  const fake = createFakeClientFactory({
    logout: async () => {
      // Server tidak pernah mengirim event close dalam batas waktu.
    }
  })
  const conn = await createWhatsAppConnection({
    databasePath: '/tmp/opencode/celia-zapo-uji.sqlite',
    storeFactory: fakeStoreFactory,
    clientFactory: fake.factory,
    logoutWaitMs: 20
  })
  const first = fake.clients[0]
  first.credentials = { meJid: '628111@s.whatsapp.net' }
  first.state = { connected: true, registered: true }
  first.emit('connection', { status: 'open' })

  const state = await conn.logout()
  assert.equal(first.calls.includes('logout'), true)
  assert.equal(first.calls.includes('disconnect'), true)
  assert.equal(first.calls.includes('clearStoredState'), true)
  assert.equal(fake.clients.length, 2)
  const second = fake.clients[1]
  assert.equal(conn.client, second)
  assert.equal(second.calls.includes('clearStoredState'), false)
  assert.equal(second.calls.filter((call) => call === 'connect').length, 1)
  assert.equal(state.status, 'starting')
})

test('whatsapp connection: logout yang gagal tidak menekan event koneksi berikutnya', async () => {
  const fake = createFakeClientFactory({
    logout: async () => {
      throw new Error('server menolak')
    }
  })
  const closes = []
  const conn = await createWhatsAppConnection({
    databasePath: '/tmp/opencode/celia-zapo-uji.sqlite',
    storeFactory: fakeStoreFactory,
    clientFactory: fake.factory,
    logoutWaitMs: 50,
    onClose: (event) => closes.push(event)
  })
  const first = fake.clients[0]
  first.credentials = { meJid: '628111@s.whatsapp.net' }
  first.state = { connected: true, registered: true }
  first.emit('connection', { status: 'open' })

  await assert.rejects(() => conn.logout(), /server menolak/)
  assert.equal(fake.clients.length, 1)
  first.state.connected = false
  first.emit('connection', {
    status: 'close',
    reason: 'connection_lost',
    code: 500,
    isLogout: false
  })
  assert.equal(closes.length, 1)
  assert.equal(closes[0].intentional, false)
  assert.equal(closes[0].loggedOut, false)
  assert.match(conn.getPairingState().lastError, /connection_lost/)
})
