import { createDashboardApi } from './api.js'
import {
  chatDisplayName,
  isGroupJid,
  isValidPhone,
  normalizePhone
} from './format.js'
import {
  buildGroupEdit,
  buildGroupSettingsPayload,
  validateGroupEdit
} from './group-settings.js'
import {
  buildPersonaDraft,
  buildPersonaPayload,
  validatePersonaDraft
} from './persona.js'
import { VIEW_META, isChatRowVisible, modeInfo } from './navigation.js'

const TOKEN_KEY = 'celia-dashboard-token'
const THEME_KEY = 'celia-dashboard-theme'
const ACTIVE_PAIRING_STATUSES = [
  'starting',
  'waiting_scan',
  'waiting_pairing_code',
  'disconnected',
  'logged_out',
  'paired'
]

const TOAST_TITLES = {
  success: 'Berhasil',
  error: 'Gagal',
  warning: 'Perhatian',
  info: 'Info'
}

/**
 * State controller dashboard (Svelte 5 runes).
 * Semua panggilan API, polling, dialog konfirmasi, dan toast terpusat di sini
 * agar komponen/view hanya fokus pada tampilan.
 */
export class DashboardState {
  view = $state('overview')
  sidebarOpen = $state(false)
  theme = $state('dark')

  token = $state('')
  tokenInput = $state('')

  status = $state(null)
  pairing = $state(null)
  pending = $state([])
  audit = $state([])
  auditLimit = $state(50)
  diagnostics = $state(null)
  groupDetails = $state(null)
  groupDetailsBusy = $state(false)
  groupDetailsError = $state('')
  persona = $state(null)
  personaDraft = $state(null)
  personaBaseline = $state('')
  personaLoading = $state(false)
  personaBusy = $state(false)
  personaError = $state('')

  selectedChat = $state('')
  groupEdit = $state(null)
  diagChat = $state('')
  sessionConfirm = $state('')

  busy = $state(false)
  loading = $state(false)
  pairBusy = $state(false)
  pairingBusy = $state(false)
  diagBusy = $state(false)
  healthBusy = $state(false)

  phoneInput = $state('')
  forgetConfirm = $state('')
  modTarget = $state('')
  modAction = $state('warn')
  modReason = $state('')
  modConfirm = $state('')
  sendText = $state('')
  stickerEmotion = $state('')

  loadErrors = $state.raw({})
  toasts = $state([])
  dialog = $state.raw(null)
  lastSyncedAt = $state(0)

  api = createDashboardApi({ getToken: () => this.token })

  _initialized = false
  _destroyed = false
  _statusTimer = null
  _pairingTimer = null
  _toastSeq = 0
  _toastTimers = new Map()
  _refreshPending = 0
  _phonePrefilled = false

