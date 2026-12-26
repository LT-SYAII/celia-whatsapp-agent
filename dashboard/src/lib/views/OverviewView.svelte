<script>
  import Icon from '#lib/components/Icon.svelte'
  import Badge from '#lib/components/Badge.svelte'
  import StatCard from '#lib/components/StatCard.svelte'
  import EmptyState from '#lib/components/EmptyState.svelte'
  import { MODES, modeInfo, pairingInfo, actionLabel, actionTone } from '#lib/navigation.js'
  import {
    clampPercent,
    formatCompact,
    formatDateTimeUnix,
    formatNumber,
    formatRatio,
    jidKindLabel,
    relativeMs,
    relativeSeconds
  } from '#lib/format.js'

  let { app } = $props()

  const status = $derived(app.status)
  const usage = $derived(status?.usage || null)
  const knownChats = $derived(app.knownChats)
  const previewChats = $derived(knownChats.slice(0, 6))
  const recentAudit = $derived(app.audit.slice(0, 5))

  const pairingRaw = $derived(app.pairing || status?.pairing || null)
  const pairingState = $derived(pairingInfo(pairingRaw?.status || 'starting'))
  const mode = $derived(modeInfo(status?.mode || 'dry-run'))

  const totalTokens = $derived(Number(usage?.totalTokens || 0))
  const promptTokens = $derived(Number(usage?.promptTokens || 0))
  const completionTokens = $derived(Number(usage?.completionTokens || 0))
  const totalBudget = $derived(Number(usage?.dailyTokenBudget || 0))
  const groupBudget = $derived(Number(usage?.groupDailyTokenBudget || 0))
  const budgetRawPct = $derived(
    totalBudget > 0 ? Math.round((totalTokens / totalBudget) * 100) : null
  )
  const budgetBarPct = $derived(
    totalBudget > 0 ? clampPercent((totalTokens / totalBudget) * 100) : 0
  )
  const budgetTone = $derived(
    budgetRawPct === null
      ? 'accent'
      : budgetRawPct >= 100
        ? 'danger'
        : budgetRawPct >= 80
          ? 'warning'
          : 'accent'
  )
  const promptShare = $derived(
    totalTokens > 0 ? clampPercent((promptTokens / totalTokens) * 100) : 0
  )
  const completionShare = $derived(
    totalTokens > 0 ? clampPercent((completionTokens / totalTokens) * 100) : 0
  )

  const pendingCount = $derived(
    app.pending.length > 0
      ? app.pending.length
      : Number(status?.moderation?.pendingApprovals || 0)
  )

  const generatedMs = $derived(status?.generatedAt ? Date.parse(status.generatedAt) : NaN)
  const generatedLabel = $derived(
    Number.isFinite(generatedMs) ? relativeMs(generatedMs) : '—'
  )

  function openChat(chatJid) {
    app.selectChat(chatJid)
    app.setView('groups')
  }

  function auditIcon(row) {
    const action = String(row.action || '')
    if (action.includes('moderation') || action.includes('pending')) return 'shield'
    if (action.includes('message') || action.includes('sticker')) return 'send'
    if (action.includes('usage')) return 'zap'
    if (action.includes('forget')) return 'trash'
    return 'settings'
  }
</script>

