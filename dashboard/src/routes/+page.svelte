<script>
  import { onMount } from 'svelte'
  import { DashboardState } from '#lib/dashboard.svelte.js'
  import Sidebar from '#lib/components/Sidebar.svelte'
  import Topbar from '#lib/components/Topbar.svelte'
  import ToastStack from '#lib/components/ToastStack.svelte'
  import ConfirmDialog from '#lib/components/ConfirmDialog.svelte'
  import OverviewView from '#lib/views/OverviewView.svelte'
  import PairingView from '#lib/views/PairingView.svelte'
  import GroupsView from '#lib/views/GroupsView.svelte'
  import ApprovalsView from '#lib/views/ApprovalsView.svelte'
  import ModerationView from '#lib/views/ModerationView.svelte'
  import MessagingView from '#lib/views/MessagingView.svelte'
  import DiagnosticsView from '#lib/views/DiagnosticsView.svelte'
  import PersonaView from '#lib/views/PersonaView.svelte'
  import AuditView from '#lib/views/AuditView.svelte'
  import SettingsView from '#lib/views/SettingsView.svelte'

  const app = new DashboardState()

  onMount(() => {
    void app.init()
    return () => app.destroy()
  })
</script>

<svelte:head>
  <title>Celia Control Center</title>
  <meta
    name="description"
    content="Dashboard lokal untuk mengelola Celia, asisten AI WhatsApp: pairing, grup, moderasi, dan audit."
  />
</svelte:head>

<a class="skip-link" href="#main-content">Lewati ke konten utama</a>

<div class="app-shell">
  <Sidebar {app} />

  {#if app.sidebarOpen}
    <button
      type="button"
      class="sidebar-scrim"
      aria-label="Tutup menu navigasi"
      onclick={() => (app.sidebarOpen = false)}
    ></button>
  {/if}

  <div class="app-main">
    <Topbar {app} />

    <main id="main-content" class="content" tabindex="-1">
      {#if app.loadError}
        <div class="alert alert-danger load-alert" role="alert">
          <span class="icon-box tone-danger load-icon">
            <span class="icon-svg-wrap" aria-hidden="true">!</span>
          </span>
          <div class="grow">
            <strong>Sebagian data gagal dimuat</strong>
            <p class="break">{app.loadError}</p>
          </div>
          <div class="cluster load-actions">
            <button
              class="btn btn-sm btn-secondary"
              onclick={() => app.refresh()}
              disabled={app.loading || app.busy}
            >
              Coba lagi
            </button>
            <button
              class="btn btn-sm btn-ghost"
              onclick={() => app.dismissLoadError()}
              aria-label="Tutup pesan error"
            >
              Tutup
            </button>
          </div>
        </div>
      {/if}

      {#if app.view === 'overview'}
        <OverviewView {app} />
      {:else if app.view === 'pairing'}
        <PairingView {app} />
      {:else if app.view === 'groups'}
        <GroupsView {app} />
      {:else if app.view === 'approvals'}
        <ApprovalsView {app} />
      {:else if app.view === 'moderation'}
        <ModerationView {app} />
      {:else if app.view === 'messaging'}
        <MessagingView {app} />
      {:else if app.view === 'diagnostics'}
        <DiagnosticsView {app} />
      {:else if app.view === 'persona'}
        <PersonaView {app} />
      {:else if app.view === 'audit'}
        <AuditView {app} />
      {:else if app.view === 'settings'}
        <SettingsView {app} />
      {/if}
    </main>
  </div>
</div>

<ToastStack {app} />
<ConfirmDialog {app} />

<style>
  .app-shell {
    min-height: 100vh;
  }

  .app-main {
    display: flex;
    flex-direction: column;
    min-height: 100vh;
    margin-left: var(--sidebar-width);
  }

  .content {
    width: 100%;
    max-width: 1520px;
    margin: 0 auto;
    padding: clamp(18px, 2.4vw, 30px) clamp(16px, 2.4vw, 30px) 48px;
    outline: none;
  }

  .sidebar-scrim {
    position: fixed;
    inset: 0;
    z-index: 35;
    border: 0;
    padding: 0;
    background: rgba(9, 9, 11, 0.7);
    backdrop-filter: blur(2px);
    cursor: pointer;
  }

  .load-alert {
    align-items: flex-start;
    margin-bottom: 18px;
  }

  .load-icon {
    width: 28px;
    height: 28px;
    border-radius: 9px;
    font-weight: 800;
    font-size: 12px;
  }

  .load-actions {
    align-self: center;
  }

  @media (min-width: 1025px) {
    .sidebar-scrim {
      display: none;
    }
  }

  @media (max-width: 1024px) {
    .app-main {
      margin-left: 0;
    }
  }
</style>
