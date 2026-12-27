<script>
  import Icon from '#lib/components/Icon.svelte'
  import Badge from '#lib/components/Badge.svelte'
  import EmptyState from '#lib/components/EmptyState.svelte'
  import {
    formatDateTimeUnix,
    formatNumber,
    formatRatio,
    formatUptime,
    isGroupJid,
    prettyJson,
    relativeSeconds
  } from '#lib/format.js'

  let { app } = $props()

  const diagnostics = $derived(app.diagnostics)
  const selectedChat = $derived(app.selectedChat)
  const diagJid = $derived(app.diagChat.trim())
  const diagIsGroup = $derived(isGroupJid(diagJid))
  const forgetReady = $derived(app.forgetConfirm.trim() === 'YA')

  const topics = $derived(diagnostics?.topics || [])
  const goals = $derived(diagnostics?.goals || [])
  const strategies = $derived(diagnostics?.strategies || [])
  const reflections = $derived(diagnostics?.reflections || [])
  const initiatives = $derived(diagnostics?.initiatives || [])
  const pending = $derived(diagnostics?.pending || [])
  const audit = $derived(diagnostics?.audit || [])
  const sessionFacts = [
    { key: 'connected', label: 'Terhubung' },
    { key: 'registered', label: 'Terdaftar' },
    { key: 'authenticated', label: 'Terautentikasi' },
    { key: 'hasCredentials', label: 'Kredensial' },
    { key: 'canLogout', label: 'Bisa logout' }
  ]

  function useSelectedChat() {
    if (selectedChat) app.diagChat = selectedChat
  }

  function submitDiagnostics(event) {
    event.preventDefault()
    void app.loadDiagnostics()
  }
</script>

