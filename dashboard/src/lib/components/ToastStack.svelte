<script>
  import Icon from './Icon.svelte'

  let { app } = $props()

  const icons = {
    success: 'check-circle',
    error: 'alert-circle',
    warning: 'alert-triangle',
    info: 'info'
  }
</script>

<div class="toast-stack" aria-live="polite" aria-relevant="additions">
  {#each app.toasts as toast (toast.id)}
    <div
      class="toast toast-{toast.type}"
      role={toast.type === 'error' ? 'alert' : 'status'}
    >
      <span class="toast-icon">
        <Icon name={icons[toast.type] || 'info'} size={18} />
      </span>
      <div class="toast-body">
        <p class="toast-title">{toast.title}</p>
        <p class="toast-message">{toast.message}</p>
      </div>
      <button
        class="toast-close"
        onclick={() => app.dismissToast(toast.id)}
        aria-label="Tutup notifikasi"
      >
        <Icon name="x" size={15} />
      </button>
    </div>
  {/each}
</div>

<style>
  .toast-stack {
    position: fixed;
    right: 18px;
    bottom: 18px;
    z-index: 80;
    display: flex;
    flex-direction: column;
    gap: 10px;
    width: min(390px, calc(100vw - 32px));
    pointer-events: none;
  }

  .toast {
    display: flex;
    align-items: flex-start;
    gap: 11px;
    padding: 13px 12px 13px 14px;
    border-radius: 15px;
    border: 1px solid var(--border);
    background: var(--surface-solid);
    box-shadow: var(--shadow-pop);
    pointer-events: auto;
    animation: toast-in 0.28s var(--ease) both;
  }

  .toast-success {
    border-color: rgba(52, 211, 153, 0.38);
  }

  .toast-error {
    border-color: rgba(251, 113, 133, 0.42);
  }

  .toast-warning {
    border-color: rgba(251, 191, 36, 0.4);
  }

  .toast-info {
    border-color: rgba(96, 165, 250, 0.4);
  }

  .toast-icon {
    display: inline-flex;
    margin-top: 1px;
  }

  .toast-success .toast-icon {
    color: var(--success);
  }

  .toast-error .toast-icon {
    color: var(--danger);
  }

  .toast-warning .toast-icon {
    color: var(--warning);
  }

  .toast-info .toast-icon {
    color: var(--info);
  }

  .toast-body {
    flex: 1 1 auto;
    min-width: 0;
  }

  .toast-title {
    font-size: 12.5px;
    font-weight: 700;
    color: var(--text);
  }

  .toast-message {
    margin-top: 2px;
    color: var(--text-soft);
    font-size: 12.5px;
    line-height: 1.45;
    word-break: break-word;
  }

  .toast-close {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 26px;
    border: 0;
    border-radius: 8px;
    background: transparent;
    color: var(--muted);
    flex: 0 0 auto;
  }

  .toast-close:hover {
    background: var(--surface-3);
    color: var(--text);
  }

  @keyframes toast-in {
    from {
      opacity: 0;
      transform: translateY(10px) scale(0.98);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }
</style>
