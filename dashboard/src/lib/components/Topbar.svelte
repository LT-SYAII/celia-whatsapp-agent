<script>
  import Icon from './Icon.svelte'
  import Badge from './Badge.svelte'
  import { NAV_GROUPS, getViewMeta, modeInfo } from '../navigation.js'

  let { app } = $props()

  const meta = $derived(getViewMeta(app.view))
  const groupLabel = $derived(
    NAV_GROUPS.find((group) => group.items.some((item) => item.id === app.view))?.label ||
      'Ikhtisar'
  )
  const mode = $derived(modeInfo(app.status?.mode || 'dry-run'))
</script>

<header class="topbar">
  <div class="topbar-left">
    <button
      class="btn btn-ghost btn-icon menu-btn"
      onclick={() => (app.sidebarOpen = true)}
      aria-label="Buka menu navigasi"
    >
      <Icon name="menu" size={20} />
    </button>
    <div class="titles">
      <div class="crumbs">
        <span class="eyebrow">{groupLabel}</span>
        <Icon name="chevron-right" size={11} />
        <span class="crumb-current">Dashboard Celia</span>
      </div>
      <h1>{meta.label}</h1>
      <p class="sub">{meta.description}</p>
    </div>
  </div>

  <div class="topbar-right">
    {#if app.status}
      <div class="status-pills">
        <Badge
          tone={app.status.connection?.connected ? 'success' : 'warning'}
          icon={app.status.connection?.connected ? 'wifi' : 'wifi-off'}
        >
          {app.status.connection?.connected
            ? 'WhatsApp tersambung'
            : 'WhatsApp belum tersambung'}
        </Badge>
        <Badge tone={mode.tone} icon="sliders">Mode {mode.label}</Badge>
      </div>
    {/if}

    <button
      class={['token-chip', !app.token && 'warn']}
      onclick={() => app.setView('settings')}
      title="Kelola token dashboard di Pengaturan"
    >
      <Icon name={app.token ? 'lock' : 'key'} size={14} />
      {app.token ? 'Token tersimpan' : 'Isi token'}
    </button>

    <button
      class="btn btn-secondary btn-icon"
      onclick={() => app.refresh()}
      disabled={app.loading || app.busy}
      aria-label="Muat ulang semua data"
      title="Muat ulang semua data"
    >
      {#if app.loading}
        <span class="spinner"></span>
      {:else}
        <Icon name="refresh-cw" size={17} />
      {/if}
    </button>
  </div>
</header>

<style>
  .topbar {
    position: sticky;
    top: 0;
    z-index: 30;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding: 14px clamp(16px, 2.2vw, 28px);
    background: var(--topbar-bg);
    border-bottom: 1px solid var(--border);
    backdrop-filter: blur(18px);
  }

  .topbar-left {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }

  .menu-btn {
    display: none;
  }

  .titles {
    min-width: 0;
  }

  .crumbs {
    display: flex;
    align-items: center;
    gap: 5px;
    color: var(--muted);
    font-size: 10.5px;
    line-height: 1.4;
  }

  .crumb-current {
    color: var(--muted);
  }

  .titles h1 {
    margin-top: 2px;
    font-size: clamp(20px, 2.1vw, 26px);
    font-weight: 720;
    line-height: 1.2;
  }

  .sub {
    margin-top: 3px;
    color: var(--muted);
    font-size: 12px;
    line-height: 1.45;
    max-width: 680px;
  }

  .topbar-right {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    flex-wrap: wrap;
    gap: 8px;
    flex: 0 0 auto;
  }

  .status-pills {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
  }

  .token-chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 34px;
    padding: 6px 10px;
    border: 1px solid var(--border);
    border-radius: 10px;
    background: var(--surface-3);
    color: var(--text-soft);
    font-size: 11.5px;
    font-weight: 600;
    white-space: nowrap;
    transition:
      border-color 0.15s ease,
      color 0.15s ease,
      background 0.15s ease;
  }

  .token-chip:hover {
    border-color: var(--border-strong);
    color: var(--text);
  }

  .token-chip.warn {
    border-color: rgba(251, 191, 36, 0.32);
    background: rgba(251, 191, 36, 0.08);
    color: var(--warning);
  }

  @media (max-width: 1024px) {
    .menu-btn {
      display: inline-flex;
    }
  }

  @media (max-width: 860px) {
    .status-pills {
      display: none;
    }

    .topbar {
      align-items: flex-start;
    }

    .sub {
      display: none;
    }
  }

  @media (max-width: 560px) {
    .topbar {
      flex-wrap: wrap;
      padding: 12px 16px;
    }

    .topbar-right {
      width: 100%;
      justify-content: flex-start;
    }

    .token-chip {
      margin-left: auto;
    }
  }
</style>
