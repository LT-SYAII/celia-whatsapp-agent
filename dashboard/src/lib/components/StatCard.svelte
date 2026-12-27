<script>
  import Icon from './Icon.svelte'

  let {
    label = '',
    icon = 'activity',
    tone = 'accent',
    value = '—',
    hint = '',
    children
  } = $props()

  const safeTone = $derived(
    ['neutral', 'accent', 'success', 'warning', 'danger', 'info'].includes(tone)
      ? tone
      : 'accent'
  )
</script>

<article class="stat-card card">
  <div class="stat-head">
    <span class="icon-box tone-{safeTone}"><Icon name={icon} size={18} /></span>
    <span class="eyebrow">{label}</span>
  </div>
  <div class="stat-value">{value}</div>
  {#if hint}
    <p class="stat-hint">{hint}</p>
  {/if}
  {#if children}
    <div class="stat-extra">
      {@render children()}
    </div>
  {/if}
</article>

<style>
  .stat-card {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 18px;
    overflow: hidden;
  }

  .stat-card::after {
    content: '';
    position: absolute;
    inset: 0 0 auto 0;
    height: 1px;
    background: linear-gradient(
      90deg,
      transparent,
      rgba(161, 161, 170, 0.35),
      transparent
    );
    opacity: 0.6;
  }

  .stat-head {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .stat-value {
    font-size: clamp(23px, 2.3vw, 30px);
    font-weight: 700;
    letter-spacing: -0.035em;
    line-height: 1.1;
    color: var(--text);
  }

  .stat-hint {
    color: var(--muted);
    font-size: 12px;
    line-height: 1.45;
  }

  .stat-extra {
    margin-top: auto;
    padding-top: 4px;
  }

  @media (max-width: 720px) {
    .stat-card {
      padding: 12px;
      gap: 6px;
    }

    .stat-value {
      font-size: 20px;
    }

    .stat-hint {
      font-size: 11.5px;
    }
  }
</style>
