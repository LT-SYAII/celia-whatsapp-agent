<script>
  import Icon from '#lib/components/Icon.svelte'
  import Badge from '#lib/components/Badge.svelte'
  import ChatSelector from '#lib/components/ChatSelector.svelte'
  import {
    MODERATION_ACTIONS,
    MODES,
    modeInfo,
    moderationActionInfo
  } from '#lib/navigation.js'
  import {
    isGroupJid,
    resolveMemberJidPreview
  } from '#lib/format.js'

  let { app } = $props()

  const selectedChat = $derived(app.selectedChat)
  const isGroup = $derived(isGroupJid(selectedChat))
  const groupInfo = $derived(app.groupInfoFor(selectedChat))
  const action = $derived(moderationActionInfo(app.modAction))
  const targetPreview = $derived(resolveMemberJidPreview(app.modTarget))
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
        label="Grup target moderasi"
        hint="Pilih grup WhatsApp (@g.us). Backend tetap menegakkan mode, targetGuard, dan otorisasi Moderator."
      />
      <div class="select-side">
        {#if selectedChat}
          <div class="cluster">
            <Badge
              tone={isGroup ? 'accent' : 'warning'}
              icon={isGroup ? 'users' : 'alert-triangle'}
            >
              {isGroup ? 'Grup valid' : 'Bukan grup'}
            </Badge>
            {#if isGroup && groupInfo}
              <Badge tone="neutral" icon="users">
                {groupInfo.subject || 'Grup'} · {groupInfo.participantCount} peserta
              </Badge>
              <Badge
                tone={groupInfo.botIsAdmin ? 'success' : 'warning'}
                icon={groupInfo.botIsAdmin ? 'shield-check' : 'alert-triangle'}
              >
                {groupInfo.botIsAdmin ? 'Bot admin' : 'Bot bukan admin'}
              </Badge>
            {/if}
            <button class="btn btn-sm btn-ghost" onclick={() => app.setView('groups')}>
              <Icon name="sliders" size={14} /> Pengaturan grup
            </button>
          </div>
          <p class="small muted mono break selected-jid">{selectedChat}</p>
        {:else}
          <p class="small muted">Belum ada grup dipilih.</p>
        {/if}
      </div>
    </div>

    {#if selectedChat && !isGroup}
      <div class="alert alert-warning inline-alert">
        <Icon name="alert-triangle" size={16} />
        <span>
          Moderasi hanya bisa dijalankan pada grup WhatsApp (<span class="mono">@g.us</span>).
          Pilih grup lewat halaman Grup &amp; Chat.
        </span>
      </div>
    {/if}
  </section>

  <div class="panel-grid">
    <section class="card card-pad span-8">
      <div class="card-head">
        <div>
          <h3 class="card-title">Moderasi manual</h3>
          <p class="card-sub">
            Jalankan <span class="mono">warn</span>, <span class="mono">kick</span>,
            <span class="mono">promote</span>, atau <span class="mono">demote</span> lewat
            <span class="mono">Moderator</span>.
          </p>
        </div>
        <Badge tone={action.tone} icon={action.icon}>{action.label}</Badge>
      </div>

      <div class="action-picker" role="group" aria-label="Pilih aksi moderasi">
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
          <span class="field-label">Nomor / JID target</span>
          <input
            class="input mono"
            bind:value={app.modTarget}
            placeholder="6281234567890"
            autocomplete="off"
          />
          <span class="field-hint">
            {#if targetPreview}
              Target dikirim sebagai <span class="mono">{targetPreview}</span>. Gunakan 628xxx atau
              JID lengkap.
            {:else}
              Isi nomor format 628xxx atau JID lengkap (@s.whatsapp.net / @lid).
            {/if}
          </span>
        </label>

        <label class="field">
          <span class="field-label">Alasan</span>
          <input
            class="input"
            bind:value={app.modReason}
            placeholder="alasan singkat untuk audit & target"
            maxlength="200"
          />
          <span class="field-hint">Maks 200 karakter; default bila kosong.</span>
        </label>

        <label class="field">
          <span class="field-label">
            Konfirmasi {#if needsConfirm}<span class="required-mark">wajib untuk kick</span>{/if}
          </span>
          <input
            class="input {needsConfirm && !confirmOk && app.modConfirm ? 'input-invalid' : ''}"
            bind:value={app.modConfirm}
            placeholder="YA"
            autocomplete="off"
          />
          <span class={['field-hint', needsConfirm && confirmOk && 'confirm-ok']}>
            {#if needsConfirm}
              {confirmOk
                ? 'Konfirmasi kick valid.'
                : 'Ketik YA (huruf besar) untuk mengaktifkan tombol kick.'}
            {:else}
              Hanya dipakai untuk aksi kick; backend menolak kick tanpa konfirmasi YA.
            {/if}
          </span>
        </label>

        <div class="submit-panel">
          <p class="small muted">Aksi terpilih</p>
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
              Jalankan {action.label.toLowerCase()}
            {/if}
          </button>
        </div>
      </div>

      <div class="alert alert-info mode-alert">
        <Icon name="info" size={16} />
        <span>{mode.description} Semua aksi tetap lewat Moderator + targetGuard dan tercatat di audit log.</span>
      </div>
    </section>

    <aside class="span-4 side-stack">
      <section class="card card-pad">
        <div class="card-head">
          <div>
            <h3 class="card-title">Mode moderasi</h3>
            <p class="card-sub">Mode global saat ini memengaruhi cara aksi dieksekusi.</p>
          </div>
          <Badge tone={mode.tone} icon="sliders">{mode.value}</Badge>
        </div>
        <div class="mode-list">
          {#each MODES as item (item.value)}
            <div class={['mode-row', item.value === mode.value && 'active']}>
              <span class="mode-dot" aria-hidden="true"></span>
              <div class="grow">
                <div class="cluster">
                  <strong class="mode-name">{item.label}</strong>
                  <span class="mono small muted">{item.value}</span>
                  {#if item.value === mode.value}
                    <Badge tone="accent">Aktif</Badge>
                  {/if}
                </div>
                <p class="small muted mode-desc">{item.description}</p>
              </div>
            </div>
          {/each}
        </div>
      </section>

      <section class="card card-pad">
        <div class="side-actions">
          <button class="btn btn-secondary btn-block" onclick={() => app.setView('approvals')}>
            <Icon name="inbox" size={15} />
            Buka approval center
            {#if app.pending.length > 0}
              <span class="inline-count">{app.pending.length}</span>
            {/if}
          </button>
          <button class="btn btn-ghost btn-block" onclick={() => app.setView('groups')}>
            <Icon name="users" size={15} /> Pilih grup &amp; atur rule
          </button>
        </div>
        <hr class="divider side-divider" />
        <p class="small muted">
          <strong>Warn</strong> memakai jalur <span class="mono">moderator.warn</span>;
          <strong>kick/promote/demote</strong> memakai <span class="mono">ownerAction</span>. Semua
          aksi menghormati mode moderasi dan target guard backend.
        </p>
      </section>
    </aside>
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
    border-radius: 14px;
    background: rgba(161, 161, 170, 0.035);
    color: var(--text-soft);
    text-align: left;
    transition:
      border-color 0.15s ease,
      background 0.15s ease,
      transform 0.15s var(--ease);
  }

  .action-option:hover {
    border-color: var(--border-strong);
    background: var(--surface-3);
    transform: translateY(-1px);
  }

  .action-option.selected {
    border-color: rgba(168, 85, 247, 0.34);
    background: linear-gradient(
      150deg,
      rgba(168, 85, 247, 0.1),
      rgba(139, 92, 246, 0.08)
    );
  }

  .action-option.tone-danger.selected {
    border-color: rgba(248, 113, 113, 0.4);
    background: linear-gradient(150deg, rgba(248, 113, 113, 0.12), rgba(248, 113, 113, 0.03));
  }

  .action-copy {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
  }

  .action-name {
    font-size: 13px;
    font-weight: 680;
    color: var(--text);
  }

  .action-desc {
    font-size: 11px;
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
    font-size: 10px;
    font-weight: 650;
  }

  .submit-panel {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 12px;
    border: 1px solid var(--border);
    border-radius: 13px;
    background: rgba(161, 161, 170, 0.035);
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
    border-radius: 12px;
    background: rgba(161, 161, 170, 0.035);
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
    font-size: 12.5px;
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

  @media (max-width: 1280px) {
    .action-picker {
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

    .action-picker {
      grid-template-columns: 1fr;
    }
  }
</style>
