<script>
  import { chatDisplayName } from '../format.js'

  let {
    app,
    label = 'Pilih grup atau chat',
    hint = '',
    groupsOnly = false
  } = $props()

  const visibleChats = $derived(app?.visibleChats || [])
  const groups = $derived(visibleChats.filter((row) => row.isGroup))
  const privateChats = $derived(
    groupsOnly ? [] : visibleChats.filter((row) => !row.isGroup)
  )
</script>

<div class="chat-selector">
  <label class="field">
    <span class="field-label">{label}</span>
    <select
      class="select"
      value={app.selectedChat}
      onchange={(event) => app.selectChat(event.currentTarget.value)}
    >
      <option value="">— pilih grup atau chat —</option>
      {#if groups.length > 0}
        <optgroup label={`Grup (${groups.length})`}>
          {#each groups as row (row.chatJid)}
            <option value={row.chatJid}>
              {row.group.subject} · {row.group.participantCount} anggota{row.group.botIsAdmin ? ' · bot admin' : ''}{row.hasCustomSettings ? ' · aturan khusus' : ''}
            </option>
          {/each}
        </optgroup>
      {/if}
      {#if privateChats.length > 0}
        <optgroup label={`Chat pribadi (${privateChats.length})`}>
          {#each privateChats as row (row.chatJid)}
            <option value={row.chatJid}>
              {chatDisplayName(row)}{row.hasCustomSettings ? ' · aturan khusus' : ''}
            </option>
          {/each}
        </optgroup>
      {/if}
    </select>
  </label>

  {#if groups.length === 0 && privateChats.length === 0}
    <p class="field-hint">
      {groupsOnly
        ? 'Belum ada grup dengan data lengkap. Buka halaman Grup & Chat lalu klik Sinkronkan daftar grup.'
        : 'Belum ada grup atau chat dengan data lengkap. Buka halaman Grup & Chat lalu klik Sinkronkan daftar grup.'}
    </p>
  {:else if hint}
    <p class="field-hint">{hint}</p>
  {/if}

  {#if app.hiddenGroupCount > 0}
    <p class="field-hint">
      {app.hiddenGroupCount} grup disembunyikan karena informasi grupnya belum lengkap.
    </p>
  {/if}
</div>

<style>
  .chat-selector {
    display: flex;
    flex-direction: column;
    gap: 6px;
    flex: 1 1 320px;
    max-width: 720px;
    min-width: 0;
  }
</style>
