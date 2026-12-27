<script>
  import Icon from '#lib/components/Icon.svelte'
  import Badge from '#lib/components/Badge.svelte'
  import StatCard from '#lib/components/StatCard.svelte'
  import EmptyState from '#lib/components/EmptyState.svelte'
  import AdvancedSection from '#lib/components/AdvancedSection.svelte'
  import {
    MODES,
    SESSION_FACTS,
    modeInfo,
    pairingInfo,
    actionLabel,
    actionTone
  } from '#lib/navigation.js'
  import {
    chatDisplayName,
    clampPercent,
    formatCompact,
    formatDateTimeUnix,
    formatNumber,
    formatRatio,
    formatUptime,
    relativeMs,
    relativeSeconds
  } from '#lib/format.js'

  let { app } = $props()

  const status = $derived(app.status)
  const usage = $derived(status?.usage || null)
  const knownChats = $derived(app.visibleChats)
  const hiddenGroupCount = $derived(app.hiddenGroupCount)
  const previewChats = $derived(knownChats.slice(0, 5))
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

  const operationalCards = [
    { key: 'memories', label: 'Pesan tersimpan', icon: 'message-square', tone: 'accent' },
    { key: 'episodes', label: 'Kenangan peristiwa', icon: 'activity', tone: 'info' },
    { key: 'profiles', label: 'Profil anggota', icon: 'users', tone: 'info' },
    { key: 'activeGoals', label: 'Tujuan aktif', icon: 'check-circle', tone: 'success' },
    { key: 'reflections', label: 'Refleksi', icon: 'rotate-ccw', tone: 'accent' },
    { key: 'adaptiveKnowledge', label: 'Catatan belajar', icon: 'sparkles', tone: 'accent' },
    { key: 'groupTopics', label: 'Topik grup', icon: 'message-square', tone: 'info' },
    { key: 'pendingReminders', label: 'Pengingat aktif', icon: 'clock', tone: 'warning' },
    { key: 'activeStrikes', label: 'Peringatan aktif', icon: 'shield', tone: 'warning' },
    { key: 'auditEvents', label: 'Semua catatan', icon: 'file-text', tone: 'neutral' },
    { key: 'auditActions24h', label: 'Catatan 24 jam', icon: 'file-text', tone: 'accent' },
    { key: 'groupSettings', label: 'Aturan grup khusus', icon: 'sliders', tone: 'neutral' }
  ]

  const featureItems = [
    { key: 'persona', label: 'Kepribadian', icon: 'sparkles' },
    { key: 'memoryRecall', label: 'Ingat obrolan', icon: 'activity' },
    { key: 'social', label: 'Catat relasi', icon: 'users' },
    { key: 'learning', label: 'Belajar gaya', icon: 'bar-chart' },
    { key: 'cognitive', label: 'Berpikir dulu', icon: 'bot' },
    { key: 'evaluation', label: 'Nilai kualitas', icon: 'check-circle' },
    { key: 'initiative', label: 'Mulai ngobrol', icon: 'zap' },
    { key: 'selfLearn', label: 'Belajar mandiri', icon: 'refresh-cw' },
    { key: 'summaries', label: 'Ringkasan', icon: 'file-text' },
    { key: 'profiles', label: 'Profil anggota', icon: 'user' },
    { key: 'followUps', label: 'Tindak lanjut', icon: 'message-square' }
  ]

  const sessionFacts = $derived(
    SESSION_FACTS.map((fact) => ({
      ...fact,
      value:
        fact.key === 'connected'
          ? Boolean(app.session?.connected || status?.connection?.connected)
          : Boolean(app.session?.[fact.key])
    }))
  )

  function openChat(chatJid) {
    app.selectChat(chatJid)
    app.setView('groups')
  }

  function auditIcon(row) {
    const action = String(row.action || '')
    if (action.includes('session')) return 'plug'
    if (action.includes('persona')) return 'sparkles'
    if (action.includes('moderation') || action.includes('pending')) return 'shield'
    if (action.includes('message') || action.includes('sticker')) return 'send'
    if (action.includes('usage')) return 'zap'
    if (action.includes('forget')) return 'trash'
    return 'settings'
  }

  function actorLabel(actor) {
    return actor === 'dashboard-owner' ? 'Kamu' : actor || 'Sistem'
  }
