/**
 * Dashboard operasional dan kontrol Celia (HTTP lokal + SvelteKit static UI).
 *
 * Keamanan default:
 * - bind ke 127.0.0.1 kecuali diubah di config; bind non-loopback wajib token;
 * - header `Host` hanya menerima loopback, `dashboard.host`, atau `dashboard.allowedHosts`;
 * - header keamanan (X-Frame-Options, X-Content-Type-Options, Referrer-Policy, CSP)
 *   dikirim di semua respons;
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
  token: '',
  allowedHosts: []
})

export const SECURITY_HEADERS = Object.freeze({
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self' data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
})

function stripHostPort(value) {
  let host = String(value || '').trim().toLowerCase()
  if (!host) return ''
  if (host.startsWith('[')) {
    const end = host.indexOf(']')
    return end === -1 ? host : host.slice(1, end)
  }
  const firstColon = host.indexOf(':')
  if (firstColon !== -1 && firstColon === host.lastIndexOf(':')) {
    host = host.slice(0, firstColon)
  }
  return host.replace(/\.$/, '')
}

/** Apakah host adalah alamat loopback (localhost / 127.x.x.x / ::1). */
export function isLoopbackHost(host) {
  const clean = stripHostPort(host)
  if (!clean) return false
  return (
    clean === 'localhost' ||
    clean === '::1' ||
    clean === '0:0:0:0:0:0:0:1' ||
    /^127(?:\.\d{1,3}){3}$/.test(clean)
  )
}

/**
 * Host yang diizinkan untuk header Host: loopback + dashboard.host +
 * dashboard.allowedHosts (untuk akses lewat domain/tunnel).
 */
export function isAllowedHost(hostHeader, settings = {}) {
  const host = stripHostPort(hostHeader)
  if (!host) return false
  if (isLoopbackHost(host)) return true
  const allowed = new Set()
  for (const value of [settings?.host, ...(Array.isArray(settings?.allowedHosts) ? settings.allowedHosts : [])]) {
    const clean = stripHostPort(value)
    if (clean) allowed.add(clean)
  }
  return allowed.has(host)
}

export function assertDashboardHostSafe(settings = {}, token = '') {
  const host = stripHostPort(settings?.host || '127.0.0.1')
  if (!isLoopbackHost(host) && !cleanText(token)) {
    throw new Error(
      `Dashboard menolak bind ke host non-loopback "${host}" tanpa token. Isi dashboard.token (atau DASHBOARD_TOKEN) atau bind ke 127.0.0.1.`
    )
  }
}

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
    'content-length': Buffer.byteLength(body),
    ...SECURITY_HEADERS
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

