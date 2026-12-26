<script>
  import Icon from './Icon.svelte'
  import Badge from './Badge.svelte'
  import { NAV_GROUPS } from '../navigation.js'
  import { formatNumber } from '../format.js'

  let { app } = $props()

  function badgeCount(item) {
    if (item.badgeKey === 'pending') return app.pending.length
    if (item.badgeKey === 'groups') return Number(app.status?.groups?.customSettingsCount || 0)
    return 0
  }
</script>

<aside class={['sidebar', app.sidebarOpen && 'open']} aria-label="Navigasi dashboard">
  <div class="brand">
    <div class="brand-mark">
      <Icon name="sparkles" size={20} />
    </div>
    <div class="brand-text">
      <span class="brand-name">Celia</span>
      <span class="brand-sub">Control Center</span>
    </div>
    <button
      class="btn btn-ghost btn-icon mobile-close"
      onclick={() => (app.sidebarOpen = false)}
      aria-label="Tutup menu navigasi"
    >
      <Icon name="x" size={18} />
    </button>
  </div>

  <div class="bot-card">
    <div class="bot-card-head">
      <span class="bot-name">{app.status?.botName || 'Celia'}</span>
      <Badge tone={app.status?.paused ? 'warning' : 'success'} dot>
        {app.status ? (app.status.paused ? 'Paused' : 'Aktif') : 'Memuat'}
      </Badge>
    </div>
    <div class="bot-meta">
      <span>
        <Icon
          name={app.status?.connection?.connected ? 'wifi' : 'wifi-off'}
          size={13}
        />
        {app.status?.connection?.connected ? 'WhatsApp terhubung' : 'WhatsApp belum terhubung'}
      </span>
      <span>
        <Icon name="sliders" size={13} />
        Mode {app.status?.mode || '—'}
      </span>
    </div>
  </div>

  <nav class="nav" aria-label="Menu utama">
    {#each NAV_GROUPS as group}
      <div class="nav-group">
        <p class="nav-label">{group.label}</p>
        <div class="nav-items">
          {#each group.items as item}
            {const count = $derived(badgeCount(item))}
            <button
              class={['nav-item', app.view === item.id && 'active']}
              onclick={() => app.setView(item.id)}
              aria-current={app.view === item.id ? 'page' : undefined}
              title={item.description}
            >
              <Icon name={item.icon} size={17} />
              <span class="nav-text">{item.label}</span>
              {#if count > 0}
                <span
                  class="nav-badge"
                  title={item.badgeKey === 'groups'
                    ? `${count} pengaturan custom`
                    : `${count} menunggu`}
                >
                  {formatNumber(count)}
                </span>
              {/if}
            </button>
          {/each}
        </div>
      </div>
    {/each}
  </nav>

  <div class="sidebar-foot">
    <div class="honesty">
      <Icon name="bot" size={14} />
      <span>Celia adalah AI, bukan manusia.</span>
    </div>
    <div class="foot-row">
      <button class="theme-btn" onclick={() => app.toggleTheme()} title="Ganti tema">
        <Icon name={app.theme === 'dark' ? 'sun' : 'moon'} size={14} />
        {app.theme === 'dark' ? 'Mode terang' : 'Mode gelap'}
      </button>
      <span class="version">v1.0</span>
    </div>
  </div>
</aside>

<style>
  .sidebar {
    position: fixed;
    inset: 0 auto 0 0;
    z-index: 40;
    display: flex;
    flex-direction: column;
    gap: 14px;
    width: var(--sidebar-width);
    padding: 18px 14px 14px;
    background: var(--sidebar-bg);
    border-right: 1px solid var(--border);
    backdrop-filter: blur(18px);
    overflow-y: auto;
    transition: transform 0.28s var(--ease);
  }

  .brand {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 2px 6px 4px;
  }

  .brand-mark {
    display: grid;
    place-items: center;
    width: 38px;
    height: 38px;
    border-radius: 12px;
    background: linear-gradient(135deg, #34d399, #22d3ee 55%, #818cf8);
    color: #04131a;
    box-shadow: 0 12px 28px -14px rgba(45, 212, 191, 0.85);
    flex: 0 0 auto;
  }

  .brand-text {
    display: flex;
    flex-direction: column;
    line-height: 1.15;
    min-width: 0;
  }

  .brand-name {
    font-size: 16px;
    font-weight: 750;
    letter-spacing: -0.02em;
    color: var(--text);
  }

  .brand-sub {
    font-size: 10.5px;
    font-weight: 600;
    letter-spacing: 0.09em;
    text-transform: uppercase;
    color: var(--muted);
  }

  .mobile-close {
    display: none;
    margin-left: auto;
  }

  .bot-card {
    display: flex;
    flex-direction: column;
    gap: 9px;
    padding: 12px;
    border: 1px solid var(--border);
    border-radius: 15px;
    background: linear-gradient(
      145deg,
      rgba(94, 234, 212, 0.08),
      rgba(129, 140, 248, 0.07)
    );
  }

  .bot-card-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .bot-name {
    font-size: 13px;
    font-weight: 700;
    color: var(--text);
  }

  .bot-meta {
    display: flex;
    flex-direction: column;
    gap: 5px;
    font-size: 11.5px;
    color: var(--muted);
  }

  .bot-meta span {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .nav {
    display: flex;
    flex-direction: column;
    gap: 14px;
    flex: 1 1 auto;
  }

  .nav-group {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .nav-label {
    padding: 0 10px;
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--muted);
  }

  .nav-items {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .nav-item {
    position: relative;
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    min-height: 38px;
    padding: 8px 10px;
    border: 1px solid transparent;
    border-radius: 11px;
    background: transparent;
    color: var(--text-soft);
    font-size: 13px;
    font-weight: 560;
    text-align: left;
    transition:
      background 0.15s ease,
      border-color 0.15s ease,
      color 0.15s ease;
  }

  .nav-item:hover {
    background: var(--surface-3);
    color: var(--text);
  }

  .nav-item.active {
    background: linear-gradient(
      135deg,
      rgba(45, 212, 191, 0.16),
      rgba(129, 140, 248, 0.12)
    );
    border-color: rgba(94, 234, 212, 0.24);
    color: var(--text);
    font-weight: 650;
  }

  .nav-item.active::before {
    content: '';
    position: absolute;
    left: -14px;
    top: 50%;
    width: 3px;
    height: 18px;
    border-radius: 0 4px 4px 0;
    background: var(--accent);
    transform: translateY(-50%);
  }

  .nav-text {
    flex: 1 1 auto;
    min-width: 0;
  }

  .nav-badge {
    display: inline-grid;
    place-items: center;
    min-width: 20px;
    height: 20px;
    padding: 0 6px;
    border-radius: 999px;
    background: rgba(94, 234, 212, 0.14);
    color: var(--accent);
    font-size: 10.5px;
    font-weight: 700;
  }

  .sidebar-foot {
    display: flex;
    flex-direction: column;
    gap: 9px;
    padding-top: 12px;
    border-top: 1px solid var(--border);
  }

  .honesty {
    display: flex;
    align-items: center;
    gap: 7px;
    padding: 0 4px;
    color: var(--muted);
    font-size: 11px;
    line-height: 1.4;
  }

  .foot-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .theme-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 32px;
    padding: 6px 9px;
    border: 1px solid var(--border);
    border-radius: 9px;
    background: var(--surface-3);
    color: var(--text-soft);
    font-size: 11.5px;
    font-weight: 600;
  }

  .theme-btn:hover {
    border-color: var(--border-strong);
    color: var(--text);
  }

  .version {
    color: var(--muted);
    font-size: 10.5px;
    font-family: var(--font-mono);
  }

  @media (max-width: 1024px) {
    .sidebar {
      transform: translateX(-105%);
      box-shadow: var(--shadow-pop);
    }

    .sidebar.open {
      transform: translateX(0);
    }

    .mobile-close {
      display: inline-flex;
    }
  }
</style>