<div class="page-stack fade-in">
  <section class="hero card">
    <div class="hero-copy">
      <span class="eyebrow hero-eyebrow">
        <Icon name="sparkles" size={13} /> Celia Control Center
      </span>
      <h2>
        {status
          ? `${status.botName} ${status.paused ? 'sedang dijeda' : 'siap membantu'}`
          : 'Memuat status Celia…'}
      </h2>
      <p class="hero-sub">
        {#if status}
          Mode global <strong>{status.mode}</strong> · zona waktu {status.timezone || '—'} · data
          diperbarui {generatedLabel}
        {:else}
          Menghubungkan ke API dashboard lokal…
        {/if}
      </p>

      <div class="hero-pills">
        <Badge
          tone={status?.paused ? 'warning' : 'success'}
          icon={status?.paused ? 'pause' : 'play'}
        >
          {status ? (status.paused ? 'Paused' : 'Aktif') : 'Memuat'}
        </Badge>
        <Badge
          tone={status?.connection?.connected ? 'success' : 'warning'}
          icon={status?.connection?.connected ? 'wifi' : 'wifi-off'}
        >
          {status?.connection?.connected ? 'WhatsApp terhubung' : 'WhatsApp belum terhubung'}
        </Badge>
        <Badge tone={mode.tone} icon="sliders">Mode {status?.mode || '—'}</Badge>
        <Badge tone={pairingState.tone} icon={pairingState.icon}>
          Pairing: {pairingState.label}
        </Badge>
      </div>

      <div class="hero-actions">
        <button
          class="btn {status?.paused ? 'btn-primary' : 'btn-secondary'}"
          onclick={() => app.togglePause()}
          disabled={app.busy || !status}
        >
          {#if app.busy}
            <span class="spinner"></span>
          {:else}
            <Icon name={status?.paused ? 'play' : 'pause'} size={15} />
          {/if}
          {status?.paused ? 'Lanjutkan Celia' : 'Pause Celia'}
        </button>
        <button class="btn btn-ghost" onclick={() => app.setView('pairing')}>
          <Icon name="qr-code" size={15} /> Pairing WhatsApp
        </button>
        <button
          class="btn btn-ghost"
          onclick={() => app.refresh()}
          disabled={app.loading || app.busy}
        >
          {#if app.loading}
            <span class="spinner"></span>
          {:else}
            <Icon name="refresh-cw" size={15} />
          {/if}
          Segarkan
        </button>
      </div>
    </div>

    <div class="hero-art" aria-hidden="true">
      <span class="hero-orb hero-orb-a"></span>
      <span class="hero-orb hero-orb-b"></span>
      <div class="hero-badge">
        <span class="hero-badge-icon"><Icon name="bot" size={30} /></span>
        <strong>{status?.botName || 'Celia'}</strong>
        <small>Asisten AI · bukan manusia</small>
      </div>
    </div>
  </section>

  <section class="stat-grid" aria-label="Ringkasan status Celia">
    <StatCard
      label="Status Celia"
      icon={status?.paused ? 'pause' : 'play'}
      tone={status?.paused ? 'warning' : 'success'}
      value={status ? (status.paused ? 'Paused' : 'Aktif') : '—'}
      hint={status
        ? `Mode ${status.mode} · ${status.timezone || 'tanpa timezone'}`
        : 'Memuat status…'}
    >
      <button
        class="btn btn-sm {status?.paused ? 'btn-primary' : 'btn-secondary'}"
        onclick={() => app.togglePause()}
        disabled={app.busy || !status}
      >
        <Icon name={status?.paused ? 'play' : 'pause'} size={13} />
        {status?.paused ? 'Lanjutkan' : 'Pause'}
      </button>
    </StatCard>

    <StatCard
      label="Token hari ini"
      icon="zap"
      tone="accent"
      value={formatNumber(totalTokens)}
      hint={usage
        ? `${formatNumber(usage.calls)} panggilan · ${usage.day || '—'}`
        : 'Belum ada data pemakaian.'}
    >
      <div class="stat-progress">
        <div class="progress">
          <span
            class="progress-fill tone-{budgetTone}"
            style:width={`${budgetBarPct}%`}
          ></span>
        </div>
        <div class="between small muted progress-meta">
          <span>
            {budgetRawPct === null
              ? 'Budget harian belum diatur'
              : `${budgetRawPct}% dari budget harian`}
          </span>
          <span>{totalBudget > 0 ? formatCompact(totalBudget) : '—'}</span>
        </div>
      </div>
    </StatCard>

    <StatCard
      label="Pending approval"
      icon="inbox"
      tone={pendingCount > 0 ? 'warning' : 'neutral'}
      value={formatNumber(pendingCount)}
      hint={`Moderasi ${status?.moderation?.enabled ? 'aktif' : 'nonaktif'} · service ${
        status?.moderationService?.hasModerator ? 'siap' : 'tidak tersedia'
      }`}
    >
      <button class="btn btn-sm btn-ghost" onclick={() => app.setView('approvals')}>
        Buka approval <Icon name="arrow-right" size={13} />
      </button>
    </StatCard>

    <StatCard
      label="Perpustakaan stiker"
      icon="smile"
      tone="info"
      value={formatNumber(status?.stickers?.total)}
      hint={status
        ? `${status.stickers.enabled ? 'Stiker aktif' : 'Stiker nonaktif'} · ${
            status.stickers.sets?.length || 0
          } set`
        : 'Memuat…'}
    >
      <div class="cluster sets-preview">
        {#each (status?.stickers?.sets || []).slice(0, 3) as set (set)}
          <Badge tone="neutral">{set}</Badge>
        {:else}
          <span class="small muted">Belum ada set stiker.</span>
        {/each}
      </div>
    </StatCard>
  </section>

  <div class="panel-grid">
    <section class="card card-pad span-7">
      <div class="card-head">
        <div>
          <h3 class="card-title">Kontrol cepat</h3>
          <p class="card-sub">
            Ubah mode global dan status jeda tanpa meninggalkan overview.
          </p>
        </div>
        <Badge tone={mode.tone} icon="sliders">{mode.label}</Badge>
      </div>

      <div class="grid-2 quick-grid">
        <label class="field">
          <span class="field-label">Mode global</span>
          <select
            class="select"
            value={status?.mode || 'dry-run'}
            onchange={(event) => app.setGlobalMode(event.currentTarget.value)}
            disabled={app.busy || !status}
          >
            {#each MODES as item (item.value)}
              <option value={item.value}>{item.label} — {item.value}</option>
            {/each}
          </select>
          <span class="field-hint">
            {mode.description} Mode global tidak mengubah override per grup.
          </span>
        </label>

        <div class="quick-card">
          <p class="small muted">Status eksekusi</p>
          <p class="quick-title">
            {status?.paused ? 'Celia sedang dijeda' : 'Celia aktif merespons'}
          </p>
          <p class="small muted">
            {status?.paused
              ? 'Semua balasan dan moderasi dihentikan sementara.'
              : 'Balasan mengikuti mode, aturan grup, dan approval.'}
          </p>
          <button
            class="btn btn-sm {status?.paused ? 'btn-primary' : 'btn-secondary'}"
            onclick={() => app.togglePause()}
            disabled={app.busy || !status}
          >
            <Icon name={status?.paused ? 'play' : 'pause'} size={13} />
            {status?.paused ? 'Lanjutkan' : 'Pause'}
          </button>
        </div>
      </div>

      <hr class="divider quick-divider" />

      <div class="between pair-summary">
        <div class="pair-copy">
          <span class="icon-box tone-{pairingState.tone}">
            <Icon name={pairingState.icon} size={18} />
          </span>
          <div>
            <p class="quick-title">Pairing WhatsApp: {pairingState.label}</p>
            <p class="small muted">{pairingState.description}</p>
          </div>
        </div>
        <button class="btn btn-sm btn-ghost" onclick={() => app.setView('pairing')}>
          Kelola pairing <Icon name="arrow-right" size={13} />
        </button>
      </div>
    </section>

    <section class="card card-pad span-5">
      <div class="card-head">
        <div>
          <h3 class="card-title">Anggaran token</h3>
          <p class="card-sub">Pemakaian LLM hari ini dibanding batas harian.</p>
        </div>
        <Badge tone={budgetTone} icon="bar-chart">{usage?.day || '—'}</Badge>
      </div>

      <div class="budget-main">
        <div>
          <p class="budget-value">{formatNumber(totalTokens)}</p>
          <p class="small muted">
            {usage
              ? `dari ${totalBudget > 0 ? formatNumber(totalBudget) : 'tanpa'} token budget harian`
              : 'Menunggu data pemakaian…'}
          </p>
        </div>
        <Badge tone={budgetTone}>
          {budgetRawPct === null ? 'Tanpa batas' : `${budgetRawPct}% terpakai`}
        </Badge>
      </div>
      <div class="progress budget-bar">
        <span
          class="progress-fill tone-{budgetTone}"
          style:width={`${budgetBarPct}%`}
        ></span>
      </div>

      <div class="token-split" aria-label="Komposisi token">
        <span
          class="split-seg split-prompt"
          style:width={`${promptShare}%`}
          title={`Prompt ${formatNumber(promptTokens)} token`}
        ></span>
        <span
          class="split-seg split-completion"
          style:width={`${completionShare}%`}
          title={`Completion ${formatNumber(completionTokens)} token`}
        ></span>
      </div>
      <div class="split-legend">
        <span><i class="legend-dot prompt"></i> Prompt · {formatNumber(promptTokens)}</span>
        <span><i class="legend-dot completion"></i> Completion · {formatNumber(completionTokens)}</span>
      </div>

      <dl class="budget-facts">
        <div>
          <dt>Panggilan LLM</dt>
          <dd>{formatNumber(usage?.calls)}</dd>
        </div>
        <div>
          <dt>Budget per grup</dt>
          <dd>{groupBudget > 0 ? formatNumber(groupBudget) : 'Tidak dibatasi'}</dd>
        </div>
        <div>
          <dt>Tanggal pemakaian</dt>
          <dd>{usage?.day || '—'}</dd>
        </div>
      </dl>

      <button
        class="btn btn-sm btn-danger-soft"
        onclick={() => app.resetAllUsage()}
        disabled={app.busy}
      >
        <Icon name="rotate-ccw" size={13} /> Reset semua token
      </button>
    </section>

    <section class="card card-pad span-7">
      <div class="card-head">
        <div>
          <h3 class="card-title">Grup &amp; chat dikenal</h3>
          <p class="card-sub">
            {knownChats.length} chat dikenal · {status?.groups?.customSettingsCount || 0} pengaturan
            custom tersimpan.
          </p>
        </div>
        <button class="btn btn-sm btn-ghost" onclick={() => app.setView('groups')}>
          Kelola <Icon name="arrow-right" size={13} />
        </button>
      </div>

      {#if previewChats.length === 0}
        <EmptyState
          icon="users"
          title="Belum ada chat dikenal"
          description="Chat muncul setelah ada aktivitas pesan atau pengaturan grup custom yang tersimpan."
        >
          <button
            class="btn btn-sm btn-ghost"
            onclick={() => app.refresh()}
            disabled={app.loading}
          >
            <Icon name="refresh-cw" size={13} /> Segarkan
          </button>
        </EmptyState>
      {:else}
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Chat</th>
                <th>Tipe</th>
                <th>Mode efektif</th>
                <th>Otonomi</th>
                <th>Custom</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {#each previewChats as row (row.chatJid)}
                {const effective = $derived(row.effective || {})}
                {const rowMode = $derived(modeInfo(effective.mode || status?.mode || 'dry-run'))}
                <tr>
                  <td class="mono break chat-cell">{row.chatJid}</td>
                  <td>
                    <Badge tone={row.isGroup ? 'accent' : 'neutral'} icon={row.isGroup ? 'users' : 'message-square'}>
                      {row.isGroup ? 'Grup' : jidKindLabel(row.chatJid)}
                    </Badge>
                  </td>
                  <td>
                    <Badge tone={rowMode.tone} icon="sliders">{rowMode.label}</Badge>
                  </td>
                  <td>
                    <span class="small">
                      {effective.autonomy?.enabled === false ? 'Nonaktif' : 'Aktif'}
                    </span>
                  </td>
                  <td>
                    {#if row.hasCustomSettings}
                      <Badge tone="info" icon="sliders">Custom</Badge>
                    {:else}
                      <span class="small muted">Default</span>
                    {/if}
                  </td>
                  <td>
                    <button class="btn btn-sm btn-ghost" onclick={() => openChat(row.chatJid)}>
                      Kelola
                    </button>
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
        {#if knownChats.length > previewChats.length}
          <p class="small muted table-more">
            +{knownChats.length - previewChats.length} chat lainnya tersedia di halaman Grup &amp; Chat.
          </p>
        {/if}
      {/if}
    </section>

    <section class="card card-pad span-5">
      <div class="card-head">
        <div>
          <h3 class="card-title">Aktivitas terbaru</h3>
          <p class="card-sub">Cuplikan audit log terbaru yang sudah diredaksi backend.</p>
        </div>
        <button class="btn btn-sm btn-ghost" onclick={() => app.setView('audit')}>
          Semua audit <Icon name="arrow-right" size={13} />
        </button>
      </div>

      {#if recentAudit.length === 0}
        <EmptyState
          icon="file-text"
          title="Belum ada aktivitas tercatat"
          description="Aksi dashboard owner dan sistem akan muncul di sini setelah tercatat di audit log."
        />
      {:else}
        <div class="activity-list">
          {#each recentAudit as row (row.id)}
            {const tone = $derived(actionTone(row.action, row.detail))}
            <div class="activity-row">
              <span class="icon-box tone-{tone} activity-icon">
                <Icon name={auditIcon(row)} size={15} />
              </span>
              <div class="grow">
                <div class="between activity-head">
                  <span class="activity-action">{actionLabel(row.action)}</span>
                  <span class="small muted" title={formatDateTimeUnix(row.createdAt)}>
                    {relativeSeconds(row.createdAt)}
                  </span>
                </div>
                <p class="small muted break activity-detail">
                  {row.actor || '—'} · {row.target || '—'}{#if row.detail} · {row.detail}{/if}
                </p>
              </div>
            </div>
          {/each}
        </div>
      {/if}
    </section>
  </div>
</div>

<style>
  .hero {
    position: relative;
    display: flex;
    align-items: stretch;
    justify-content: space-between;
    gap: 24px;
    padding: clamp(20px, 3vw, 32px);
    overflow: hidden;
    background:
      radial-gradient(600px 280px at 88% 0%, rgba(94, 234, 212, 0.16), transparent 65%),
      radial-gradient(520px 260px at 12% 100%, rgba(129, 140, 248, 0.14), transparent 65%),
      linear-gradient(150deg, var(--surface-1), var(--surface-2));
  }

  .hero-copy {
    position: relative;
    z-index: 1;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 12px;
    max-width: 760px;
  }

  .hero-eyebrow {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .hero h2 {
    font-size: clamp(23px, 3.3vw, 36px);
    font-weight: 740;
    line-height: 1.12;
    letter-spacing: -0.035em;
  }

  .hero-sub {
    color: var(--text-soft);
    font-size: 13px;
    line-height: 1.55;
  }

  .hero-pills {
    display: flex;
    flex-wrap: wrap;
    gap: 7px;
  }

  .hero-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 9px;
    margin-top: 4px;
  }

  .hero-art {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 240px;
    flex: 0 0 auto;
  }

  .hero-orb {
    position: absolute;
    border-radius: 50%;
    filter: blur(2px);
  }

  .hero-orb-a {
    width: 190px;
    height: 190px;
    background: radial-gradient(circle at 35% 30%, rgba(94, 234, 212, 0.36), transparent 62%);
    border: 1px solid rgba(94, 234, 212, 0.22);
  }

  .hero-orb-b {
    width: 130px;
    height: 130px;
    background: radial-gradient(circle at 65% 65%, rgba(129, 140, 248, 0.38), transparent 64%);
    border: 1px solid rgba(129, 140, 248, 0.25);
    transform: translate(34px, 26px);
  }

  .hero-badge {
    position: relative;
    z-index: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 5px;
    padding: 18px 20px;
    border-radius: 22px;
    border: 1px solid var(--border-strong);
    background: rgba(8, 14, 25, 0.55);
    backdrop-filter: blur(10px);
    text-align: center;
    box-shadow: var(--shadow-card);
  }

  :global(html[data-theme='light']) .hero-badge {
    background: rgba(255, 255, 255, 0.72);
  }

  .hero-badge-icon {
    display: grid;
    place-items: center;
    width: 54px;
    height: 54px;
    margin-bottom: 2px;
    border-radius: 17px;
    background: linear-gradient(135deg, rgba(52, 211, 153, 0.22), rgba(129, 140, 248, 0.22));
    color: var(--accent);
  }

  .hero-badge strong {
    font-size: 14px;
    letter-spacing: -0.01em;
  }

  .hero-badge small {
    color: var(--muted);
    font-size: 10.5px;
  }

  .stat-progress {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .progress-meta {
    font-size: 11px;
  }

  .sets-preview {
    gap: 5px;
  }

  .quick-grid {
    align-items: stretch;
  }

  .quick-card {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 5px;
    padding: 12px;
    border: 1px solid var(--border);
    border-radius: 13px;
    background: rgba(148, 163, 184, 0.04);
  }

  .quick-title {
    font-size: 13px;
    font-weight: 660;
    color: var(--text);
    line-height: 1.35;
  }

  .quick-divider {
    margin: 16px 0;
  }

  .pair-summary {
    align-items: center;
  }

  .pair-copy {
    display: flex;
    align-items: flex-start;
    gap: 12px;
    min-width: 0;
  }

  .budget-main {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 10px;
  }

  .budget-value {
    font-size: clamp(24px, 2.5vw, 32px);
    font-weight: 720;
    letter-spacing: -0.035em;
    line-height: 1.1;
  }

  .budget-bar {
    margin-bottom: 16px;
  }

  .token-split {
    display: flex;
    height: 7px;
    border-radius: 999px;
    overflow: hidden;
    background: rgba(148, 163, 184, 0.14);
    gap: 2px;
  }

  .split-seg {
    display: block;
    height: 100%;
    border-radius: 999px;
    transition: width 0.4s var(--ease);
  }

  .split-prompt {
    background: linear-gradient(90deg, var(--accent-strong), var(--accent));
  }

  .split-completion {
    background: linear-gradient(90deg, var(--accent-2), #a5b4fc);
  }

  .split-legend {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    margin-top: 8px;
    color: var(--muted);
    font-size: 11px;
  }

  .split-legend span {
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }

  .legend-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    display: inline-block;
  }

  .legend-dot.prompt {
    background: var(--accent);
  }

  .legend-dot.completion {
    background: var(--accent-2);
  }

  .budget-facts {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 10px;
    margin: 16px 0;
    padding: 12px;
    border: 1px solid var(--border);
    border-radius: 13px;
    background: rgba(148, 163, 184, 0.035);
  }

  .budget-facts dt {
    color: var(--muted);
    font-size: 10.5px;
    line-height: 1.35;
  }

  .budget-facts dd {
    margin: 3px 0 0;
    color: var(--text);
    font-size: 12.5px;
    font-weight: 650;
    word-break: break-word;
  }

  .chat-cell {
    max-width: 230px;
  }

  .table-more {
    margin-top: 10px;
  }

  .activity-list {
    display: flex;
    flex-direction: column;
  }

  .activity-row {
    display: flex;
    align-items: flex-start;
    gap: 11px;
    padding: 11px 0;
    border-bottom: 1px solid var(--border);
  }

  .activity-row:first-child {
    padding-top: 2px;
  }

  .activity-row:last-child {
    padding-bottom: 0;
    border-bottom: 0;
  }

  .activity-icon {
    width: 32px;
    height: 32px;
    border-radius: 10px;
  }

  .activity-head {
    flex-wrap: nowrap;
  }

  .activity-action {
    font-size: 12.5px;
    font-weight: 640;
    color: var(--text);
  }

  .activity-detail {
    margin-top: 2px;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    line-height: 1.45;
  }

  @media (max-width: 1100px) {
    .hero-art {
      display: none;
    }

    .budget-facts {
      grid-template-columns: 1fr;
    }
  }
</style>
