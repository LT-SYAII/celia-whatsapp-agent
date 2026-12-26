<script>
  import { onMount } from 'svelte'

  let token = $state('')
  let status = $state(null)
  let pairing = $state(null)
  let pending = $state([])
  let audit = $state([])
  let diagnostics = $state(null)
  let selectedChat = $state('')
  let groupEdit = $state(null)
  let diagChat = $state('')
  let busy = $state(false)
  let loading = $state(false)
  let error = $state('')
  let notice = $state('')
  let phoneInput = $state('')
  let pairBusy = $state(false)
  let forgetConfirm = $state('')
  let modTarget = $state('')
  let modAction = $state('warn')
  let modReason = $state('')
  let modConfirm = $state('')
  let sendText = $state('')
  let stickerEmotion = $state('')
  let auditLimit = $state(50)

  const knownChats = $derived(status?.groups?.knownChats || [])
  const selectedGroup = $derived(
    knownChats.find((row) => row.chatJid === selectedChat) || null
  )

  function fmtSec(sec) {
    if (!sec) return '-'
    return new Date(Number(sec) * 1000).toLocaleString('id-ID')
  }

  function fmtMs(ms) {
    if (!ms) return '-'
    return new Date(Number(ms)).toLocaleString('id-ID')
  }

  function fmtNum(n) {
    return Number(n || 0).toLocaleString('id-ID')
  }

  function splitList(value) {
    return String(value || '')
      .split(/[\n,]+/)
      .map((item) => item.trim())
      .filter(Boolean)
  }

  async function api(path, { method = 'GET', body = null } = {}) {
    const headers = {}
    if (token.trim()) headers['x-dashboard-token'] = token.trim()
    let payload = null
    if (method !== 'GET') {
      headers['content-type'] = 'application/json'
      payload = JSON.stringify(body ?? {})
    }
    const res = await fetch(path, { method, headers, body: payload })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      throw new Error(data.message || data.error || `HTTP ${res.status}`)
    }
    return data
  }

  async function loadStatus() {
    try {
      status = await api('/api/status')
    } catch (e) {
      error = e.message
    }
  }

  async function loadPairing() {
    try {
      const data = await api('/api/pairing')
      pairing = data.pairing || null
    } catch (e) {
      // biarkan status terakhir tampil
    }
  }

  async function loadPending() {
    try {
      const data = await api('/api/pending')
      pending = data.pending || []
    } catch (e) {
      error = e.message
    }
  }

  async function loadAudit() {
    try {
      const data = await api(`/api/audit?limit=${Number(auditLimit) || 50}`)
      audit = data.audit || []
    } catch (e) {
      error = e.message
    }
  }

  async function refreshAll() {
    loading = true
    error = ''
    try {
      await Promise.all([loadStatus(), loadPairing(), loadPending(), loadAudit()])
    } finally {
      loading = false
    }
  }

  async function control(action, payload = {}) {
    busy = true
    error = ''
    notice = ''
    try {
      const result = await api('/api/control', {
        method: 'POST',
        body: { action, ...payload }
      })
      notice = result?.message || 'Berhasil.'
      if (result?.settings) {
        await loadStatus()
      }
      await refreshAll()
      return result
    } catch (e) {
      error = e.message
      return null
    } finally {
      busy = false
    }
  }

  async function togglePause() {
    await control(status?.paused ? 'resume' : 'pause')
  }

  async function applyGlobalMode(event) {
    const mode = event?.target?.value || status?.mode
    if (!mode) return
    await control('setMode', { mode })
  }

  async function resetAllUsage() {
    if (!window.confirm('Reset semua pemakaian token (global dan semua grup)?')) return
    await control('resetUsage', {})
  }

  async function requestPairingCode() {
    pairBusy = true
    error = ''
    notice = ''
    try {
      const data = await api('/api/pairing/request-code', {
        method: 'POST',
        body: { phone: phoneInput }
      })
      if (data?.pairing?.pairingCode) {
        notice = `Pairing code dibuat: ${data.pairing.pairingCode}`
      }
      await loadPairing()
    } catch (e) {
      error = e.message
    } finally {
      pairBusy = false
    }
  }

  function loadGroupEditor(chatJid) {
    selectedChat = chatJid
    diagChat = chatJid
    const found = knownChats.find((row) => row.chatJid === chatJid)
    const e = found?.effective
    if (!e) {
      groupEdit = null
      return
    }
    groupEdit = {
      mode: e.mode || 'dry-run',
      conversationEnabled: e.conversationEnabled !== false,
      stickerOnEveryReply: e.stickerOnEveryReply === true,
      stickerReplyToSticker: e.stickerReplyToSticker !== false,
      groupAdminTools: e.groupAdminTools || 'owner+admin',
      autonomy: {
        enabled: e.autonomy?.enabled !== false,
        minIntervalSec: Number(e.autonomy?.minIntervalSec ?? 45),
        maxRepliesPerHour: Number(e.autonomy?.maxRepliesPerHour ?? 12),
        mediaChance: Number(e.autonomy?.mediaChance ?? 0.25),
        stickerOnlyChance: Number(e.autonomy?.stickerOnlyChance ?? 0.35)
      },
      rules: {
        links: Number(e.rules?.links ?? 1),
        badWords: Number(e.rules?.badWords ?? 1),
        flood: Number(e.rules?.flood ?? 2),
        maxMessagesPerMinute: Number(e.rules?.maxMessagesPerMinute ?? 10)
      },
      allowedLinkDomains: (e.allowedLinkDomains || []).join(', '),
      badWords: (e.badWords || []).join(', '),
      whitelist: (e.whitelist || []).join(', ')
    }
  }

  async function saveGroupSettings() {
    if (!groupEdit || !selectedChat) return
    await control('setGroupSettings', {
      chatJid: selectedChat,
      settings: {
        mode: groupEdit.mode,
        conversationEnabled: Boolean(groupEdit.conversationEnabled),
        stickerOnEveryReply: Boolean(groupEdit.stickerOnEveryReply),
        stickerReplyToSticker: Boolean(groupEdit.stickerReplyToSticker),
        groupAdminTools: groupEdit.groupAdminTools,
        autonomy: {
          enabled: Boolean(groupEdit.autonomy.enabled),
          minIntervalSec: Number(groupEdit.autonomy.minIntervalSec),
          maxRepliesPerHour: Number(groupEdit.autonomy.maxRepliesPerHour),
          mediaChance: Number(groupEdit.autonomy.mediaChance),
          stickerOnlyChance: Number(groupEdit.autonomy.stickerOnlyChance)
        },
        rules: {
          links: Number(groupEdit.rules.links),
          badWords: Number(groupEdit.rules.badWords),
          flood: Number(groupEdit.rules.flood),
          maxMessagesPerMinute: Number(groupEdit.rules.maxMessagesPerMinute)
        },
        allowedLinkDomains: splitList(groupEdit.allowedLinkDomains),
        badWords: splitList(groupEdit.badWords),
        whitelist: splitList(groupEdit.whitelist)
      }
    })
    loadGroupEditor(selectedChat)
  }

  async function resetGroup() {
    if (!selectedChat) return
    if (!window.confirm(`Reset pengaturan grup ${selectedChat} ke default?`)) return
    await control('resetGroupSettings', { chatJid: selectedChat })
    loadGroupEditor(selectedChat)
  }

  async function resetGroupUsage() {
    if (!selectedChat) return
    await control('resetUsage', { chatJid: selectedChat })
  }

  async function forgetSelectedChat() {
    if (!selectedChat) return
    await control('forgetChat', { chatJid: selectedChat, confirm: forgetConfirm })
    if (!error) forgetConfirm = ''
  }

  async function approvePendingItem(id) {
    if (!window.confirm(`Setujui aksi pending #${id}?`)) return
    await control('approvePending', { id })
  }

  async function rejectPendingItem(id) {
    await control('rejectPending', { id })
  }

  async function runModerationAction() {
    await control('moderationAction', {
      chatJid: selectedChat,
      memberJid: modTarget,
      action: modAction,
      reason: modReason,
      confirm: modConfirm
    })
    if (!error) {
      modConfirm = ''
      modReason = ''
    }
  }

  async function sendManualMessage() {
    await control('sendMessage', { chatJid: selectedChat, text: sendText })
    if (!error) sendText = ''
  }

  async function sendManualSticker() {
    await control('sendSticker', {
      chatJid: selectedChat,
      emotion: stickerEmotion
    })
  }

  async function loadDiagnostics() {
    if (!diagChat) return
    error = ''
    try {
      diagnostics = await api(
        `/api/diagnostics?chatJid=${encodeURIComponent(diagChat)}`
      )
    } catch (e) {
      error = e.message
      diagnostics = null
    }
  }

  onMount(() => {
    const params = new URLSearchParams(window.location.search)
    const urlToken = params.get('token')
    if (urlToken) {
      token = urlToken
      window.localStorage.setItem('celia-dashboard-token', urlToken)
      window.history.replaceState({}, '', window.location.pathname)
    } else {
      token = window.localStorage.getItem('celia-dashboard-token') || ''
    }
    refreshAll()
    if (knownChats.length && !selectedChat) loadGroupEditor(knownChats[0].chatJid)
    const statusTimer = setInterval(() => {
      loadStatus()
      loadPending()
    }, 15000)
    const pairingTimer = setInterval(() => {
      if (
        !status?.connection?.connected ||
        ['starting', 'waiting_scan', 'waiting_pairing_code', 'disconnected', 'logged_out', 'paired'].includes(
          pairing?.status || 'starting'
        )
      ) {
        loadPairing()
      }
    }, 2500)
    return () => {
      clearInterval(statusTimer)
      clearInterval(pairingTimer)
    }
  })