function knownChats({ store = null, groupSettings = null, wa = null } = {}) {
  const customRows = safeCall(() => groupSettings?.list?.() || [], [])
  const customSet = new Set(customRows.map((row) => row.chatJid).filter(Boolean))
  const ids = new Set(customSet)
  for (const jid of safeCall(() => store?.listRecentChatJids?.(0, 100) || [], [])) {
    if (jid) ids.add(jid)
  }
  const persistedGroups = safeCall(() => store?.listGroupSummaries?.() || {}, {})
  for (const jid of Object.keys(persistedGroups)) {
    if (String(jid).endsWith('@g.us')) ids.add(jid)
  }
  return [...ids].filter(Boolean).slice(0, 200).map((chatJid) => {
    const effective = groupSettings?.get
      ? safeCall(() => groupSettings.get(chatJid), null)
      : null
    const isGroup = String(chatJid).endsWith('@g.us')
    const groupSummary = !isGroup
      ? null
      : (typeof wa?.getCachedGroupSummary === 'function'
          ? safeCall(() => wa.getCachedGroupSummary(chatJid), null)
          : null) || persistedGroups[chatJid] || null
    return {
      chatJid,
      isGroup,
      hasCustomSettings: customSet.has(chatJid),
      group: groupSummary,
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

function safeSessionState(session = null, live = {}) {
  const source = session && typeof session === 'object' ? session : {}
  return {
    connected: Boolean(source.connected ?? live.connected),
    registered: Boolean(source.registered),
    authenticated: Boolean(source.authenticated),
    hasCredentials: Boolean(source.hasCredentials),
    hasQr: Boolean(source.hasQr ?? live.hasQr),
    hasPairingCode: Boolean(source.hasPairingCode ?? live.hasPairingCode),
    canLogout: Boolean(source.canLogout),
    clientGeneration: Number.isInteger(source.clientGeneration)
      ? source.clientGeneration
      : null
  }
}

function personaSummary(personaConfig = {}) {
  const p = personaConfig && typeof personaConfig === 'object' ? personaConfig : {}
  return {
    enabled: p.enabled !== false,
    vision: p.vision || 'humanlike',
    identity: p.identity || 'character',
    ownerName: p.ownerName || '',
    replyChance: Number(p.replyChance ?? 0.35),
    autoChatGroupsCount: Array.isArray(p.autoChatGroups) ? p.autoChatGroups.length : 0,
    maxContextMessages: Number(p.maxContextMessages || 0),
    maxContextChars: Number(p.maxContextChars || 0),
    multiBubble: Boolean(p.multiBubble),
    maxBubbles: Number(p.maxBubbles || 1),
    replyDelayMs: Array.isArray(p.replyDelayMs) ? p.replyDelayMs.slice(0, 2) : [],
    memoryRecallEnabled: p.memoryRecallEnabled !== false,
    socialEnabled: p.socialEnabled !== false,
    learningEnabled: p.learning?.enabled !== false,
    cognitiveEnabled: p.cognitive?.enabled !== false,
    initiativeEnabled: p.initiative?.enabled !== false,
    autonomyLevel: p.autonomy?.level || null
  }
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
  sessionProvider = null,
  wa = null,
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
  const sessionSource = safeCall(
    () => sessionProvider?.() || live?.session || null,
    null
  )
  const session = safeSessionState(sessionSource, {
    ...live,
    hasQr: pairing?.hasQr,
    hasPairingCode: pairing?.hasPairingCode
  })
  const chats = knownChats({ store, groupSettings, wa })
  const operational = safeCall(() => store?.operationalStats?.() || {}, {})
  const moderationConfig = config?.moderation || {}
  const personaConfig = config?.persona || {}
  const stickerIndexSets = Array.isArray(stickerIndex?.sets) ? stickerIndex.sets : []
  const featureFlag = (value, fallback = true) => (value === undefined ? fallback : Boolean(value))

  return {
    botName: config?.botName || 'Celia',
    generatedAt,
    paused: safeCall(() => store?.getKV?.('paused') === '1', false),
    mode: config?.mode || 'dry-run',
    timezone: config?.timezone || '',
    connection: {
      connected: Boolean(live.connected),
      botJid: live.botJid || null,
      registered: session.registered,
      authenticated: session.authenticated,
      hasQr: session.hasQr,
      hasPairingCode: session.hasPairingCode
    },
    session,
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
      pendingApprovals: safeCall(() => store?.listPending?.().length || 0, 0),
      mode: config?.mode || 'dry-run',
      groupAdminTools: moderationConfig.groupAdminTools || 'owner+admin',
      warnAt: Number(moderationConfig.warnAt ?? 2),
      kickAt: Number(moderationConfig.kickAt ?? 5),
      strikeExpiryDays: Number(moderationConfig.strikeExpiryDays ?? 7),
      maxActionsPerHour: Number(moderationConfig.maxActionsPerHour ?? 5),
      exemptAdmins: moderationConfig.exemptAdmins !== false,
      llmJudge: moderationConfig.llmJudge || 'flagged',
      rules: {
        links: Number(moderationConfig.rules?.links ?? 1),
        badWords: Number(moderationConfig.rules?.badWords ?? 1),
        flood: Number(moderationConfig.rules?.flood ?? 2),
        maxMessagesPerMinute: Number(moderationConfig.rules?.maxMessagesPerMinute ?? 10)
      },
      adminReportingEnabled: moderationConfig.adminReporting?.enabled !== false,
      allowedLinkDomainsCount: Array.isArray(moderationConfig.allowedLinkDomains)
        ? moderationConfig.allowedLinkDomains.length
        : 0,
      badWordsCount: Array.isArray(moderationConfig.badWords) ? moderationConfig.badWords.length : 0,
      whitelistCount: Array.isArray(moderationConfig.whitelist) ? moderationConfig.whitelist.length : 0
    },
    groups: {
      customSettingsCount: groupList.length,
      totalKnownChats: chats.length,
      groupCount: chats.filter((row) => row.isGroup).length,
      settings: groupList.slice(0, 100).map((row) => ({
        chatJid: row.chatJid,
        updatedAt: row.updatedAt || null,
        overrides: Object.keys(row.overrides || {}).sort()
      })),
      knownChats: chats
    },
    stickers: {
      enabled: Boolean(stickerLibrary?.enabled),
      total: Array.isArray(stickerIndex?.all) ? stickerIndex.all.length : 0,
      setCount: stickerIndexSets.length,
      sets: stickerIndexSets,
      maxPerSet: Number(config?.telegram?.maxPerSet || 0)
    },
    moderationService: {
      hasModerator: Boolean(moderator)
    },
    persona: personaSummary(personaConfig),
    features: {
      persona: featureFlag(personaConfig.enabled),
      vision: personaConfig.vision || 'humanlike',
      identity: personaConfig.identity || 'character',
      memoryRecall: featureFlag(personaConfig.memoryRecallEnabled),
      social: featureFlag(personaConfig.socialEnabled),
      learning: featureFlag(personaConfig.learning?.enabled),
      cognitive: featureFlag(personaConfig.cognitive?.enabled),
      evaluation: Boolean(personaConfig.evaluation?.enabled),
      initiative: featureFlag(personaConfig.initiative?.enabled),
      selfLearn: featureFlag(personaConfig.selfLearn?.enabled),
      summaries: featureFlag(personaConfig.summaryEnabled),
      profiles: featureFlag(personaConfig.profilesEnabled),
      followUps: featureFlag(personaConfig.followUpEnabled)
    },
    operational: {
      memories: Number(operational.memories || 0),
      episodes: Number(operational.episodes || 0),
      profiles: Number(operational.profiles || 0),
      activeGoals: Number(operational.activeGoals || 0),
      reflections: Number(operational.reflections || 0),
      adaptiveKnowledge: Number(operational.adaptiveKnowledge || 0),
      groupTopics: Number(operational.groupTopics || 0),
      pendingReminders: Number(operational.pendingReminders || 0),
      activeStrikes: Number(operational.activeStrikes || 0),
      auditEvents: Number(operational.auditEvents || 0),
      auditActions24h: Number(operational.auditActions24h || 0),
      groupSettings: Number(operational.groupSettings || 0)
    },
    runtime: {
      uptimeSec: Math.floor(process.uptime()),
      nodeVersion: process.version,
      rssMb: Math.round(process.memoryUsage().rss / (1024 * 1024))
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
    'content-length': body.length,
    ...SECURITY_HEADERS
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
  personaManager = null,
  session = null,
  statusProvider = null,
  pairingProvider = null,
  sessionProvider = null,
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
  assertDashboardHostSafe(settings, token)
  const controller =
    control ||
    createDashboardControl({
      store,
      config,
      groupSettings,
      moderator,
      discussion,
      wa,
      session,
      personaManager,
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
    if (!isAllowedHost(req.headers.host, settings)) {
      json(res, 403, {
        error: 'invalid_host',
        message: `Host tidak diizinkan. Tambahkan ke dashboard.allowedHosts bila diakses lewat domain/tunnel.`
      })
      return
    }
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
          sessionProvider,
          wa,
          now
        }),
        { head }
      )
      return
    }

    if (url.pathname === '/api/group' && (req.method === 'GET' || head)) {
      try {
        if (typeof controller.getGroupDetails !== 'function') {
          throw new Error('detail grup belum tersedia')
        }
        const result = await controller.getGroupDetails({
          chatJid: url.searchParams.get('chatJid') || '',
          fresh: url.searchParams.get('fresh') || ''
        })
        json(res, 200, result, { head })
      } catch (error) {
        json(res, 400, { ok: false, message: safeError(error) }, { head })
      }
      return
    }

    if (url.pathname === '/api/persona' && (req.method === 'GET' || head)) {
      try {
        if (typeof controller.getPersona !== 'function') {
          throw new Error('persona belum tersedia')
        }
        json(res, 200, await controller.getPersona(), { head })
      } catch (error) {
        json(res, 400, { ok: false, message: safeError(error) }, { head })
      }
      return
    }

    if (url.pathname === '/api/persona' && req.method === 'POST') {
      if (!/^application\/json/i.test(String(req.headers['content-type'] || ''))) {
        json(res, 415, { ok: false, message: 'content-type harus application/json' })
        return
      }
      let body
      try {
        body = await readJsonBody(req, { limit: 128 * 1024 })
      } catch (error) {
        json(res, 400, { ok: false, message: safeError(error) })
        return
      }
      const result = await controller.handleAction('savePersona', body, {
        actor: 'dashboard-owner'
      })
      json(res, result?.ok === false ? 400 : 200, result)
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
    const token = cleanText(settings.token || process.env.DASHBOARD_TOKEN || '')
    assertDashboardHostSafe(settings, token)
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