<div class="page-stack fade-in">
  <section class="card card-pad">
    <div class="card-head">
      <div>
        <h3 class="card-title">Diagnostik chat</h3>
        <p class="card-sub">
          Muat state diri, topik, goals, strategi, refleksi, dan inisiatif yang tersimpan untuk
          satu JID chat.
        </p>
      </div>
      <Badge tone={diagJid ? (diagIsGroup ? 'accent' : 'neutral') : 'neutral'} icon="activity">
        {diagJid ? (diagIsGroup ? 'Grup' : 'Chat') : 'Belum dipilih'}
      </Badge>
    </div>

    <form class="diag-form" onsubmit={submitDiagnostics}>
      <label class="field grow">
        <span class="field-label">JID chat untuk diagnostik</span>
        <input
          class="input mono"
          bind:value={app.diagChat}
          placeholder="628xxx@s.whatsapp.net atau 123xxx@g.us"
          autocomplete="off"
        />
        <span class="field-hint">
          {#if selectedChat}
            Chat terpilih saat ini: <span class="mono">{selectedChat}</span>.
          {:else}
            Pilih chat di halaman Grup &amp; Chat atau tempel JID lengkap di sini.
          {/if}
        </span>
      </label>
      <div class="diag-buttons">
        <button
          class="btn btn-primary"
          type="submit"
          disabled={app.diagBusy || !diagJid}
        >
          {#if app.diagBusy}
            <span class="spinner"></span> Memuat…
          {:else}
            <Icon name="activity" size={15} /> Muat diagnostik
          {/if}
        </button>
        <button
          class="btn btn-ghost"
          type="button"
          onclick={useSelectedChat}
          disabled={!selectedChat || selectedChat === app.diagChat}
        >
          <Icon name="users" size={15} /> Pakai chat terpilih
        </button>
      </div>
    </form>
  </section>

  <section class="card card-pad">
    <div class="card-head">
      <div>
        <h3 class="card-title">Ringkasan sesi &amp; operasional</h3>
        <p class="card-sub">
          Status sesi WhatsApp, statistik database lokal, dan runtime bot saat ini.
        </p>
      </div>
      <div class="cluster">
        <Badge
          tone={app.status?.connection?.connected ? 'success' : 'warning'}
          icon={app.status?.connection?.connected ? 'wifi' : 'wifi-off'}
        >
          {app.status?.connection?.connected ? 'WA terhubung' : 'WA belum terhubung'}
        </Badge>
        <Badge tone="neutral" icon="clock">
          Uptime {formatUptime(app.status?.runtime?.uptimeSec)}
        </Badge>
        <Badge tone="neutral" icon="server">
          Node {app.status?.runtime?.nodeVersion || '—'} · {app.status?.runtime?.rssMb ?? '—'} MB
        </Badge>
      </div>
    </div>

    <div class="session-row">
      {#each sessionFacts as fact (fact.key)}
        {const active = $derived(Boolean(app.session?.[fact.key]))}
        <Badge tone={active ? 'success' : 'neutral'} icon={active ? 'check-circle' : 'circle'}>
          {fact.label}: {active ? 'Ya' : 'Tidak'}
        </Badge>
      {/each}
      <Badge tone="neutral" icon="bot">
        Generasi client: {app.status?.session?.clientGeneration ?? '—'}
      </Badge>
    </div>

    <dl class="diag-facts diag-facts-wide">
      <div><dt>Memori chat</dt><dd>{formatNumber(app.operational?.memories ?? 0)}</dd></div>
      <div><dt>Episode</dt><dd>{formatNumber(app.operational?.episodes ?? 0)}</dd></div>
      <div><dt>Profil anggota</dt><dd>{formatNumber(app.operational?.profiles ?? 0)}</dd></div>
      <div><dt>Goals aktif</dt><dd>{formatNumber(app.operational?.activeGoals ?? 0)}</dd></div>
      <div><dt>Refleksi</dt><dd>{formatNumber(app.operational?.reflections ?? 0)}</dd></div>
      <div><dt>Pengetahuan adaptif</dt><dd>{formatNumber(app.operational?.adaptiveKnowledge ?? 0)}</dd></div>
      <div><dt>Topik grup</dt><dd>{formatNumber(app.operational?.groupTopics ?? 0)}</dd></div>
      <div><dt>Pengingat pending</dt><dd>{formatNumber(app.operational?.pendingReminders ?? 0)}</dd></div>
      <div><dt>Strike aktif</dt><dd>{formatNumber(app.operational?.activeStrikes ?? 0)}</dd></div>
      <div><dt>Audit 24 jam</dt><dd>{formatNumber(app.operational?.auditActions24h ?? 0)}</dd></div>
    </dl>

    {#if diagJid && diagIsGroup}
      <div class="between group-hint">
        <span class="small muted">
          Info grup lengkap (peserta, peran, bot admin) untuk
          <span class="mono">{diagJid}</span> tersedia di halaman Grup &amp; Chat.
        </span>
        <button
          class="btn btn-sm btn-secondary"
          onclick={() => {
            app.selectChat(diagJid)
            app.setView('groups')
          }}
        >
          <Icon name="users" size={14} /> Buka info grup
        </button>
      </div>
    {/if}
  </section>

  {#if selectedChat}
    <section class="card card-pad">
      <div class="card-head">
        <div>
          <h3 class="card-title">Kontrol data chat terpilih</h3>
          <p class="card-sub">
            Aksi destruktif untuk <span class="mono">{selectedChat}</span>. Backend tetap
            memvalidasi konfirmasi dan mencatat audit.
          </p>
        </div>
        <Badge tone={isGroupJid(selectedChat) ? 'accent' : 'neutral'} icon="shield">
          {isGroupJid(selectedChat) ? 'Grup' : 'Non-grup'}
        </Badge>
      </div>

      <div class="danger-grid">
        <div class="danger-panel">
          <div class="cluster">
            <span class="icon-box tone-warning"><Icon name="rotate-ccw" size={18} /></span>
            <div>
              <p class="panel-title">Reset token chat ini</p>
              <p class="small muted">
                Mengosongkan penghitung pemakaian token untuk chat terpilih.
              </p>
            </div>
          </div>
          <button
            class="btn btn-secondary btn-sm"
            onclick={() => app.resetChatUsage()}
            disabled={app.busy}
          >
            <Icon name="zap" size={14} /> Reset token chat
          </button>
        </div>

        <div class="danger-panel danger-panel-strong">
          <div class="cluster">
            <span class="icon-box tone-danger"><Icon name="trash" size={18} /></span>
            <div>
              <p class="panel-title">Lupakan chat ini</p>
              <p class="small muted">
                Menghapus data chat, mood, dan konteks diskusi. Tidak bisa dibatalkan. Ketik
                <span class="mono">YA</span> untuk mengaktifkan.
              </p>
            </div>
          </div>
          <div class="forget-row">
            <label class="field grow">
              <span class="field-label">Konfirmasi</span>
              <input
                class="input mono {app.forgetConfirm && !forgetReady ? 'input-invalid' : ''}"
                bind:value={app.forgetConfirm}
                placeholder="YA"
                autocomplete="off"
                aria-label="Ketik YA untuk konfirmasi lupakan chat"
              />
              <span class={['field-hint', forgetReady && 'confirm-ok']}>
                {forgetReady
                  ? 'Konfirmasi valid. Tombol lupakan chat aktif.'
                  : 'Wajib ketik YA (huruf besar).'}
              </span>
            </label>
            <button
              class="btn btn-danger-soft"
              onclick={() => app.forgetSelectedChat()}
              disabled={app.busy || !forgetReady}
            >
              <Icon name="trash" size={15} /> Lupakan chat ini
            </button>
          </div>
        </div>
      </div>
    </section>
  {/if}

  {#if !diagnostics}
    <section class="card card-pad">
      <EmptyState
        icon="activity"
        title={app.diagBusy ? 'Memuat diagnostik…' : 'Belum ada diagnostik dimuat'}
        description={diagJid
          ? 'Tekan Muat diagnostik untuk mengambil data chat ini dari backend.'
          : 'Pilih chat atau masukkan JID lengkap, lalu muat diagnostik.'}
      >
        <button
          class="btn btn-sm btn-secondary"
          onclick={() => app.loadDiagnostics()}
          disabled={app.diagBusy || !diagJid}
        >
          <Icon name="activity" size={13} /> Muat diagnostik
        </button>
      </EmptyState>
    </section>
  {:else}
    <section class="card card-pad">
      <div class="card-head">
        <div>
          <h3 class="card-title">Ringkasan diagnostik</h3>
          <p class="card-sub mono break">{diagnostics.chatJid || diagJid}</p>
        </div>
        <div class="cluster">
          <Badge tone={pending.length > 0 ? 'warning' : 'success'} icon="inbox">
            {pending.length} pending
          </Badge>
          <Badge tone="neutral" icon="file-text">{audit.length} audit</Badge>
          <button
            class="btn btn-sm btn-ghost"
            onclick={() => app.loadDiagnostics()}
            disabled={app.diagBusy}
          >
            {#if app.diagBusy}
              <span class="spinner"></span>
            {:else}
              <Icon name="refresh-cw" size={14} />
            {/if}
            Muat ulang
          </button>
        </div>
      </div>
      <dl class="diag-facts">
        <div>
          <dt>Topik</dt>
          <dd>{topics.length}</dd>
        </div>
        <div>
          <dt>Goals</dt>
          <dd>{goals.length}</dd>
        </div>
        <div>
          <dt>Strategi</dt>
          <dd>{strategies.length}</dd>
        </div>
        <div>
          <dt>Refleksi</dt>
          <dd>{reflections.length}</dd>
        </div>
        <div>
          <dt>Inisiatif</dt>
          <dd>{initiatives.length}</dd>
        </div>
      </dl>
    </section>

    <div class="panel-grid">
      <section class="card card-pad span-6">
        <div class="card-head">
          <div>
            <h3 class="card-title">State diri</h3>
            <p class="card-sub">Snapshot state diri Celia untuk chat ini.</p>
          </div>
          <Badge tone="info" icon="bot">selfState</Badge>
        </div>
        {#if diagnostics.selfState}
          <pre class="code-block">{prettyJson(diagnostics.selfState)}</pre>
        {:else}
          <p class="small muted">Belum ada state diri tersimpan untuk chat ini.</p>
        {/if}
      </section>

      <section class="card card-pad span-6">
        <div class="card-head">
          <div>
            <h3 class="card-title">Inisiatif terakhir</h3>
            <p class="card-sub">Inisiatif sosial terakhir yang tercatat untuk chat ini.</p>
          </div>
          <Badge tone="accent" icon="sparkles">lastInitiative</Badge>
        </div>
        {#if diagnostics.lastInitiative}
          <pre class="code-block">{prettyJson(diagnostics.lastInitiative)}</pre>
        {:else}
          <p class="small muted">Belum ada inisiatif tercatat.</p>
        {/if}
      </section>

      <section class="card card-pad span-12">
        <div class="card-head">
          <div>
            <h3 class="card-title">Topik grup</h3>
            <p class="card-sub">Topik yang sedang dilacak beserta status dan keyakinan.</p>
          </div>
          <Badge tone="neutral" icon="message-square">{topics.length} topik</Badge>
        </div>
        {#if topics.length === 0}
          <p class="small muted">Belum ada topik tercatat.</p>
        {:else}
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Nama</th>
                  <th>Status</th>
                  <th>Keyakinan</th>
                  <th>Ringkasan</th>
                </tr>
              </thead>
              <tbody>
                {#each topics as topic, index (topic.name ? `${topic.name}-${index}` : index)}
                  <tr>
                    <td class="break"><strong>{topic.name || '—'}</strong></td>
                    <td><Badge tone="neutral">{topic.status || '—'}</Badge></td>
                    <td class="nowrap">{formatRatio(topic.confidence ?? 0)}</td>
                    <td class="break">{topic.summary || '—'}</td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
        {/if}
      </section>

      <section class="card card-pad span-12">
        <div class="card-head">
          <div>
            <h3 class="card-title">Tujuan aktif</h3>
            <p class="card-sub">Goals yang tersimpan untuk chat ini.</p>
          </div>
          <Badge tone="neutral" icon="check-circle">{goals.length} goals</Badge>
        </div>
        {#if goals.length === 0}
          <p class="small muted">Belum ada goals tersimpan.</p>
        {:else}
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Tipe</th>
                  <th>Deskripsi</th>
                  <th>Status</th>
                  <th>Kedaluwarsa</th>
                </tr>
              </thead>
              <tbody>
                {#each goals as goal (goal.id)}
                  <tr>
                    <td class="mono nowrap">#{goal.id}</td>
                    <td><Badge tone="info">{goal.goal_type || '—'}</Badge></td>
                    <td class="break">{goal.description || '—'}</td>
                    <td class="nowrap">{goal.status || '—'}</td>
                    <td class="nowrap" title={formatDateTimeUnix(goal.expires_at)}>
                      {goal.expires_at ? formatDateTimeUnix(goal.expires_at) : '—'}
                    </td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
        {/if}
      </section>

      <section class="card card-pad span-12">
        <div class="card-head">
          <div>
            <h3 class="card-title">Strategi otonom</h3>
            <p class="card-sub">Strategi yang dipelajari atau dijadwalkan untuk chat ini.</p>
          </div>
          <Badge tone="neutral" icon="bar-chart">{strategies.length} strategi</Badge>
        </div>
        {#if strategies.length === 0}
          <p class="small muted">Belum ada strategi tercatat.</p>
        {:else}
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Key</th>
                  <th>Status</th>
                  <th>Deskripsi</th>
                  <th>Alasan</th>
                </tr>
              </thead>
              <tbody>
                {#each strategies as strategy, index (`${strategy.strategy_key || 'strategy'}-${index}`)}
                  <tr>
                    <td class="mono break">{strategy.strategy_key || '—'}</td>
                    <td><Badge tone="neutral">{strategy.status || '—'}</Badge></td>
                    <td class="break">{strategy.description || '—'}</td>
                    <td class="break">{strategy.reason || '—'}</td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
        {/if}
      </section>

      <section class="card card-pad span-12">
        <div class="card-head">
          <div>
            <h3 class="card-title">Refleksi terakhir</h3>
            <p class="card-sub">Hasil refleksi aksi otonom terakhir untuk chat ini.</p>
          </div>
          <Badge tone="neutral" icon="rotate-ccw">{reflections.length} refleksi</Badge>
        </div>
        {#if reflections.length === 0}
          <p class="small muted">Belum ada refleksi tercatat.</p>
        {:else}
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Aksi</th>
                  <th>Sukses</th>
                  <th>Isu</th>
                  <th>Ringkasan</th>
                </tr>
              </thead>
              <tbody>
                {#each reflections as row (row.id)}
                  <tr>
                    <td class="mono nowrap">#{row.id}</td>
                    <td><Badge tone="info">{row.action || '—'}</Badge></td>
                    <td>
                      <Badge tone={row.success ? 'success' : 'danger'} icon={row.success ? 'check' : 'x'}>
                        {row.success ? 'Ya' : 'Tidak'}
                      </Badge>
                    </td>
                    <td class="break">
                      {(Array.isArray(row.issues) ? row.issues : []).join(', ') || '—'}
                    </td>
                    <td class="break">{row.summary || '—'}</td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
        {/if}
      </section>

      <section class="card card-pad span-6">
        <div class="card-head">
          <div>
            <h3 class="card-title">Daftar inisiatif</h3>
            <p class="card-sub">Data inisiatif sosial mentah dari backend.</p>
          </div>
          <Badge tone="neutral" icon="sparkles">{initiatives.length}</Badge>
        </div>
        {#if initiatives.length === 0}
          <p class="small muted">Belum ada inisiatif tersimpan.</p>
        {:else}
          <pre class="code-block">{prettyJson(initiatives)}</pre>
        {/if}
      </section>

      <section class="card card-pad span-6">
        <div class="card-head">
          <div>
            <h3 class="card-title">Pending &amp; audit chat</h3>
            <p class="card-sub">Approval dan audit terbaru yang terkait chat ini.</p>
          </div>
          <Badge tone={pending.length > 0 ? 'warning' : 'neutral'} icon="inbox">
            {pending.length} pending
          </Badge>
        </div>
        {#if pending.length > 0}
          <div class="stack-sm chat-lists">
            {#each pending as item (item.id)}
              <div class="mini-row">
                <Badge tone="warning" icon="inbox">#{item.id}</Badge>
                <span class="small break">
                  <span class="mono">{item.action}</span> → <span class="mono">{item.memberJid}</span>
                </span>
              </div>
            {/each}
          </div>
        {/if}
        {#if audit.length === 0}
          <p class="small muted">Belum ada audit untuk chat ini.</p>
        {:else}
          <div class="stack-sm chat-lists">
            {#each audit as row (row.id)}
              <div class="mini-row">
                <span class="small muted nowrap" title={formatDateTimeUnix(row.createdAt)}>
                  {relativeSeconds(row.createdAt)}
                </span>
                <span class="small break">
                  <strong>{row.action || '—'}</strong> · {row.actor || '—'}
                  {#if row.target} → <span class="mono">{row.target}</span>{/if}
                  {#if row.detail} · {row.detail}{/if}
                </span>
              </div>
            {/each}
          </div>
        {/if}
      </section>
    </div>
  {/if}
</div>

<style>
  .diag-form {
    display: flex;
    align-items: flex-start;
    gap: 12px;
    flex-wrap: wrap;
  }

  .diag-buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    padding-top: 25px;
  }

  .danger-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 14px;
  }

  .danger-panel {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 14px;
    padding: 14px;
    border: 1px solid var(--border);
    border-radius: 14px;
    background: rgba(161, 161, 170, 0.035);
  }

  .danger-panel-strong {
    border-color: rgba(248, 113, 113, 0.28);
    background: rgba(248, 113, 113, 0.055);
  }

  .panel-title {
    font-size: 13px;
    font-weight: 660;
    color: var(--text);
  }

  .forget-row {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    width: 100%;
    flex-wrap: wrap;
  }

  .forget-row .btn {
    margin-top: 25px;
  }

  .input-invalid {
    border-color: rgba(248, 113, 113, 0.5);
  }

  .confirm-ok {
    color: var(--success);
  }

  .session-row {
    display: flex;
    flex-wrap: wrap;
    gap: 7px;
    margin-bottom: 12px;
  }

  .diag-facts {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 10px;
    margin: 0;
  }

  .diag-facts-wide {
    grid-template-columns: repeat(5, minmax(0, 1fr));
  }

  .group-hint {
    margin-top: 14px;
    padding: 10px 12px;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface-2);
  }

  .diag-facts > div {
    padding: 11px 12px;
    border: 1px solid var(--border);
    border-radius: 12px;
    background: rgba(161, 161, 170, 0.035);
  }

  .diag-facts dt {
    color: var(--muted);
    font-size: 10.5px;
    font-weight: 650;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .diag-facts dd {
    margin: 3px 0 0;
    font-size: 19px;
    font-weight: 720;
    color: var(--text);
  }

  .chat-lists {
    gap: 8px;
    margin-bottom: 12px;
  }

  .chat-lists:last-child {
    margin-bottom: 0;
  }

  .mini-row {
    display: flex;
    align-items: flex-start;
    gap: 9px;
    padding: 8px 10px;
    border: 1px solid var(--border);
    border-radius: 10px;
    background: rgba(161, 161, 170, 0.03);
  }

  @media (max-width: 1024px) {
    .danger-grid {
      grid-template-columns: 1fr;
    }

    .diag-facts {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }

  @media (max-width: 720px) {
    .diag-buttons {
      padding-top: 0;
    }

    .forget-row .btn {
      margin-top: 0;
    }

    .diag-facts {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
</style>