</script>

<main>
  <header class="topbar">
    <div>
      <h1>Celia Control Center</h1>
      <p class="sub">
        {#if status}
          {status.botName} · mode <strong>{status.mode}</strong> ·
          {status.paused ? 'PAUSED' : 'aktif'} ·
          {status.connection?.connected ? 'WhatsApp terhubung' : 'WhatsApp belum terhubung'}
        {:else}
          memuat status…
        {/if}
      </p>
    </div>
    <div class="token-row">
      <input
        type="password"
        placeholder="Dashboard token (opsional)"
        bind:value={token}
        onchange={() => window.localStorage.setItem('celia-dashboard-token', token)}
      />
      <button onclick={refreshAll} disabled={busy || loading}>Refresh</button>
    </div>
  </header>

  {#if error}
    <div class="banner error">{error}</div>
  {/if}
  {#if notice}
    <div class="banner ok">{notice}</div>
  {/if}

  <section class="grid">
    <div class="card">
      <h2>Paused</h2>
      <div class="big">{status?.paused ? 'Ya' : 'Tidak'}</div>
      <button onclick={togglePause} disabled={busy} class={status?.paused ? 'primary' : ''}>
        {status?.paused ? 'Lanjutkan Celia' : 'Pause Celia'}
      </button>
    </div>
    <div class="card">
      <h2>Token hari ini</h2>
      <div class="big">{fmtNum(status?.usage?.totalTokens)}</div>
      <div class="small">
        {fmtNum(status?.usage?.calls)} panggilan · global {fmtNum(status?.usage?.dailyTokenBudget)} /
        grup {fmtNum(status?.usage?.groupDailyTokenBudget)}
      </div>
      <div class="small">Tanggal: {status?.usage?.day || '-'}</div>
      <button onclick={resetAllUsage} disabled={busy}>Reset semua token</button>
    </div>
    <div class="card">
      <h2>Pending approval</h2>
      <div class="big">{fmtNum(status?.moderation?.pendingApprovals)}</div>
      <div class="small">Mode: {status?.mode || '-'} · {status?.timezone || '-'}</div>
    </div>
    <div class="card">
      <h2>Stiker</h2>
      <div class="big">{fmtNum(status?.stickers?.total)}</div>
      <div class="small">
        {status?.stickers?.enabled ? 'aktif' : 'nonaktif'} · {status?.stickers?.sets?.length || 0} set
      </div>
    </div>
    <div class="card">
      <h2>Mode global</h2>
      <select value={status?.mode || 'dry-run'} onchange={applyGlobalMode} disabled={busy}>
        <option value="dry-run">dry-run</option>
        <option value="approve">approve</option>
        <option value="auto">auto</option>
      </select>
      <div class="small">Mengubah mode global Bot (tidak per grup).</div>
    </div>
  </section>

  <section class="card">
    <div class="section-head">
      <h2>Pairing WhatsApp</h2>
      <span class="pill">{pairing?.status || '-'}</span>
    </div>
    {#if pairing?.updatedAt}
      <p class="small">Terakhir diperbarui: {fmtMs(pairing.updatedAt)}</p>
    {/if}
    {#if pairing?.lastError}
      <p class="error-text">Error terakhir: {pairing.lastError}</p>
    {/if}
    <div class="pairing-grid">
      <div>
        {#if pairing?.qrDataUrl}
          <img class="qr" src={pairing.qrDataUrl} alt="QR WhatsApp" width="280" height="280" />
          <p class="small">Scan QR di WhatsApp → Perangkat tertaut → Tautkan perangkat.</p>
        {:else}
          <p class="small">Belum ada QR aktif. QR muncul otomatis saat bot menunggu pairing.</p>
        {/if}
      </div>
      <div>
        <h3>Pairing code</h3>
        {#if pairing?.pairingCode}
          <div class="pairing-code">{pairing.pairingCode}</div>
          {#if pairing.pairingPhone}
            <p class="small">Untuk nomor: {pairing.pairingPhone}</p>
          {/if}
        {:else}
          <p class="small">Belum ada pairing code aktif.</p>
        {/if}
        <label>Nomor WhatsApp (format 628xxx / 08xxx)</label>
        <input bind:value={phoneInput} placeholder="6281234567890" />
        <button onclick={requestPairingCode} disabled={pairBusy || !phoneInput.trim()}>
          {pairBusy ? 'Meminta…' : 'Minta pairing code'}
        </button>
        <p class="small">
          Masukkan kode di WhatsApp → Perangkat tertaut → Tautkan dengan nomor telepon.
          Terminal tidak lagi menampilkan QR/kode.
        </p>
      </div>
    </div>
  </section>

  <section class="card">
    <h2>Kontrol grup</h2>
    <div class="row">
      <select onchange={(e) => loadGroupEditor(e.currentTarget.value)}>
        <option value="">— pilih grup/chat —</option>
        {#each knownChats as row}
          <option value={row.chatJid} selected={row.chatJid === selectedChat}>
            {row.chatJid} {row.isGroup ? '(grup)' : '(chat)'} {row.hasCustomSettings ? '• custom' : ''}
          </option>
        {/each}
      </select>
      {#if selectedGroup}
        <span class="pill">{selectedGroup.hasCustomSettings ? 'pengaturan custom' : 'default'}</span>
      {/if}
    </div>

    {#if groupEdit}
      <div class="form-grid">
        <div>
          <label>Mode grup</label>
          <select bind:value={groupEdit.mode}>
            <option value="dry-run">dry-run</option>
            <option value="approve">approve</option>
            <option value="auto">auto</option>
          </select>
        </div>
        <div>
          <label>Group admin tools</label>
          <select bind:value={groupEdit.groupAdminTools}>
            <option value="owner+admin">owner+admin</option>
            <option value="owner">owner</option>
            <option value="all">all</option>
          </select>
        </div>
        <div>
          <label>percakapan</label>
          <label class="check">
            <input type="checkbox" bind:checked={groupEdit.conversationEnabled} /> aktif
          </label>
        </div>
        <div>
          <label>stiker tiap balasan</label>
          <label class="check">
            <input type="checkbox" bind:checked={groupEdit.stickerOnEveryReply} /> aktif
          </label>
        </div>
        <div>
          <label>balas stiker dgn stiker</label>
          <label class="check">
            <input type="checkbox" bind:checked={groupEdit.stickerReplyToSticker} /> aktif
          </label>
        </div>
        <div>
          <label>otonomi</label>
          <label class="check">
            <input type="checkbox" bind:checked={groupEdit.autonomy.enabled} /> aktif
          </label>
        </div>
      </div>

      <h3>Otonomi</h3>
      <div class="form-grid">
        <div>
          <label>minIntervalSec</label>
          <input type="number" bind:value={groupEdit.autonomy.minIntervalSec} min="0" max="86400" />
        </div>
        <div>
          <label>maxRepliesPerHour</label>
          <input type="number" bind:value={groupEdit.autonomy.maxRepliesPerHour} min="1" max="1000" />
        </div>
        <div>
          <label>mediaChance</label>
          <input type="number" step="0.01" bind:value={groupEdit.autonomy.mediaChance} min="0" max="1" />
        </div>
        <div>
          <label>stickerOnlyChance</label>
          <input type="number" step="0.01" bind:value={groupEdit.autonomy.stickerOnlyChance} min="0" max="1" />
        </div>
      </div>

      <h3>Aturan moderasi</h3>
      <div class="form-grid">
        <div>
          <label>links</label>
          <input type="number" bind:value={groupEdit.rules.links} min="0" max="100" />
        </div>
        <div>
          <label>badWords</label>
          <input type="number" bind:value={groupEdit.rules.badWords} min="0" max="100" />
        </div>
        <div>
          <label>flood</label>
          <input type="number" bind:value={groupEdit.rules.flood} min="0" max="100" />
        </div>
        <div>
          <label>maxMessagesPerMinute</label>
          <input type="number" bind:value={groupEdit.rules.maxMessagesPerMinute} min="1" max="1000" />
        </div>
      </div>
      <div class="form-grid">
        <div>
          <label>allowedLinkDomains (pisah koma)</label>
          <input bind:value={groupEdit.allowedLinkDomains} placeholder="contoh.com, docs.contoh.com" />
        </div>
        <div>
          <label>badWords (pisah koma)</label>
          <input bind:value={groupEdit.badWords} />
        </div>
        <div>
          <label>whitelist (pisah koma)</label>
          <input bind:value={groupEdit.whitelist} />
        </div>
      </div>
      <div class="row">
        <button class="primary" onclick={saveGroupSettings} disabled={busy}>Simpan pengaturan grup</button>
        <button onclick={resetGroup} disabled={busy}>Reset ke default</button>
        <button onclick={resetGroupUsage} disabled={busy}>Reset token grup ini</button>
      </div>
    {:else if selectedChat}
      <p class="small">Grup ini belum punya data pengaturan efektif.</p>
    {/if}
  </section>

  <section class="card">
    <h2>Pending approval</h2>
    {#if pending.length === 0}
      <p class="small">Tidak ada aksi yang menunggu persetujuan.</p>
    {:else}
      <table>
        <thead>
          <tr><th>ID</th><th>Grup</th><th>Target</th><th>Aksi</th><th>Alasan</th><th>Waktu</th><th></th></tr>
        </thead>
        <tbody>
          {#each pending as item}
            <tr>
              <td>#{item.id}</td>
              <td>{item.groupJid}</td>
              <td>{item.memberJid}</td>
              <td>{item.action}</td>
              <td>{item.reason || '-'}</td>
              <td>{fmtSec(item.createdAt)}</td>
              <td class="actions">
                <button class="primary" onclick={() => approvePendingItem(item.id)} disabled={busy}>Setujui</button>
                <button onclick={() => rejectPendingItem(item.id)} disabled={busy}>Tolak</button>
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    {/if}
  </section>

  <section class="card">
    <h2>Moderasi manual</h2>
    <p class="small">Chat terpilih: {selectedChat || 'pilih grup di atas'}</p>
    <div class="form-grid">
      <div>
        <label>Target (nomor/JID)</label>
        <input bind:value={modTarget} placeholder="6281234567890" />
      </div>
      <div>
        <label>Aksi</label>
        <select bind:value={modAction}>
          <option value="warn">warn</option>
          <option value="kick">kick</option>
          <option value="promote">promote</option>
          <option value="demote">demote</option>
        </select>
      </div>
      <div>
        <label>Alasan</label>
        <input bind:value={modReason} placeholder="alasan singkat" />
      </div>
      <div>
        <label>Konfirmasi (untuk kick, ketik YA)</label>
        <input bind:value={modConfirm} placeholder="YA" />
      </div>
    </div>
    <button class="primary" onclick={runModerationAction} disabled={busy || !selectedChat || !modTarget.trim()}>
      Jalankan aksi moderasi
    </button>
    <p class="small">
      Tetap mengikuti mode moderasi: dry-run hanya mencatat, approve membuat pending approval, auto mengeksekusi
      lewat Moderator + otorisasi backend.
    </p>
  </section>

  <section class="card">
    <h2>Kirim pesan / stiker manual</h2>
    <p class="small">Ke chat terpilih: {selectedChat || '-'}</p>
    <label>Pesan teks</label>
    <textarea rows="3" bind:value={sendText} placeholder="Tulis pesan sebagai Celia…"></textarea>
    <button class="primary" onclick={sendManualMessage} disabled={busy || !selectedChat || !sendText.trim()}>
      Kirim pesan
    </button>
    <div class="row" style="margin-top:12px">
      <input bind:value={stickerEmotion} placeholder="Emosi stiker (senang, lucu, dll.)" />
      <button onclick={sendManualSticker} disabled={busy || !selectedChat}>Kirim stiker</button>
    </div>
  </section>

  <section class="card">
    <h2>Diagnostik &amp; kontrol chat</h2>
    <div class="row">
      <input bind:value={diagChat} placeholder="JID chat untuk diagnostik" />
      <button onclick={loadDiagnostics} disabled={!diagChat.trim()}>Muat diagnostik</button>
    </div>
    {#if selectedChat}
      <div class="row" style="margin-top:10px">
        <input bind:value={forgetConfirm} placeholder='Ketik YA untuk lupakan chat ini' />
        <button
          class="danger"
          onclick={forgetSelectedChat}
          disabled={busy || !selectedChat || forgetConfirm !== 'YA'}
        >
          Lupakan chat ini
        </button>
        <button onclick={resetGroupUsage} disabled={busy}>Reset token grup ini</button>
      </div>
    {/if}
    {#if diagnostics}
      <h3>State diri</h3>
      <pre>{JSON.stringify(diagnostics.selfState, null, 2)}</pre>
      <h3>Topik</h3>
      <table>
        <thead><tr><th>Nama</th><th>Status</th><th>Keyakinan</th><th>Ringkasan</th></tr></thead>
        <tbody>
          {#each diagnostics.topics || [] as topic}
            <tr>
              <td>{topic.name}</td>
              <td>{topic.status}</td>
              <td>{Math.round(Number(topic.confidence || 0) * 100)}%</td>
              <td>{topic.summary || '-'}</td>
            </tr>
          {/each}
        </tbody>
      </table>
      <h3>Tujuan aktif</h3>
      <table>
        <thead><tr><th>ID</th><th>Tipe</th><th>Deskripsi</th><th>Status</th><th>Expiry</th></tr></thead>
        <tbody>
          {#each diagnostics.goals || [] as goal}
            <tr>
              <td>#{goal.id}</td>
              <td>{goal.goal_type}</td>
              <td>{goal.description}</td>
              <td>{goal.status}</td>
              <td>{fmtSec(goal.expires_at)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
      <h3>Strategi</h3>
      <table>
        <thead><tr><th>Key</th><th>Status</th><th>Deskripsi</th><th>Alasan</th></tr></thead>
        <tbody>
          {#each diagnostics.strategies || [] as strategy}
            <tr>
              <td>{strategy.strategy_key}</td>
              <td>{strategy.status}</td>
              <td>{strategy.description || '-'}</td>
              <td>{strategy.reason || '-'}</td>
            </tr>
          {/each}
        </tbody>
      </table>
      <h3>Refleksi terakhir</h3>
      <table>
        <thead><tr><th>ID</th><th>Aksi</th><th>Sukses</th><th>Isu</th><th>Ringkasan</th></tr></thead>
        <tbody>
          {#each diagnostics.reflections || [] as row}
            <tr>
              <td>#{row.id}</td>
              <td>{row.action}</td>
              <td>{row.success ? 'ya' : 'tidak'}</td>
              <td>{(row.issues || []).join(', ') || '-'}</td>
              <td>{row.summary || '-'}</td>
            </tr>
          {/each}
        </tbody>
      </table>
      <h3>Inisiatif terakhir</h3>
      <pre>{JSON.stringify(diagnostics.lastInitiative, null, 2)}</pre>
    {/if}
  </section>

  <section class="card">
    <div class="section-head">
      <h2>Audit log terbaru</h2>
      <button onclick={loadAudit} disabled={loading}>Muat ulang</button>
    </div>
    <table>
      <thead><tr><th>Waktu</th><th>Aktor</th><th>Aksi</th><th>Target</th><th>Detail</th></tr></thead>
      <tbody>
        {#each audit as row}
          <tr>
            <td>{fmtSec(row.createdAt)}</td>
            <td>{row.actor || '-'}</td>
            <td>{row.action}</td>
            <td>{row.target || '-'}</td>
            <td>{row.detail || '-'}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </section>
</main>

<style>
  :root { color-scheme: dark; }
  main { max-width: 1100px; margin: 0 auto; padding: 24px 16px 64px; font-family: system-ui, -apple-system, Segoe UI, sans-serif; }
  h1 { font-size: 24px; margin: 0 0 4px; }
  h2 { font-size: 15px; margin: 0 0 12px; color: #d7dde5; }
  h3 { font-size: 13px; margin: 18px 0 8px; color: #d7dde5; text-transform: uppercase; letter-spacing: .04em; }
  .sub { color: #9aa0a6; font-size: 13px; margin: 0; }
  .small { color: #9aa0a6; font-size: 12px; }
  .topbar { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; margin-bottom: 18px; }
  .token-row { display: flex; gap: 8px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; margin-bottom: 14px; }
  .card { background: #181b1f; border: 1px solid #262b31; border-radius: 10px; padding: 16px; margin-bottom: 14px; }
  .grid .card { margin-bottom: 0; }
  .big { font-size: 24px; font-weight: 650; margin-bottom: 6px; }
  .banner { padding: 10px 14px; border-radius: 8px; margin-bottom: 12px; font-size: 13px; }
  .banner.error, .error-text { background: #3a1d1d; color: #fca5a5; border: 1px solid #7f1d1d; }
  .banner.ok { background: #143226; color: #86efac; border: 1px solid #166534; }
  .error-text { padding: 8px 12px; border-radius: 8px; }
  input, select, textarea { background: #111418; color: #e8e8e8; border: 1px solid #2c333b; border-radius: 8px; padding: 8px 10px; font-size: 13px; box-sizing: border-box; }
  textarea { width: 100%; }
  button { background: #262b31; color: #e8e8e8; border: 1px solid #333b44; border-radius: 8px; padding: 8px 12px; cursor: pointer; font-size: 13px; }
  button:hover:not(:disabled) { background: #333b44; }
  button:disabled { opacity: .55; cursor: not-allowed; }
  button.primary { background: #2563eb; border-color: #3b82f6; }
  button.danger { background: #991b1b; border-color: #dc2626; }
  label { display: block; font-size: 12px; color: #9aa0a6; margin-bottom: 4px; }
  label.check { display: flex; align-items: center; gap: 6px; color: #e8e8e8; font-size: 13px; }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 12px; }
  th, td { text-align: left; padding: 7px 8px; border-bottom: 1px solid #262b31; vertical-align: top; word-break: break-word; }
  th { color: #9aa0a6; font-weight: 600; }
  .row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
  .row select, .row input { min-width: 220px; }
  .form-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 12px; margin-bottom: 12px; }
  .section-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; }
  .pill { background: #262b31; border: 1px solid #333b44; border-radius: 999px; padding: 3px 10px; font-size: 12px; color: #cbd5e1; }
  .pairing-grid { display: grid; grid-template-columns: minmax(220px, 320px) 1fr; gap: 24px; align-items: start; }
  .qr { background: #fff; padding: 10px; border-radius: 12px; max-width: 100%; height: auto; }
  .pairing-code { font-size: 32px; letter-spacing: .12em; font-weight: 700; background: #111418; border: 1px solid #2c333b; border-radius: 10px; padding: 12px 16px; display: inline-block; margin: 6px 0 10px; }
  pre { white-space: pre-wrap; word-break: break-word; background: #111418; border: 1px solid #262b31; border-radius: 8px; padding: 10px; font-size: 12px; max-height: 320px; overflow: auto; }
  .actions { display: flex; gap: 6px; flex-wrap: wrap; }
  @media (max-width: 700px) { .pairing-grid { grid-template-columns: 1fr; } }
</style>
