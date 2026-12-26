<script>
  let {
    checked = false,
    onToggle = null,
    label = '',
    hint = '',
    disabled = false
  } = $props()
</script>

<label class={['switch', disabled && 'disabled']}>
  <input
    type="checkbox"
    checked={Boolean(checked)}
    {disabled}
    onchange={(event) => onToggle?.(event.currentTarget.checked)}
  />
  <span class="switch-track" aria-hidden="true"></span>
  <span class="switch-text">
    <span class="switch-title">{label}</span>
    {#if hint}
      <span class="switch-hint">{hint}</span>
    {/if}
  </span>
</label>
