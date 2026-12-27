<script>
  import Icon from '#lib/components/Icon.svelte'
  import Badge from '#lib/components/Badge.svelte'
  import ChatSelector from '#lib/components/ChatSelector.svelte'
  import { STICKER_EMOTIONS } from '#lib/navigation.js'
  import { isGroupJid } from '#lib/format.js'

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
        label="Pilih tujuan"
        hint="Hanya grup dengan info lengkap yang ditampilkan, ditambah chat pribadi."
      />
      <div class="select-side">
        {#if selectedChat}
          <div class="cluster">
            <Badge
              tone={isGroup ? 'accent' : 'neutral'}
              icon={isGroup ? 'users' : 'message-square'}
            >
              {isGroup ? 'Grup' : 'Chat pribadi'}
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
              {app.status?.connection?.connected ? 'WhatsApp tersambung' : 'WhatsApp belum tersambung'}
            </Badge>
          </div>
          <p class="small muted break selected-jid">{app.selectedChatLabel}</p>
        {:else}
          <p class="small muted">Belum ada tujuan dipilih.</p>
        {/if}
        <button class="btn btn-sm btn-ghost" onclick={() => app.setView('groups')}>
          <Icon name="users" size={14} /> Buka Grup &amp; Chat
        </button>
      </div>
    </div>

    {#if selectedChat && !app.status?.connection?.connected}
      <div class="alert alert-warning inline-alert">
        <Icon name="alert-triangle" size={16} />
        <span>
          WhatsApp belum tersambung. Pesan mungkin gagal terkirim sampai koneksi WhatsApp kembali
          aktif.
        </span>
      </div>
    {/if}

    {#if !selectedChat}
      <div class="alert alert-info inline-alert">
        <Icon name="info" size={16} />
        <span>Pilih tujuan di atas sebelum mengirim pesan atau stiker.</span>
      </div>
    {/if}
  </section>

  <div class="panel-grid">
    <section class="card card-pad span-7">
      <div class="card-head">
        <div>
          <h3 class="card-title">Kirim pesan sebagai Celia</h3>
          <p class="card-sub">
            Pesan dikirim lewat akun WhatsApp Celia dan tercatat di Riwayat Aktivitas.
          </p>
        </div>
        <Badge tone={textReady ? 'accent' : 'neutral'} icon="message-square">
          {textLength}/4000
        </Badge>
      </div>

      <label class="field">
        <span class="field-label">Isi pesan</span>
        <textarea
          class="textarea message-box"
          rows="6"
          maxlength="4000"
          placeholder="Tulis pesan yang mau dikirim Celia…"
          bind:value={app.sendText}
          disabled={app.busy}
        ></textarea>
        <span class="field-hint">Maksimal 4000 karakter. Sisa {4000 - textLength} karakter.</span>
      </label>

      <div class="between send-row">
        <p class="small muted">
          Tujuan: <strong>{app.selectedChatLabel}</strong>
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
              <span class="spinner"></span> Mengirim…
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
          <h3 class="card-title">Kirim stiker</h3>
          <p class="card-sub">
            Pilih suasana stiker, atau biarkan kosong supaya dipilih acak.
          </p>
        </div>
        <Badge tone="info" icon="smile">{app.status?.stickers?.total ?? 0} stiker</Badge>
      </div>

      {#if app.status && !app.status.stickers?.enabled}
        <div class="alert alert-warning sticker-alert">
          <Icon name="alert-triangle" size={16} />
          <span>Perpustakaan stiker sedang nonaktif di pengaturan.</span>
        </div>
      {/if}

      <div class="section-title">Pilih suasana</div>
      <div class="emotion-grid" role="group" aria-label="Pilih suasana stiker">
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
        <span class="field-label">Suasana lain (opsional)</span>
        <input
          class="input"
          bind:value={app.stickerEmotion}
          placeholder="mis. kasih sayang"
          maxlength="60"
          autocomplete="off"
        />
        <span class="field-hint">
          Akan dicari stiker yang cocok untuk: <strong>{emotionLabel}</strong>.
        </span>
      </label>

      <button
        class="btn btn-primary btn-block"
        onclick={() => app.sendManualSticker()}
        disabled={app.busy || !selectedChat}
      >
        {#if app.busy}
          <span class="spinner"></span> Mengirim…
        {:else}
          <Icon name="smile" size={15} /> Kirim stiker
        {/if}
      </button>

      <p class="field-hint sticker-note">
        Stiker hanya bisa dikirim bila perpustakaan stiker aktif dan WhatsApp sudah tersambung.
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
    min-height: 36px;
    padding: 6px 11px;
    border: 1px solid var(--border);
    border-radius: 999px;
    background: var(--surface-2);
    color: var(--text-soft);
    font-size: 12.5px;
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
