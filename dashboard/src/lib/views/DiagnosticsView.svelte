<script>
  import Icon from '#lib/components/Icon.svelte'
  import Badge from '#lib/components/Badge.svelte'
  import EmptyState from '#lib/components/EmptyState.svelte'
  import AdvancedSection from '#lib/components/AdvancedSection.svelte'
  import {
    chatDisplayName,
    formatChatTitle,
    formatDateTimeUnix,
    formatNumber,
    formatRatio,
    formatUptime,
    friendlyAuditDetail,
    isGroupJid,
    prettyJson,
    relativeSeconds
  } from '#lib/format.js'

  let { app } = $props()

  const diagnostics = $derived(app.diagnostics)
  const selectedChat = $derived(app.selectedChat)
  const visibleChats = $derived(app.visibleChats || [])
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
    { key: 'connected', label: 'WhatsApp tersambung' },
    { key: 'registered', label: 'Sudah terdaftar' },
    { key: 'authenticated', label: 'Sudah login' },
    { key: 'hasCredentials', label: 'Sesi tersimpan' },
    { key: 'canLogout', label: 'Bisa logout' }
  ]

  const diagLabel = $derived.by(() => {
    if (!diagJid) return 'Belum ada chat dipilih'
    const row = visibleChats.find((item) => item.chatJid === diagJid)
    if (row) return chatDisplayName(row)
    return formatChatTitle(diagJid)
  })

  function chooseChat(event) {
    app.diagChat = event.currentTarget.value
    if (app.diagChat) void app.loadDiagnostics()
  }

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
        <h3 class="card-title">Pilih chat yang mau dicek</h3>
        <p class="card-sub">
          Lihat apa yang Celia ingat, pelajari, dan pikirkan untuk satu chat. Bagian ini untuk
          pengecekan lanjutan, jadi cukup dibuka kalau perlu.
        </p>
      </div>
      <Badge tone={diagJid ? (diagIsGroup ? 'accent' : 'neutral') : 'neutral'} icon="activity">
        {diagJid ? (diagIsGroup ? 'Grup' : 'Chat pribadi') : 'Belum dipilih'}
      </Badge>
    </div>

    <form class="diag-form" onsubmit={submitDiagnostics}>
      <label class="field grow">
        <span class="field-label">Chat</span>
        <select class="select" value={app.diagChat} onchange={chooseChat}>
          <option value="">— pilih chat —</option>
          {#if visibleChats.length > 0}
            <optgroup label={`Grup (${visibleChats.filter((row) => row.isGroup).length})`}>
              {#each visibleChats.filter((row) => row.isGroup) as row (row.chatJid)}
                <option value={row.chatJid}>
                  {chatDisplayName(row)} · {row.group.participantCount} anggota
                </option>
              {/each}
            </optgroup>
            <optgroup label={`Chat pribadi (${visibleChats.filter((row) => !row.isGroup).length})`}>
              {#each visibleChats.filter((row) => !row.isGroup) as row (row.chatJid)}
                <option value={row.chatJid}>{chatDisplayName(row)}</option>
              {/each}
            </optgroup>
          {/if}
        </select>
        <span class="field-hint">
          {#if visibleChats.length === 0}
            Belum ada chat yang bisa dipilih. Buka Grup &amp; Chat lalu klik Sinkronkan daftar grup.
          {:else}
            Daftar hanya menampilkan grup dengan informasi lengkap dan chat pribadi yang dikenal.
          {/if}
        </span>
      </label>
      <div class="diag-buttons">
        <button class="btn btn-primary" type="submit" disabled={app.diagBusy || !diagJid}>
          {#if app.diagBusy}
            <span class="spinner"></span> Memuat…
          {:else}
            <Icon name="activity" size={15} /> Muat catatan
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

    <AdvancedSection
      title="Pakai ID chat manual"
      description="Untuk keperluan teknis bila chat tidak ada di daftar."
    >
      <label class="field">
        <span class="field-label">ID chat (JID)</span>
        <input
          class="input mono"
          bind:value={app.diagChat}
          placeholder="628xxx@s.whatsapp.net atau 123xxx@g.us"
          autocomplete="off"
        />
        <span class="field-hint">Contoh format: 6281234567890@s.whatsapp.net atau 123456789@g.us.</span>
      </label>
    </AdvancedSection>
  </section>

  {#if !diagnostics}
    <section class="card card-pad">
      <EmptyState
        icon="activity"
        title={app.diagBusy ? 'Memuat catatan…' : 'Belum ada catatan dimuat'}
        description={diagJid
          ? 'Tekan Muat catatan untuk mengambil data chat ini.'
          : 'Pilih chat di atas terlebih dahulu, lalu tekan Muat catatan.'}
      >
        <button
          class="btn btn-sm btn-secondary"
          onclick={() => app.loadDiagnostics()}
          disabled={app.diagBusy || !diagJid}
        >
          <Icon name="activity" size={13} /> Muat catatan
        </button>
      </EmptyState>
    </section>
  {:else}
    <section class="card card-pad">
      <div class="card-head">
        <div>
          <h3 class="card-title">Ringkasan chat ini</h3>
          <p class="card-sub">{diagLabel}</p>
        </div>
        <div class="cluster">
          <Badge tone={pending.length > 0 ? 'warning' : 'success'} icon="inbox">
            {pending.length} menunggu persetujuan
          </Badge>
          <Badge tone="neutral" icon="file-text">{audit.length} catatan aktivitas</Badge>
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
        <div><dt>Topik</dt><dd>{topics.length}</dd></div>
        <div><dt>Tujuan</dt><dd>{goals.length}</dd></div>
        <div><dt>Strategi</dt><dd>{strategies.length}</dd></div>
        <div><dt>Refleksi</dt><dd>{reflections.length}</dd></div>
        <div><dt>Inisiatif</dt><dd>{initiatives.length}</dd></div>
      </dl>
    </section>

    <section class="card card-pad">
      <div class="card-head">
        <div>
          <h3 class="card-title">Topik yang dibahas</h3>
          <p class="card-sub">Topik yang sedang diikuti Celia di chat ini.</p>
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
                <th>Topik</th>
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

    <section class="card card-pad">
      <div class="card-head">
        <div>
          <h3 class="card-title">Tujuan aktif</h3>
          <p class="card-sub">Hal yang sedang Celia ingat untuk dilakukan di chat ini.</p>
        </div>
        <Badge tone="neutral" icon="check-circle">{goals.length} tujuan</Badge>
      </div>
      {#if goals.length === 0}
        <p class="small muted">Belum ada tujuan tersimpan.</p>
      {:else}
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>Tipe</th>
                <th>Deskripsi</th>
                <th>Status</th>
                <th>Berakhir</th>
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

    <AdvancedSection
      title="Detail lanjutan chat ini"
      description="Kondisi diri, strategi belajar, refleksi, inisiatif, persetujuan, dan riwayat chat."
    >
      <div class="panel-grid">
        <section class="card card-pad span-6">
          <div class="card-head">
            <div>
              <h3 class="card-title">Kondisi Celia di chat ini</h3>
              <p class="card-sub">Data teknis state diri untuk chat ini.</p>
            </div>
            <Badge tone="info" icon="bot">Teknis</Badge>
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
              <p class="card-sub">Percakapan yang terakhir dimulai Celia sendiri.</p>
            </div>
            <Badge tone="accent" icon="sparkles">Inisiatif</Badge>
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
              <h3 class="card-title">Strategi belajar</h3>
              <p class="card-sub">Cara yang dipelajari Celia untuk membalas lebih baik.</p>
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
                    <th>Kode</th>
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
              <p class="card-sub">Hasil penilaian Celia terhadap aksinya sendiri.</p>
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
                    <th>Berhasil</th>
                    <th>Masalah</th>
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
              <p class="card-sub">Data inisiatif sosial yang tersimpan.</p>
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
              <h3 class="card-title">Persetujuan &amp; aktivitas chat ini</h3>
              <p class="card-sub">Antrean persetujuan dan riwayat terbaru untuk chat ini.</p>
            </div>
            <Badge tone={pending.length > 0 ? 'warning' : 'neutral'} icon="inbox">
              {pending.length} menunggu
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
            <p class="small muted">Belum ada aktivitas untuk chat ini.</p>
          {:else}
            <div class="stack-sm chat-lists">
              {#each audit as row (row.id)}
                <div class="mini-row">
                  <span class="small muted nowrap" title={formatDateTimeUnix(row.createdAt)}>
                    {relativeSeconds(row.createdAt)}
                  </span>
                  <span class="small break">
                    <strong>{row.action || '—'}</strong>{#if friendlyAuditDetail(row.detail)}{' · '}{friendlyAuditDetail(row.detail)}{/if}
                  </span>
                </div>
              {/each}
            </div>
          {/if}
        </section>
      </div>
    </AdvancedSection>

    <AdvancedSection
      title="Status teknis Celia"
      description="Status sesi WhatsApp, statistik database lokal, dan runtime bot saat ini."
    >
      <div class="between session-top">
        <div class="cluster">
          <Badge
            tone={app.status?.connection?.connected ? 'success' : 'warning'}
            icon={app.status?.connection?.connected ? 'wifi' : 'wifi-off'}
          >
            {app.status?.connection?.connected ? 'WhatsApp tersambung' : 'WhatsApp belum tersambung'}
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
        <div><dt>Pesan tersimpan</dt><dd>{formatNumber(app.operational?.memories ?? 0)}</dd></div>
        <div><dt>Kenangan peristiwa</dt><dd>{formatNumber(app.operational?.episodes ?? 0)}</dd></div>
        <div><dt>Profil anggota</dt><dd>{formatNumber(app.operational?.profiles ?? 0)}</dd></div>
        <div><dt>Tujuan aktif</dt><dd>{formatNumber(app.operational?.activeGoals ?? 0)}</dd></div>
        <div><dt>Refleksi</dt><dd>{formatNumber(app.operational?.reflections ?? 0)}</dd></div>
        <div><dt>Catatan belajar</dt><dd>{formatNumber(app.operational?.adaptiveKnowledge ?? 0)}</dd></div>
        <div><dt>Topik grup</dt><dd>{formatNumber(app.operational?.groupTopics ?? 0)}</dd></div>
        <div><dt>Pengingat aktif</dt><dd>{formatNumber(app.operational?.pendingReminders ?? 0)}</dd></div>
        <div><dt>Peringatan aktif</dt><dd>{formatNumber(app.operational?.activeStrikes ?? 0)}</dd></div>
        <div><dt>Catatan 24 jam</dt><dd>{formatNumber(app.operational?.auditActions24h ?? 0)}</dd></div>
      </dl>

      {#if diagJid && diagIsGroup}
        <div class="between group-hint">
          <span class="small muted">
            Info lengkap grup <strong>{diagLabel}</strong> ada di halaman Grup &amp; Chat.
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
    </AdvancedSection>

    {#if selectedChat}
      <AdvancedSection
        title="Hati-hati: reset atau hapus data chat terpilih"
        description={`Aksi di bagian ini memengaruhi ${app.selectedChatLabel}. Tidak bisa dibatalkan.`}
      >
        <div class="danger-grid">
          <div class="danger-panel">
            <div class="cluster">
              <span class="icon-box tone-warning"><Icon name="rotate-ccw" size={18} /></span>
              <div>
                <p class="panel-title">Reset pemakaian AI chat ini</p>
                <p class="small muted">
                  Mengosongkan penghitung pemakaian AI untuk chat terpilih.
                </p>
              </div>
            </div>
            <button
              class="btn btn-secondary btn-sm"
              onclick={() => app.resetChatUsage()}
              disabled={app.busy}
            >
              <Icon name="zap" size={14} /> Reset pemakaian AI
            </button>
          </div>

          <div class="danger-panel danger-panel-strong">
            <div class="cluster">
              <span class="icon-box tone-danger"><Icon name="trash" size={18} /></span>
              <div>
                <p class="panel-title">Lupakan chat ini</p>
                <p class="small muted">
                  Menghapus data chat, mood, dan konteks diskusi. Tidak bisa dibatalkan. Ketik
                  YA untuk mengaktifkan.
                </p>
              </div>
            </div>
            <div class="forget-row">
              <label class="field grow">
                <span class="field-label">Konfirmasi</span>
                <input
                  class="input {app.forgetConfirm && !forgetReady ? 'input-invalid' : ''}"
                  bind:value={app.forgetConfirm}
                  placeholder="YA"
                  autocomplete="off"
                  aria-label="Ketik YA untuk konfirmasi lupakan chat"
                />
                <span class={['field-hint', forgetReady && 'confirm-ok']}>
                  {forgetReady
                    ? 'Konfirmasi sudah benar.'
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
      </AdvancedSection>
    {/if}
  {/if}
</div>

<style>
  .diag-form {
    display: flex;
    align-items: flex-start;
    gap: 12px;
    flex-wrap: wrap;
    margin-bottom: 16px;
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
    border-radius: var(--radius-md);
    background: var(--surface-2);
  }

  .danger-panel-strong {
    border-color: rgba(248, 113, 113, 0.28);
    background: rgba(248, 113, 113, 0.055);
  }

  .panel-title {
    font-size: 13.5px;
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

  .session-top {
    margin-bottom: 10px;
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
    border-radius: var(--radius-md);
    background: var(--surface-2);
  }

  .diag-facts dt {
    color: var(--muted);
    font-size: 11px;
    font-weight: 650;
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
    border-radius: var(--radius-md);
    background: var(--surface-2);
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
