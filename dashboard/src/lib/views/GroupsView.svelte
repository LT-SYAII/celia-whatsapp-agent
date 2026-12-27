<script>
  import Icon from '#lib/components/Icon.svelte'
  import Badge from '#lib/components/Badge.svelte'
  import Toggle from '#lib/components/Toggle.svelte'
  import EmptyState from '#lib/components/EmptyState.svelte'
  import ChatSelector from '#lib/components/ChatSelector.svelte'
  import {
    ADMIN_TOOL_OPTIONS,
    GROUP_INFO_FLAGS,
    GROUP_MODES,
    MODES,
    participantRoleInfo
  } from '#lib/navigation.js'
  import {
    formatDateTimeMs,
    formatDateTimeUnix,
    formatRatio,
    isGroupJid,
    jidKindLabel,
    prettyJson
  } from '#lib/format.js'
  import { splitList } from '#lib/group-settings.js'

  let { app } = $props()

  const selectedChat = $derived(app.selectedChat)
  const selectedGroup = $derived(app.selectedGroup)
  const isGroup = $derived(isGroupJid(selectedChat))
  const customInfo = $derived(
    (app.status?.groups?.settings || []).find((row) => row.chatJid === selectedChat) || null
  )
  const groupData = $derived(app.activeGroupDetails?.group || null)
  const cachedGroup = $derived(selectedGroup?.group || null)
  const participants = $derived.by(() => {
    const rank = { superadmin: 0, admin: 1, member: 2 }
    return [...(groupData?.participants || [])].sort(
      (a, b) => (rank[a.role] ?? 9) - (rank[b.role] ?? 9)
    )
  })
</script>

