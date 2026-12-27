<script>
  import Icon from './Icon.svelte'

  let {
    title = 'Detail lanjutan',
    description = '',
    open = false,
    children
  } = $props()
</script>

<details class="advanced-section" open={open}>
  <summary>
    <span class="chev"><Icon name="chevron-right" size={16} /></span>
    <span class="copy">
      <strong>{title}</strong>
      {#if description}
        <span>{description}</span>
      {/if}
    </span>
  </summary>
  <div class="body">
    {@render children?.()}
  </div>
</details>

<style>
  .advanced-section {
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    background: var(--surface-1);
    box-shadow: var(--shadow-card);
  }

  summary {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 14px 16px;
    border-radius: var(--radius-lg);
    cursor: pointer;
    list-style: none;
  }

  summary::-webkit-details-marker {
    display: none;
  }

  summary:hover {
    background: var(--surface-2);
  }

  summary:focus-visible {
    outline: 2px solid var(--ring);
    outline-offset: 2px;
  }

  .chev {
    display: inline-flex;
    color: var(--muted);
    transition: transform 0.18s var(--ease);
  }

  .advanced-section[open] .chev {
    transform: rotate(90deg);
  }

  .copy {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .copy strong {
    color: var(--text);
    font-size: 13.5px;
    font-weight: 650;
  }

  .copy span {
    color: var(--muted);
    font-size: 12px;
    line-height: 1.45;
  }

  .body {
    padding: 16px;
    border-top: 1px solid var(--border);
  }
</style>
