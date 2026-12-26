<script>
  import Icon from './Icon.svelte'

  let {
    tone = 'neutral',
    icon = '',
    dot = false,
    title = '',
    children
  } = $props()

  const safeTone = $derived(
    ['neutral', 'accent', 'success', 'warning', 'danger', 'info'].includes(tone)
      ? tone
      : 'neutral'
  )
</script>

<span class="badge badge-{safeTone}" title={title || undefined}>
  {#if dot}
    <span class={['status-dot', safeTone === 'success' && 'pulse']}></span>
  {:else if icon}
    <Icon name={icon} size={12} />
  {/if}
  {@render children?.()}
</span>
