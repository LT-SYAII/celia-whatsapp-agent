<script>
  import Icon from './Icon.svelte'

  let { app } = $props()

  let cancelButton = $state(null)

  $effect(() => {
    if (app.dialog && cancelButton) cancelButton.focus()
  })

  function onKeydown(event) {
    if (event.key === 'Escape' && app.dialog) {
      event.preventDefault()
      app.closeDialog(false)
    }
  }
</script>

<svelte:window onkeydown={onKeydown} />

{#if app.dialog}
  <div
    class="dialog-backdrop"
    role="presentation"
    onclick={(event) => {
      if (event.target === event.currentTarget) app.closeDialog(false)
    }}
  >
    <div
      class="dialog card"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      aria-describedby="confirm-dialog-message"
    >
      <div class="dialog-head">
        <span class="icon-box tone-{app.dialog.tone === 'danger' ? 'danger' : 'accent'}">
          <Icon
            name={app.dialog.tone === 'danger' ? 'alert-triangle' : 'shield-check'}
            size={20}
          />
        </span>
        <div class="dialog-copy">
          <h2 id="confirm-dialog-title">{app.dialog.title}</h2>
          <p id="confirm-dialog-message" class="dialog-msg">{app.dialog.message}</p>
        </div>
      </div>
      <div class="dialog-actions">
        <button class="btn btn-ghost" onclick={() => app.closeDialog(false)} bind:this={cancelButton}>
          {app.dialog.cancelLabel || 'Batal'}
        </button>
        <button
          class="btn {app.dialog.tone === 'danger' ? 'btn-danger' : 'btn-primary'}"
          onclick={() => app.closeDialog(true)}
        >
          {app.dialog.confirmLabel || 'Lanjutkan'}
        </button>
      </div>
    </div>
  </div>
{/if}

<style>
  .dialog-backdrop {
    position: fixed;
    inset: 0;
    z-index: 70;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 20px;
    background: rgba(9, 9, 11, 0.75);
    backdrop-filter: blur(5px);
    animation: backdrop-in 0.18s ease both;
  }

  .dialog {
    width: min(460px, 100%);
    padding: 22px;
    border-radius: 20px;
    background: var(--surface-solid);
    box-shadow: var(--shadow-pop);
    animation: dialog-in 0.22s var(--ease) both;
  }

  .dialog-head {
    display: flex;
    align-items: flex-start;
    gap: 13px;
  }

  .dialog-copy {
    min-width: 0;
  }

  .dialog-copy h2 {
    font-size: 16px;
    font-weight: 700;
    line-height: 1.35;
  }

  .dialog-msg {
    margin-top: 6px;
    color: var(--text-soft);
    font-size: 13px;
    line-height: 1.55;
    word-break: break-word;
  }

  .dialog-actions {
    display: flex;
    justify-content: flex-end;
    flex-wrap: wrap;
    gap: 9px;
    margin-top: 20px;
  }

  @keyframes backdrop-in {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }

  @keyframes dialog-in {
    from {
      opacity: 0;
      transform: translateY(8px) scale(0.98);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }
</style>
