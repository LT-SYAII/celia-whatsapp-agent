/**
 * Dashboard operasional ringan (HTTP lokal, tanpa dependensi eksternal).
 *
 * Aman secara default:
 * - hanya bind ke 127.0.0.1 kecuali diubah di config;
 * - tidak mengirim API key, token Telegram, atau isi pesan chat;
 * - bisa dikunci dengan `dashboard.token` (query `?token=` atau header
 *   `Authorization: Bearer <token>` / `x-dashboard-token`).
 */

import http from 'node:http'
import { cleanText } from './social/text.js'

export const DEFAULT_DASHBOARD = Object.freeze({
  enabled: false,
  host: '127.0.0.1',
  port: 8787,
  token: ''
})

function json(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body)
  })
  res.end(body)
}

function html(res, status, body) {
  res.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body)
  })
  res.end(body)
}

function safeCall(fn, fallback) {
  try {
    return fn()
  } catch {
    return fallback
  }
}

function readToken(req, url) {
  const header = req.headers.authorization || ''
  if (/^Bearer\s+/i.test(header)) return header.replace(/^Bearer\s+/i, '').trim()
  const explicit = req.headers['x-dashboard-token']
  if (explicit) return String(explicit).trim()
  return cleanText(url.searchParams.get('token') || '')
}

/**
 * Data status aman untuk ditampilkan di dashboard.
 * Tidak pernah memuat apiKey, token, session, atau isi pesan.
 */
export function buildStatusPayload({
  store = null,
  config = null,
  budget = null,
  groupSettings = null,
  stickerLibrary = null,
  moderator = null,
  statusProvider = null,
  now = () => Date.now()
} = {}) {
  const generatedAt = new Date(now()).toISOString()
  const usage = safeCall(
    () =>
      budget?.usageToday?.() || {
        day: null,
        prompt: 0,
        completion: 0,
        calls: 0,
        total: 0
      },
    { day: null, prompt: 0, completion: 0, calls: 0, total: 0 }
  )
  const groupList = safeCall(() => groupSettings?.list?.() || [], [])
  const live = safeCall(() => statusProvider?.() || {}, {})
  const stickerIndex = safeCall(() => stickerLibrary?.refresh?.() || stickerLibrary?.index || null, null)

  return {
    botName: config?.botName || 'Celia',
    generatedAt,
    paused: safeCall(() => store?.getKV?.('paused') === '1', false),
    mode: config?.mode || 'dry-run',
    timezone: config?.timezone || '',
    connection: {
      connected: Boolean(live.connected),
      botJid: live.botJid || null
    },
    usage: {
      day: usage.day || null,
      totalTokens: Number(usage.total || 0),
      promptTokens: Number(usage.prompt || 0),
      completionTokens: Number(usage.completion || 0),
      calls: Number(usage.calls || 0),
      dailyTokenBudget: Number(config?.llm?.dailyTokenBudget || 0),
      groupDailyTokenBudget: Number(config?.llm?.groupDailyTokenBudget || 0)
    },
    moderation: {
      enabled: config?.moderation?.enabled !== false,
      pendingApprovals: safeCall(() => store?.listPending?.().length || 0, 0)
    },
    groups: {
      customSettingsCount: groupList.length,
      settings: groupList.slice(0, 50).map((row) => ({
        chatJid: row.chatJid,
        updatedAt: row.updatedAt || null,
        overrides: Object.keys(row.overrides || {}).sort()
      }))
    },
    stickers: {
      enabled: Boolean(stickerLibrary?.enabled),
      total: Array.isArray(stickerIndex?.all) ? stickerIndex.all.length : 0,
      sets: Array.isArray(stickerIndex?.sets) ? stickerIndex.sets : []
    },
    moderationService: {
      hasModerator: Boolean(moderator)
    }
  }
}

