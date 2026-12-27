import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import {
  SECURITY_HEADERS,
  assertDashboardHostSafe,
  isAllowedHost,
  isLoopbackHost,
  startDashboard
} from '../src/dashboard.js'

function rawRequest(url, { method = 'GET', headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method, headers }, (res) => {
      const chunks = []
      res.on('data', (chunk) => chunks.push(chunk))
      res.on('end', () => {
        resolve({
          status: res.statusCode,
          headers: res.headers,
          body: Buffer.concat(chunks).toString('utf8')
        })
      })
    })
    req.on('error', reject)
    if (body) req.write(body)
    req.end()
  })
}

function emptyControl(actions = []) {
  return {
    listPending: () => ({ ok: true, pending: [] }),
    handleAction: async (action, payload) => {
      actions.push({ action, payload })
      return { ok: true, message: `aksi ${action} ok` }
    },
    getDiagnostics: () => ({ ok: true }),
    getAudit: () => ({ ok: true, audit: [] })
  }
}

test('host loopback dan allowlist dikenali dengan benar', () => {
  assert.equal(isLoopbackHost('127.0.0.1:8787'), true)
  assert.equal(isLoopbackHost('127.5.6.7'), true)
  assert.equal(isLoopbackHost('localhost:8787'), true)
  assert.equal(isLoopbackHost('[::1]:8787'), true)
  assert.equal(isLoopbackHost('evil.example'), false)
  assert.equal(isLoopbackHost('0.0.0.0'), false)
  assert.equal(isLoopbackHost(''), false)

  assert.equal(isAllowedHost('127.0.0.1:8787', {}), true)
  assert.equal(isAllowedHost('localhost:8787', {}), true)
  assert.equal(isAllowedHost('evil.example', {}), false)
  assert.equal(
    isAllowedHost('admin.contoh.id', { allowedHosts: ['admin.contoh.id'] }),
    true
  )
  assert.equal(
    isAllowedHost('admin.contoh.id', { allowedHosts: ['ADMIN.CONTOH.ID:443'] }),
    true
  )
  assert.equal(isAllowedHost('', { allowedHosts: ['admin.contoh.id'] }), false)
})

test('dashboard menolak header Host asing, termasuk POST /api/control', async () => {
  const actions = []
  let dashboard = null
  try {
    dashboard = await startDashboard({
      config: {
        dashboard: {
          enabled: true,
          host: '127.0.0.1',
          port: 0,
          token: 'token-host',
          allowedHosts: ['admin.contoh.id']
        }
      },
      control: emptyControl(actions)
    })
    const base = `http://127.0.0.1:${dashboard.port}`

    const evilGet = await rawRequest(`${base}/api/status`, {
      headers: { Host: 'evil.example' }
    })
    assert.equal(evilGet.status, 403)
    assert.equal(JSON.parse(evilGet.body).error, 'invalid_host')

    const evilPost = await rawRequest(`${base}/api/control`, {
      method: 'POST',
      headers: {
        Host: 'evil.example',
        'x-dashboard-token': 'token-host',
        'content-type': 'application/json'
      },
      body: JSON.stringify({ action: 'pause' })
    })
    assert.equal(evilPost.status, 403)
    assert.deepEqual(actions, [])

    for (const host of [
      `127.0.0.1:${dashboard.port}`,
      `localhost:${dashboard.port}`,
      `[::1]:${dashboard.port}`
    ]) {
      const ok = await rawRequest(`${base}/health`, {
        headers: { Host: host, 'x-dashboard-token': 'token-host' }
      })
      assert.equal(ok.status, 200, host)
    }

    const allowed = await rawRequest(`${base}/health`, {
      headers: { Host: 'admin.contoh.id', 'x-dashboard-token': 'token-host' }
    })
    assert.equal(allowed.status, 200)

    // Tanpa dashboard.allowedHosts, domain asing tetap ditolak.
    let strict = null
    try {
      strict = await startDashboard({
        config: {
          dashboard: {
            enabled: true,
            host: '127.0.0.1',
            port: 0,
            token: 'token-host'
          }
        },
        control: emptyControl(actions)
      })
      const denied = await rawRequest(`http://127.0.0.1:${strict.port}/health`, {
        headers: { Host: 'admin.contoh.id', 'x-dashboard-token': 'token-host' }
      })
      assert.equal(denied.status, 403)
    } finally {
      if (strict) await strict.close()
    }
  } finally {
    if (dashboard) await dashboard.close()
  }
})

test('dashboard menolak bind non-loopback tanpa token dan mengizinkan dengan token', async () => {
  assert.throws(() => assertDashboardHostSafe({ host: '0.0.0.0' }, ''), /token/i)
  assert.throws(() => assertDashboardHostSafe({ host: '192.168.1.10' }, ''), /token/i)
  assert.doesNotThrow(() => assertDashboardHostSafe({ host: '0.0.0.0' }, 'rahasia'))

  await assert.rejects(
    () =>
      startDashboard({
        config: {
          dashboard: { enabled: true, host: '0.0.0.0', port: 0, token: '' }
        },
        control: emptyControl()
      }),
    /non-loopback.*token|token.*loopback/i
  )

  let dashboard = null
  try {
    dashboard = await startDashboard({
      config: {
        dashboard: { enabled: true, host: '0.0.0.0', port: 0, token: 'rahasia-jaringan' }
      },
      control: emptyControl()
    })
    const health = await rawRequest(`http://127.0.0.1:${dashboard.port}/health`, {
      headers: {
        Host: `127.0.0.1:${dashboard.port}`,
        'x-dashboard-token': 'rahasia-jaringan'
      }
    })
    assert.equal(health.status, 200)
  } finally {
    if (dashboard) await dashboard.close()
  }
})

test('semua respons dashboard memuat header keamanan dan CSP kompatibel SvelteKit', async () => {
  let dashboard = null
  try {
    dashboard = await startDashboard({
      config: {
        dashboard: {
          enabled: true,
          host: '127.0.0.1',
          port: 0,
          token: 'token-header'
        }
      },
      control: emptyControl()
    })
    const base = `http://127.0.0.1:${dashboard.port}`

    const api = await rawRequest(`${base}/health`, {
      headers: { 'x-dashboard-token': 'token-header' }
    })
    assert.equal(api.status, 200)

    const page = await rawRequest(`${base}/`, {
      headers: { 'x-dashboard-token': 'token-header' }
    })
    assert.equal(page.status, 200)

    const unauthorized = await rawRequest(`${base}/api/status`)
    assert.equal(unauthorized.status, 401)

    for (const response of [api, page, unauthorized]) {
      assert.equal(response.headers['x-frame-options'], 'DENY')
      assert.equal(response.headers['x-content-type-options'], 'nosniff')
      assert.equal(response.headers['referrer-policy'], 'no-referrer')
      const csp = String(response.headers['content-security-policy'] || '')
      assert.match(csp, /default-src 'self'/)
      assert.match(csp, /script-src 'self' 'unsafe-inline'/)
      assert.match(csp, /style-src 'self' 'unsafe-inline'/)
      assert.match(csp, /img-src 'self' data:/)
      assert.match(csp, /frame-ancestors 'none'/)
    }

    assert.equal(SECURITY_HEADERS['X-Frame-Options'], 'DENY')
    assert.equal(SECURITY_HEADERS['X-Content-Type-Options'], 'nosniff')
    assert.equal(SECURITY_HEADERS['Referrer-Policy'], 'no-referrer')
  } finally {
    if (dashboard) await dashboard.close()
  }
})
