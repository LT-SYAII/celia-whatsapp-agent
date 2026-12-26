<script>
  import { ICONS } from '../icons.js'

  let { name = 'circle', size = 18, strokeWidth = 1.8, class: className = '' } = $props()

  const inner = $derived(ICONS[name] || ICONS.circle)
</script>

<svg
  class="icon {className}"
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width={strokeWidth}
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"
>
  {@html inner}
</svg>
