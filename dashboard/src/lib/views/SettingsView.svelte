<script>
  import Icon from '#lib/components/Icon.svelte'
  import Badge from '#lib/components/Badge.svelte'
  import {
    formatDateTimeMs,
    formatNumber,
    formatUptime,
    relativeMs
  } from '#lib/format.js'
  import { DASHBOARD_ENDPOINTS, endpointKey } from '#lib/endpoints.js'

  let { app } = $props()

  let showToken = $state(false)

  const tokenReady = $derived(Boolean(app.token))
  const tokenDirty = $derived(app.tokenInput.trim() !== app.token)
  const connected = $derived(Boolean(app.status?.connection?.connected))
  const lastSynced = $derived(
    app.lastSyncedAt ? `${formatDateTimeMs(app.lastSyncedAt)} · ${relativeMs(app.lastSyncedAt)}` : 'Belum pernah'
  )

  function saveToken() {
    app.persistToken()
  }

  function submitToken(event) {
    event.preventDefault()
    app.persistToken()
  }
</script>

<div class="page-stack fade-in">
  <div class="panel-grid">
    <section class="card card-pad span-7">
      <div class="card-head">
        <div>
          <h3 class="card-title">Token akses dashboard</h3>
          <p class="card-sub">
            Token disimpan di penyimpanan browser lokal dan dikirim lewat header
            <span class="mono">x-dashboard-token</span> untuk semua request API.
          </p>
        </div>
        <Badge tone={tokenReady ? 'success' : 'warning'} icon={tokenReady ? 'lock' : 'key'}>
          {tokenReady ? 'Token aktif' : 'Tanpa token'}
        </Badge>
      </div>

      {#if !tokenReady}
        <div class="alert alert-warning token-alert">
          <Icon name="alert-triangle" size={16} />
          <span>
            Belum ada token tersimpan di browser ini. Jika backend mengaktifkan
            <span class="mono">dashboard.token</span>, semua request API akan ditolak sampai token
            diisi.
          </span>
        </div>
      {:else}
        <div class="alert alert-success token-alert">
          <Icon name="check-circle" size={16} />
          <span>
            Token aktif ({app.token.length} karakter). Request tulis tetap mengirim token lewat
            header, bukan query string.
          </span>
        </div>
      {/if}

      <form class="token-form" onsubmit={submitToken}>
        <label class="field grow">
          <span class="field-label">Token dashboard</span>
          <div class="token-input-row">
            <div class="input-icon grow">
              <Icon name="key" size={16} />
              <input
                class="input mono"
                type={showToken ? 'text' : 'password'}
                bind:value={app.tokenInput}
                placeholder="Tempel token dashboard di sini"
                autocomplete="off"
                spellcheck="false"
              />
            </div>
            <button
              class="btn btn-secondary btn-icon"
              type="button"
              onclick={() => (showToken = !showToken)}
              aria-label={showToken ? 'Sembunyikan token' : 'Tampilkan token'}
              title={showToken ? 'Sembunyikan token' : 'Tampilkan token'}
            >
              <Icon name={showToken ? 'eye-off' : 'eye'} size={16} />
            </button>
          </div>
          <span class="field-hint">
            Mendukung juga pembukaan sekali pakai lewat <span class="mono">?token=…</span>; query
            langsung dihapus dari URL setelah disimpan. Token query ditolak untuk request tulis.
          </span>
        </label>

        <div class="token-actions">
          <button
            class="btn btn-primary"
            type="submit"
            disabled={!tokenDirty}
          >
            <Icon name="save" size={15} /> Simpan token
          </button>
          <button
            class="btn btn-danger-soft"
            type="button"
            onclick={() => app.clearToken()}
            disabled={!tokenReady && !app.tokenInput}
          >
            <Icon name="trash" size={15} /> Hapus token
          </button>
        </div>
      </form>

      <hr class="divider token-divider" />

      <div class="between status-row">
        <div class="small muted">
          Status koneksi:
          <Badge tone={connected ? 'success' : 'warning'} icon={connected ? 'wifi' : 'wifi-off'}>
            {connected ? 'WhatsApp terhubung' : 'WhatsApp belum terhubung'}
          </Badge>
        </div>
        <div class="small muted">
          Sinkron terakhir: <span class="text-soft">{lastSynced}</span>
        </div>
      </div>
    </section>

    <section class="card card-pad span-5">
      <div class="card-head">
        <div>
          <h3 class="card-title">Tampilan</h3>
          <p class="card-sub">Preferensi tema disimpan lokal di browser ini.</p>
        </div>
        <Badge tone="neutral" icon={app.theme === 'dark' ? 'moon' : 'sun'}>
          {app.theme === 'dark' ? 'Gelap' : 'Terang'}
        </Badge>
      </div>

      <div class="theme-grid" role="group" aria-label="Pilih tema dashboard">
        <button
          type="button"
          class={['theme-option', app.theme === 'dark' && 'selected']}
          aria-pressed={app.theme === 'dark'}
          onclick={() => app.setTheme('dark')}
        >
          <span class="theme-swatch theme-dark" aria-hidden="true">
            <span></span><span></span><span></span>
          </span>
          <span class="theme-copy">
            <strong>Mode gelap</strong>
            <small>Kontras tinggi untuk ruang redup.</small>
          </span>
          {#if app.theme === 'dark'}
            <span class="theme-check"><Icon name="check-circle" size={16} /></span>
          {/if}
        </button>
        <button
          type="button"
          class={['theme-option', app.theme === 'light' && 'selected']}
          aria-pressed={app.theme === 'light'}
          onclick={() => app.setTheme('light')}
        >
          <span class="theme-swatch theme-light" aria-hidden="true">
            <span></span><span></span><span></span>
          </span>
          <span class="theme-copy">
            <strong>Mode terang</strong>
            <small>Bersih dan terang untuk siang hari.</small>
          </span>
          {#if app.theme === 'light'}
            <span class="theme-check"><Icon name="check-circle" size={16} /></span>
          {/if}
        </button>
      </div>

      <hr class="divider token-divider" />

      <div class="stack-sm">
        <button
          class="btn btn-secondary btn-block"
          onclick={() => app.checkHealth()}
          disabled={app.healthBusy}
        >
          {#if app.healthBusy}
            <span class="spinner"></span> Memeriksa…
          {:else}
            <Icon name="activity" size={15} /> Cek endpoint /health
          {/if}
        </button>
        <button
          class="btn btn-ghost btn-block"
          onclick={() => app.refresh()}
          disabled={app.loading || app.busy}
        >
          {#if app.loading}
            <span class="spinner"></span> Menyegarkan…
          {:else}
            <Icon name="refresh-cw" size={15} /> Muat ulang semua data
          {/if}
        </button>
      </div>
    </section>
  </div>

  <div class="panel-grid">
    <section class="card card-pad span-7">
      <div class="card-head">
        <div>
          <h3 class="card-title">Keamanan &amp; batas dashboard</h3>
          <p class="card-sub">Perilaku default yang ditegakkan backend, bukan sekadar UI.</p>
        </div>
        <Badge tone="success" icon="shield-check">Aman secara default</Badge>
      </div>

      <ul class="check-list">
        <li>
          <span class="icon-box tone-success"><Icon name="server" size={17} /></span>
          <div>
            <strong>Bind lokal secara default</strong>
            <p class="small muted">
              Default <span class="mono">127.0.0.1:8787</span>; ubah lewat konfigurasi
              <span class="mono">dashboard.*</span> / environment <span class="mono">DASHBOARD_*</span>
              hanya bila paham risikonya.
            </p>
          </div>
        </li>
        <li>
          <span class="icon-box tone-accent"><Icon name="lock" size={17} /></span>
          <div>
            <strong>Autentikasi token ditegakkan</strong>
            <p class="small muted">
              Bila <span class="mono">dashboard.token</span> diisi, semua endpoint
              <span class="mono">/api/*</span> dan <span class="mono">/health</span> menerima token
              lewat header <span class="mono">Authorization: Bearer</span> atau
              <span class="mono">x-dashboard-token</span>. Query token hanya untuk GET.
            </p>
          </div>
        </li>
        <li>
          <span class="icon-box tone-info"><Icon name="shield" size={17} /></span>
          <div>
            <strong>POST wajib JSON + header token</strong>
            <p class="small muted">
              Request tulis tanpa <span class="mono">content-type: application/json</span> ditolak
              (415), JSON rusak ditolak (400), dan token query ditolak untuk POST (401).
            </p>
          </div>
        </li>
        <li>
          <span class="icon-box tone-warning"><Icon name="alert-triangle" size={17} /></span>
          <div>
            <strong>Konfirmasi eksplisit untuk aksi sensitif</strong>
            <p class="small muted">
              Kick, lupakan chat, logout perangkat, dan reset sesi wajib mengetik
              <span class="mono">YA</span>; reset token dan reset pengaturan grup memakai dialog
              konfirmasi. Backend tetap memvalidasi ulang.
            </p>
          </div>
        </li>
        <li>
          <span class="icon-box tone-accent"><Icon name="shield-check" size={17} /></span>
          <div>
            <strong>Moderasi lewat Moderator + audit log</strong>
            <p class="small muted">
              Aksi moderasi mengikuti mode global/grup, target guard, dan otorisasi
              <span class="mono">Moderator</span>; semua aksi dashboard (termasuk sesi WhatsApp dan
              simpan persona) tercatat di audit log tanpa membocorkan rahasia.
            </p>
          </div>
        </li>
        <li>
          <span class="icon-box tone-info"><Icon name="user-cog" size={17} /></span>
          <div>
            <strong>Persona hanya bisa diedit lewat whitelist</strong>
            <p class="small muted">
              <span class="mono">POST /api/persona</span> hanya menerima field persona yang
              diizinkan, memvalidasi tipe/rentang, menulis file secara bertahap, dan tidak pernah
              mengembalikan API key/token dari <span class="mono">config.json</span>.
            </p>
          </div>
        </li>
      </ul>
    </section>

    <section class="card card-pad span-5">
      <div class="card-head">
        <div>
          <h3 class="card-title">Polling &amp; runtime</h3>
          <p class="card-sub">Ringkasan perilaku pembaruan otomatis dashboard.</p>
        </div>
        <Badge tone="info" icon="clock">Otomatis</Badge>
      </div>

      <div class="runtime-list">
        <div class="runtime-row">
          <span class="icon-box tone-accent"><Icon name="refresh-cw" size={16} /></span>
          <div>
            <strong>Status &amp; approval · 15 detik</strong>
            <p class="small muted">Status bot dan antrean pending diperbarui berkala.</p>
          </div>
        </div>
        <div class="runtime-row">
          <span class="icon-box tone-warning"><Icon name="qr-code" size={16} /></span>
          <div>
            <strong>Pairing · 2,5 detik saat perlu</strong>
            <p class="small muted">
              Polling pairing aktif saat WhatsApp belum terhubung atau status masih menunggu
              scan/kode.
            </p>
          </div>
        </div>
        <div class="runtime-row">
          <span class="icon-box tone-info"><Icon name="file-text" size={16} /></span>
          <div>
            <strong>Audit &amp; diagnostik manual</strong>
            <p class="small muted">
              Audit dapat dimuat ulang dengan batas 1–200 baris; diagnostik dimuat per JID chat.
            </p>
          </div>
        </div>
        <div class="runtime-row">
          <span class="icon-box tone-info"><Icon name="plug" size={16} /></span>
          <div>
            <strong>Kontrol sesi WhatsApp</strong>
            <p class="small muted">
              Reconnect, putuskan koneksi, logout, dan reset sesi lokal dijalankan lewat
              <span class="mono">/api/control</span> tanpa restart bot; QR dan pairing code tetap
              hanya tampil di UI.
            </p>
          </div>
        </div>
        <div class="runtime-row">
          <span class="icon-box tone-success"><Icon name="bot" size={16} /></span>
          <div>
            <strong>Celia adalah AI</strong>
            <p class="small muted">
              Celia mengaku sebagai AI, bukan manusia atau mahluk sadar. Dashboard tidak mengubah
              persona tersebut.
            </p>
          </div>
        </div>
      </div>

      <div class="alert alert-info runtime-note">
        <Icon name="info" size={16} />
        <span>
          Build frontend statis di <span class="mono">dashboard/build/</span> disajikan langsung
          oleh server dashboard; perubahan UI cukup dibangun ulang lalu muat ulang halaman.
        </span>
      </div>
    </section>
  </div>

  <div class="panel-grid">
    <section class="card card-pad span-6">
      <div class="card-head">
        <div>
          <h3 class="card-title">Ringkasan runtime &amp; sesi</h3>
          <p class="card-sub">Data live dari <span class="mono">/api/status</span> tanpa rahasia.</p>
        </div>
        <Badge tone="neutral" icon="activity">Live</Badge>
      </div>
      <dl class="settings-facts">
        <div><dt>Bot</dt><dd>{app.status?.botName || 'Celia'} · {app.status?.mode || '—'}</dd></div>
        <div>
          <dt>WhatsApp</dt>
          <dd>{app.status?.connection?.connected ? 'Terhubung' : 'Belum terhubung'}</dd>
        </div>
        <div><dt>Sesi terautentikasi</dt><dd>{app.session?.authenticated ? 'Ya' : 'Tidak'}</dd></div>
        <div><dt>Bisa logout</dt><dd>{app.session?.canLogout ? 'Ya' : 'Tidak'}</dd></div>
        <div><dt>Generasi client</dt><dd class="mono">{app.session?.clientGeneration ?? '—'}</dd></div>
        <div><dt>Uptime</dt><dd>{formatUptime(app.status?.runtime?.uptimeSec)}</dd></div>
        <div>
          <dt>Node / RSS</dt>
          <dd>
            {app.status?.runtime?.nodeVersion || '—'} · {app.status?.runtime?.rssMb ?? '—'} MB
          </dd>
        </div>
        <div>
          <dt>Persona</dt>
          <dd>
            {app.status?.persona?.identity || '—'} · owner {app.status?.persona?.ownerName || '—'}
          </dd>
        </div>
        <div>
          <dt>Memori / episode</dt>
          <dd>
            {formatNumber(app.operational?.memories ?? 0)} /
            {formatNumber(app.operational?.episodes ?? 0)}
          </dd>
        </div>
        <div>
          <dt>Audit 24 jam</dt>
          <dd>{formatNumber(app.operational?.auditActions24h ?? 0)}</dd>
        </div>
      </dl>
    </section>

    <section class="card card-pad span-6">
      <div class="card-head">
        <div>
          <h3 class="card-title">Endpoint &amp; aksi dashboard</h3>
          <p class="card-sub">Ringkasan route API lokal yang dipakai UI.</p>
        </div>
        <Badge tone="accent" icon="server">API lokal</Badge>
      </div>
      <div class="endpoint-list">
        {#each DASHBOARD_ENDPOINTS as row (endpointKey(row))}
          <div class="endpoint-row">
            <span class="mono endpoint-method">{row.method}</span>
            <span class="mono break endpoint-path">{row.path}</span>
            <span class="small muted endpoint-label">{row.label}</span>
          </div>
        {/each}
      </div>
    </section>
  </div>
</div>

<style>
  .token-alert {
    margin-bottom: 14px;
  }

  .token-form {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .token-input-row {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .token-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .token-divider {
    margin: 18px 0;
  }

  .status-row {
    align-items: center;
  }

  .text-soft {
    color: var(--text-soft);
  }

  .theme-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }

  .theme-option {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 10px;
    padding: 12px;
    border: 1px solid var(--border);
    border-radius: 14px;
    background: rgba(161, 161, 170, 0.035);
    color: var(--text-soft);
    text-align: left;
    transition:
      border-color 0.15s ease,
      background 0.15s ease;
  }

  .theme-option:hover {
    border-color: var(--border-strong);
  }

  .theme-option.selected {
    border-color: rgba(168, 85, 247, 0.36);
    background: linear-gradient(150deg, rgba(168, 85, 247, 0.1), rgba(139, 92, 246, 0.06));
  }

  .theme-swatch {
    display: flex;
    align-items: flex-end;
    gap: 4px;
    width: 100%;
    height: 52px;
    padding: 8px;
    border-radius: 10px;
    border: 1px solid var(--border);
  }

  .theme-dark {
    background: linear-gradient(145deg, #09090b, #18181b);
  }

  .theme-light {
    background: linear-gradient(145deg, #ffffff, #f4f4f5);
  }

  .theme-swatch span {
    flex: 1;
    border-radius: 4px;
  }

  .theme-swatch span:nth-child(1) {
    height: 62%;
  }

  .theme-swatch span:nth-child(2) {
    height: 100%;
  }

  .theme-swatch span:nth-child(3) {
    height: 78%;
  }

  .theme-dark span {
    background: rgba(168, 85, 247, 0.36);
  }

  .theme-dark span:nth-child(2) {
    background: rgba(139, 92, 246, 0.42);
  }

  .theme-light span {
    background: rgba(109, 40, 217, 0.38);
  }

  .theme-light span:nth-child(2) {
    background: rgba(124, 58, 237, 0.32);
  }

  .theme-copy {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .theme-copy strong {
    font-size: 12.5px;
    color: var(--text);
  }

  .theme-copy small {
    color: var(--muted);
    font-size: 11px;
    line-height: 1.4;
  }

  .theme-check {
    position: absolute;
    top: 9px;
    right: 9px;
    display: inline-flex;
    color: var(--accent);
    background: var(--surface-solid);
    border-radius: 999px;
  }

  .check-list {
    display: flex;
    flex-direction: column;
    gap: 12px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .check-list li {
    display: flex;
    align-items: flex-start;
    gap: 11px;
    padding: 10px 12px;
    border: 1px solid var(--border);
    border-radius: 13px;
    background: rgba(161, 161, 170, 0.03);
  }

  .check-list .icon-box {
    width: 34px;
    height: 34px;
    border-radius: 10px;
  }

  .check-list strong {
    font-size: 12.5px;
    color: var(--text);
  }

  .check-list p {
    margin-top: 2px;
    line-height: 1.5;
  }

  .runtime-list {
    display: flex;
    flex-direction: column;
    gap: 11px;
  }

  .runtime-row {
    display: flex;
    align-items: flex-start;
    gap: 11px;
  }

  .runtime-row .icon-box {
    width: 34px;
    height: 34px;
    border-radius: 10px;
  }

  .runtime-row strong {
    font-size: 12.5px;
    color: var(--text);
  }

  .runtime-row p {
    margin-top: 2px;
    line-height: 1.45;
  }

  .runtime-note {
    margin-top: 16px;
  }

  .settings-facts {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
    margin: 0;
  }

  .settings-facts > div {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 8px 10px;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface-2);
    min-width: 0;
  }

  .settings-facts dt {
    color: var(--muted);
    font-size: 10.5px;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .settings-facts dd {
    margin: 0;
    color: var(--text);
    font-size: 12px;
    line-height: 1.4;
    word-break: break-word;
  }

  .endpoint-list {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .endpoint-row {
    display: grid;
    grid-template-columns: 46px minmax(140px, 0.9fr) minmax(0, 1.4fr);
    align-items: center;
    gap: 10px;
    padding: 7px 10px;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface-2);
  }

  .endpoint-method {
    color: var(--accent);
    font-size: 10.5px;
    font-weight: 700;
  }

  .endpoint-path {
    color: var(--text);
    font-size: 11.5px;
  }

  .endpoint-label {
    line-height: 1.35;
  }

  @media (max-width: 720px) {
    .endpoint-row {
      grid-template-columns: 46px minmax(0, 1fr);
    }

    .endpoint-label {
      grid-column: 1 / -1;
    }
  }

  @media (max-width: 560px) {
    .theme-grid,
    .settings-facts {
      grid-template-columns: 1fr;
    }
  }
</style>
