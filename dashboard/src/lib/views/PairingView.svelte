<script>
  import Icon from '#lib/components/Icon.svelte'
  import Badge from '#lib/components/Badge.svelte'
  import AdvancedSection from '#lib/components/AdvancedSection.svelte'
  import { SESSION_FACTS, pairingInfo } from '#lib/navigation.js'
  import { formatDateTimeMs, isValidPhone, relativeMs } from '#lib/format.js'

  let { app } = $props()

  const rawStatus = $derived(app.pairing?.status || app.status?.pairing?.status || 'starting')
  const info = $derived(pairingInfo(rawStatus))
  const connected = $derived(
    Boolean(app.status?.connection?.connected || app.pairing?.status === 'connected')
  )
  const waiting = $derived(
    ['starting', 'waiting_scan', 'waiting_pairing_code'].includes(rawStatus)
  )
  const phoneValid = $derived(isValidPhone(app.phoneInput))
  const phoneEntered = $derived(Boolean(app.phoneInput.trim()))
  const sessionFacts = $derived(
    SESSION_FACTS.map((fact) => ({
      ...fact,
      value:
        fact.key === 'connected'
          ? Boolean(app.session?.connected || app.status?.connection?.connected)
          : Boolean(app.session?.[fact.key])
    }))
  )
  const sessionConfirmReady = $derived(app.sessionConfirm.trim() === 'YA')
  const canLogout = $derived(Boolean(app.session?.canLogout))

  async function copyCode() {
    const code = app.pairing?.pairingCode
    if (!code) return
    try {
      await navigator.clipboard.writeText(code)
      app.notify('success', 'Kode pairing disalin.')
    } catch {
      app.notify('error', 'Gagal menyalin otomatis. Salin kode secara manual.')
    }
  }

  function submitPhone(event) {
    event.preventDefault()
    void app.requestPairingCode()
  }
</script>

