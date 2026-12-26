<script>
  import Icon from '#lib/components/Icon.svelte'
  import Badge from '#lib/components/Badge.svelte'
  import Toggle from '#lib/components/Toggle.svelte'
  import EmptyState from '#lib/components/EmptyState.svelte'
  import ChatSelector from '#lib/components/ChatSelector.svelte'
  import { ADMIN_TOOL_OPTIONS, MODES } from '#lib/navigation.js'
  import {
    formatDateTimeUnix,
    formatRatio,
    isGroupJid,
    jidKindLabel
  } from '#lib/format.js'
  import { splitList } from '#lib/group-settings.js'

  let { app } = $props()

  const selectedChat = $derived(app.selectedChat)
  const selectedGroup = $derived(app.selectedGroup)
  const isGroup = $derived(isGroupJid(selectedChat))
  const customInfo = $derived(
    (app.status?.groups?.settings || []).find((row) => row.chatJid === selectedChat) || null
  )
</script>

<div class="page-stack fade-in">
  <section class="card card-pad">
    <div class="select-row">
      <ChatSelector
        app
        label="Pilih grup / chat"
        hint="Daftar berasal dari chat yang dikenal bot dan pengaturan custom yang tersimpan."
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
            <Badge
              tone={selectedGroup?.hasCustomSettings ? 'info' : 'neutral'}
              icon={selectedGroup?.hasCustomSettings ? 'sliders' : 'check'}
            >
              {selectedGroup?.hasCustomSettings ? 'Pengaturan custom' : 'Default global'}
            </Badge>
            {#if customInfo?.updatedAt}
              <Badge tone="neutral" icon="clock">
                Diubah {formatDateTimeUnix(customInfo.updatedAt)}
              </Badge>
            {/if}
          </div>
          <p class="small muted mono break selected-jid">{selectedChat}</p>
        {:else}
          <p class="small muted">Belum ada chat dipilih.</p>
        {/if}
        <div class="cluster">
          <button
            class="btn btn-sm btn-ghost"
            onclick={() => app.reloadGroupEditor()}
            disabled={!selectedChat}
          >
            <Icon name="rotate-ccw" size={14} /> Muat ulang editor
          </button>
          <button
            class="btn btn-sm btn-ghost"
            onclick={() => app.refresh()}
            disabled={app.loading || app.busy}
          >
            <Icon name="refresh-cw" size={14} /> Segarkan data
          </button>
        </div>
      </div>
    </div>

    {#if selectedChat && !isGroup}
      <div class="alert alert-warning inline-alert">
        <Icon name="alert-triangle" size={16} />
        <span>
          Chat ini bukan grup WhatsApp (<span class="mono">@g.us</span>). Pengaturan grup dan reset
          pengaturan hanya bisa disimpan untuk grup; chat pribadi mengikuti pengaturan global.
        </span>
      </div>
    {/if}
  </section>

  {#if !selectedChat}
    <section class="card card-pad">
      <EmptyState
        icon="users"
        title="Pilih grup atau chat"
        description={app.knownChats.length === 0
          ? 'Belum ada chat dikenal. Chat muncul setelah bot menerima pesan atau menyimpan pengaturan grup.'
          : 'Pilih salah satu chat dikenal untuk melihat pengaturan efektif dan mengeditnya.'}
      >
        <button
          class="btn btn-sm btn-ghost"
          onclick={() => app.refresh()}
          disabled={app.loading}
        >
          <Icon name="refresh-cw" size={13} /> Segarkan data
        </button>
      </EmptyState>
    </section>
  {:else if !app.groupEdit}
    <section class="card card-pad">
      <EmptyState
        icon="sliders"
        title="Data pengaturan efektif belum tersedia"
        description="Chat ini belum punya data pengaturan efektif dari bot. Muat ulang data atau pilih chat lain."
      >
        <button class="btn btn-sm btn-secondary" onclick={() => app.refresh()} disabled={app.loading}>
          <Icon name="refresh-cw" size={13} /> Muat ulang status
        </button>
      </EmptyState>
    </section>
  {:else}
    <div class="panel-grid">
      <section class="card card-pad span-6">
        <div class="card-head">
          <div>
            <h3 class="card-title">Mode &amp; perilaku</h3>
            <p class="card-sub">Override pengaturan grup untuk chat terpilih.</p>
          </div>
          <Badge tone="accent" icon="sliders">Editor</Badge>
        </div>

        <div class="grid-2 form-pair">
          <label class="field">
            <span class="field-label">Mode grup</span>
            <select class="select" bind:value={app.groupEdit.mode}>
              {#each MODES as item (item.value)}
                <option value={item.value}>{item.label} — {item.value}</option>
              {/each}
            </select>
            <span class="field-hint">Override mode global untuk grup ini.</span>
          </label>

          <label class="field">
            <span class="field-label">Group admin tools</span>
            <select class="select" bind:value={app.groupEdit.groupAdminTools}>
              {#each ADMIN_TOOL_OPTIONS as item (item.value)}
                <option value={item.value}>{item.label} — {item.value}</option>
              {/each}
            </select>
            <span class="field-hint">Siapa yang boleh memakai tool admin grup.</span>
          </label>
        </div>

        <h3 class="section-title">Perilaku balasan</h3>
        <div class="toggle-grid">
          <Toggle
            label="Percakapan aktif"
            hint="Izinkan Celia membalas percakapan di grup ini."
            checked={app.groupEdit.conversationEnabled}
            onToggle={(value) => (app.groupEdit.conversationEnabled = value)}
          />
          <Toggle
            label="Stiker tiap balasan"
            hint="Sertakan stiker di setiap balasan teks."
            checked={app.groupEdit.stickerOnEveryReply}
            onToggle={(value) => (app.groupEdit.stickerOnEveryReply = value)}
          />
          <Toggle
            label="Balas stiker dengan stiker"
            hint="Saat anggota mengirim stiker, balas dengan stiker."
            checked={app.groupEdit.stickerReplyToSticker}
            onToggle={(value) => (app.groupEdit.stickerReplyToSticker = value)}
          />
          <Toggle
            label="Otonomi grup"
            hint="Izinkan inisiatif balasan otonom sesuai batas otonomi."
            checked={app.groupEdit.autonomy.enabled}
            onToggle={(value) => (app.groupEdit.autonomy.enabled = value)}
          />
        </div>
      </section>

      <section class="card card-pad span-6">
        <div class="card-head">
          <div>
            <h3 class="card-title">Otonomi</h3>
            <p class="card-sub">Batas ritme, peluang media, dan stiker-saja untuk grup ini.</p>
          </div>
          <Badge tone={app.groupEdit.autonomy.enabled ? 'success' : 'neutral'} icon="zap">
            {app.groupEdit.autonomy.enabled ? 'Aktif' : 'Nonaktif'}
          </Badge>
        </div>

        <div class="grid-2 form-pair">
          <label class="field">
            <span class="field-label">Jeda minimum (detik)</span>
            <input
              class="input"
              type="number"
              min="0"
              max="86400"
              step="1"
              bind:value={app.groupEdit.autonomy.minIntervalSec}
            />
            <span class="field-hint">Rentang 0–86400 detik.</span>
          </label>

          <label class="field">
            <span class="field-label">Maks balasan per jam</span>
            <input
              class="input"
              type="number"
              min="1"
              max="1000"
              step="1"
              bind:value={app.groupEdit.autonomy.maxRepliesPerHour}
            />
            <span class="field-hint">Rentang 1–1000 balasan/jam.</span>
          </label>

          <label class="field">
            <span class="field-label">Peluang kirim media</span>
            <input
              class="input"
              type="number"
              min="0"
              max="1"
              step="0.01"
              bind:value={app.groupEdit.autonomy.mediaChance}
            />
            <span class="field-hint">
              Rentang 0–1 · saat ini ≈ {formatRatio(app.groupEdit.autonomy.mediaChance)}
            </span>
          </label>

          <label class="field">
            <span class="field-label">Peluang stiker saja</span>
            <input
              class="input"
              type="number"
              min="0"
              max="1"
              step="0.01"
              bind:value={app.groupEdit.autonomy.stickerOnlyChance}
            />
            <span class="field-hint">
              Rentang 0–1 · saat ini ≈ {formatRatio(app.groupEdit.autonomy.stickerOnlyChance)}
            </span>
          </label>
        </div>

        <div class="alert alert-info editor-note">
          <Icon name="info" size={15} />
          <span>
            Otonomi hanya berjalan saat mode mengizinkan, bukan balasan langsung/mention, dan tetap
            dibatasi cooldown serta batas per jam.
          </span>
        </div>
      </section>

      <section class="card card-pad span-7">
        <div class="card-head">
          <div>
            <h3 class="card-title">Aturan moderasi</h3>
            <p class="card-sub">Ambang deteksi dan daftar pengecualian untuk grup ini.</p>
          </div>
          <Badge tone="warning" icon="shield">Rules</Badge>
        </div>

        <div class="grid-4 rule-grid">
          <label class="field">
            <span class="field-label">Link</span>
            <input
              class="input"
              type="number"
              min="0"
              max="100"
              step="1"
              bind:value={app.groupEdit.rules.links}
            />
            <span class="field-hint">rules.links (0–100)</span>
          </label>
          <label class="field">
            <span class="field-label">Kata kasar</span>
            <input
              class="input"
              type="number"
              min="0"
              max="100"
              step="1"
              bind:value={app.groupEdit.rules.badWords}
            />
            <span class="field-hint">rules.badWords (0–100)</span>
          </label>
          <label class="field">
            <span class="field-label">Flood</span>
            <input
              class="input"
              type="number"
              min="0"
              max="100"
              step="1"
              bind:value={app.groupEdit.rules.flood}
            />
            <span class="field-hint">rules.flood (0–100)</span>
          </label>
          <label class="field">
            <span class="field-label">Pesan / menit</span>
            <input
              class="input"
              type="number"
              min="1"
              max="1000"
              step="1"
              bind:value={app.groupEdit.rules.maxMessagesPerMinute}
            />
            <span class="field-hint">1–1000 pesan/menit</span>
          </label>
        </div>

        <div class="list-fields">
          <label class="field">
            <span class="field-label">
              Domain link diizinkan
              <span class="count-pill">{splitList(app.groupEdit.allowedLinkDomains).length} item</span>
            </span>
            <textarea
              class="textarea textarea-sm"
              rows="2"
              placeholder="contoh.com, docs.contoh.com"
              bind:value={app.groupEdit.allowedLinkDomains}
            ></textarea>
            <span class="field-hint">Pisahkan dengan koma atau baris baru (maks 50 domain).</span>
          </label>

          <div class="grid-2 list-pair">
            <label class="field">
              <span class="field-label">
                Kata kasar tambahan
                <span class="count-pill">{splitList(app.groupEdit.badWords).length} item</span>
              </span>
              <textarea
                class="textarea textarea-sm"
                rows="2"
                placeholder="kata1, kata2"
                bind:value={app.groupEdit.badWords}
              ></textarea>
              <span class="field-hint">Maks 200 item; tiap item dipotong 80 karakter oleh backend.</span>
            </label>
            <label class="field">
              <span class="field-label">
                Whitelist
                <span class="count-pill">{splitList(app.groupEdit.whitelist).length} item</span>
              </span>
              <textarea
                class="textarea textarea-sm"
                rows="2"
                placeholder="628xxx, 628yyy"
                bind:value={app.groupEdit.whitelist}
              ></textarea>
              <span class="field-hint">Pengecualian moderasi; maks 200 item.</span>
            </label>
          </div>
        </div>
      </section>

      <section class="card card-pad span-5">
        <div class="card-head">
          <div>
            <h3 class="card-title">Simpan &amp; aksi</h3>
            <p class="card-sub">Semua aksi lewat validasi backend dan tercatat di audit log.</p>
          </div>
          <Badge tone="neutral" icon="shield-check">Aman</Badge>
        </div>

        <div class="action-stack">
          <button
            class="btn btn-primary btn-block"
            onclick={() => app.saveGroupSettings()}
            disabled={app.busy || !isGroup}
          >
            {#if app.busy}
              <span class="spinner"></span> Memproses…
            {:else}
              <Icon name="save" size={15} /> Simpan pengaturan grup
            {/if}
          </button>
          <button
            class="btn btn-danger-soft btn-block"
            onclick={() => app.resetGroupSettings()}
            disabled={app.busy || !isGroup}
          >
            <Icon name="rotate-ccw" size={15} /> Reset ke default
          </button>
          {#if !isGroup}
            <p class="field-hint">Simpan/reset pengaturan dinonaktifkan karena chat ini bukan grup.</p>
          {/if}
        </div>

        <hr class="divider action-divider" />

        <div class="stack-sm">
          <button
            class="btn btn-ghost btn-block"
            onclick={() => app.resetChatUsage()}
            disabled={app.busy || !selectedChat}
          >
            <Icon name="zap" size={15} /> Reset token chat ini
          </button>
          <div class="grid-2 link-pair">
            <button class="btn btn-sm btn-ghost" onclick={() => app.setView('moderation')}>
              <Icon name="shield" size={14} /> Moderasi
            </button>
            <button class="btn btn-sm btn-ghost" onclick={() => app.setView('messaging')}>
              <Icon name="send" size={14} /> Kirim pesan
            </button>
            <button class="btn btn-sm btn-ghost" onclick={() => app.setView('diagnostics')}>
              <Icon name="activity" size={14} /> Diagnostik
            </button>
            <button class="btn btn-sm btn-ghost" onclick={() => app.setView('approvals')}>
              <Icon name="inbox" size={14} /> Approval
            </button>
          </div>
        </div>

        <p class="field-hint action-note">
          Pengaturan dikirim sebagai patch lengkap ke <span class="mono">/api/control</span> action
          <span class="mono">setGroupSettings</span>. Backend memvalidasi range dan menolak field asing.
        </p>
      </section>
    </div>
  {/if}
</div>

<style>
  .select-row {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 18px;
    flex-wrap: wrap;
  }

  .select-side {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 8px;
    flex: 0 1 auto;
    min-width: 0;
  }

  .selected-jid {
    max-width: 420px;
    text-align: right;
  }

  .inline-alert {
    margin-top: 14px;
  }

  .form-pair {
    gap: 14px;
  }

  .editor-note {
    margin-top: 14px;
  }

  .rule-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 12px;
  }

  .list-fields {
    display: flex;
    flex-direction: column;
    gap: 14px;
    margin-top: 16px;
  }

  .count-pill {
    padding: 1px 7px;
    border-radius: 999px;
    background: var(--surface-3);
    color: var(--muted);
    font-family: var(--font-mono);
    font-size: 10px;
    font-weight: 600;
    letter-spacing: 0;
  }

  .action-stack {
    display: flex;
    flex-direction: column;
    gap: 9px;
  }

  .action-divider {
    margin: 16px 0;
  }

  .link-pair {
    gap: 6px;
  }

  .link-pair .btn {
    justify-content: flex-start;
  }

  .action-note {
    margin-top: 14px;
  }

  @media (max-width: 1280px) {
    .rule-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (max-width: 720px) {
    .select-side {
      align-items: flex-start;
    }

    .selected-jid {
      text-align: left;
    }

    .rule-grid,
    .list-pair {
      grid-template-columns: 1fr;
    }
  }
</style>