const PAGE_HTML = `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Celia Dashboard</title>
<style>
  :root { color-scheme: dark; }
  body { margin: 0; font-family: system-ui, -apple-system, Segoe UI, sans-serif; background: #101214; color: #e8e8e8; }
  main { max-width: 900px; margin: 0 auto; padding: 24px 16px 48px; }
  h1 { font-size: 22px; margin: 0 0 4px; }
  p.sub { color: #9aa0a6; margin: 0 0 24px; font-size: 13px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 12px; }
  .card { background: #181b1f; border: 1px solid #262b31; border-radius: 10px; padding: 14px 16px; }
  .card h2 { font-size: 12px; text-transform: uppercase; letter-spacing: .06em; color: #8b949e; margin: 0 0 8px; font-weight: 600; }
  .card .big { font-size: 22px; font-weight: 650; }
  .card .small { font-size: 12px; color: #9aa0a6; margin-top: 4px; }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 12px; }
  th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid #262b31; word-break: break-all; }
  pre { white-space: pre-wrap; word-break: break-word; font-size: 12px; background: #181b1f; border: 1px solid #262b31; border-radius: 10px; padding: 12px; }
  .ok { color: #6ee7b7; } .bad { color: #fca5a5; }
  button { background: #262b31; color: #e8e8e8; border: 0; border-radius: 8px; padding: 8px 12px; cursor: pointer; }
</style>
</head>
<body>
<main>
  <h1 id="title">Celia Dashboard</h1>
  <p class="sub" id="generated">memuat status…</p>
  <div class="grid" id="cards"></div>
  <div class="card" style="margin-top:12px">
    <h2>Resource &amp; grup</h2>
    <div id="details"></div>
  </div>
  <div class="card" style="margin-top:12px">
    <h2>JSON status</h2>
    <button id="refresh">Refresh sekarang</button>
    <pre id="raw"></pre>
  </div>
</main>
<script>
const params = new URLSearchParams(location.search)
const token = params.get('token') || ''
function esc(v) { return String(v == null ? '' : v).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])) }
function card(title, big, small) { return '<div class="card"><h2>' + esc(title) + '</h2><div class="big">' + esc(big) + '</div><div class="small">' + esc(small || '') + '</div></div>' }
async function load() {
  const query = token ? ('?token=' + encodeURIComponent(token)) : ''
  const res = await fetch('/api/status' + query, { cache: 'no-store' })
  if (!res.ok) {
    document.getElementById('generated').textContent = 'Gagal memuat status: HTTP ' + res.status
    return
  }
  const data = await res.json()
  document.getElementById('title').textContent = data.botName + ' Dashboard'
  document.getElementById('generated').textContent = 'Diperbarui ' + data.generatedAt + (data.paused ? ' — PAUSED' : '')
  document.getElementById('cards').innerHTML = [
    card('Koneksi', data.connection.connected ? 'Terhubung' : 'Tidak terhubung', data.connection.botJid || '-'),
    card('Token hari ini', Number(data.usage.totalTokens).toLocaleString('id-ID'), Number(data.usage.calls).toLocaleString('id-ID') + ' panggilan LLM'),
    card('Budget', Number(data.usage.dailyTokenBudget).toLocaleString('id-ID'), 'Global / grup: ' + Number(data.usage.groupDailyTokenBudget).toLocaleString('id-ID')),
    card('Menunggu approval', Number(data.moderation.pendingApprovals).toLocaleString('id-ID'), 'Mode: ' + data.mode),
    card('Stiker', Number(data.stickers.total).toLocaleString('id-ID'), (data.stickers.sets || []).length + ' set'),
    card('Grup dengan pengaturan', Number(data.groups.customSettingsCount).toLocaleString('id-ID'), data.timezone || '-')
  ].join('')
  const rows = (data.groups.settings || []).map(g => '<tr><td>' + esc(g.chatJid) + '</td><td>' + esc((g.overrides || []).join(', ')) + '</td></tr>').join('')
  document.getElementById('details').innerHTML = '<table><thead><tr><th>Grup</th><th>Override</th></tr></thead><tbody>' + (rows || '<tr><td colspan="2">Belum ada pengaturan khusus</td></tr>') + '</tbody></table>'
  document.getElementById('raw').textContent = JSON.stringify(data, null, 2)
}
document.getElementById('refresh').addEventListener('click', load)
load().catch(err => { document.getElementById('generated').textContent = 'Error: ' + err.message })
setInterval(() => load().catch(() => {}), 15000)
</script>
</body>
</html>
`

export function createDashboardServer({
  store = null,
  config = null,
  budget = null,
  groupSettings = null,
  stickerLibrary = null,
  moderator = null,
  statusProvider = null,
  now = () => Date.now()
} = {}) {
  const settings = {
    ...DEFAULT_DASHBOARD,
    ...(config?.dashboard || {})
  }
  const token = cleanText(settings.token || process.env.DASHBOARD_TOKEN || '')
  const authorized = (req, url) => {
    if (!token) return true
    const provided = readToken(req, url)
    return provided.length > 0 && provided === token
  }

  return http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://localhost')
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      json(res, 405, { error: 'method_not_allowed' })
      return
    }
    if (!authorized(req, url)) {
      json(res, 401, { error: 'unauthorized' })
      return
    }
    if (url.pathname === '/' || url.pathname === '/index.html') {
      html(res, 200, PAGE_HTML)
      return
    }
    if (url.pathname === '/api/status') {
      json(
        res,
        200,
        buildStatusPayload({
          store,
          config,
          budget,
          groupSettings,
          stickerLibrary,
          moderator,
          statusProvider,
          now
        })
      )
      return
    }
    if (url.pathname === '/health') {
      json(res, 200, { ok: true })
      return
    }
    json(res, 404, { error: 'not_found' })
  })
}

/**
 * Jalankan dashboard HTTP. `port: 0` memilih port bebas (berguna untuk test).
 */
export function startDashboard(options = {}) {
  return new Promise((resolve, reject) => {
    const settings = {
      ...DEFAULT_DASHBOARD,
      ...(options?.config?.dashboard || {})
    }
    const host = settings.host || '127.0.0.1'
    const port = Math.max(0, Number(settings.port) || 0)
    const server = createDashboardServer(options)
    server.once('error', reject)
    server.listen(port, host, () => {
      const address = server.address()
      const actualPort = typeof address === 'object' && address ? address.port : port
      const displayHost = host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host
      resolve({
        server,
        host,
        port: actualPort,
        url: `http://${displayHost}:${actualPort}`,
        close: () =>
          new Promise((done) => {
            server.close(() => done())
          })
      })
    })
  })
}