</script>

<div class="page-stack fade-in">
  <section class="hero card">
    <div class="hero-copy">
      <span class="eyebrow hero-eyebrow">
        <Icon name="sparkles" size={13} /> Dashboard Celia
      </span>
      <h2>
        {status
          ? `${status.botName} ${status.paused ? 'sedang dijeda' : 'siap membantu'}`
          : 'Memuat kondisi Celia…'}
      </h2>
      <p class="hero-sub">
        {#if status}
          Mode <strong>{mode.label}</strong> · terakhir diperbarui {generatedLabel}
        {:else}
          Menghubungkan ke dashboard lokal…
        {/if}
      </p>

      <div class="hero-pills">
        <Badge
          tone={status?.connection?.connected ? 'success' : 'warning'}
          icon={status?.connection?.connected ? 'wifi' : 'wifi-off'}
        >
          {status?.connection?.connected ? 'WhatsApp tersambung' : 'WhatsApp belum tersambung'}
        </Badge>
        <Badge
          tone={status?.paused ? 'warning' : 'success'}
          icon={status?.paused ? 'pause' : 'play'}
        >
          {status ? (status.paused ? 'Celia dijeda' : 'Celia aktif') : 'Memuat'}
        </Badge>
        <Badge tone={mode.tone} icon="sliders">Mode {mode.label}</Badge>
        <Badge tone={pairingState.tone} icon={pairingState.icon}>
          Status: {pairingState.label}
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
          {status?.paused ? 'Lanjutkan Celia' : 'Jeda Celia'}
        </button>
        <button class="btn btn-ghost" onclick={() => app.setView('pairing')}>
          <Icon name="qr-code" size={15} /> Atur WhatsApp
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
  </section>

  <section class="stat-grid" aria-label="Ringkasan utama Celia">
    <StatCard
      label="Status Celia"
      icon={status?.paused ? 'pause' : 'play'}
      tone={status?.paused ? 'warning' : 'success'}
      value={status ? (status.paused ? 'Dijeda' : 'Aktif') : '—'}
      hint={status ? `Mode ${mode.label}` : 'Memuat status…'}
    >
      <button
        class="btn btn-sm {status?.paused ? 'btn-primary' : 'btn-secondary'}"
        onclick={() => app.togglePause()}
        disabled={app.busy || !status}
      >
        <Icon name={status?.paused ? 'play' : 'pause'} size={13} />
        {status?.paused ? 'Lanjutkan' : 'Jeda'}
      </button>
    </StatCard>

    <StatCard
      label="Pemakaian AI hari ini"
      icon="zap"
      tone="accent"
      value={formatNumber(totalTokens)}
      hint={usage
        ? `${formatNumber(usage.calls)} kali dipakai · ${usage.day || '—'}`
        : 'Belum ada data pemakaian.'}
    >
      <div class="stat-progress">
        <div class="progress">
          <span class="progress-fill tone-{budgetTone}" style:width={`${budgetBarPct}%`}></span>
        </div>
        <div class="between small muted progress-meta">
          <span>
            {budgetRawPct === null
              ? 'Batas harian belum diatur'
              : `${budgetRawPct}% dari batas harian`}
          </span>
          <span>{totalBudget > 0 ? formatCompact(totalBudget) : '—'}</span>
        </div>
      </div>
    </StatCard>

    <StatCard
      label="Menunggu Persetujuan"
      icon="inbox"
      tone={pendingCount > 0 ? 'warning' : 'neutral'}
      value={formatNumber(pendingCount)}
      hint={pendingCount > 0
        ? `${pendingCount} aksi menunggu keputusanmu`
        : 'Tidak ada yang perlu disetujui.'}
    >
      <button class="btn btn-sm btn-ghost" onclick={() => app.setView('approvals')}>
        Lihat daftar <Icon name="arrow-right" size={13} />
      </button>
    </StatCard>

    <StatCard
      label="Stiker"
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
        {#each (status?.stickers?.sets || []).slice(0, 3) as set, index (`${set}-${index}`)}
          <Badge tone="neutral">{set}</Badge>
        {:else}
          <span class="small muted">Belum ada set stiker.</span>
        {/each}
      </div>
    </StatCard>
  </section>

  <section class="card card-pad">
    <div class="card-head">
      <div>
        <h3 class="card-title">Mulai dari sini</h3>
        <p class="card-sub">Pilih hal yang mau kamu lakukan. Semua menu lain tetap ada di sidebar.</p>
      </div>
    </div>
    <div class="quick-links">
      <button class="quick-link" onclick={() => app.setView('groups')}>
        <span class="icon-box tone-accent"><Icon name="users" size={18} /></span>
        <span class="quick-link-copy">
          <strong>Atur Grup &amp; Chat</strong>
          <small>Pilih grup, lihat anggota, dan atur cara Celia menjawab.</small>
        </span>
        <Icon name="chevron-right" size={16} />
      </button>
      <button class="quick-link" onclick={() => app.setView('persona')}>
        <span class="icon-box tone-accent"><Icon name="sparkles" size={18} /></span>
        <span class="quick-link-copy">
          <strong>Ubah Kepribadian Celia</strong>
          <small>Atur profil, gaya bicara, contoh obrolan, dan perilakunya.</small>
        </span>
        <Icon name="chevron-right" size={16} />
      </button>
      <button class="quick-link" onclick={() => app.setView('messaging')}>
        <span class="icon-box tone-info"><Icon name="send" size={18} /></span>
        <span class="quick-link-copy">
          <strong>Kirim Pesan</strong>
          <small>Kirim teks atau stiker sebagai Celia ke grup atau chat.</small>
        </span>
        <Icon name="chevron-right" size={16} />
      </button>
      <button class="quick-link" onclick={() => app.setView('approvals')}>
        <span class="icon-box tone-warning"><Icon name="inbox" size={18} /></span>
        <span class="quick-link-copy">
          <strong>Perlu Persetujuan</strong>
          <small>Lihat aksi yang menunggu keputusanmu.</small>
        </span>
        <Icon name="chevron-right" size={16} />
      </button>
    </div>
  </section>

  <section class="card card-pad">
    <div class="card-head">
      <div>
        <h3 class="card-title">Kontrol cepat</h3>
        <p class="card-sub">Mode menentukan seberapa bebas Celia menjalankan aksinya.</p>
      </div>
      <Badge tone={mode.tone} icon="sliders">{mode.label}</Badge>
    </div>

    <div class="grid-2 quick-grid">
      <label class="field">
        <span class="field-label">Mode global</span>
        <select
          class="select"
          value={status?.mode || 'dry-run'}
          onchange={(event) => {
            const select = event.currentTarget
            const previous = status?.mode || 'dry-run'
            void app.setGlobalMode(select.value).then((result) => {
              if (!result) select.value = previous
            })
          }}
          disabled={app.busy || !status}
        >
          {#each MODES as item (item.value)}
            <option value={item.value}>{item.label}</option>
          {/each}
        </select>
        <span class="field-hint">{mode.description}</span>
      </label>

      <div class="quick-card">
        <p class="small muted">Status sekarang</p>
        <p class="quick-title">
          {status?.paused ? 'Celia sedang dijeda' : 'Celia aktif merespons'}
        </p>
        <p class="small muted">
          {status?.paused
            ? 'Semua balasan dan moderasi dihentikan sementara.'
            : 'Balasan mengikuti mode, aturan grup, dan persetujuan.'}
        </p>
        <button
          class="btn btn-sm {status?.paused ? 'btn-primary' : 'btn-secondary'}"
          onclick={() => app.togglePause()}
          disabled={app.busy || !status}
        >
          <Icon name={status?.paused ? 'play' : 'pause'} size={13} />
          {status?.paused ? 'Lanjutkan Celia' : 'Jeda Celia'}
        </button>
      </div>
    </div>
  </section>

  <div class="panel-grid">
    <section class="card card-pad span-7">
      <div class="card-head">
        <div>
          <h3 class="card-title">Grup &amp; chat siap dipakai</h3>
          <p class="card-sub">
            {knownChats.length} tempat tampil{#if hiddenGroupCount > 0}
              · {hiddenGroupCount} grup disembunyikan karena info belum lengkap{/if}.
          </p>
        </div>
        <button class="btn btn-sm btn-secondary" onclick={() => app.setView('groups')}>
          Atur grup
        </button>
      </div>

      {#if previewChats.length === 0}
        <EmptyState
          icon="users"
          title="Belum ada grup atau chat yang siap dipakai"
          description="Buka halaman Grup & Chat lalu klik Sinkronkan daftar grup agar nama dan jumlah anggota grup muncul."
        >
          <button class="btn btn-sm btn-primary" onclick={() => app.setView('groups')}>
            <Icon name="users" size={13} /> Buka Grup &amp; Chat
          </button>
        </EmptyState>
      {:else}
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Nama</th>
                <th>Jenis</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {#each previewChats as row (row.chatJid)}
                {const effective = $derived(row.effective || {})}
                {const rowMode = $derived(modeInfo(effective.mode || status?.mode || 'dry-run'))}
                <tr>
                  <td class="break">
                    <strong>{chatDisplayName(row)}</strong>
                    {#if row.isGroup && row.group}
                      <div class="small muted">
                        {row.group.participantCount} anggota · {row.group.adminCount} admin
                      </div>
                    {/if}
                  </td>
                  <td>
                    <Badge
                      tone={row.isGroup ? 'accent' : 'neutral'}
                      icon={row.isGroup ? 'users' : 'message-square'}
                    >
                      {row.isGroup ? 'Grup' : 'Chat pribadi'}
                    </Badge>
                  </td>
                  <td>
                    <div class="cluster">
                      <Badge tone={rowMode.tone} icon="sliders">{rowMode.label}</Badge>
                      {#if row.isGroup && row.group}
                        <Badge
                          tone={row.group.botIsAdmin ? 'success' : 'warning'}
                          icon={row.group.botIsAdmin ? 'shield-check' : 'alert-triangle'}
                        >
                          {row.group.botIsAdmin ? 'Bot admin' : 'Bot bukan admin'}
                        </Badge>
                      {/if}
                    </div>
                  </td>
                  <td>
                    <button class="btn btn-sm btn-secondary" onclick={() => openChat(row.chatJid)}>
                      Buka
                    </button>
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
        {#if knownChats.length > previewChats.length}
          <p class="small muted table-more">
            +{knownChats.length - previewChats.length} lainnya ada di halaman Grup &amp; Chat.
          </p>
        {/if}
      {/if}
    </section>

    <section class="card card-pad span-5">
      <div class="card-head">
        <div>
          <h3 class="card-title">Aktivitas terakhir</h3>
          <p class="card-sub">Kejadian terbaru di dashboard dan sistem.</p>
        </div>
        <button class="btn btn-sm btn-ghost" onclick={() => app.setView('audit')}>
          Lihat semua
        </button>
      </div>

      {#if recentAudit.length === 0}
        <EmptyState
          icon="file-text"
          title="Belum ada aktivitas"
          description="Aktivitas dari dashboard dan Celia akan muncul di sini."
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
                  {actorLabel(row.actor)}{#if row.detail} · {row.detail}{/if}
                </p>
              </div>
            </div>
          {/each}
        </div>
      {/if}
    </section>
  </div>

  <AdvancedSection
    title="Detail teknis Celia"
    description="Angka lengkap sesi, fitur, pemakaian AI, dan statistik. Tidak perlu dibuka untuk pemakaian sehari-hari."
  >
    <div class="advanced-stack">
      <div class="between">
        <div>
          <h4 class="adv-heading">Statistik Celia</h4>
          <p class="small muted">Angka agregat dari database lokal; tidak memuat isi pesan.</p>
        </div>
        <div class="cluster">
          <Badge tone="neutral" icon="clock">Uptime {formatUptime(status?.runtime?.uptimeSec)}</Badge>
          <Badge tone="neutral" icon="server">Node {status?.runtime?.nodeVersion || '—'}</Badge>
          <Badge tone="neutral" icon="activity">RAM {status?.runtime?.rssMb ?? '—'} MB</Badge>
        </div>
      </div>

      <div class="op-grid">
        {#each operationalCards as item (item.key)}
          <div class="op-item">
            <span class="icon-box tone-{item.tone}"><Icon name={item.icon} size={17} /></span>
            <div class="op-copy">
              <span class="op-value">{formatNumber(status?.operational?.[item.key] ?? 0)}</span>
              <span class="op-label">{item.label}</span>
            </div>
          </div>
        {/each}
      </div>

      <h4 class="adv-heading">Pemakaian AI hari ini</h4>
      <div class="budget-main">
        <div>
          <p class="budget-value">{formatNumber(totalTokens)}</p>
          <p class="small muted">
            {usage
              ? `dari ${totalBudget > 0 ? formatNumber(totalBudget) : 'tanpa'} token batas harian`
              : 'Menunggu data pemakaian…'}
          </p>
        </div>
        <Badge tone={budgetTone}>
          {budgetRawPct === null ? 'Tanpa batas' : `${budgetRawPct}% terpakai`}
        </Badge>
      </div>
      <div class="progress budget-bar">
        <span class="progress-fill tone-{budgetTone}" style:width={`${budgetBarPct}%`}></span>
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
        <span><i class="legend-dot prompt"></i> Input · {formatNumber(promptTokens)}</span>
        <span><i class="legend-dot completion"></i> Output · {formatNumber(completionTokens)}</span>
      </div>
      <dl class="budget-facts">
        <div>
          <dt>Kali dipakai</dt>
          <dd>{formatNumber(usage?.calls)}</dd>
        </div>
        <div>
          <dt>Batas per grup</dt>
          <dd>{groupBudget > 0 ? formatNumber(groupBudget) : 'Tidak dibatasi'}</dd>
        </div>
        <div>
          <dt>Tanggal</dt>
          <dd>{usage?.day || '—'}</dd>
        </div>
      </dl>
      <button
        class="btn btn-sm btn-danger-soft"
        onclick={() => app.resetAllUsage()}
        disabled={app.busy}
      >
        <Icon name="rotate-ccw" size={13} /> Reset pemakaian AI
      </button>

      <div class="panel-grid nested-panel">
        <section class="card card-pad span-4">
          <div class="card-head">
            <div>
              <h3 class="card-title">Sesi WhatsApp</h3>
              <p class="card-sub">Status sambungan WhatsApp Celia.</p>
            </div>
            <Badge
              tone={status?.session?.canLogout ? 'success' : status?.connection?.connected ? 'info' : 'warning'}
              icon={status?.connection?.connected ? 'wifi' : 'wifi-off'}
            >
              {status?.session?.canLogout
                ? 'Aktif & login'
                : status?.connection?.connected
                  ? 'Tersambung'
                  : 'Belum tersambung'}
            </Badge>
          </div>
          <dl class="mini-facts">
            {#each sessionFacts as fact (fact.key)}
              <div>
                <dt>{fact.label}</dt>
                <dd>{fact.value ? fact.trueLabel : fact.falseLabel}</dd>
              </div>
            {/each}
            <div>
              <dt>Akun WhatsApp</dt>
              <dd class="mono break">{status?.connection?.botJid || '—'}</dd>
            </div>
          </dl>
          <button class="btn btn-sm btn-secondary btn-block" onclick={() => app.setView('pairing')}>
            <Icon name="plug" size={14} /> Kelola WhatsApp
          </button>
        </section>

        <section class="card card-pad span-4">
          <div class="card-head">
            <div>
              <h3 class="card-title">Kepribadian aktif</h3>
              <p class="card-sub">Nilai utama yang sedang dipakai Celia.</p>
            </div>
            <Badge tone={status?.persona?.enabled ? 'success' : 'neutral'} icon="sparkles">
              {status?.persona?.enabled ? 'Aktif' : 'Nonaktif'}
            </Badge>
          </div>
          <dl class="mini-facts">
            <div><dt>Gaya identitas</dt><dd class="mono">{status?.persona?.identity || '—'}</dd></div>
            <div><dt>Nama owner</dt><dd>{status?.persona?.ownerName || '—'}</dd></div>
            <div><dt>Mode visi</dt><dd class="mono">{status?.persona?.vision || '—'}</dd></div>
            <div><dt>Peluang ikut chat</dt><dd>{formatRatio(status?.persona?.replyChance ?? 0)}</dd></div>
            <div><dt>Otonomi</dt><dd class="mono">{status?.persona?.autonomyLevel || '—'}</dd></div>
            <div>
              <dt>Konteks</dt>
              <dd>{status?.persona?.maxContextMessages || 0} pesan · {formatNumber(status?.persona?.maxContextChars)} karakter</dd>
            </div>
          </dl>
          <button class="btn btn-sm btn-primary btn-block" onclick={() => app.setView('persona')}>
            <Icon name="pen-line" size={14} /> Ubah kepribadian
          </button>
        </section>

        <section class="card card-pad span-4">
          <div class="card-head">
            <div>
              <h3 class="card-title">Fitur aktif</h3>
              <p class="card-sub">Fitur yang sedang menyala.</p>
            </div>
            <Badge tone="accent" icon="sliders">Fitur</Badge>
          </div>
          <div class="feature-grid">
            {#each featureItems as item (item.key)}
              {const active = $derived(Boolean(status?.features?.[item.key]))}
              <div class={['feature-item', active ? 'active' : 'inactive']}>
                <Icon name={item.icon} size={14} />
                <span>{item.label}</span>
                <Badge tone={active ? 'success' : 'neutral'} icon={active ? 'check' : 'x'}>
                  {active ? 'Nyala' : 'Mati'}
                </Badge>
              </div>
            {/each}
          </div>
        </section>
      </div>
    </div>
  </AdvancedSection>
</div>

<style>
  .hero {
    position: relative;
    display: flex;
    align-items: stretch;
    justify-content: space-between;
    gap: 24px;
    padding: clamp(20px, 3vw, 30px);
    overflow: hidden;
    background:
      radial-gradient(600px 280px at 88% 0%, rgba(168, 85, 247, 0.18), transparent 65%),
      radial-gradient(520px 260px at 12% 100%, rgba(124, 58, 237, 0.14), transparent 65%),
      var(--surface-1);
  }

  .hero-copy {
    position: relative;
    z-index: 1;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 12px;
    max-width: 820px;
  }

  .hero-eyebrow {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .hero h2 {
    font-size: clamp(23px, 3vw, 34px);
    font-weight: 740;
    line-height: 1.12;
    letter-spacing: -0.035em;
  }

  .hero-sub {
    color: var(--text-soft);
    font-size: 13.5px;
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

  .quick-links {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }

  .quick-link {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    padding: 12px 14px;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface-2);
    color: var(--text);
    text-align: left;
    transition:
      border-color 0.15s ease,
      background 0.15s ease;
  }

  .quick-link:hover {
    border-color: var(--border-strong);
    background: var(--surface-3);
  }

  .quick-link-copy {
    display: flex;
    flex-direction: column;
    gap: 2px;
    flex: 1 1 auto;
    min-width: 0;
  }

  .quick-link-copy strong {
    font-size: 13.5px;
    font-weight: 650;
  }

  .quick-link-copy small {
    color: var(--muted);
    font-size: 12px;
    line-height: 1.4;
  }

  .quick-link > :global(.icon) {
    color: var(--muted);
  }

  .stat-progress {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .progress-meta {
    font-size: 11.5px;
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
    border-radius: var(--radius-md);
    background: var(--surface-2);
  }

  .quick-title {
    font-size: 13.5px;
    font-weight: 660;
    color: var(--text);
    line-height: 1.35;
  }

  .budget-main {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 10px;
    margin: 10px 0;
  }

  .budget-value {
    font-size: clamp(24px, 2.5vw, 32px);
    font-weight: 720;
    letter-spacing: -0.035em;
    line-height: 1.1;
  }

  .budget-bar {
    margin-bottom: 14px;
  }

  .token-split {
    display: flex;
    height: 7px;
    border-radius: 999px;
    overflow: hidden;
    background: rgba(161, 161, 170, 0.14);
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
    background: linear-gradient(90deg, var(--accent-2), #d8b4fe);
  }

  .split-legend {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    margin-top: 8px;
    color: var(--muted);
    font-size: 11.5px;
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
    margin: 14px 0;
    padding: 12px;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface-2);
  }

  .budget-facts dt {
    color: var(--muted);
    font-size: 11px;
    line-height: 1.35;
  }

  .budget-facts dd {
    margin: 3px 0 0;
    color: var(--text);
    font-size: 12.5px;
    font-weight: 650;
    word-break: break-word;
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
    font-size: 13px;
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

  .advanced-stack {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .adv-heading {
    font-size: 13.5px;
    font-weight: 680;
    color: var(--text);
  }

  .op-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 10px;
  }

  .op-item {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 12px;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface-2);
    min-width: 0;
  }

  .op-item .icon-box {
    width: 34px;
    height: 34px;
    border-radius: var(--radius-md);
  }

  .op-copy {
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
  }

  .op-value {
    font-size: 17px;
    font-weight: 700;
    letter-spacing: -0.02em;
    color: var(--text);
    line-height: 1.15;
  }

  .op-label {
    color: var(--muted);
    font-size: 11.5px;
    line-height: 1.3;
  }

  .mini-facts {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
    margin: 0 0 14px;
  }

  .mini-facts > div {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 8px 10px;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface-2);
    min-width: 0;
  }

  .mini-facts dt {
    color: var(--muted);
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.02em;
  }

  .mini-facts dd {
    margin: 0;
    color: var(--text);
    font-size: 12.5px;
    line-height: 1.4;
  }

  .feature-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 7px;
  }

  .feature-item {
    display: flex;
    align-items: center;
    gap: 7px;
    padding: 7px 9px;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface-2);
    font-size: 12px;
    color: var(--text-soft);
  }

  .feature-item span {
    flex: 1 1 auto;
    min-width: 0;
  }

  .feature-item.active {
    border-color: rgba(168, 85, 247, 0.32);
  }

  .feature-item.inactive {
    opacity: 0.78;
  }

  .nested-panel {
    margin-top: 4px;
  }

  @media (max-width: 1280px) {
    .op-grid {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }

  @media (max-width: 1024px) {
    .quick-links {
      grid-template-columns: 1fr;
    }
  }

  @media (max-width: 720px) {
    .op-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .mini-facts,
    .feature-grid {
      grid-template-columns: 1fr;
    }
  }
</style>
