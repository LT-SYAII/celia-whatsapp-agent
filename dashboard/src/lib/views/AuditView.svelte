<script>
  import Icon from '#lib/components/Icon.svelte'
  import Badge from '#lib/components/Badge.svelte'
  import EmptyState from '#lib/components/EmptyState.svelte'
  import {
    actionCategory,
    actionLabel,
    actionTone
  } from '#lib/navigation.js'
  import {
    auditDetailFailed,
    formatChatTitle,
    formatDateTimeUnix,
    friendlyAuditDetail,
    makeAuditFilename,
    relativeSeconds
  } from '#lib/format.js'

  let { app } = $props()

  let query = $state('')
  let category = $state('all')
  let onlyFailed = $state(false)

  const rows = $derived(app.audit || [])
  const categories = $derived([
    { value: 'all', label: 'Semua' },
    { value: 'dashboard', label: 'Dashboard' },
    { value: 'session', label: 'Sesi WhatsApp' },
    { value: 'persona', label: 'Kepribadian' },
    { value: 'moderation', label: 'Moderasi' },
    { value: 'other', label: 'Sistem lain' }
  ])
  const filtered = $derived.by(() => {
    const term = query.trim().toLowerCase()
    return rows.filter((row) => {
      if (category !== 'all' && actionCategory(row.action) !== category) return false
      if (onlyFailed && !auditDetailFailed(row.detail)) return false
      if (!term) return true
      return [
        row.actor,
        row.action,
        actionLabel(row.action),
        row.target,
        row.detail,
        row.groupJid
      ]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(term))
    })
  })

  function exportAudit() {
    const payload = {
      exportedAt: new Date().toISOString(),
      limit: app.auditLimit,
      total: filtered.length,
      audit: filtered
    }
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json'
    })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = makeAuditFilename()
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    setTimeout(() => URL.revokeObjectURL(url), 0)
    app.notify('success', `${filtered.length} baris audit diekspor ke berkas JSON.`)
  }

  function changeLimit(event) {
    void app.setAuditLimit(event.currentTarget.value)
  }

  function resetFilters() {
    query = ''
    category = 'all'
    onlyFailed = false
  }

  function actorLabel(actor) {
    if (actor === 'dashboard-owner') return 'Kamu'
    if (!actor) return 'Sistem'
    return String(actor)
  }
</script>

