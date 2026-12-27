<script>
  import Icon from '#lib/components/Icon.svelte'
  import Badge from '#lib/components/Badge.svelte'
  import EmptyState from '#lib/components/EmptyState.svelte'
  import { modeInfo, moderationActionInfo } from '#lib/navigation.js'
  import { formatDateTimeUnix, relativeSeconds } from '#lib/format.js'

  let { app } = $props()

  const mode = $derived(modeInfo(app.status?.mode || 'dry-run'))
  const moderatorReady = $derived(app.status?.moderationService?.hasModerator !== false)
  const pending = $derived(app.pending)
</script>

<div class="page-stack fade-in">
  <section class="card card-pad">
    <div class="approval-head">
      <div class="head-main">
        <span class="icon-box tone-warning"><Icon name="inbox" size={22} /></span>
        <div>
          <div class="cluster title-row">
            <h2>Approval center</h2>
            <Badge tone={pending.length > 0 ? 'warning' : 'success'} icon="inbox">
              {pending.length} menunggu
            </Badge>
            <Badge tone={mode.tone} icon="sliders">Mode global: {mode.label}</Badge>
          </div>
          <p class="head-desc">
            Aksi moderasi yang menunggu persetujuan owner. Setujui untuk mengeksekusi lewat
            <span class="mono">Moderator</span> + <span class="mono">targetGuard</span>; tolak untuk
            membatalkan. Semua keputusan tercatat di audit log.
          </p>
        </div>
      </div>
      <button
        class="btn btn-secondary btn-sm"
        onclick={() => app.loadPending()}
        disabled={app.loading || app.busy}
      >
        {#if app.loading}
          <span class="spinner"></span>
        {:else}
          <Icon name="refresh-cw" size={14} />
        {/if}
        Muat ulang antrean
      </button>
    </div>

    {#if !moderatorReady}
      <div class="alert alert-warning head-alert">
        <Icon name="alert-triangle" size={16} />
        <span>
          Service <span class="mono">Moderator</span> tidak tersedia. Approval belum bisa dieksekusi
          sampai bot selesai inisialisasi.
        </span>
      </div>
    {/if}
  </section>

  {#if pending.length === 0}
    <section class="card card-pad">
      <EmptyState
        icon="inbox"
        title="Tidak ada aksi yang menunggu persetujuan"
        description={`Antrean approval kosong. Pada mode ${mode.label} (${mode.value}), ${mode.description.toLowerCase()}`}
      >
        <button
          class="btn btn-sm btn-ghost"
          onclick={() => app.loadPending()}
          disabled={app.loading}
        >
          <Icon name="refresh-cw" size={13} /> Muat ulang
        </button>
      </EmptyState>
    </section>
  {:else}
    <section class="card pending-card">
      <div class="table-wrap pending-table">
        <table class="data-table">
          <thead>
            <tr>
              <th>ID</th>
              <th>Grup</th>
              <th>Target</th>
              <th>Aksi</th>
              <th>Alasan</th>
              <th>Waktu</th>
              <th>Tindakan</th>
            </tr>
          </thead>
          <tbody>
            {#each pending as item (item.id)}
              {const action = $derived(moderationActionInfo(item.action))}
              {const groupInfo = $derived(app.groupInfoFor(item.groupJid))}
              <tr>
                <td class="mono nowrap">#{item.id}</td>
                <td class="break jid-cell">
                  <div class="mono">{item.groupJid}</div>
                  {#if groupInfo?.subject}
                    <div class="small muted">{groupInfo.subject}</div>
                  {/if}
                </td>
                <td class="mono break jid-cell">{item.memberJid}</td>
                <td>
                  <Badge tone={action.tone} icon={action.icon} title={action.description}>
                    {action.label}
                  </Badge>
                </td>
                <td class="break reason-cell">{item.reason || '—'}</td>
                <td class="nowrap">
                  <div class="time-main" title={formatDateTimeUnix(item.createdAt)}>
                    {relativeSeconds(item.createdAt)}
                  </div>
                  <div class="small muted">{formatDateTimeUnix(item.createdAt)}</div>
                </td>
                <td>
                  <div class="row-actions">
                    <button
                      class="btn btn-sm btn-primary"
                      onclick={() => app.approvePending(item.id)}
                      disabled={app.busy || !moderatorReady}
                    >
                      <Icon name="check" size={13} /> Setujui
                    </button>
                    <button
                      class="btn btn-sm btn-danger-soft"
                      onclick={() => app.rejectPending(item.id)}
                      disabled={app.busy || !moderatorReady}
                    >
                      <Icon name="x" size={13} /> Tolak
                    </button>
                  </div>
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    </section>
  {/if}
</div>

<style>
  .approval-head {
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

  .title-row h2 {
    font-size: 18px;
    font-weight: 710;
  }

  .head-desc {
    margin-top: 5px;
    color: var(--text-soft);
    font-size: 13px;
    line-height: 1.55;
    max-width: 760px;
  }

  .head-alert {
    margin-top: 14px;
  }

  .pending-card {
    overflow: hidden;
  }

  .pending-table {
    border: 0;
    border-radius: 0;
    background: transparent;
  }

  .jid-cell {
    max-width: 200px;
    min-width: 150px;
  }

  .reason-cell {
    max-width: 220px;
  }

  .time-main {
    color: var(--text-soft);
    font-size: 12.5px;
  }

  .row-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
</style>
