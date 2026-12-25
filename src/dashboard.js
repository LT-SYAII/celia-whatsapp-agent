/**
 * Dashboard operasional dan kontrol Celia (HTTP lokal + SvelteKit static UI).
 *
 * Keamanan default:
 * - bind ke 127.0.0.1 kecuali diubah di config;
 * - semua endpoint `/api/*` dan `/health` memerlukan `dashboard.token` bila diisi
 *   (header `Authorization: Bearer`, `x-dashboard-token`, atau `?token=` untuk GET);
 * - POST wajib `content-type: application/json` dan token lewat header;
 * - tidak pernah mengirim API key, token Telegram, session, atau isi pesan chat;
 * - semua aksi kontrol lewat `src/dashboard-control.js` (validasi + audit_log).
 */

import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import { fileURLToPath } from 'node:url'
import crypto from 'node:crypto'
import QRCode from 'qrcode'
import { cleanText } from './social/text.js'
import { log } from './log.js'
import { safeError } from './observability.js'
import { createDashboardControl } from './dashboard-control.js'

export const DEFAULT_DASHBOARD = Object.freeze({
  enabled: false,
  host: '127.0.0.1',
  port: 8787,
  token: ''
})

const DEFAULT_STATIC_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'dashboard',
  'build'
)

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8'
}

function json(res, status, payload, { head = false } = {}) {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body)
  })
  res.end(head ? undefined : body)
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

function tokensEqual(provided, expected) {
  const a = Buffer.from(String(provided || ''))
  const b = Buffer.from(String(expected || ''))
  if (a.length !== b.length) return false
  try {
    return crypto.timingSafeEqual(a, b)
  } catch {
    return false
  }
}