  _onLocationChange = () => {
    if (typeof window === 'undefined') return
    const raw = window.location.hash.replace(/^#\/?/, '')
    const id = VIEW_META[raw] ? raw : 'overview'
    this.sidebarOpen = false
    if (id === this.view) return
    this.view = id
    window.scrollTo({ top: 0 })
    this.enterView(id)
  }

  get knownChats() {
    return this.status?.groups?.knownChats || []
  }

  get visibleChats() {
    return this.knownChats.filter((row) => isChatRowVisible(row))
  }

  get hiddenGroupCount() {
    return this.knownChats.filter((row) => row.isGroup && !isChatRowVisible(row)).length
  }

  get selectedGroup() {
    return this.knownChats.find((row) => row.chatJid === this.selectedChat) || null
  }

  get selectedChatLabel() {
    const row = this.knownChats.find((item) => item.chatJid === this.selectedChat)
    if (row) return chatDisplayName(row)
    if (this.selectedChat) {
      return chatDisplayName({ chatJid: this.selectedChat, isGroup: isGroupJid(this.selectedChat) })
    }
    return 'Belum ada chat dipilih'
  }

  get session() {
    return this.status?.session || null
  }

  get operational() {
    return this.status?.operational || null
  }

  get activeGroupDetails() {
    return this.groupDetails?.chatJid === this.selectedChat ? this.groupDetails : null
  }

  get personaDirty() {
    if (!this.personaDraft || !this.personaBaseline) return false
    return JSON.stringify(this.personaDraft) !== this.personaBaseline
  }

  groupInfoFor(chatJid) {
    if (!chatJid) return null
    if (this.groupDetails?.chatJid === chatJid && this.groupDetails?.group) {
      return this.groupDetails.group
    }
    return this.knownChats.find((row) => row.chatJid === chatJid)?.group || null
  }

  get loadError() {
    return Object.values(this.loadErrors)[0] || ''
  }

  async init() {
    if (typeof window === 'undefined' || this._initialized) return
    this._initialized = true

    try {
      const params = new URLSearchParams(window.location.search)
      const urlToken = params.get('token')
      if (urlToken) {
        this.token = urlToken.trim()
        this.tokenInput = this.token
        window.localStorage.setItem(TOKEN_KEY, this.token)
        window.history.replaceState(
          {},
          '',
          `${window.location.pathname}${window.location.hash}`
        )
      } else {
        this.token = window.localStorage.getItem(TOKEN_KEY) || ''
        this.tokenInput = this.token
      }
    } catch {
      // localStorage bisa dilarang di mode privat; dashboard tetap jalan tanpa token tersimpan.
    }

    try {
      const savedTheme = window.localStorage.getItem(THEME_KEY)
      this.theme = savedTheme === 'light' ? 'light' : 'dark'
    } catch {
      this.theme = 'dark'
    }
    this.applyTheme()

    const hashView = window.location.hash.replace(/^#\/?/, '')
    if (VIEW_META[hashView]) this.view = hashView
    try {
      window.history.replaceState(
        { view: this.view },
        '',
        `${window.location.pathname}${window.location.search}#${this.view}`
      )
    } catch {
      // abaikan; routing hash tetap berjalan tanpa normalisasi URL
    }

    window.addEventListener('hashchange', this._onLocationChange)
    window.addEventListener('popstate', this._onLocationChange)

    await this.refreshAll()
    if (this._destroyed) return

    if (!this.selectedChat && this.visibleChats.length) {
      const firstGroup =
        this.view === 'groups' || this.view === 'moderation'
          ? this.visibleChats.find((row) => row.isGroup)
          : null
      this.selectChat((firstGroup || this.visibleChats[0]).chatJid)
    }
    if (this.view === 'persona') void this.loadPersona()
    if (
      this.view === 'groups' &&
      this.selectedChat &&
      isGroupJid(this.selectedChat) &&
      this.groupDetails?.chatJid !== this.selectedChat
    ) {
      void this.loadGroupDetails()
    }

    this._statusTimer = setInterval(() => {
      if (this._destroyed) return
      void this.loadStatus()
      void this.loadPending()
    }, 15000)

    this._pairingTimer = setInterval(() => {
      if (this._destroyed) return
      if (this.shouldPollPairing()) void this.loadPairing()
    }, 2500)
  }

  destroy() {
    this._destroyed = true
    if (this._statusTimer) clearInterval(this._statusTimer)
    if (this._pairingTimer) clearInterval(this._pairingTimer)
    this._statusTimer = null
    this._pairingTimer = null
    for (const timer of this._toastTimers.values()) clearTimeout(timer)
    this._toastTimers.clear()
    if (typeof window !== 'undefined') {
      window.removeEventListener('hashchange', this._onLocationChange)
      window.removeEventListener('popstate', this._onLocationChange)
    }
    this.closeDialog(false)
  }

  shouldPollPairing() {
    if (
      !this.status?.connection?.connected ||
      ACTIVE_PAIRING_STATUSES.includes(this.pairing?.status || 'starting')
    ) {
      return true
    }
    return false
  }

  applyTheme() {
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.theme = this.theme
    }
  }

  setTheme(next) {
    this.theme = next === 'light' ? 'light' : 'dark'
    try {
      window.localStorage.setItem(THEME_KEY, this.theme)
    } catch {
      // abaikan; tema tetap berlaku untuk sesi ini
    }
    this.applyTheme()
  }

  toggleTheme() {
    this.setTheme(this.theme === 'dark' ? 'light' : 'dark')
  }

  setView(id) {
    if (!VIEW_META[id]) return
    const changed = this.view !== id
    if (changed) {
      this.view = id
      if (typeof window !== 'undefined' && window.location.hash !== `#${id}`) {
        window.history.pushState(
          { view: id },
          '',
          `${window.location.pathname}${window.location.search}#${id}`
        )
      }
      if (typeof window !== 'undefined') window.scrollTo({ top: 0 })
    }
    this.sidebarOpen = false
    this.enterView(id)
  }

  enterView(id) {
    if (id === 'approvals') void this.loadPending()
    else if (id === 'audit') void this.loadAudit()
    else if (id === 'pairing') void this.loadPairing()
    else if (id === 'persona') {
      if (!this.personaDirty && !this.personaLoading) void this.loadPersona()
    } else if (id === 'groups' || id === 'moderation') {
      const needsGroup =
        !this.selectedChat ||
        !isGroupJid(this.selectedChat) ||
        !this.visibleChats.some(
          (row) => row.chatJid === this.selectedChat && row.isGroup
        )
      if (needsGroup) {
        const firstGroup = this.visibleChats.find((row) => row.isGroup)
        if (firstGroup) this.selectChat(firstGroup.chatJid)
      }
      if (
        id === 'groups' &&
        this.selectedChat &&
        isGroupJid(this.selectedChat) &&
        this.groupDetails?.chatJid !== this.selectedChat
      ) {
        void this.loadGroupDetails()
      }
    }
  }

  // ---------------------------------------------------------------- toast/dialog

  notify(type = 'info', message = '', { title = '' } = {}) {
    const text = String(message || '').trim()
    if (!text) return
    const tone = ['success', 'error', 'warning', 'info'].includes(type) ? type : 'info'
    const id = ++this._toastSeq
    this.toasts = [
      ...this.toasts.slice(-4),
      { id, type: tone, title: title || TOAST_TITLES[tone], message: text }
    ]
    const ttl = tone === 'error' ? 10000 : 5500
    const timer = setTimeout(() => this.dismissToast(id), ttl)
    this._toastTimers.set(id, timer)
  }

  dismissToast(id) {
    const timer = this._toastTimers.get(id)
    if (timer) clearTimeout(timer)
    this._toastTimers.delete(id)
    this.toasts = this.toasts.filter((toast) => toast.id !== id)
  }

  confirm({
    title = 'Konfirmasi',
    message = '',
    confirmLabel = 'Lanjutkan',
    cancelLabel = 'Batal',
    tone = 'primary'
  } = {}) {
    this.closeDialog(false)
    return new Promise((resolve) => {
      this.dialog = { title, message, confirmLabel, cancelLabel, tone, resolve }
    })
  }

  closeDialog(result = false) {
    const current = this.dialog
    if (!current) return
    this.dialog = null
    current.resolve?.(Boolean(result))
  }

  // ---------------------------------------------------------------------- errors

  setLoadError(key, error) {
    const message = error?.message || String(error || 'Terjadi kesalahan.')
    if (this.loadErrors[key] === message) return
    this.loadErrors = { ...this.loadErrors, [key]: message }
  }

  clearLoadError(key) {
    if (!(key in this.loadErrors)) return
    const next = { ...this.loadErrors }
    delete next[key]
    this.loadErrors = next
  }

  dismissLoadError() {
    this.loadErrors = {}
  }

  // ----------------------------------------------------------------------- load

  async refreshAll() {
    this._refreshPending += 1
    this.loading = true
    try {
      await Promise.all([
        this.loadStatus(),
        this.loadPairing(),
        this.loadPending(),
        this.loadAudit()
      ])
      this.lastSyncedAt = Date.now()
      return !this.loadError
    } finally {
      this._refreshPending -= 1
      if (this._refreshPending <= 0) {
        this._refreshPending = 0
        this.loading = false
      }
    }
  }

  async refresh() {
    const ok = await this.refreshAll()
    if (
      this.view === 'groups' &&
      this.selectedChat &&
      isGroupJid(this.selectedChat)
    ) {
      await this.loadGroupDetails()
    }
    if (this.view === 'persona' && !this.personaDirty) {
      await this.loadPersona()
    }
    if (ok) this.notify('success', 'Data dashboard diperbarui.')
    return ok
  }

  async loadStatus() {
    try {
      const data = await this.api.getStatus()
      this.status = data
      this.clearLoadError('status')
      this.lastSyncedAt = Date.now()
      if (
        this.selectedChat &&
        this.groupEdit &&
        !this.knownChats.some((row) => row.chatJid === this.selectedChat)
      ) {
        this.groupEdit = null
      }
      if (
        this.selectedChat &&
        !this.visibleChats.some((row) => row.chatJid === this.selectedChat) &&
        this.groupDetails?.chatJid !== this.selectedChat
      ) {
        const fallback = this.visibleChats[0]?.chatJid || ''
        if (fallback && fallback !== this.selectedChat) this.selectChat(fallback)
      }
      return true
    } catch (error) {
      this.setLoadError('status', error)
      return false
    }
  }

  async loadPairing() {
    try {
      const data = await this.api.getPairing()
      this.pairing = data?.pairing || null
      if (this.pairing?.pairingPhone && !this.phoneInput && !this._phonePrefilled) {
        this.phoneInput = String(this.pairing.pairingPhone)
        this._phonePrefilled = true
      }
      return true
    } catch {
      // polling pairing tidak boleh membanjiri error; status terakhir dipertahankan.
      return false
    }
  }

  async refreshPairing() {
    if (this.pairingBusy) return false
    this.pairingBusy = true
    try {
      const ok = await this.loadPairing()
      if (ok) this.notify('info', 'Status pairing diperbarui.')
      else this.notify('error', 'Gagal memuat status pairing dari server.')
      return ok
    } finally {
      this.pairingBusy = false
    }
  }

  async loadPending() {
    try {
      const data = await this.api.getPending()
      this.pending = data?.pending || []
      this.clearLoadError('pending')
      return true
    } catch (error) {
      this.setLoadError('pending', error)
      return false
    }
  }

  async loadAudit() {
    try {
      const limit = Number(this.auditLimit) || 50
      const data = await this.api.getAudit(limit)
      this.audit = data?.audit || []
      this.clearLoadError('audit')
      return true
    } catch (error) {
      this.setLoadError('audit', error)
      return false
    }
  }

  async setAuditLimit(limit) {
    const num = Math.max(1, Math.min(200, Number(limit) || 50))
    this.auditLimit = num
    await this.loadAudit()
  }

  // -------------------------------------------------------------------- control

  async control(action, payload = {}) {
    if (this.busy) return null
    this.busy = true
    try {
      const result = await this.api.control(action, payload)
      this.notify('success', result?.message || 'Aksi berhasil dijalankan.')
      await this.refreshAll()
      return result || { ok: true }
    } catch (error) {
      this.notify('error', error?.message || 'Aksi gagal dijalankan.')
      return null
    } finally {
      this.busy = false
    }
  }

  async togglePause() {
    return this.control(this.status?.paused ? 'resume' : 'pause')
  }

  async setGlobalMode(mode) {
    if (!['dry-run', 'approve', 'auto'].includes(mode)) return null
    const current = this.status?.mode || 'dry-run'
    if (mode === current) return null
    const info = modeInfo(mode)
    const ok = await this.confirm({
      title: `Ubah mode global ke ${info.label}?`,
      message: `${info.description} Mode global berlaku untuk semua chat yang tidak punya mode khusus.`,
      confirmLabel: mode === 'auto' ? 'Ya, aktifkan Autonomi' : `Ubah ke ${info.label}`,
      tone: mode === 'auto' ? 'danger' : 'primary'
    })
    if (!ok) return null
    return this.control('setMode', { mode })
  }

  async resetAllUsage() {
    const ok = await this.confirm({
      title: 'Reset semua pemakaian token?',
      message:
        'Penghitung pemakaian token global dan seluruh grup akan dikosongkan. Tindakan ini tercatat di audit log.',
      confirmLabel: 'Reset semua token',
      tone: 'danger'
    })
    if (!ok) return null
    return this.control('resetUsage', {})
  }

  async resetChatUsage() {
    const chatJid = this.selectedChat
    if (!chatJid) return null
    const ok = await this.confirm({
      title: 'Reset token chat ini?',
      message: `Penghitung pemakaian token untuk ${chatJid} akan dikosongkan.`,
      confirmLabel: 'Reset token chat',
      tone: 'primary'
    })
    if (!ok) return null
    return this.control('resetUsage', { chatJid })
  }

  // ------------------------------------------------------------------- pairing

  async requestPairingCode() {
    const raw = this.phoneInput.trim()
    if (!raw) {
      this.notify('error', 'Nomor WhatsApp wajib diisi untuk meminta pairing code.')
      return null
    }
    if (!isValidPhone(raw)) {
      this.notify(
        'error',
        'Format nomor tidak valid. Gunakan nomor Indonesia seperti 08xxx atau 628xxx.'
      )
      return null
    }
    if (this.pairBusy) return null
    this.pairBusy = true
    try {
      const data = await this.api.requestPairingCode(normalizePhone(raw))
      const code = data?.pairing?.pairingCode
      this.notify(
        'success',
        code
          ? `Pairing code dibuat: ${code}. Masukkan di WhatsApp > Perangkat tertaut.`
          : 'Permintaan pairing code dikirim.'
      )
      await this.loadPairing()
      return data
    } catch (error) {
      this.notify('error', error?.message || 'Gagal meminta pairing code.')
      return null
    } finally {
      this.pairBusy = false
    }
  }

  // --------------------------------------------------------------------- chats

  selectChat(chatJid) {
    const next = String(chatJid || '')
    const changed = next !== this.selectedChat
    if (changed) {
      this.diagnostics = null
      this.forgetConfirm = ''
      this.groupDetails = null
      this.groupDetailsError = ''
      this.sendText = ''
      this.modTarget = ''
      this.modReason = ''
      this.modConfirm = ''
      this.stickerEmotion = ''
    }
    this.selectedChat = next
    if (!this.selectedChat) {
      this.groupEdit = null
      return
    }
    this.diagChat = this.selectedChat
    this.loadGroupEditor(this.selectedChat)
    if (changed && this.view === 'groups' && isGroupJid(this.selectedChat)) {
      void this.loadGroupDetails()
    }
  }

  loadGroupEditor(chatJid) {
    const row = this.knownChats.find((item) => item.chatJid === chatJid)
    this.groupEdit = row?.effective ? buildGroupEdit(row.effective) : null
  }

  reloadGroupEditor() {
    if (!this.selectedChat) {
      this.groupEdit = null
      return
    }
    this.loadGroupEditor(this.selectedChat)
  }

  async saveGroupSettings() {
    if (!this.selectedChat || !this.groupEdit) return null
    if (!isGroupJid(this.selectedChat)) {
      this.notify(
        'warning',
        'Pengaturan grup hanya bisa disimpan untuk grup WhatsApp (@g.us).'
      )
      return null
    }
    const validationError = validateGroupEdit(this.groupEdit)
    if (validationError) {
      this.notify('error', validationError)
      return null
    }
    const chatJid = this.selectedChat
    const previousMode =
      this.selectedGroup?.effective?.mode || this.status?.mode || 'dry-run'
    const nextMode = this.groupEdit.mode
    if (nextMode !== previousMode) {
      const info = modeInfo(nextMode)
      const ok = await this.confirm({
        title: `Ubah mode grup ke ${info.label}?`,
        message: `${info.description} Mode khusus grup ini akan langsung berlaku setelah disimpan.`,
        confirmLabel: nextMode === 'auto' ? 'Ya, simpan Autonomi' : `Simpan mode ${info.label}`,
        tone: nextMode === 'auto' ? 'danger' : 'primary'
      })
      if (!ok) {
        this.groupEdit.mode = previousMode
        return null
      }
    }
    const settings = buildGroupSettingsPayload(this.groupEdit)
    const result = await this.control('setGroupSettings', { chatJid, settings })
    if (result && this.selectedChat === chatJid) {
      this.loadGroupEditor(chatJid)
      void this.loadGroupDetails()
    }
    return result
  }

  async resetGroupSettings() {
    const chatJid = this.selectedChat
    if (!chatJid) return null
    if (!isGroupJid(chatJid)) {
      this.notify(
        'warning',
        'Reset pengaturan hanya tersedia untuk grup WhatsApp (@g.us).'
      )
      return null
    }
    const ok = await this.confirm({
      title: 'Reset pengaturan grup?',
      message: `Pengaturan custom untuk ${chatJid} akan dihapus dan kembali mengikuti default global.`,
      confirmLabel: 'Reset ke default',
      tone: 'danger'
    })
    if (!ok) return null
    const result = await this.control('resetGroupSettings', { chatJid })
    if (result && this.selectedChat === chatJid) {
      this.loadGroupEditor(chatJid)
      void this.loadGroupDetails()
    }
    return result
  }

  // ---------------------------------------------------------------- group info

  async loadGroupDetails({ fresh = false } = {}) {
    const chatJid = this.selectedChat
    if (!chatJid || !isGroupJid(chatJid)) {
      this.groupDetails = null
      this.groupDetailsError = ''
      return null
    }
    if (this.groupDetailsBusy) return null
    this.groupDetailsBusy = true
    this.groupDetailsError = ''
    try {
      const data = await this.api.getGroup(chatJid, { fresh })
      if (this.selectedChat !== chatJid) return null
      this.groupDetails = data
      return data
    } catch (error) {
      if (this.selectedChat === chatJid) {
        this.groupDetailsError = error?.message || 'Gagal memuat metadata grup.'
      }
      return null
    } finally {
      this.groupDetailsBusy = false
    }
  }

  async reloadGroupDetails() {
    if (!this.selectedChat || !isGroupJid(this.selectedChat)) {
      this.notify('warning', 'Pilih grup WhatsApp terlebih dahulu untuk memuat metadata.')
      return null
    }
    const data = await this.loadGroupDetails({ fresh: true })
    if (data) {
      this.notify('success', 'Metadata grup diperbarui dari WhatsApp.')
    } else if (this.groupDetailsError) {
      this.notify('error', this.groupDetailsError)
    }
    return data
  }

  async syncGroupList() {
    const result = await this.control('syncGroups', {})
    if (result && this.selectedChat && isGroupJid(this.selectedChat)) {
      void this.loadGroupDetails()
    }
    return result
  }

  // ------------------------------------------------------------- session actions

  async sessionReconnect() {
    return this.control('sessionReconnect', {})
  }

  async sessionDisconnect() {
    const ok = await this.confirm({
      title: 'Putuskan koneksi WhatsApp?',
      message:
        'Koneksi WhatsApp akan ditutup tanpa menghapus kredensial. Gunakan Reconnect untuk menyambung lagi tanpa pairing ulang.',
      confirmLabel: 'Putuskan koneksi',
      tone: 'danger'
    })
    if (!ok) return null
    return this.control('sessionDisconnect', {})
  }

  async sessionLogout() {
    if (this.sessionConfirm.trim() !== 'YA') {
      this.notify('error', 'Konfirmasi logout wajib: ketik YA.')
      return null
    }
    const ok = await this.confirm({
      title: 'Logout perangkat WhatsApp?',
      message:
        'Perangkat akan diputus dari akun WhatsApp dan sesi baru disiapkan. Kamu harus scan QR atau meminta pairing code lagi.',
      confirmLabel: 'Logout sekarang',
      tone: 'danger'
    })
    if (!ok) return null
    const result = await this.control('sessionLogout', { confirm: 'YA' })
    if (result) this.sessionConfirm = ''
    return result
  }

  async sessionReset() {
    if (this.sessionConfirm.trim() !== 'YA') {
      this.notify('error', 'Konfirmasi reset sesi wajib: ketik YA.')
      return null
    }
    const ok = await this.confirm({
      title: 'Reset sesi WhatsApp lokal?',
      message:
        'State sesi lokal (kredensial, signal, app-state) dihapus dari database zapo dan client baru disiapkan. Semua data pairing hilang dan perlu pairing ulang.',
      confirmLabel: 'Reset sesi',
      tone: 'danger'
    })
    if (!ok) return null
    const result = await this.control('sessionReset', { confirm: 'YA' })
    if (result) this.sessionConfirm = ''
    return result
  }

  // ------------------------------------------------------------------- persona

  applyPersona(data) {
    this.persona = data || null
    this.personaError = ''
    this.personaDraft = buildPersonaDraft(data || {})
    this.personaBaseline = JSON.stringify(this.personaDraft)
    this.clearLoadError('persona')
  }

  async loadPersona({ notify = false } = {}) {
    if (this.personaLoading) return null
    this.personaLoading = true
    this.personaError = ''
    try {
      const data = await this.api.getPersona()
      this.applyPersona(data)
      if (notify) this.notify('info', 'Data persona dimuat dari server.')
      return data
    } catch (error) {
      this.personaError = error?.message || 'Gagal memuat persona.'
      this.setLoadError('persona', error)
      if (notify) this.notify('error', this.personaError)
      return null
    } finally {
      this.personaLoading = false
    }
  }

  resetPersonaDraft() {
    if (!this.persona) return
    this.personaDraft = buildPersonaDraft(this.persona)
    this.notify('info', 'Perubahan draft persona dibuang.')
  }

  async savePersonaDraft() {
    if (!this.personaDraft) {
      this.notify('error', 'Data persona belum dimuat.')
      return null
    }
    const validationError = validatePersonaDraft(this.personaDraft)
    if (validationError) {
      this.notify('error', validationError)
      return null
    }
    if (!this.personaDirty) {
      this.notify('info', 'Tidak ada perubahan persona untuk disimpan.')
      return null
    }
    if (this.personaBusy) return null
    this.personaBusy = true
    try {
      const payload = buildPersonaPayload(this.personaDraft)
      const data = await this.api.savePersona(payload)
      this.applyPersona(data)
      this.notify('success', data?.message || 'Persona disimpan dan dimuat ulang ke runtime.')
      await this.refreshAll()
      return data
    } catch (error) {
      this.notify('error', error?.message || 'Gagal menyimpan persona.')
      return null
    } finally {
      this.personaBusy = false
    }
  }

  async reloadPersonaFromDisk() {
    if (this.personaBusy) return null
    this.personaBusy = true
    try {
      const result = await this.control('reloadPersona', {})
      if (result) await this.loadPersona()
      return result
    } finally {
      this.personaBusy = false
    }
  }

  // ----------------------------------------------------------------- approvals

  async approvePending(id) {
    const row = this.pending.find((item) => item.id === id)
    const ok = await this.confirm({
      title: 'Setujui aksi pending?',
      message: row
        ? `Aksi "${row.action}" untuk ${row.memberJid} di ${row.groupJid} akan dieksekusi lewat Moderator.`
        : `Aksi pending #${id} akan dieksekusi lewat Moderator.`,
      confirmLabel: 'Setujui aksi',
      tone: 'primary'
    })
    if (!ok) return null
    return this.control('approvePending', { id })
  }

  async rejectPending(id) {
    const row = this.pending.find((item) => item.id === id)
    const ok = await this.confirm({
      title: 'Tolak permintaan ini?',
      message: row
        ? `Permintaan "${row.action}" untuk ${row.memberJid} di ${row.groupJid} akan dibatalkan dan tidak dijalankan.`
        : `Permintaan #${id} akan dibatalkan dan tidak dijalankan.`,
      confirmLabel: 'Tolak permintaan',
      tone: 'danger'
    })
    if (!ok) return null
    return this.control('rejectPending', { id })
  }

  // ----------------------------------------------------------------- moderation

  async runModerationAction() {
    if (!this.selectedChat) {
      this.notify('error', 'Pilih grup terlebih dahulu di halaman Grup & Chat.')
      return null
    }
    if (!isGroupJid(this.selectedChat)) {
      this.notify(
        'error',
        'Moderasi hanya bisa dijalankan pada grup WhatsApp (@g.us).'
      )
      return null
    }
    if (!this.modTarget.trim()) {
      this.notify('error', 'Nomor/JID target wajib diisi.')
      return null
    }
    if (this.modAction === 'kick' && this.modConfirm.trim() !== 'YA') {
      this.notify('error', 'Konfirmasi kick wajib: ketik YA.')
      return null
    }
    const result = await this.control('moderationAction', {
      chatJid: this.selectedChat,
      memberJid: this.modTarget.trim(),
      moderationType: this.modAction,
      reason: this.modReason.trim(),
      confirm: this.modConfirm.trim()
    })
    if (result) {
      this.modConfirm = ''
      this.modReason = ''
    }
    return result
  }

  // ------------------------------------------------------------------ messaging

  async sendManualMessage() {
    if (!this.selectedChat) {
      this.notify('error', 'Pilih chat tujuan terlebih dahulu.')
      return null
    }
    const text = this.sendText
    if (!text.trim()) {
      this.notify('error', 'Teks pesan wajib diisi.')
      return null
    }
    if (text.length > 4000) {
      this.notify('error', 'Teks pesan maksimal 4000 karakter.')
      return null
    }
    const result = await this.control('sendMessage', {
      chatJid: this.selectedChat,
      text
    })
    if (result) this.sendText = ''
    return result
  }

  async sendManualSticker() {
    if (!this.selectedChat) {
      this.notify('error', 'Pilih chat tujuan terlebih dahulu.')
      return null
    }
    return this.control('sendSticker', {
      chatJid: this.selectedChat,
      emotion: this.stickerEmotion.trim()
    })
  }

  // ----------------------------------------------------------------- diagnostics

  async loadDiagnostics() {
    const chatJid = this.diagChat.trim()
    if (!chatJid) {
      this.notify('error', 'JID chat wajib diisi untuk memuat diagnostik.')
      return null
    }
    if (this.diagBusy) return null
    this.diagBusy = true
    try {
      const data = await this.api.getDiagnostics(chatJid)
      this.diagnostics = data
      return data
    } catch (error) {
      this.diagnostics = null
      this.notify('error', error?.message || 'Gagal memuat diagnostik.')
      return null
    } finally {
      this.diagBusy = false
    }
  }

  async forgetSelectedChat() {
    const chatJid = this.selectedChat
    if (!chatJid) {
      this.notify('error', 'Pilih chat yang akan dilupakan terlebih dahulu.')
      return null
    }
    if (this.forgetConfirm.trim() !== 'YA') {
      this.notify('error', 'Ketik YA untuk mengonfirmasi penghapusan data chat.')
      return null
    }
    const result = await this.control('forgetChat', { chatJid, confirm: 'YA' })
    if (result) {
      this.forgetConfirm = ''
      if (this.diagnostics?.chatJid === chatJid) this.diagnostics = null
      if (this.knownChats.some((row) => row.chatJid === chatJid)) {
        this.loadGroupEditor(chatJid)
      } else {
        this.groupEdit = null
      }
    }
    return result
  }

  // ---------------------------------------------------------------- token/health

  persistToken() {
    const next = this.tokenInput.trim()
    this.tokenInput = next
    this.token = next
    try {
      if (next) window.localStorage.setItem(TOKEN_KEY, next)
      else window.localStorage.removeItem(TOKEN_KEY)
    } catch {
      // abaikan kegagalan localStorage; token tetap dipakai di sesi ini
    }
    this.notify(
      'info',
      next ? 'Token disimpan di browser ini dan dipakai untuk request API.' : 'Token dihapus dari browser ini.'
    )
    void this.refreshAll()
  }

  clearToken() {
    this.tokenInput = ''
    this.token = ''
    try {
      window.localStorage.removeItem(TOKEN_KEY)
    } catch {
      // abaikan
    }
    this.notify('info', 'Token dihapus dari browser ini.')
    void this.refreshAll()
  }

  async checkHealth() {
    if (this.healthBusy) return false
    this.healthBusy = true
    try {
      await this.api.health()
      this.notify('success', 'Endpoint /health merespons normal.')
      return true
    } catch (error) {
      this.notify('error', error?.message || 'Health check gagal.')
      return false
    } finally {
      this.healthBusy = false
    }
  }
}
