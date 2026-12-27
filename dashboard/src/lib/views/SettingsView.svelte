<script>
  import Icon from '#lib/components/Icon.svelte'
  import Badge from '#lib/components/Badge.svelte'
  import AdvancedSection from '#lib/components/AdvancedSection.svelte'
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
          <h3 class="card-title">Akses dashboard</h3>
          <p class="card-sub">
            Isi hanya kalau dashboard meminta token. Token disimpan di browser ini dan dikirim lewat
            header <span class="mono">x-dashboard-token</span>.
          </p>
        </div>
        <Badge tone={tokenReady ? 'success' : 'warning'} icon={tokenReady ? 'lock' : 'key'}>
          {tokenReady ? 'Token tersimpan' : 'Belum ada token'}
        </Badge>
      </div>

      {#if !tokenReady}
        <div class="alert alert-warning token-alert">
          <Icon name="alert-triangle" size={16} />
          <span>
            Belum ada token tersimpan di browser ini. Kalau dashboard meminta token, isi di bawah
            agar semua data bisa dimuat.
          </span>
        </div>
      {:else}
        <div class="alert alert-success token-alert">
          <Icon name="check-circle" size={16} />
          <span>
            Token aktif ({app.token.length} karakter) dan tersimpan di browser ini.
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
            Bisa juga membuka sekali lewat <span class="mono">?token=...</span>; token akan
            disimpan lalu alamatnya dibersihkan.
          </span>
        </label>

        <div class="token-actions">
          <button class="btn btn-primary" type="submit" disabled={!tokenDirty}>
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
          Status WhatsApp:
          <Badge tone={connected ? 'success' : 'warning'} icon={connected ? 'wifi' : 'wifi-off'}>
            {connected ? 'Tersambung' : 'Belum tersambung'}
          </Badge>
        </div>
        <div class="small muted">
          Terakhir dimuat: <span class="text-soft">{lastSynced}</span>
        </div>
      </div>
    </section>

    <section class="card card-pad span-5">
      <div class="card-head">
        <div>
          <h3 class="card-title">Tampilan</h3>
          <p class="card-sub">Pilih tema yang paling nyaman di mata.</p>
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
            <small>Nyaman di ruang redup.</small>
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
            <small>Lebih jelas saat siang.</small>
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
            <Icon name="activity" size={15} /> Cek koneksi server
          {/if}
        </button>
        <button
          class="btn btn-ghost btn-block"
          onclick={() => app.refresh()}
          disabled={app.loading || app.busy}
        >
          {#if app.loading}
            <span class="spinner"></span> Memuat…
          {:else}
            <Icon name="refresh-cw" size={15} /> Muat ulang semua data
          {/if}
        </button>
      </div>
    </section>
  </div>

  <AdvancedSection
    title="Informasi teknis & keamanan"
    description="Daftar endpoint, status runtime, interval pembaruan, dan aturan keamanan dashboard untuk yang butuh detail."
  >
    <div class="advanced-grid">
      <section>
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
            <dd>{app.status?.connection?.connected ? 'Tersambung' : 'Belum tersambung'}</dd>
          </div>
          <div><dt>Sudah login</dt><dd>{app.session?.authenticated ? 'Ya' : 'Tidak'}</dd></div>
          <div><dt>Bisa logout</dt><dd>{app.session?.canLogout ? 'Ya' : 'Tidak'}</dd></div>
          <div><dt>Generasi client</dt><dd class="mono">{app.session?.clientGeneration ?? '—'}</dd></div>
          <div><dt>Uptime</dt><dd>{formatUptime(app.status?.runtime?.uptimeSec)}</dd></div>
          <div>
            <dt>Node / RAM</dt>
            <dd>
              {app.status?.runtime?.nodeVersion || '—'} · {app.status?.runtime?.rssMb ?? '—'} MB
            </dd>
          </div>
          <div>
            <dt>Gaya identitas</dt>
            <dd>
              {app.status?.persona?.identity || '—'} · owner {app.status?.persona?.ownerName || '—'}
            </dd>
          </div>
          <div>
            <dt>Pesan / peristiwa tersimpan</dt>
            <dd>
              {formatNumber(app.operational?.memories ?? 0)} /
              {formatNumber(app.operational?.episodes ?? 0)}
            </dd>
          </div>
          <div>
            <dt>Catatan 24 jam</dt>
            <dd>{formatNumber(app.operational?.auditActions24h ?? 0)}</dd>
          </div>
        </dl>
      </section>

      <section>
        <div class="card-head">
          <div>
            <h3 class="card-title">Keamanan &amp; batas dashboard</h3>
            <p class="card-sub">Perilaku default yang ditegakkan backend, bukan sekadar tampilan.</p>
          </div>
          <Badge tone="success" icon="shield-check">Aman secara default</Badge>
        </div>

        <ul class="check-list">
          <li>
            <span class="icon-box tone-success"><Icon name="server" size={17} /></span>
            <div>
              <strong>Hanya bisa diakses lokal secara default</strong>
              <p class="small muted">
                Default <span class="mono">127.0.0.1:8787</span>. Ubah lewat
                <span class="mono">dashboard.*</span> / <span class="mono">DASHBOARD_*</span> hanya
                bila paham risikonya.
              </p>
            </div>
          </li>
          <li>
            <span class="icon-box tone-accent"><Icon name="lock" size={17} /></span>
            <div>
              <strong>Token diperlukan bila diatur</strong>
              <p class="small muted">
                Endpoint <span class="mono">/api/*</span> dan <span class="mono">/health</span>
                menerima token lewat header <span class="mono">x-dashboard-token</span> atau
                <span class="mono">Authorization: Bearer</span>. Query token hanya untuk GET.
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
              <strong>Konfirmasi untuk aksi sensitif</strong>
              <p class="small muted">
                Keluarkan anggota, lupakan chat, logout perangkat, dan hapus sesi wajib mengetik
                <span class="mono">YA</span>. Reset token dan reset pengaturan grup memakai dialog
                konfirmasi.
              </p>
            </div>
          </li>
          <li>
            <span class="icon-box tone-accent"><Icon name="shield-check" size={17} /></span>
            <div>
              <strong>Moderasi lewat Moderator + audit log</strong>
              <p class="small muted">
                Aksi moderasi mengikuti mode global/grup, target guard, dan otorisasi
                <span class="mono">Moderator</span>; semua aksi dashboard tercatat di audit log tanpa
                membocorkan rahasia.
              </p>
            </div>
          </li>
          <li>
            <span class="icon-box tone-info"><Icon name="user-cog" size={17} /></span>
            <div>
              <strong>Persona hanya lewat whitelist</strong>
              <p class="small muted">
                <span class="mono">POST /api/persona</span> hanya menerima field persona yang
                diizinkan, memvalidasi tipe/rentang, dan tidak pernah mengembalikan API key/token
                dari <span class="mono">config.json</span>.
              </p>
            </div>
          </li>
        </ul>
      </section>

      <section>
        <div class="card-head">
          <div>
            <h3 class="card-title">Endpoint API dashboard</h3>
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

      <section>
        <div class="card-head">
          <div>
            <h3 class="card-title">Pembaruan otomatis &amp; runtime</h3>
            <p class="card-sub">Kapan dashboard mengambil data baru sendiri.</p>
          </div>
          <Badge tone="info" icon="clock">Otomatis</Badge>
        </div>
        <div class="runtime-list">
          <div class="runtime-row">
            <span class="icon-box tone-accent"><Icon name="refresh-cw" size={16} /></span>
            <div>
              <strong>Status &amp; persetujuan · 15 detik</strong>
              <p class="small muted">Status bot dan daftar yang menunggu diperbarui berkala.</p>
            </div>
          </div>
          <div class="runtime-row">
            <span class="icon-box tone-warning"><Icon name="qr-code" size={16} /></span>
            <div>
              <strong>Status WhatsApp · 2,5 detik saat perlu</strong>
              <p class="small muted">
                Polling aktif saat WhatsApp belum tersambung atau sedang menunggu scan/kode.
              </p>
            </div>
          </div>
          <div class="runtime-row">
            <span class="icon-box tone-info"><Icon name="file-text" size={16} /></span>
            <div>
              <strong>Riwayat &amp; diagnostik · manual</strong>
              <p class="small muted">
                Riwayat aktivitas dimuat ulang lewat tombol; diagnostik dimuat per chat.
              </p>
            </div>
          </div>
          <div class="runtime-row">
            <span class="icon-box tone-success"><Icon name="check-circle" size={16} /></span>
            <div>
              <strong>Perubahan setting langsung dipakai</strong>
              <p class="small muted">
                Setelah disimpan, perubahan persona, grup, mode, dan sesi langsung dipakai tanpa
                restart bot.
              </p>
            </div>
          </div>
        </div>

        <div class="alert alert-info runtime-note">
          <Icon name="info" size={16} />
          <span>
            Build frontend statis di <span class="mono">dashboard/build/</span> disajikan langsung
            oleh server dashboard; perubahan UI cukup di-build ulang lalu muat ulang halaman.
            Perubahan kode backend butuh restart proses sekali.
          </span>
        </div>
      </section>
    </div>
  </AdvancedSection>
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
    border-radius: var(--radius-md);
    background: var(--surface-2);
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
    border-color: rgba(168, 85, 247, 0.4);
    background: rgba(168, 85, 247, 0.08);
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
    font-size: 11.5px;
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

  .advanced-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 22px;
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
    font-size: 11px;
    font-weight: 600;
  }

  .settings-facts dd {
    margin: 0;
    color: var(--text);
    font-size: 12.5px;
    line-height: 1.4;
    word-break: break-word;
  }

  .check-list {
    display: flex;
    flex-direction: column;
    gap: 10px;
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
    border-radius: var(--radius-md);
    background: var(--surface-2);
  }

  .check-list .icon-box {
    width: 34px;
    height: 34px;
    border-radius: var(--radius-md);
  }

  .check-list strong {
    font-size: 13px;
    color: var(--text);
  }

  .check-list p {
    margin-top: 2px;
    line-height: 1.5;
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
    font-size: 11px;
    font-weight: 700;
  }

  .endpoint-path {
    color: var(--text);
    font-size: 11.5px;
  }

  .endpoint-label {
    line-height: 1.35;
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
    border-radius: var(--radius-md);
  }

  .runtime-row strong {
    font-size: 13px;
    color: var(--text);
  }

  .runtime-row p {
    margin-top: 2px;
    line-height: 1.45;
  }

  .runtime-note {
    margin-top: 14px;
  }

  @media (max-width: 900px) {
    .advanced-grid {
      grid-template-columns: 1fr;
    }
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
    .theme-grid {
      grid-template-columns: 1fr;
    }
  }
</style>