function knownChats({ store = null, groupSettings = null } = {}) {
  const customRows = safeCall(() => groupSettings?.list?.() || [], [])
  const customSet = new Set(customRows.map((row) => row.chatJid).filter(Boolean))
  const ids = new Set(customSet)
  for (const jid of safeCall(() => store?.listRecentChatJids?.(0, 100) || [], [])) {
    if (jid) ids.add(jid)
  }
  return [...ids].filter(Boolean).slice(0, 100).map((chatJid) => {
    const effective = groupSettings?.get
      ? safeCall(() => groupSettings.get(chatJid), null)
      : null
    return {
      chatJid,
      isGroup: String(chatJid).endsWith('@g.us'),
      hasCustomSettings: customSet.has(chatJid),
      effective: effective
        ? {
            mode: effective.mode,
            conversationEnabled: effective.conversationEnabled,
            stickerOnEveryReply: effective.stickerOnEveryReply,
            stickerReplyToSticker: effective.stickerReplyToSticker,
            groupAdminTools: effective.groupAdminTools,
            autonomy: effective.autonomy || null,
            rules: effective.rules || null,
            allowedLinkDomains: effective.allowedLinkDomains || [],
            badWords: effective.badWords || [],
            whitelist: effective.whitelist || []
          }
        : null
    }
  })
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
  pairingProvider = null,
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
  const stickerIndex = safeCall(
    () => stickerLibrary?.refresh?.() || stickerLibrary?.index || null,
    null
  )
  const pairingRaw = safeCall(
    () => pairingProvider?.() || live?.pairing || null,
    null
  )
  const pairing = pairingRaw
    ? {
        status: pairingRaw.status || 'unknown',
        hasQr: Boolean(pairingRaw.qr),
        hasPairingCode: Boolean(pairingRaw.pairingCode),
        pairingPhone: pairingRaw.pairingPhone || null,
        lastError: pairingRaw.lastError || null,
        updatedAt: pairingRaw.updatedAt || null
      }
    : null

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
    pairing,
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
      settings: groupList.slice(0, 100).map((row) => ({
        chatJid: row.chatJid,
        updatedAt: row.updatedAt || null,
        overrides: Object.keys(row.overrides || {}).sort()
      })),
      knownChats: knownChats({ store, groupSettings })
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

function readJsonBody(req, { limit = 256 * 1024 } = {}) {
  return new Promise((resolve, reject) => {
    let total = 0
    const chunks = []
    req.on('data', (chunk) => {
      total += chunk.length
      if (total > limit) {
        reject(new Error('Body terlalu besar'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim()
      if (!raw) {
        resolve({})
        return
      }
      try {
        const parsed = JSON.parse(raw)
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          reject(new Error('Body harus objek JSON'))
          return
        }
        resolve(parsed)
      } catch {
        reject(new Error('JSON tidak valid'))
      }
    })
    req.on('error', reject)
  })
}

function serveStatic(res, staticDir, pathname, { head = false } = {}) {
  const root = path.resolve(staticDir)
  let relative = pathname
  try {
    relative = decodeURIComponent(pathname)
  } catch {
    json(res, 400, { error: 'invalid_path' })
    return
  }
  if (relative === '/' || relative === '') relative = '/index.html'
  const target = path.resolve(root, `.${relative}`)
  if (target !== root && !target.startsWith(`${root}${path.sep}`)) {
    json(res, 403, { error: 'forbidden' })
    return
  }
  let filePath = target
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    const fallback = path.join(root, 'index.html')
    if ((pathname === '/' || pathname === '/index.html') && fs.existsSync(fallback)) {
      filePath = fallback
    } else {
      json(res, 404, { error: 'not_found' })
      return
    }
  }
  const ext = path.extname(filePath).toLowerCase()
  const body = fs.readFileSync(filePath)
  res.writeHead(200, {
    'content-type': MIME_TYPES[ext] || 'application/octet-stream',
    'cache-control': ext === '.html' ? 'no-store' : 'public, max-age=3600',
    'content-length': body.length
  })
  res.end(head ? undefined : body)
}

export function createDashboardServer({
  store = null,
  config = null,
  budget = null,
  groupSettings = null,
  stickerLibrary = null,
  moderator = null,
  discussion = null,
  wa = null,
  mood = null,
  statusProvider = null,
  pairingProvider = null,
  connectionProvider = null,
  control = null,
  staticDir = DEFAULT_STATIC_DIR,
  now = () => Date.now()
} = {}) {
  const settings = {
    ...DEFAULT_DASHBOARD,
    ...(config?.dashboard || {})
  }
  const token = cleanText(settings.token || process.env.DASHBOARD_TOKEN || '')
  const controller =
    control ||
    createDashboardControl({
      store,
      config,
      groupSettings,
      moderator,
      discussion,
      wa,
      stickerLibrary,
      mood,
      now: () => Math.floor(now() / 1000)
    })

  const authorized = (req, url, { allowQuery = true } = {}) => {
    if (!token) return true
    if (!allowQuery && url.searchParams.get('token')) return false
    const provided = readToken(req, url)
    return provided.length > 0 && tokensEqual(provided, token)
  }

  async function handleRequest(req, res) {
    const url = new URL(req.url || '/', 'http://localhost')
    const isApi = url.pathname.startsWith('/api/') || url.pathname === '/health'
    const head = req.method === 'HEAD'
    if (isApi) {
      const allowQuery = req.method === 'GET' || req.method === 'HEAD'
      if (!authorized(req, url, { allowQuery })) {
        json(res, 401, { error: 'unauthorized' }, { head })
        return
      }
    }
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'POST') {
      json(res, 405, { error: 'method_not_allowed' })
      return
    }

    if (url.pathname === '/api/pairing' && (req.method === 'GET' || head)) {
      const pairing = safeCall(
        () => pairingProvider?.() || statusProvider?.()?.pairing || null,
        null
      )
      if (!pairing) {
        json(res, 200, { ok: true, pairing: null }, { head })
        return
      }
      let qrDataUrl = null
      if (pairing.qr) {
        try {
          qrDataUrl = await QRCode.toDataURL(String(pairing.qr), {
            width: 320,
            margin: 2
          })
        } catch {
          qrDataUrl = null
        }
      }
      json(
        res,
        200,
        {
          ok: true,
          pairing: {
            status: pairing.status || 'unknown',
            qrDataUrl,
            pairingCode: pairing.pairingCode || null,
            pairingPhone: pairing.pairingPhone || null,
            lastError: pairing.lastError || null,
            updatedAt: pairing.updatedAt || null,
            meJid: pairing.meJid || null
          }
        },
        { head }
      )
      return
    }

    if (url.pathname === '/api/pairing/request-code' && req.method === 'POST') {
      if (!/^application\/json/i.test(String(req.headers['content-type'] || ''))) {
        json(res, 415, { ok: false, message: 'content-type harus application/json' })
        return
      }
      let body
      try {
        body = await readJsonBody(req)
      } catch (error) {
        json(res, 400, { ok: false, message: safeError(error) })
        return
      }
      const connection = safeCall(() => connectionProvider?.(), null)
      if (!connection?.requestPairingCode) {
        json(res, 503, { ok: false, message: 'Koneksi WhatsApp belum siap.' })
        return
      }
      try {
        const pairingState = await connection.requestPairingCode(body.phone || '')
        json(res, 200, {
          ok: true,
          pairing: {
            status: pairingState.status,
            pairingCode: pairingState.pairingCode,
            pairingPhone: pairingState.pairingPhone,
            updatedAt: pairingState.updatedAt
          }
        })
      } catch (error) {
        json(res, 400, { ok: false, message: safeError(error) })
      }
      return
    }

    if (url.pathname === '/api/status' && (req.method === 'GET' || head)) {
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
          pairingProvider,
          now
        }),
        { head }
      )
      return
    }

    if (url.pathname === '/api/control' && req.method === 'POST') {
      if (!/^application\/json/i.test(String(req.headers['content-type'] || ''))) {
        json(res, 415, { ok: false, message: 'content-type harus application/json' })
        return
      }
      let body
      try {
        body = await readJsonBody(req)
      } catch (error) {
        json(res, 400, { ok: false, message: safeError(error) })
        return
      }
      const { action, ...payload } = body
      if (!action || typeof action !== 'string') {
        json(res, 400, { ok: false, message: 'action wajib diisi' })
        return
      }
      const result = await controller.handleAction(action, payload, {
        actor: 'dashboard-owner'
      })
      json(res, result?.ok === false ? 400 : 200, result)
      return
    }

    if (url.pathname === '/api/pending' && (req.method === 'GET' || head)) {
      json(res, 200, controller.listPending(), { head })
      return
    }

    if (url.pathname === '/api/diagnostics' && (req.method === 'GET' || head)) {
      try {
        const chatJid = url.searchParams.get('chatJid')
        const result = controller.getDiagnostics({ chatJid })
        json(res, 200, result, { head })
      } catch (error) {
        json(res, 400, { ok: false, message: safeError(error) }, { head })
      }
      return
    }

    if (url.pathname === '/api/audit' && (req.method === 'GET' || head)) {
      const limit = Number(url.searchParams.get('limit') || 50)
      json(res, 200, controller.getAudit({ limit }), { head })
      return
    }

    if (url.pathname === '/health' && (req.method === 'GET' || head)) {
      json(res, 200, { ok: true }, { head })
      return
    }

    if (req.method === 'GET' || head) {
      serveStatic(res, staticDir, url.pathname, { head })
      return
    }

    json(res, 404, { error: 'not_found' })
  }

  return http.createServer((req, res) => {
    handleRequest(req, res).catch((error) => {
      log(`[dashboard] status=500 path=${req.url || '-'} error=${safeError(error)}`)
      if (!res.headersSent) {
        json(res, 500, { error: 'internal_error', message: safeError(error) })
      } else {
        res.end()
      }
    })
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
