export class DashboardApiError extends Error {
  constructor(message, { status = 0, payload = null, path = '' } = {}) {
    super(message)
    this.name = 'DashboardApiError'
    this.status = status
    this.payload = payload
    this.path = path
  }
}

function errorMessage(payload, status) {
  if (status === 401) return 'Token dashboard tidak valid atau belum diisi.'
  if (status === 404) return 'Endpoint dashboard tidak ditemukan.'
  if (status === 415) return 'Server menolak format request (wajib JSON).'
  if (status >= 500) return payload?.message || 'Server dashboard mengalami error internal.'
  return payload?.message || payload?.error || `Permintaan gagal (HTTP ${status}).`
}

export function createDashboardApi({ getToken = () => '', timeoutMs = 18000 } = {}) {
  async function request(path, { method = 'GET', body, timeout = timeoutMs } = {}) {
    const controller = new AbortController()
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      controller.abort()
    }, timeout)

    try {
      const headers = { Accept: 'application/json' }
      const token = String(getToken?.() || '').trim()
      if (token) headers['x-dashboard-token'] = token
      let payload
      if (method !== 'GET') {
        headers['content-type'] = 'application/json'
        payload = JSON.stringify(body ?? {})
      }

      const response = await fetch(path, {
        method,
        headers,
        body: payload,
        cache: 'no-store',
        credentials: 'same-origin',
        signal: controller.signal
      })

      const raw = await response.text()
      let data = null
      if (raw) {
        try {
          data = JSON.parse(raw)
        } catch {
          data = null
        }
      }

      if (!response.ok || data?.ok === false) {
        throw new DashboardApiError(errorMessage(data, response.status), {
          status: response.status,
          payload: data,
          path
        })
      }

      return data
    } catch (error) {
      if (error instanceof DashboardApiError) throw error
      if (timedOut || error?.name === 'AbortError') {
        throw new DashboardApiError('Permintaan ke dashboard timeout. Coba lagi.', {
          path
        })
      }
      throw new DashboardApiError(
        'Tidak dapat terhubung ke server dashboard. Pastikan bot/web masih berjalan.',
        { path }
      )
    } finally {
      clearTimeout(timer)
    }
  }

  return {
    getStatus: () => request('/api/status'),
    getPairing: () => request('/api/pairing'),
    requestPairingCode: (phone) =>
      request('/api/pairing/request-code', { method: 'POST', body: { phone } }),
    getPending: () => request('/api/pending'),
    control: (action, payload = {}) =>
      request('/api/control', { method: 'POST', body: { ...payload, action } }),
    getDiagnostics: (chatJid) =>
      request(`/api/diagnostics?chatJid=${encodeURIComponent(chatJid)}`),
    getGroup: (chatJid, { fresh = false } = {}) =>
      request(
        `/api/group?chatJid=${encodeURIComponent(chatJid)}${fresh ? '&fresh=1' : ''}`
      ),
    getPersona: () => request('/api/persona'),
    savePersona: (payload = {}) =>
      request('/api/persona', { method: 'POST', body: payload }),
    getAudit: (limit = 100) => request(`/api/audit?limit=${encodeURIComponent(limit)}`),
    health: () => request('/health')
  }
}
