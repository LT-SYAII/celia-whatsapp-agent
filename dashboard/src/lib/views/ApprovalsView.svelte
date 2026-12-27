<script>
  import Icon from '#lib/components/Icon.svelte'
  import Badge from '#lib/components/Badge.svelte'
  import EmptyState from '#lib/components/EmptyState.svelte'
  import { modeInfo, moderationActionInfo } from '#lib/navigation.js'
  import { formatDateTimeUnix, formatChatTitle, relativeSeconds } from '#lib/format.js'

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
            <h2>Aksi Menunggu Persetujuan</h2>
            <Badge tone={pending.length > 0 ? 'warning' : 'success'} icon="inbox">
              {pending.length} menunggu
            </Badge>
            <Badge tone={mode.tone} icon="sliders">Mode: {mode.label}</Badge>
          </div>
          <p class="head-desc">
            Celia menunggu izinmu sebelum menjalankan aksi di grup. Pilih <strong>Setujui</strong>
            untuk menjalankan atau <strong>Tolak</strong> untuk membatalkan.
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
        Muat ulang daftar
      </button>
    </div>

    {#if !moderatorReady}
      <div class="alert alert-warning head-alert">
        <Icon name="alert-triangle" size={16} />
        <span>
          Layanan moderasi belum siap. Aksi belum bisa dijalankan sampai bot selesai memuat data.
        </span>
      </div>
    {/if}
  </section>

  {#if pending.length === 0}
    <section class="card card-pad">
      <EmptyState
        icon="inbox"
        title="Tidak ada aksi yang menunggu"
        description="Kalau ada aksi yang butuh persetujuanmu, daftarnya akan muncul di sini."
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
              <th>Grup</th>
              <th>Anggota</th>
              <th>Tindakan</th>
              <th>Alasan</th>
              <th>Waktu</th>
              <th>Keputusan</th>
            </tr>
          </thead>
          <tbody>
            {#each pending as item (item.id)}
              {const action = $derived(moderationActionInfo(item.action))}
              {const groupInfo = $derived(app.groupInfoFor(item.groupJid))}
              <tr>
                <td class="break jid-cell">
                  <strong>
                    {groupInfo?.subject || 'Grup tanpa nama'}
                  </strong>
                  {#if groupInfo?.participantCount}
                    <div class="small muted">{groupInfo.participantCount} anggota</div>
                  {:else}
                    <div class="small muted">Info grup belum tersedia</div>
                  {/if}
                </td>
                <td class="break jid-cell">
                  <div>{formatChatTitle(item.memberJid)}</div>
                </td>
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
    max-width: 220px;
    min-width: 150px;
  }

  .reason-cell {
    max-width: 240px;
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