<div class="page-stack fade-in">
  <section class="card card-pad">
    <div class="audit-head">
      <div class="head-main">
        <span class="icon-box tone-accent"><Icon name="file-text" size={22} /></span>
        <div>
          <div class="cluster title-row">
            <h2>Riwayat Aktivitas</h2>
            <Badge tone="neutral" icon="file-text">{rows.length} baris dimuat</Badge>
            {#if filtered.length !== rows.length}
              <Badge tone="accent" icon="filter">{filtered.length} setelah filter</Badge>
            {/if}
          </div>
          <p class="head-desc">
            Semua aksi yang dilakukan lewat dashboard atau sistem. Isinya sudah disensor aman dan
            tidak memuat API key, token, sesi, atau isi pesan.
          </p>
        </div>
      </div>
      <div class="cluster head-actions">
        <label class="limit-field">
          <span class="field-label">Batas</span>
          <select
            class="select select-sm"
            value={String(app.auditLimit)}
            onchange={changeLimit}
            disabled={app.loading}
            aria-label="Jumlah baris audit"
          >
            {#each [10, 25, 50, 100, 200] as limit (limit)}
              <option value={String(limit)}>{limit} baris</option>
            {/each}
          </select>
        </label>
        <button
          class="btn btn-secondary btn-sm"
          onclick={() => app.loadAudit()}
          disabled={app.loading || app.busy}
        >
          {#if app.loading}
            <span class="spinner"></span>
          {:else}
            <Icon name="refresh-cw" size={14} />
          {/if}
          Muat ulang
        </button>
        <button
          class="btn btn-primary btn-sm"
          onclick={exportAudit}
          disabled={filtered.length === 0}
        >
          <Icon name="download" size={14} /> Ekspor JSON
        </button>
      </div>
    </div>

    <div class="filters">
      <label class="field search-field">
        <span class="field-label">Cari</span>
        <div class="input-icon">
          <Icon name="search" size={15} />
          <input
            class="input"
            bind:value={query}
            placeholder="aktor, aksi, target, detail…"
            autocomplete="off"
          />
        </div>
      </label>

      <div class="field">
        <span class="field-label">Kategori</span>
        <div class="chip-row" role="group" aria-label="Filter kategori audit">
          {#each categories as item (item.value)}
            <button
              type="button"
              class={['chip', category === item.value && 'selected']}
              aria-pressed={category === item.value}
              onclick={() => (category = item.value)}
            >
              {item.label}
            </button>
          {/each}
        </div>
      </div>

      <div class="field">
        <span class="field-label">Status</span>
        <div class="chip-row">
          <button
            type="button"
            class={['chip', !onlyFailed && 'selected']}
            aria-pressed={!onlyFailed}
            onclick={() => (onlyFailed = false)}
          >
            Semua status
          </button>
          <button
            type="button"
            class={['chip', 'chip-danger', onlyFailed && 'selected']}
            aria-pressed={onlyFailed}
            onclick={() => (onlyFailed = true)}
          >
            <Icon name="alert-triangle" size={13} /> Hanya gagal
          </button>
        </div>
      </div>

      <button
        class="btn btn-sm btn-ghost reset-btn"
        onclick={resetFilters}
        disabled={!query && category === 'all' && !onlyFailed}
      >
        <Icon name="x" size={14} /> Reset filter
      </button>
    </div>
  </section>

  <section class="card audit-card">
    {#if rows.length === 0}
      <div class="pad-wrap">
        <EmptyState
          icon="file-text"
          title="Belum ada audit log"
          description="Aksi dashboard dan sistem akan muncul di sini setelah tercatat oleh backend."
        >
          <button
            class="btn btn-sm btn-ghost"
            onclick={() => app.loadAudit()}
            disabled={app.loading}
          >
            <Icon name="refresh-cw" size={13} /> Muat ulang
          </button>
        </EmptyState>
      </div>
    {:else if filtered.length === 0}
      <div class="pad-wrap">
        <EmptyState
          icon="search"
          title="Tidak ada baris yang cocok"
          description="Ubah kata kunci, kategori, atau status filter untuk melihat baris lain."
        >
          <button class="btn btn-sm btn-secondary" onclick={resetFilters}>
            <Icon name="x" size={13} /> Reset filter
          </button>
        </EmptyState>
      </div>
    {:else}
      <div class="table-wrap audit-table">
        <table class="data-table">
          <thead>
            <tr>
              <th>Waktu</th>
              <th>Pelaku</th>
              <th>Tindakan</th>
              <th>Tujuan</th>
              <th>Keterangan</th>
            </tr>
          </thead>
          <tbody>
            {#each filtered as row (row.id)}
              {const tone = $derived(actionTone(row.action, row.detail))}
              {const failed = $derived(auditDetailFailed(row.detail))}
              <tr>
                <td class="nowrap time-cell">
                  <div class="time-relative" title={formatDateTimeUnix(row.createdAt)}>
                    {relativeSeconds(row.createdAt)}
                  </div>
                  <div class="small muted">{formatDateTimeUnix(row.createdAt)}</div>
                </td>
                <td class="nowrap">
                  <span class="actor-chip">
                    <Icon name={row.actor === 'dashboard-owner' ? 'shield-check' : 'user'} size={12} />
                    {actorLabel(row.actor)}
                  </span>
                </td>
                <td>
                  <div class="cluster action-cell">
                    <Badge tone={tone} icon={failed ? 'alert-triangle' : 'check'} title={row.action}>
                      {actionLabel(row.action)}
                    </Badge>
                  </div>
                </td>
                <td class="break target-cell">
                  {#if row.target}
                    <span class="small">{formatChatTitle(row.target)}</span>
                  {/if}
                  {#if row.groupJid}
                    <div class="small muted break">
                      {app.groupInfoFor(row.groupJid)?.subject || 'Grup'}
                    </div>
                  {/if}
                  {#if !row.target && !row.groupJid}
                    <span class="small muted">—</span>
                  {/if}
                </td>
                <td class={['break', 'detail-cell', failed && 'failed-detail']}>
                  {friendlyAuditDetail(row.detail) || '—'}
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
  </section>
</div>

<style>
  .audit-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 18px;
    flex-wrap: wrap;
  }

  .head-main {
    display: flex;
    align-items: flex-start;
    gap: 14px;
    min-width: 0;
    flex: 1 1 440px;
  }

  .title-row h2 {
    font-size: 18px;
    font-weight: 710;
  }

  .head-desc {
    margin-top: 5px;
    color: var(--text-soft);
    font-size: 13px;
    line-height: 1.55;
    max-width: 720px;
  }

  .head-actions {
    align-items: flex-end;
    justify-content: flex-end;
  }

  .limit-field {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .select-sm {
    min-height: 32px;
    padding-top: 5px;
    padding-bottom: 5px;
    font-size: 12px;
    width: auto;
    min-width: 110px;
  }

  .filters {
    display: flex;
    align-items: flex-end;
    gap: 14px;
    flex-wrap: wrap;
    margin-top: 18px;
    padding-top: 16px;
    border-top: 1px solid var(--border);
  }

  .search-field {
    flex: 1 1 240px;
    max-width: 360px;
  }

  .chip-row {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-height: 32px;
    padding: 5px 10px;
    border: 1px solid var(--border);
    border-radius: 999px;
    background: rgba(161, 161, 170, 0.04);
    color: var(--text-soft);
    font-size: 12px;
    font-weight: 600;
    transition:
      border-color 0.15s ease,
      background 0.15s ease,
      color 0.15s ease;
  }

  .chip:hover {
    border-color: var(--border-strong);
    color: var(--text);
  }

  .chip.selected {
    border-color: rgba(168, 85, 247, 0.36);
    background: rgba(168, 85, 247, 0.11);
    color: var(--accent);
  }

  .chip-danger.selected {
    border-color: rgba(248, 113, 113, 0.42);
    background: rgba(248, 113, 113, 0.12);
    color: var(--danger);
  }

  .reset-btn {
    margin-left: auto;
  }

  .audit-card {
    overflow: hidden;
  }

  .pad-wrap {
    padding: 18px;
  }

  .audit-table {
    border: 0;
    border-radius: 0;
    background: transparent;
  }

  .time-cell {
    min-width: 120px;
  }

  .time-relative {
    font-size: 12.5px;
    font-weight: 600;
    color: var(--text);
  }

  .actor-chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    color: var(--text-soft);
    font-size: 12px;
    font-weight: 600;
  }

  .action-cell {
    gap: 5px;
    align-items: flex-start;
    max-width: 260px;
  }

  .target-cell {
    max-width: 230px;
    min-width: 130px;
  }

  .detail-cell {
    max-width: 320px;
    min-width: 160px;
    color: var(--text-soft);
  }

  .failed-detail {
    color: var(--danger);
    font-weight: 600;
  }

  @media (max-width: 720px) {
    .head-actions {
      justify-content: flex-start;
    }

    .reset-btn {
      margin-left: 0;
    }
  }
</style>
