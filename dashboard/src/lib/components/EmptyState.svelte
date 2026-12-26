<script>
  import Icon from './Icon.svelte'

  let {
    icon = 'inbox',
    title = 'Belum ada data',
    description = '',
    children
  } = $props()
</script>

<div class="empty-state">
  <span class="empty-icon"><Icon name={icon} size={22} /></span>
  <div class="empty-copy">
    <p class="empty-title">{title}</p>
    {#if description}
      <p class="small">{description}</p>
    {/if}
  </div>
  {#if children}
    <div class="empty-actions">
      {@render children()}
    </div>
  {/if}
</div>

<style>
  .empty-copy {
    display: flex;
    flex-direction: column;
    gap: 3px;
    max-width: 520px;
  }
</style>