<div class="page-stack fade-in">
  <section class="card card-pad">
    <div class="select-row">
      <ChatSelector
        {app}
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
            class="btn btn-sm btn-secondary"
            onclick={() => app.syncGroupList()}
            disabled={app.loading || app.busy}
          >
            {#if app.busy}
              <span class="spinner"></span>
            {:else}
              <Icon name="users" size={14} />
            {/if}
            Sinkronkan daftar grup
          </button>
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

  {#if selectedChat && isGroup}
    <section class="card card-pad group-info-card">
      <div class="card-head">
        <div>
          <h3 class="card-title">Info grup WhatsApp</h3>
          <p class="card-sub">
            Metadata lengkap dari zapo: peserta, peran admin, status bot admin, dan pengaturan grup.
            Data diambil lewat <span class="mono">/api/group</span>.
          </p>
        </div>
        <div class="cluster">
          {#if groupData}
            <Badge
              tone={groupData.botIsAdmin ? 'success' : 'warning'}
              icon={groupData.botIsAdmin ? 'shield-check' : 'alert-triangle'}
            >
              {groupData.botIsAdmin ? 'Bot adalah admin' : 'Bot bukan admin'}
            </Badge>
          {/if}
          <button
            class="btn btn-sm btn-secondary"
            onclick={() => app.loadGroupDetails()}
            disabled={app.groupDetailsBusy}
          >
            {#if app.groupDetailsBusy}
              <span class="spinner"></span>
            {:else}
              <Icon name="refresh-cw" size={14} />
            {/if}
            Muat metadata
          </button>
          <button
            class="btn btn-sm btn-primary"
            onclick={() => app.reloadGroupDetails()}
            disabled={app.groupDetailsBusy}
          >
            <Icon name="download" size={14} /> Ambil ulang dari WhatsApp
          </button>
        </div>
      </div>

      {#if app.groupDetailsError}
        <div class="alert alert-danger">
          <Icon name="alert-triangle" size={16} />
          <div class="grow">
            <strong>Gagal memuat metadata grup</strong>
            <p class="break">{app.groupDetailsError}</p>
          </div>
          <button class="btn btn-sm btn-secondary" onclick={() => app.loadGroupDetails()}>
            Coba lagi
          </button>
        </div>
      {:else if !groupData}
        {#if app.groupDetailsBusy}
          <p class="small muted"><span class="spinner"></span> Memuat metadata grup…</p>
        {:else if cachedGroup}
          <div class="alert alert-info">
            <Icon name="info" size={16} />
            <span>
              Ringkasan cache: <strong>{cachedGroup.subject || '—'}</strong> ·
              {cachedGroup.participantCount} peserta · {cachedGroup.adminCount} admin · bot
              {cachedGroup.botIsAdmin ? 'admin' : 'bukan admin'}. Klik
              <strong>Muat metadata</strong> untuk detail lengkap.
            </span>
          </div>
        {:else}
          <p class="small muted">
            Metadata grup belum dimuat. Klik <strong>Muat metadata</strong> untuk mengambil data dari
            cache atau <strong>Ambil ulang dari WhatsApp</strong> untuk request baru.
          </p>
        {/if}
      {:else}
        <div class="info-grid">
          <div class="info-fact">
            <span class="fact-label">Subjek</span>
            <span class="fact-value">{groupData.subject || '—'}</span>
          </div>
          <div class="info-fact">
            <span class="fact-label">JID grup</span>
            <span class="fact-value mono break">{groupData.jid || selectedChat}</span>
          </div>
          <div class="info-fact">
            <span class="fact-label">Ukuran / peserta</span>
            <span class="fact-value">{groupData.size ?? '—'} / {groupData.participantCount}</span>
          </div>
          <div class="info-fact">
            <span class="fact-label">Admin / superadmin</span>
            <span class="fact-value">{groupData.adminCount} / {groupData.superAdminCount}</span>
          </div>
          <div class="info-fact">
            <span class="fact-label">Bot admin</span>
            <span class="fact-value">{groupData.botIsAdmin ? 'Ya' : 'Tidak'}</span>
          </div>
          <div class="info-fact">
            <span class="fact-label">Pemilik (owner)</span>
            <span class="fact-value mono break">{groupData.owner || '—'}</span>
          </div>
          <div class="info-fact">
            <span class="fact-label">Nomor owner</span>
            <span class="fact-value mono break">{groupData.ownerPhoneNumber || '—'}</span>
          </div>
          <div class="info-fact">
            <span class="fact-label">Username owner</span>
            <span class="fact-value break">{groupData.ownerUsername || '—'}</span>
          </div>
          <div class="info-fact">
            <span class="fact-label">Kode negara owner</span>
            <span class="fact-value mono">{groupData.ownerCountryCode || '—'}</span>
          </div>
          <div class="info-fact">
            <span class="fact-label">Dibuat</span>
            <span class="fact-value">
              {groupData.creation ? formatDateTimeUnix(groupData.creation) : '—'}
            </span>
          </div>
          <div class="info-fact">
            <span class="fact-label">Subjek diubah</span>
            <span class="fact-value">
              {groupData.subjectTime ? formatDateTimeUnix(groupData.subjectTime) : '—'}
              <span class="mono small muted block">{groupData.subjectOwner || '—'}</span>
            </span>
          </div>
          <div class="info-fact">
            <span class="fact-label">Deskripsi diubah</span>
            <span class="fact-value">
              {groupData.descTime ? formatDateTimeUnix(groupData.descTime) : '—'}
              <span class="mono small muted block">{groupData.descOwner || '—'}</span>
            </span>
          </div>
          <div class="info-fact">
            <span class="fact-label">ID deskripsi</span>
            <span class="fact-value mono break">{groupData.descId || '—'}</span>
          </div>
          <div class="info-fact">
            <span class="fact-label">Ephemeral (detik)</span>
            <span class="fact-value">
              {groupData.ephemeral ?? '—'} · trigger {groupData.ephemeralTrigger ?? '—'}
            </span>
          </div>
          <div class="info-fact">
            <span class="fact-label">Addressing mode</span>
            <span class="fact-value mono">{groupData.addressingMode || '—'}</span>
          </div>
          <div class="info-fact">
            <span class="fact-label">Evolution version</span>
            <span class="fact-value mono">{groupData.evolutionVersion ?? '—'}</span>
          </div>
          <div class="info-fact">
            <span class="fact-label">Growth locked expiration</span>
            <span class="fact-value mono">{groupData.growthLockedExpiration ?? '—'}</span>
          </div>
          <div class="info-fact">
            <span class="fact-label">Appeal</span>
            <span class="fact-value break">
              {groupData.appealStatus || '—'}
              {#if groupData.appealUpdateTime}
                · {formatDateTimeUnix(groupData.appealUpdateTime)}
              {/if}
            </span>
          </div>
          <div class="info-fact">
            <span class="fact-label">Linked parent JID</span>
            <span class="fact-value mono break">{groupData.linkedParentJid || '—'}</span>
          </div>
          <div class="info-fact">
            <span class="fact-label">Diambil</span>
            <span class="fact-value">
              {groupData.fetchedAt ? formatDateTimeMs(groupData.fetchedAt) : '—'}
            </span>
          </div>
        </div>

        {#if groupData.desc}
          <div class="group-desc">
            <span class="fact-label">Deskripsi</span>
            <p class="desc-text">{groupData.desc}</p>
          </div>
        {/if}

        <div class="info-columns">
          <div>
            <h4 class="section-title">Mode anggota</h4>
            <dl class="plain-list">
              {#each GROUP_MODES as row (row.key)}
                <div>
                  <dt>{row.label}</dt>
                  <dd class="mono">{groupData[row.key] || '—'}</dd>
                </div>
              {/each}
            </dl>
          </div>
          <div>
            <h4 class="section-title">Status &amp; flag grup</h4>
            <div class="flag-grid">
              {#each GROUP_INFO_FLAGS as flag (flag.key)}
                {const value = $derived(groupData?.[flag.key])}
                <div class="flag-item">
                  <span class="small muted">{flag.label}</span>
                  <Badge
                    tone={value === true ? 'warning' : value === false ? 'neutral' : 'neutral'}
                    icon={value === true ? 'check' : value === false ? 'x' : 'circle'}
                  >
                    {value === true ? flag.trueLabel : value === false ? flag.falseLabel : '—'}
                  </Badge>
                </div>
              {/each}
            </div>
          </div>
        </div>

        <div class="participants-head">
          <div>
            <h4 class="section-title">Peserta ({participants.length})</h4>
            <p class="small muted">
              Peran berasal dari flag metadata admin/superadmin zapo, bukan dari nama tampilan.
            </p>
          </div>
          <div class="cluster">
            <Badge tone="danger" icon="crown">{groupData.superAdminCount} superadmin</Badge>
            <Badge tone="warning" icon="shield">{groupData.adminCount} admin</Badge>
          </div>
        </div>

        {#if participants.length === 0}
          <p class="small muted">Metadata tidak memuat daftar peserta.</p>
        {:else}
          <div class="table-wrap participants-table">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Nama / nomor</th>
                  <th>Peran</th>
                  <th>JID</th>
                  <th>LID</th>
                  <th>Nomor telepon</th>
                  <th>Kedaluwarsa</th>
                </tr>
              </thead>
              <tbody>
                {#each participants as participant, index (`${participant.jid || participant.lid || participant.phoneNumber || 'p'}-${index}`)}
                  {const role = $derived(participantRoleInfo(participant.role))}
                  <tr>
                    <td class="break">
                      <div class="cluster">
                        <strong>
                          {participant.displayName ||
                            (participant.username ? `@${participant.username}` : null) ||
                            participant.phoneNumber ||
                            participant.jid ||
                            '—'}
                        </strong>
                        {#if participant.isBot}
                          <Badge tone="accent" icon="bot">Bot</Badge>
                        {/if}
                      </div>
                      {#if participant.displayName && participant.username}
                        <div class="small muted">@{participant.username}</div>
                      {/if}
                    </td>
                    <td>
                      <Badge tone={role.tone} icon={role.icon} title={role.description}>
                        {role.label}
                      </Badge>
                    </td>
                    <td class="mono small break">{participant.jid || '—'}</td>
                    <td class="mono small break">{participant.lid || '—'}</td>
                    <td class="mono small break">{participant.phoneNumber || '—'}</td>
                    <td class="nowrap small">
                      {participant.expirationSeconds ?? '—'}
                    </td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
        {/if}

        <details class="raw-details">
          <summary>JSON metadata lengkap</summary>
          <pre class="code-block">{prettyJson(groupData)}</pre>
        </details>
      {/if}
    </section>
  {/if}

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

  .info-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 11px;
  }

  .info-fact {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 10px 12px;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface-2);
    min-width: 0;
  }

  .fact-label {
    color: var(--muted);
    font-size: 10.5px;
    font-weight: 650;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .fact-value {
    color: var(--text);
    font-size: 12.5px;
    line-height: 1.45;
    word-break: break-word;
  }

  .block {
    display: block;
  }

  .group-desc {
    margin-top: 12px;
    padding: 12px;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface-2);
  }

  .desc-text {
    margin-top: 5px;
    white-space: pre-wrap;
    color: var(--text-soft);
    font-size: 12.5px;
    line-height: 1.55;
  }

  .info-columns {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 2fr);
    gap: 18px;
    margin-top: 6px;
  }

  .plain-list {
    display: flex;
    flex-direction: column;
    gap: 7px;
    margin: 0;
  }

  .plain-list > div {
    display: flex;
    justify-content: space-between;
    gap: 10px;
    padding: 7px 10px;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface-2);
  }

  .plain-list dt {
    color: var(--muted);
    font-size: 11.5px;
  }

  .plain-list dd {
    margin: 0;
    color: var(--text);
    font-size: 12px;
  }

  .flag-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 7px;
  }

  .flag-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 7px 10px;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface-2);
  }

  .participants-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    margin-top: 6px;
  }

  .participants-table {
    margin-top: 4px;
    max-height: 460px;
    overflow: auto;
  }

  .raw-details {
    margin-top: 16px;
  }

  .raw-details summary {
    cursor: pointer;
    font-size: 12.5px;
    font-weight: 600;
    color: var(--text-soft);
    padding: 6px 0;
  }

  .raw-details summary:hover {
    color: var(--text);
  }

  .raw-details .code-block {
    margin-top: 8px;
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
    .rule-grid,
    .info-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (max-width: 900px) {
    .info-columns {
      grid-template-columns: 1fr;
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
    .list-pair,
    .info-grid,
    .flag-grid {
      grid-template-columns: 1fr;
    }
  }
</style>
