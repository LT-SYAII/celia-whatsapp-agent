<script>
  import Icon from '#lib/components/Icon.svelte'
  import Badge from '#lib/components/Badge.svelte'
  import ChatSelector from '#lib/components/ChatSelector.svelte'
  import { STICKER_EMOTIONS } from '#lib/navigation.js'
  import { isGroupJid, jidKindLabel } from '#lib/format.js'

  let { app } = $props()

  const selectedChat = $derived(app.selectedChat)
  const isGroup = $derived(isGroupJid(selectedChat))
  const groupInfo = $derived(app.groupInfoFor(selectedChat))
  const textLength = $derived(app.sendText.length)
  const textReady = $derived(Boolean(app.sendText.trim()) && textLength <= 4000)
  const emotionLabel = $derived(app.stickerEmotion.trim() || 'acak')

  function pickEmotion(emotion) {
    app.stickerEmotion = app.stickerEmotion === emotion ? '' : emotion
  }
</script>

<div class="page-stack fade-in">
  <section class="card card-pad">
    <div class="select-row">
      <ChatSelector
        {app}
        label="Chat tujuan"
        hint="Pesan manual dikirim sebagai Celia ke chat ini dan tercatat di audit log."
      />
      <div class="select-side">
        {#if selectedChat}
          <div class="cluster">
            <Badge
              tone={isGroup ? 'accent' : 'neutral'}
              icon={isGroup ? 'users' : 'message-square'}
            >
              {jidKindLabel(selectedChat)}
            </Badge>
            {#if isGroup && groupInfo}
              <Badge tone="neutral" icon="users">
                {groupInfo.subject || 'Grup'} · {groupInfo.participantCount} peserta
              </Badge>
            {/if}
            <Badge
              tone={app.status?.connection?.connected ? 'success' : 'warning'}
              icon={app.status?.connection?.connected ? 'wifi' : 'wifi-off'}
            >
              {app.status?.connection?.connected ? 'WA terhubung' : 'WA belum terhubung'}
            </Badge>
          </div>
          <p class="small muted mono break selected-jid">{selectedChat}</p>
        {:else}
          <p class="small muted">Belum ada chat dipilih.</p>
        {/if}
        <button class="btn btn-sm btn-ghost" onclick={() => app.setView('groups')}>
          <Icon name="users" size={14} /> Kelola grup &amp; chat
        </button>
      </div>
    </div>

    {#if selectedChat && !app.status?.connection?.connected}
      <div class="alert alert-warning inline-alert">
        <Icon name="alert-triangle" size={16} />
        <span>
          WhatsApp belum terhubung ke bot. Pengiriman manual kemungkinan besar gagal sampai
          koneksi WhatsApp kembali aktif.
        </span>
      </div>
    {/if}

    {#if !selectedChat}
      <div class="alert alert-info inline-alert">
        <Icon name="info" size={16} />
        <span>Pilih chat tujuan di atas sebelum mengirim pesan atau stiker.</span>
      </div>
    {/if}
  </section>

  <div class="panel-grid">
    <section class="card card-pad span-7">
      <div class="card-head">
        <div>
          <h3 class="card-title">Kirim pesan teks manual</h3>
          <p class="card-sub">
            Dikirim langsung lewat koneksi WhatsApp Celia dengan action
            <span class="mono">sendMessage</span>.
          </p>
        </div>
        <Badge tone={textReady ? 'accent' : 'neutral'} icon="message-square">
          {textLength}/4000
        </Badge>
      </div>

      <label class="field">
        <span class="field-label">Pesan teks</span>
        <textarea
          class="textarea message-box"
          rows="6"
          maxlength="4000"
          placeholder="Tulis pesan sebagai Celia…"
          bind:value={app.sendText}
          disabled={app.busy}
        ></textarea>
        <span class="field-hint">
          Maksimal 4000 karakter. Pesan dicatat di riwayat diskusi chat dengan nama bot.
        </span>
      </label>

      <div class="between send-row">
        <p class="small muted">
          Tujuan:
          <span class="mono break">{selectedChat || '—'}</span>
        </p>
        <div class="cluster">
          <button
            class="btn btn-ghost btn-sm"
            onclick={() => (app.sendText = '')}
            disabled={app.busy || !app.sendText}
          >
            <Icon name="x" size={14} /> Kosongkan
          </button>
          <button
            class="btn btn-primary"
            onclick={() => app.sendManualMessage()}
            disabled={app.busy || !selectedChat || !textReady}
          >
            {#if app.busy}
              <span class="spinner"></span> Memproses…
            {:else}
              <Icon name="send" size={15} /> Kirim pesan
            {/if}
          </button>
        </div>
      </div>
    </section>

    <section class="card card-pad span-5">
      <div class="card-head">
        <div>
          <h3 class="card-title">Kirim stiker manual</h3>
          <p class="card-sub">
            Pilih emosi untuk memilih stiker dari perpustakaan, atau biarkan kosong untuk acak.
          </p>
        </div>
        <Badge tone="info" icon="smile">{app.status?.stickers?.total ?? 0} stiker</Badge>
      </div>

      {#if app.status && !app.status.stickers?.enabled}
        <div class="alert alert-warning sticker-alert">
          <Icon name="alert-triangle" size={16} />
          <span>Perpustakaan stiker sedang nonaktif di konfigurasi bot.</span>
        </div>
      {/if}

      <div class="section-title">Emosi cepat</div>
      <div class="emotion-grid" role="group" aria-label="Pilih emosi stiker">
        {#each STICKER_EMOTIONS as emotion (emotion)}
          <button
            type="button"
            class={['emotion-pill', app.stickerEmotion === emotion && 'selected']}
            aria-pressed={app.stickerEmotion === emotion}
            onclick={() => pickEmotion(emotion)}
            disabled={app.busy}
          >
            <Icon name={app.stickerEmotion === emotion ? 'check' : 'smile'} size={14} />
            {emotion}
          </button>
        {/each}
        <button
          type="button"
          class={['emotion-pill', !app.stickerEmotion.trim() && 'selected']}
          aria-pressed={!app.stickerEmotion.trim()}
          onclick={() => (app.stickerEmotion = '')}
          disabled={app.busy}
        >
          <Icon name={!app.stickerEmotion.trim() ? 'check' : 'sparkles'} size={14} /> acak
        </button>
      </div>

      <label class="field custom-emotion">
        <span class="field-label">Emosi kustom (opsional)</span>
        <input
          class="input"
          bind:value={app.stickerEmotion}
          placeholder="mis. kasih sayang"
          maxlength="60"
          autocomplete="off"
        />
        <span class="field-hint">
          Nilai yang dipakai: <span class="mono">{emotionLabel}</span>. Backend memilih stiker
          yang cocok dari perpustakaan.
        </span>
      </label>

      <button
        class="btn btn-primary btn-block"
        onclick={() => app.sendManualSticker()}
        disabled={app.busy || !selectedChat}
      >
        {#if app.busy}
          <span class="spinner"></span> Memproses…
        {:else}
          <Icon name="smile" size={15} /> Kirim stiker
        {/if}
      </button>

      <p class="field-hint sticker-note">
        Stiker hanya bisa dikirim bila perpustakaan stiker aktif dan transport WhatsApp siap.
        Semua pengiriman tercatat di audit log dengan panjang pesan atau emosi stiker, bukan isi
        pesan.
      </p>
    </section>
  </div>
</div>

<style>
  .select-row {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 18px;
    flex-wrap: wrap;
  }

  .select-side {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 8px;
    min-width: 0;
  }

  .selected-jid {
    max-width: 420px;
    text-align: right;
  }

  .inline-alert {
    margin-top: 14px;
  }

  .message-box {
    min-height: 148px;
  }

  .send-row {
    margin-top: 14px;
  }

  .sticker-alert {
    margin-bottom: 14px;
  }

  .emotion-grid {
    display: flex;
    flex-wrap: wrap;
    gap: 7px;
    margin-bottom: 16px;
  }

  .emotion-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 32px;
    padding: 5px 10px;
    border: 1px solid var(--border);
    border-radius: 999px;
    background: rgba(161, 161, 170, 0.04);
    color: var(--text-soft);
    font-size: 12px;
    font-weight: 600;
    transition:
      border-color 0.15s ease,
      background 0.15s ease,
      color 0.15s ease;
  }

  .emotion-pill:hover:not(:disabled) {
    border-color: var(--border-strong);
    color: var(--text);
  }

  .emotion-pill.selected {
    border-color: rgba(168, 85, 247, 0.36);
    background: rgba(168, 85, 247, 0.11);
    color: var(--accent);
  }

  .custom-emotion {
    margin-bottom: 14px;
  }

  .sticker-note {
    margin-top: 12px;
  }

  @media (max-width: 720px) {
    .select-side {
      align-items: flex-start;
    }

    .selected-jid {
      text-align: left;
    }
  }
</style>
