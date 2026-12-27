<script>
  let {
    app,
    label = 'Pilih grup / chat',
    hint = ''
  } = $props()
</script>

<div class="chat-selector">
  <label class="field">
    <span class="field-label">{label}</span>
    <select
      class="select"
      value={app.selectedChat}
      onchange={(event) => app.selectChat(event.currentTarget.value)}
    >
      <option value="">— pilih grup/chat —</option>
      {#each app.knownChats as row (row.chatJid)}
        <option value={row.chatJid}>
          {row.group?.subject ? `${row.group.subject} — ` : ''}{row.chatJid} {row.isGroup ? '(grup)' : '(chat)'}{row.group?.participantCount !== undefined && row.group?.participantCount !== null ? ` • ${row.group.participantCount} anggota` : ''}{row.hasCustomSettings ? ' • custom' : ''}
        </option>
      {/each}
    </select>
  </label>
  {#if app.knownChats.length === 0}
    <p class="field-hint">Daftar masih kosong. Buka halaman Grup &amp; Chat lalu klik Sinkronkan daftar grup.</p>
  {:else if hint}
    <p class="field-hint">{hint}</p>
  {/if}
</div>

<style>
  .chat-selector {
    display: flex;
    flex-direction: column;
    gap: 6px;
    flex: 1 1 320px;
    max-width: 680px;
    min-width: 0;
  }
</style>
