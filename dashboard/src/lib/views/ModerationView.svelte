<script>
  import Icon from '#lib/components/Icon.svelte'
  import Badge from '#lib/components/Badge.svelte'
  import ChatSelector from '#lib/components/ChatSelector.svelte'
  import AdvancedSection from '#lib/components/AdvancedSection.svelte'
  import {
    MODERATION_ACTIONS,
    MODES,
    modeInfo,
    moderationActionInfo
  } from '#lib/navigation.js'
  import { isGroupJid } from '#lib/format.js'

  let { app } = $props()

  const selectedChat = $derived(app.selectedChat)
  const isGroup = $derived(isGroupJid(selectedChat))
  const groupInfo = $derived(app.groupInfoFor(selectedChat))
  const action = $derived(moderationActionInfo(app.modAction))
  const needsConfirm = $derived(app.modAction === 'kick')
  const confirmOk = $derived(app.modConfirm.trim() === 'YA')
  const canSubmit = $derived(
    Boolean(
      selectedChat &&
        isGroup &&
        app.modTarget.trim() &&
        (!needsConfirm || confirmOk)
    )
  )
  const mode = $derived(modeInfo(app.status?.mode || 'dry-run'))
</script>

<div class="page-stack fade-in">
  <section class="card card-pad">
    <div class="select-row">
      <ChatSelector
        {app}
        groupsOnly
        label="Pilih grup"
        hint="Hanya grup dengan informasi lengkap yang ditampilkan di daftar."
      />
      <div class="select-side">
        {#if selectedChat && isGroup}
          <div class="cluster">
            <Badge tone="accent" icon="users">
              {groupInfo?.subject || app.selectedChatLabel}
            </Badge>
            {#if groupInfo}
              <Badge tone="neutral" icon="users">{groupInfo.participantCount} peserta</Badge>
              <Badge
                tone={groupInfo.botIsAdmin ? 'success' : 'warning'}
                icon={groupInfo.botIsAdmin ? 'shield-check' : 'alert-triangle'}
              >
                {groupInfo.botIsAdmin ? 'Bot admin' : 'Bot bukan admin'}
              </Badge>
            {/if}
          </div>
          <button class="btn btn-sm btn-ghost" onclick={() => app.setView('groups')}>
            <Icon name="sliders" size={14} /> Buka pengaturan grup
          </button>
        {:else}
          <p class="small muted">Belum ada grup dipilih.</p>
        {/if}
      </div>
    </div>
  </section>

  {#if !selectedChat || !isGroup}
    <section class="card card-pad">
      <div class="alert alert-info">
        <Icon name="info" size={16} />
        <span>
          Moderasi hanya tersedia untuk grup WhatsApp. Pilih grup terlebih dahulu di daftar atas.
        </span>
      </div>
    </section>
  {:else}
    <div class="panel-grid">
      <section class="card card-pad span-8">
        <div class="card-head">
          <div>
            <h3 class="card-title">Moderasi grup</h3>
            <p class="card-sub">
              Pilih tindakan, isi nomor anggota, lalu jalankan. Semua tindakan tercatat di Riwayat
              Aktivitas.
            </p>
          </div>
          <Badge tone={action.tone} icon={action.icon}>{action.label}</Badge>
        </div>

        <div class="action-picker" role="group" aria-label="Pilih tindakan moderasi">
          {#each MODERATION_ACTIONS as option (option.value)}
            <button
              type="button"
              class={['action-option', `tone-${option.tone}`, app.modAction === option.value && 'selected']}
              aria-pressed={app.modAction === option.value}
              onclick={() => (app.modAction = option.value)}
            >
              <span class="icon-box tone-{option.tone}">
                <Icon name={option.icon} size={18} />
              </span>
              <span class="action-copy">
                <span class="action-name">{option.label}</span>
                <span class="action-desc">{option.description}</span>
              </span>
              {#if app.modAction === option.value}
                <span class="action-check"><Icon name="check-circle" size={16} /></span>
              {/if}
            </button>
          {/each}
        </div>

        <div class="grid-2 form-grid mod-form">
          <label class="field">
            <span class="field-label">Nomor WhatsApp anggota</span>
            <input
              class="input"
              bind:value={app.modTarget}
              placeholder="6281234567890"
              autocomplete="off"
              inputmode="tel"
            />
            <span class="field-hint">Contoh: 6281234567890. JID lengkap juga boleh.</span>
          </label>

          <label class="field">
            <span class="field-label">Alasan (opsional)</span>
            <input
              class="input"
              bind:value={app.modReason}
              placeholder="mis. spam link"
              maxlength="200"
            />
            <span class="field-hint">Ditampilkan di catatan moderasi. Maksimal 200 karakter.</span>
          </label>

          {#if needsConfirm}
            <label class="field">
              <span class="field-label">
                Konfirmasi <span class="required-mark">wajib untuk Keluarkan</span>
              </span>
              <input
                class="input {!confirmOk && app.modConfirm ? 'input-invalid' : ''}"
                bind:value={app.modConfirm}
                placeholder="YA"
                autocomplete="off"
              />
              <span class={['field-hint', confirmOk && 'confirm-ok']}>
                {confirmOk
                  ? 'Konfirmasi sudah benar.'
                  : 'Ketik YA (huruf besar) untuk mengaktifkan tombol Keluarkan anggota.'}
              </span>
            </label>
          {/if}

          <div class="submit-panel">
            <p class="small muted">Tindakan yang akan dijalankan</p>
            <p class="submit-title">{action.label}</p>
            <button
              class="btn btn-block {needsConfirm ? 'btn-danger' : 'btn-primary'}"
              onclick={() => app.runModerationAction()}
              disabled={app.busy || !canSubmit}
            >
              {#if app.busy}
                <span class="spinner"></span> Memproses…
              {:else}
                <Icon name={action.icon} size={15} />
                {action.submitLabel || action.label}
              {/if}
            </button>
          </div>
        </div>

        <div class="alert alert-info mode-alert">
          <Icon name="info" size={16} />
          <span>
            Mode sekarang: <strong>{mode.label}</strong>. {mode.description}
          </span>
        </div>
      </section>

      <aside class="span-4 side-stack">
        <section class="card card-pad">
          <div class="card-head">
            <div>
              <h3 class="card-title">Mode saat ini</h3>
              <p class="card-sub">Menentukan apakah tindakan langsung jalan atau menunggu persetujuan.</p>
            </div>
            <Badge tone={mode.tone} icon="sliders">{mode.label}</Badge>
          </div>
          <p class="small muted mode-summary">{mode.description}</p>
          <button class="btn btn-sm btn-secondary btn-block" onclick={() => app.setView('overview')}>
            <Icon name="layout-dashboard" size={14} /> Ubah mode di Beranda
          </button>
          <hr class="divider side-divider" />
          <div class="side-actions">
            <button class="btn btn-secondary btn-block" onclick={() => app.setView('approvals')}>
              <Icon name="inbox" size={15} />
              Buka Perlu Persetujuan
              {#if app.pending.length > 0}
                <span class="inline-count">{app.pending.length}</span>
              {/if}
            </button>
            <button class="btn btn-ghost btn-block" onclick={() => app.setView('groups')}>
              <Icon name="users" size={15} /> Pengaturan grup
            </button>
          </div>
        </section>

        <AdvancedSection
          title="Penjelasan mode moderasi"
          description="Arti tiap mode dan catatan teknis untuk admin."
        >
          <div class="mode-list">
            {#each MODES as item (item.value)}
              <div class={['mode-row', item.value === mode.value && 'active']}>
                <span class="mode-dot" aria-hidden="true"></span>
                <div class="grow">
                  <div class="cluster">
                    <strong class="mode-name">{item.label}</strong>
                    {#if item.value === mode.value}
                      <Badge tone="accent">Sedang dipakai</Badge>
                    {/if}
                  </div>
                  <p class="small muted mode-desc">{item.description}</p>
                </div>
              </div>
            {/each}
          </div>
          <p class="small muted side-note">
            Aksi tetap melewati pemeriksaan izin dan batas target di backend, lalu dicatat di audit
            log.
          </p>
        </AdvancedSection>
      </aside>
    </div>
  {/if}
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

  .action-picker {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 10px;
    margin: 4px 0 18px;
  }

  .action-option {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 9px;
    padding: 12px;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface-2);
    color: var(--text-soft);
    text-align: left;
    transition:
      border-color 0.15s ease,
      background 0.15s ease;
  }

  .action-option:hover {
    border-color: var(--border-strong);
    background: var(--surface-3);
  }

  .action-option.selected {
    border-color: rgba(168, 85, 247, 0.4);
    background: rgba(168, 85, 247, 0.1);
  }

  .action-option.tone-danger.selected {
    border-color: rgba(248, 113, 113, 0.45);
    background: rgba(248, 113, 113, 0.1);
  }

  .action-copy {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
  }

  .action-name {
    font-size: 13.5px;
    font-weight: 680;
    color: var(--text);
  }

  .action-desc {
    font-size: 12px;
    line-height: 1.4;
    color: var(--muted);
  }

  .action-check {
    position: absolute;
    top: 10px;
    right: 10px;
    display: inline-flex;
    color: var(--accent);
  }

  .mod-form {
    align-items: start;
  }

  .required-mark {
    margin-left: 4px;
    padding: 1px 6px;
    border-radius: 999px;
    background: rgba(248, 113, 113, 0.12);
    color: var(--danger);
    font-size: 10.5px;
    font-weight: 650;
  }

  .submit-panel {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 12px;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface-2);
  }

  .submit-title {
    margin-bottom: 7px;
    font-size: 15px;
    font-weight: 700;
    color: var(--text);
  }

  .input-invalid {
    border-color: rgba(248, 113, 113, 0.5);
  }

  .confirm-ok {
    color: var(--success);
  }

  .mode-alert {
    margin-top: 16px;
  }

  .side-stack {
    display: flex;
    flex-direction: column;
    gap: 18px;
    min-width: 0;
  }

  .mode-summary {
    margin-bottom: 12px;
    line-height: 1.55;
  }

  .mode-list {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .mode-row {
    display: flex;
    align-items: flex-start;
    gap: 9px;
    padding: 9px 10px;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface-2);
  }

  .mode-row.active {
    border-color: rgba(168, 85, 247, 0.32);
    background: rgba(168, 85, 247, 0.07);
  }

  .mode-dot {
    width: 8px;
    height: 8px;
    margin-top: 5px;
    border-radius: 50%;
    background: var(--border-strong);
    flex: 0 0 auto;
  }

  .mode-row.active .mode-dot {
    background: var(--accent);
  }

  .mode-name {
    font-size: 13px;
    color: var(--text);
  }

  .mode-desc {
    margin-top: 2px;
  }

  .side-actions {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .inline-count {
    display: inline-grid;
    place-items: center;
    min-width: 19px;
    height: 19px;
    margin-left: auto;
    padding: 0 5px;
    border-radius: 999px;
    background: rgba(251, 191, 36, 0.16);
    color: var(--warning);
    font-size: 10.5px;
    font-weight: 700;
  }

  .side-divider {
    margin: 14px 0;
  }

  .side-note {
    margin-top: 12px;
    line-height: 1.5;
  }

  @media (max-width: 1280px) {
    .action-picker {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (max-width: 720px) {
    .select-side {
      align-items: flex-start;
    }

    .action-picker {
      grid-template-columns: 1fr;
    }
  }
</style>