<div class="page-stack fade-in">
  <section class="card card-pad pairing-head">
    <div class="head-main">
      <span class="icon-box tone-{info.tone}">
        <Icon name={info.icon} size={22} />
      </span>
      <div>
        <div class="cluster head-title-row">
          <h2>Sambungkan WhatsApp</h2>
          <Badge tone={info.tone} icon={info.icon}>{info.label}</Badge>
          {#if app.pairing?.updatedAt}
            <span class="small muted">
              Diperbarui {relativeMs(app.pairing.updatedAt)} ·
              {formatDateTimeMs(app.pairing.updatedAt)}
            </span>
          {/if}
        </div>
        <p class="head-desc">{info.description}</p>
      </div>
    </div>
    <button
      class="btn btn-secondary btn-sm"
      onclick={() => app.refreshPairing()}
      disabled={app.pairingBusy}
    >
      {#if app.pairingBusy}
        <span class="spinner"></span>
      {:else}
        <Icon name="refresh-cw" size={14} />
      {/if}
      Muat ulang status
    </button>
  </section>

  {#if app.pairing?.lastError}
    <div class="alert alert-danger" role="alert">
      <Icon name="alert-triangle" size={17} />
      <div class="grow">
        <strong>Pesan terakhir dari WhatsApp</strong>
        <p class="break">{app.pairing.lastError}</p>
      </div>
    </div>
  {/if}

  {#if connected}
    <div class="alert alert-success">
      <Icon name="check-circle" size={17} />
      <div class="grow">
        <strong>WhatsApp sudah tersambung.</strong>
        <p class="break">
          Celia sudah bisa menerima pesan. Kamu hanya perlu pairing ulang kalau sesi terputus
          atau logout.
        </p>
      </div>
    </div>
  {/if}

  <div class="panel-grid">
    <section class="card card-pad span-7">
      <div class="card-head">
        <div>
          <h3 class="card-title">Scan QR WhatsApp</h3>
          <p class="card-sub">
            QR muncul otomatis saat WhatsApp menunggu scan. Halaman ini memeriksa status tiap 2,5
            detik.
          </p>
        </div>
        <Badge tone={app.pairing?.qrDataUrl ? 'accent' : 'neutral'} icon="qr-code">
          {app.pairing?.qrDataUrl ? 'QR aktif' : 'Belum ada QR'}
        </Badge>
      </div>

      <div class="qr-layout">
        {#if app.pairing?.qrDataUrl}
          <div class="qr-frame">
            <img
              class="qr-image"
              src={app.pairing.qrDataUrl}
              alt="QR pairing WhatsApp untuk Celia"
              width="300"
              height="300"
            />
          </div>
          <div class="qr-side">
            <p class="qr-caption">Scan QR ini dari ponsel yang menjalankan WhatsApp akun Celia.</p>
            <ol class="steps">
              <li>Buka WhatsApp → <strong>Perangkat tertaut</strong>.</li>
              <li>Pilih <strong>Tautkan perangkat</strong>, lalu arahkan kamera ke QR.</li>
              <li>QR berganti otomatis bila kedaluwarsa. Tetap di halaman ini.</li>
            </ol>
            <p class="small muted">QR hanya tampil di halaman dashboard ini.</p>
          </div>
        {:else}
          <div class="qr-empty">
            <span class="qr-empty-icon"><Icon name="qr-code" size={46} /></span>
            <p class="qr-caption">Belum ada QR aktif.</p>
            <p class="small muted">
              QR akan muncul otomatis saat WhatsApp Celia menunggu scan. Kalau baru dijalankan,
              tunggu beberapa detik.
            </p>
            {#if waiting}
              <span class="waiting-line"><span class="spinner"></span> Menunggu QR dari WhatsApp…</span>
            {/if}
          </div>
        {/if}
      </div>
    </section>

    <section class="card card-pad span-5">
      <div class="card-head">
        <div>
          <h3 class="card-title">Pakai kode pairing</h3>
          <p class="card-sub">
            Alternatif kalau tidak bisa scan QR: tautkan perangkat memakai kode 8 digit dan nomor
            telepon.
          </p>
        </div>
        <Badge tone={app.pairing?.pairingCode ? 'warning' : 'neutral'} icon="key">
          {app.pairing?.pairingCode ? 'Kode aktif' : 'Belum ada kode'}
        </Badge>
      </div>

      {#if app.pairing?.pairingCode}
        <div class="code-panel">
          <span class="pairing-code">{app.pairing.pairingCode}</span>
          <button
            class="btn btn-sm btn-secondary btn-icon"
            onclick={copyCode}
            title="Salin kode pairing"
            aria-label="Salin kode pairing"
          >
            <Icon name="copy" size={15} />
          </button>
        </div>
        {#if app.pairing.pairingPhone}
          <p class="small muted code-phone">
            Untuk nomor: <span class="mono">{app.pairing.pairingPhone}</span>
          </p>
        {/if}
      {:else}
        <div class="code-empty">
          <Icon name="key" size={20} />
          <p class="small muted">
            Belum ada kode aktif. Isi nomor WhatsApp di bawah untuk meminta kode baru.
          </p>
        </div>
      {/if}

      <form class="phone-form" onsubmit={submitPhone}>
        <label class="field">
          <span class="field-label">Nomor WhatsApp</span>
          <div class="input-icon">
            <Icon name="globe" size={16} />
            <input
              class="input"
              type="tel"
              inputmode="tel"
              autocomplete="off"
              placeholder="6281234567890"
              bind:value={app.phoneInput}
              disabled={app.pairBusy}
            />
          </div>
          <span class={['field-hint', phoneEntered && !phoneValid && 'invalid']}>
            {#if phoneEntered && !phoneValid}
              Format nomor belum valid. Gunakan 08xxx, 628xxx, atau +628xxx.
            {:else}
              Format 08xxx, 628xxx, atau +628xxx.
            {/if}
          </span>
        </label>
        <button
          class="btn btn-primary btn-block"
          type="submit"
          disabled={app.pairBusy || !phoneEntered}
        >
          {#if app.pairBusy}
            <span class="spinner"></span> Meminta…
          {:else}
            <Icon name="key" size={15} /> Minta kode pairing
          {/if}
        </button>
      </form>

      <hr class="divider" />

      <ol class="steps steps-compact">
        <li>Buka WhatsApp → <strong>Perangkat tertaut</strong> → <strong>Tautkan perangkat</strong>.</li>
        <li>Pilih <strong>Tautkan dengan nomor telepon</strong>, lalu masukkan kode di atas.</li>
        <li>Kode dan QR tidak ditampilkan di terminal.</li>
      </ol>
    </section>
  </div>

  <section class="card card-pad session-card">
    <div class="card-head">
      <div>
        <h3 class="card-title">Sesi WhatsApp</h3>
        <p class="card-sub">
          Kalau koneksi bermasalah, gunakan tombol di bawah. Tidak perlu restart bot.
        </p>
      </div>
      <Badge
        tone={app.status?.session?.canLogout ? 'success' : connected ? 'info' : 'warning'}
        icon={connected ? 'wifi' : 'wifi-off'}
      >
        {app.status?.session?.canLogout
          ? 'Tersambung & login'
          : connected
            ? 'Tersambung'
            : 'Belum tersambung'}
      </Badge>
    </div>

    <div class="session-actions">
      <button
        class="btn btn-secondary"
        onclick={() => app.sessionReconnect()}
        disabled={app.busy}
      >
        {#if app.busy}
          <span class="spinner"></span>
        {:else}
          <Icon name="refresh-cw" size={15} />
        {/if}
        Sambungkan lagi
      </button>
      <button
        class="btn btn-secondary"
        onclick={() => app.sessionDisconnect()}
        disabled={app.busy}
      >
        <Icon name="wifi-off" size={15} /> Putuskan sementara
      </button>
      <button
        class="btn btn-danger-soft"
        onclick={() => app.sessionLogout()}
        disabled={app.busy || !canLogout || !sessionConfirmReady}
      >
        <Icon name="log-out" size={15} /> Logout perangkat
      </button>
      <button
        class="btn btn-danger-soft"
        onclick={() => app.sessionReset()}
        disabled={app.busy || !sessionConfirmReady}
      >
        <Icon name="rotate-ccw" size={15} /> Hapus sesi di perangkat ini
      </button>
    </div>

    <label class="field session-confirm">
      <span class="field-label">Konfirmasi logout / hapus sesi</span>
      <input
        class="input"
        bind:value={app.sessionConfirm}
        placeholder="YA"
        autocomplete="off"
        aria-label="Ketik YA untuk konfirmasi logout atau hapus sesi"
      />
      <span class={['field-hint', sessionConfirmReady && 'confirm-ok']}>
        {#if sessionConfirmReady}
          Konfirmasi sudah benar. Tombol logout dan hapus sesi aktif.
        {:else}
          Ketik <span class="mono">YA</span> (huruf besar) untuk mengaktifkan logout dan hapus sesi.
        {/if}
      </span>
    </label>

    <AdvancedSection
      title="Detail teknis sesi"
      description="Status login, ID akun, dan data teknis koneksi WhatsApp."
    >
      <dl class="session-facts">
        {#each sessionFacts as fact (fact.key)}
          <div>
            <dt>{fact.label}</dt>
            <dd>
              <Badge tone={fact.value ? 'success' : 'neutral'} icon={fact.value ? 'check' : 'circle'}>
                {fact.value ? fact.trueLabel : fact.falseLabel}
              </Badge>
            </dd>
          </div>
        {/each}
        <div>
          <dt>Generasi client</dt>
          <dd class="mono">{app.session?.clientGeneration ?? '—'}</dd>
        </div>
        <div>
          <dt>Akun / perangkat</dt>
          <dd class="mono break">
            {app.pairing?.meJid || app.status?.connection?.botJid || '—'}
          </dd>
        </div>
        <div>
          <dt>Status teknis</dt>
          <dd class="mono">{rawStatus}</dd>
        </div>
        <div>
          <dt>Terakhir diperbarui</dt>
          <dd>{app.pairing?.updatedAt ? formatDateTimeMs(app.pairing.updatedAt) : '—'}</dd>
        </div>
      </dl>

      <div class="alert alert-info session-note">
        <Icon name="info" size={15} />
        <span>
          <strong>Sambungkan lagi</strong> memakai sesi tersimpan. <strong>Putuskan sementara</strong>
          menutup koneksi tanpa menghapus sesi. <strong>Logout perangkat</strong> memutus perangkat
          di WhatsApp. <strong>Hapus sesi di perangkat ini</strong> menghapus data login lokal dan
          menyiapkan pairing ulang.
        </span>
      </div>
    </AdvancedSection>
  </section>
</div>

<style>
  .pairing-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
  }

  .head-main {
    display: flex;
    align-items: flex-start;
    gap: 14px;
    min-width: 0;
    flex: 1 1 420px;
  }

  .head-title-row {
    gap: 8px;
  }

  .head-title-row h2 {
    font-size: 18px;
    font-weight: 710;
  }

  .head-desc {
    margin-top: 4px;
    color: var(--text-soft);
    font-size: 13px;
    line-height: 1.5;
  }

  .qr-layout {
    display: flex;
    align-items: flex-start;
    gap: clamp(16px, 2.5vw, 28px);
    flex-wrap: wrap;
  }

  .qr-frame {
    padding: 12px;
    border-radius: 20px;
    background: #ffffff;
    border: 1px solid var(--border);
    box-shadow: 0 18px 44px -26px rgba(0, 0, 0, 0.65);
    flex: 0 0 auto;
  }

  .qr-image {
    display: block;
    width: min(300px, 62vw);
    height: auto;
    border-radius: 10px;
  }

  .qr-side {
    display: flex;
    flex-direction: column;
    gap: 12px;
    flex: 1 1 240px;
    min-width: 0;
  }

  .qr-caption {
    font-size: 13px;
    font-weight: 600;
    color: var(--text);
    line-height: 1.5;
  }

  .qr-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    width: 100%;
    min-height: 300px;
    padding: 28px;
    border: 1px dashed var(--border-strong);
    border-radius: 18px;
    background: rgba(161, 161, 170, 0.03);
    text-align: center;
  }

  .qr-empty-icon {
    display: grid;
    place-items: center;
    width: 84px;
    height: 84px;
    margin-bottom: 4px;
    border-radius: 24px;
    background: linear-gradient(140deg, rgba(168, 85, 247, 0.14), rgba(139, 92, 246, 0.14));
    color: var(--accent);
  }

  .waiting-line {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    margin-top: 4px;
    color: var(--accent);
    font-size: 12px;
    font-weight: 600;
  }

  .steps {
    display: flex;
    flex-direction: column;
    gap: 7px;
    margin: 0;
    padding-left: 20px;
    color: var(--text-soft);
    font-size: 12.5px;
    line-height: 1.5;
  }

  .steps li::marker {
    color: var(--accent);
    font-weight: 700;
  }

  .steps-compact {
    font-size: 12px;
  }

  .code-panel {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 12px 14px;
    border: 1px solid rgba(168, 85, 247, 0.35);
    border-radius: 12px;
    background: rgba(168, 85, 247, 0.08);
  }

  .pairing-code {
    font-family: var(--font-mono);
    font-size: clamp(25px, 3.4vw, 34px);
    font-weight: 700;
    letter-spacing: 0.12em;
    line-height: 1.15;
    color: var(--text);
    word-break: break-all;
  }

  .code-phone {
    margin-top: 8px;
  }

  .code-empty {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 13px;
    border: 1px dashed var(--border-strong);
    border-radius: 13px;
    color: var(--muted);
  }

  .phone-form {
    display: flex;
    flex-direction: column;
    gap: 12px;
    margin: 16px 0;
  }

  .field-hint.invalid {
    color: var(--warning);
  }

  .session-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 9px;
    margin-bottom: 14px;
  }

  .session-confirm {
    max-width: 420px;
    margin-bottom: 16px;
  }

  .confirm-ok {
    color: var(--success);
  }

  .session-facts {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 12px;
    margin: 0;
  }

  .session-facts > div {
    display: flex;
    flex-direction: column;
    gap: 5px;
    min-width: 0;
  }

  .session-facts dt {
    color: var(--muted);
    font-size: 11px;
    font-weight: 650;
  }

  .session-facts dd {
    margin: 0;
    color: var(--text);
    font-size: 12.5px;
    line-height: 1.4;
  }

  .session-note {
    margin-top: 14px;
  }

  @media (max-width: 860px) {
    .session-facts {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (max-width: 520px) {
    .session-facts {
      grid-template-columns: 1fr;
    }
  }
</style>
