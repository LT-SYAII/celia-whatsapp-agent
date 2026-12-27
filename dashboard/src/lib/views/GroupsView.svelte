<script>
  import Icon from '#lib/components/Icon.svelte'
  import Badge from '#lib/components/Badge.svelte'
  import Toggle from '#lib/components/Toggle.svelte'
  import EmptyState from '#lib/components/EmptyState.svelte'
  import ChatSelector from '#lib/components/ChatSelector.svelte'
  import AdvancedSection from '#lib/components/AdvancedSection.svelte'
  import {
    ADMIN_TOOL_OPTIONS,
    GROUP_INFO_FLAGS,
    GROUP_MODES,
    MODES,
    modeInfo,
    participantRoleInfo
  } from '#lib/navigation.js'
  import {
    formatDateTimeMs,
    formatDateTimeUnix,
    formatRatio,
    isGroupJid,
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
  const summaryGroup = $derived(groupData || cachedGroup)
  const visibleGroups = $derived((app.visibleChats || []).filter((row) => row.isGroup))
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
        groupsOnly
        label="Pilih grup"
        hint="Daftar ini hanya menampilkan grup yang nama, jumlah anggota, dan status admin Celia-nya sudah diketahui."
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
            <Badge
              tone={selectedGroup?.hasCustomSettings ? 'info' : 'neutral'}
              icon={selectedGroup?.hasCustomSettings ? 'sliders' : 'check'}
            >
              {selectedGroup?.hasCustomSettings ? 'Punya aturan khusus' : 'Ikut pengaturan umum'}
            </Badge>
            {#if customInfo?.updatedAt}
              <Badge tone="neutral" icon="clock">
                Diubah {formatDateTimeUnix(customInfo.updatedAt)}
              </Badge>
            {/if}
          </div>
          <p class="small muted break selected-jid">{app.selectedChatLabel}</p>
        {:else}
          <p class="small muted">Belum ada grup atau chat dipilih.</p>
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
            onclick={() => app.refresh()}
            disabled={app.loading || app.busy}
          >
            <Icon name="refresh-cw" size={14} /> Segarkan
          </button>
        </div>
      </div>
    </div>

    {#if app.hiddenGroupCount > 0}
      <div class="alert alert-info inline-alert">
        <Icon name="info" size={16} />
        <span>
          {app.hiddenGroupCount} grup disembunyikan karena informasi grupnya belum lengkap. Klik
          <strong>Sinkronkan daftar grup</strong> untuk mencoba mengambil ulang datanya.
        </span>
      </div>
    {/if}
  </section>

  {#if selectedChat && isGroup}
    <section class="card card-pad group-summary-card">
      <div class="head-main">
        <span class="icon-box tone-accent"><Icon name="users" size={22} /></span>
        <div>
          <div class="cluster">
            <h2>{summaryGroup?.subject || 'Info grup belum tersedia'}</h2>
            {#if summaryGroup}
              <Badge tone="neutral" icon="users">{summaryGroup.participantCount} anggota</Badge>
              <Badge tone="neutral" icon="shield">{summaryGroup.adminCount} admin</Badge>
              <Badge
                tone={summaryGroup.botIsAdmin ? 'success' : 'warning'}
                icon={summaryGroup.botIsAdmin ? 'shield-check' : 'alert-triangle'}
              >
                {summaryGroup.botIsAdmin ? 'Bot adalah admin' : 'Bot bukan admin'}
              </Badge>
            {/if}
          </div>
          <p class="head-desc">
            {summaryGroup
              ? 'Informasi grup sudah lengkap. Atur cara Celia menjawab di grup ini lewat pilihan di bawah.'
              : 'Data grup belum selesai dimuat. Coba klik Perbarui info grup.'}
          </p>
        </div>
      </div>
      <button
        class="btn btn-sm btn-secondary"
        onclick={() => app.reloadGroupDetails()}
        disabled={app.groupDetailsBusy}
      >
        {#if app.groupDetailsBusy}
          <span class="spinner"></span>
        {:else}
          <Icon name="refresh-cw" size={14} />
        {/if}
        Perbarui info grup
      </button>
    </section>
  {/if}

  {#if !selectedChat}
    <section class="card card-pad">
      <EmptyState
        icon="users"
        title="Pilih grup atau chat"
        description={app.visibleChats.length === 0
          ? 'Belum ada grup dengan informasi lengkap. Klik Sinkronkan daftar grup di atas untuk mengambil data dari WhatsApp.'
          : 'Pilih salah satu grup atau chat di atas untuk melihat pengaturannya.'}
      >
        <button
          class="btn btn-sm btn-primary"
          onclick={() => app.syncGroupList()}
          disabled={app.loading || app.busy}
        >
          <Icon name="users" size={13} /> Sinkronkan daftar grup
        </button>
      </EmptyState>
    </section>
  {:else if visibleGroups.length === 0}
    <section class="card card-pad">
      <EmptyState
        icon="users"
        title="Belum ada grup dengan informasi lengkap"
        description="Grup baru ditampilkan setelah nama, jumlah anggota, dan status admin Celia berhasil diambil dari WhatsApp."
      >
        <button
          class="btn btn-sm btn-primary"
          onclick={() => app.syncGroupList()}
          disabled={app.loading || app.busy}
        >
          <Icon name="users" size={13} /> Sinkronkan daftar grup
        </button>
      </EmptyState>
    </section>
  {:else if !isGroup}
    <section class="card card-pad">
      <EmptyState
        icon="message-square"
        title="Ini chat pribadi"
        description="Pengaturan khusus grup tidak berlaku untuk chat pribadi. Celia akan memakai pengaturan umum untuk chat ini."
      >
        <button class="btn btn-sm btn-secondary" onclick={() => app.setView('overview')}>
          <Icon name="layout-dashboard" size={13} /> Kembali ke Beranda
        </button>
      </EmptyState>
    </section>
  {:else if !app.groupEdit}
    <section class="card card-pad">
      <EmptyState
        icon="sliders"
        title="Pengaturan grup belum tersedia"
        description="Data pengaturan grup ini belum termuat. Coba segarkan data atau pilih grup lain."
      >
        <button class="btn btn-sm btn-secondary" onclick={() => app.refresh()} disabled={app.loading}>
          <Icon name="refresh-cw" size={13} /> Muat ulang data
        </button>
      </EmptyState>
    </section>
  {:else}
    <section class="card card-pad">
      <div class="card-head">
        <div>
          <h3 class="card-title">Pengaturan utama grup ini</h3>
          <p class="card-sub">
            Perubahan langsung dipakai Celia setelah tombol Simpan diklik.
          </p>
        </div>
        <Badge tone="accent" icon="sliders">Utama</Badge>
      </div>

      <div class="grid-2 form-pair">
        <label class="field">
          <span class="field-label">Mode di grup ini</span>
          <select class="select" bind:value={app.groupEdit.mode}>
            {#each MODES as item (item.value)}
              <option value={item.value}>{item.label}</option>
            {/each}
          </select>
          <span class="field-hint">{modeInfo(app.groupEdit.mode).description}</span>
        </label>

        <label class="field">
          <span class="field-label">Siapa yang boleh memakai fitur admin</span>
          <select class="select" bind:value={app.groupEdit.groupAdminTools}>
            {#each ADMIN_TOOL_OPTIONS as item (item.value)}
              <option value={item.value}>{item.label}</option>
            {/each}
          </select>
          <span class="field-hint">
            Menentukan siapa yang boleh meminta aksi admin lewat Celia.
          </span>
        </label>
      </div>

      <h3 class="section-title">Cara Celia menjawab di grup ini</h3>
      <div class="toggle-grid">
        <Toggle
          label="Celia boleh membalas di grup ini"
          hint="Matikan kalau Celia tidak boleh ikut ngobrol di grup ini."
          checked={app.groupEdit.conversationEnabled}
          onToggle={(value) => (app.groupEdit.conversationEnabled = value)}
        />
        <Toggle
          label="Kirim stiker di setiap balasan"
          hint="Stiker ditambahkan setelah balasan teks."
          checked={app.groupEdit.stickerOnEveryReply}
          onToggle={(value) => (app.groupEdit.stickerOnEveryReply = value)}
        />
        <Toggle
          label="Balas stiker dengan stiker"
          hint="Saat anggota mengirim stiker, Celia ikut membalas stiker."
          checked={app.groupEdit.stickerReplyToSticker}
          onToggle={(value) => (app.groupEdit.stickerReplyToSticker = value)}
        />
        <Toggle
          label="Celia boleh ikut ngobrol sendiri"
          hint="Mengikuti batas otonomi, jeda, dan jumlah balasan per jam."
          checked={app.groupEdit.autonomy.enabled}
          onToggle={(value) => (app.groupEdit.autonomy.enabled = value)}
        />
      </div>

      <div class="editor-actions">
        <button
          class="btn btn-primary"
          onclick={() => app.saveGroupSettings()}
          disabled={app.busy || !isGroup}
        >
          {#if app.busy}
            <span class="spinner"></span> Memproses…
          {:else}
            <Icon name="save" size={15} /> Simpan perubahan grup
          {/if}
        </button>
        <button
          class="btn btn-danger-soft"
          onclick={() => app.resetGroupSettings()}
          disabled={app.busy || !isGroup}
        >
          <Icon name="rotate-ccw" size={15} /> Kembalikan ke pengaturan umum
        </button>
      </div>
    </section>

    <AdvancedSection
      title="Pengaturan lanjutan grup"
      description="Batas ikut ngobrol, aturan peringatan otomatis, daftar kata/domain, dan aksi lain."
    >
      <div class="advanced-groups">
        <section>
          <div class="card-head">
            <div>
              <h3 class="card-title">Batas ikut ngobrol sendiri</h3>
              <p class="card-sub">Dipakai saat opsi “Celia boleh ikut ngobrol sendiri” aktif.</p>
            </div>
            <Badge tone={app.groupEdit.autonomy.enabled ? 'success' : 'neutral'} icon="zap">
              {app.groupEdit.autonomy.enabled ? 'Aktif' : 'Nonaktif'}
            </Badge>
          </div>
          <div class="grid-2 form-pair">
            <label class="field">
              <span class="field-label">Jeda minimum antar balasan (detik)</span>
              <input
                class="input"
                type="number"
                min="0"
                max="86400"
                step="1"
                bind:value={app.groupEdit.autonomy.minIntervalSec}
              />
              <span class="field-hint">Contoh: 45 detik berarti Celia menunggu 45 detik sebelum ikut lagi.</span>
            </label>
            <label class="field">
              <span class="field-label">Maksimal balasan per jam</span>
              <input
                class="input"
                type="number"
                min="1"
                max="1000"
                step="1"
                bind:value={app.groupEdit.autonomy.maxRepliesPerHour}
              />
              <span class="field-hint">Batas 1–1000 balasan per jam di grup ini.</span>
            </label>
            <label class="field">
              <span class="field-label">Peluang mengirim media (0–1)</span>
              <input
                class="input"
                type="number"
                min="0"
                max="1"
                step="0.01"
                bind:value={app.groupEdit.autonomy.mediaChance}
              />
              <span class="field-hint">Saat ini sekitar {formatRatio(app.groupEdit.autonomy.mediaChance)}.</span>
            </label>
            <label class="field">
              <span class="field-label">Peluang hanya kirim stiker (0–1)</span>
              <input
                class="input"
                type="number"
                min="0"
                max="1"
                step="0.01"
                bind:value={app.groupEdit.autonomy.stickerOnlyChance}
              />
              <span class="field-hint">
                Saat ini sekitar {formatRatio(app.groupEdit.autonomy.stickerOnlyChance)}.
              </span>
            </label>
          </div>
        </section>

        <section>
          <div class="card-head">
            <div>
              <h3 class="card-title">Aturan peringatan otomatis</h3>
              <p class="card-sub">Angka kecil berarti Celia lebih cepat menegur. Isi 0 untuk mematikan aturan itu.</p>
            </div>
            <Badge tone="warning" icon="shield">Aturan</Badge>
          </div>

          <div class="grid-4 rule-grid">
            <label class="field">
              <span class="field-label">Toleransi link</span>
              <input class="input" type="number" min="0" max="100" step="1" bind:value={app.groupEdit.rules.links} />
              <span class="field-hint">0–100</span>
            </label>
            <label class="field">
              <span class="field-label">Toleransi kata kasar</span>
              <input class="input" type="number" min="0" max="100" step="1" bind:value={app.groupEdit.rules.badWords} />
              <span class="field-hint">0–100</span>
            </label>
            <label class="field">
              <span class="field-label">Toleransi spam beruntun</span>
              <input class="input" type="number" min="0" max="100" step="1" bind:value={app.groupEdit.rules.flood} />
              <span class="field-hint">0–100</span>
            </label>
            <label class="field">
              <span class="field-label">Batas pesan per menit</span>
              <input class="input" type="number" min="1" max="1000" step="1" bind:value={app.groupEdit.rules.maxMessagesPerMinute} />
              <span class="field-hint">1–1000 pesan</span>
            </label>
          </div>

          <div class="list-fields">
            <label class="field">
              <span class="field-label">
                Domain link yang diizinkan
                <span class="count-pill">{splitList(app.groupEdit.allowedLinkDomains).length} item</span>
              </span>
              <textarea
                class="textarea textarea-sm"
                rows="2"
                placeholder="contoh.com, docs.contoh.com"
                bind:value={app.groupEdit.allowedLinkDomains}
              ></textarea>
              <span class="field-hint">Pisahkan dengan koma atau baris baru. Maksimal 50 domain.</span>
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
                <span class="field-hint">Maksimal 200 kata; pisahkan dengan koma atau baris baru.</span>
              </label>
              <label class="field">
                <span class="field-label">
                  Nomor yang dikecualikan
                  <span class="count-pill">{splitList(app.groupEdit.whitelist).length} item</span>
                </span>
                <textarea
                  class="textarea textarea-sm"
                  rows="2"
                  placeholder="628xxx, 628yyy"
                  bind:value={app.groupEdit.whitelist}
                ></textarea>
                <span class="field-hint">Nomor di sini tidak kena moderasi otomatis. Maksimal 200 nomor.</span>
              </label>
            </div>
          </div>
        </section>

        <section class="advanced-actions">
          <div class="cluster">
            <button
              class="btn btn-sm btn-ghost"
              onclick={() => app.reloadGroupEditor()}
              disabled={!selectedChat}
            >
              <Icon name="rotate-ccw" size={14} /> Muat ulang isian
            </button>
            <button
              class="btn btn-sm btn-ghost"
              onclick={() => app.resetChatUsage()}
              disabled={app.busy || !selectedChat}
            >
              <Icon name="zap" size={14} /> Reset pemakaian AI chat ini
            </button>
          </div>
          <div class="cluster">
            <button class="btn btn-sm btn-secondary" onclick={() => app.setView('moderation')}>
              <Icon name="shield" size={14} /> Moderasi
            </button>
            <button class="btn btn-sm btn-secondary" onclick={() => app.setView('messaging')}>
              <Icon name="send" size={14} /> Kirim pesan
            </button>
            <button class="btn btn-sm btn-secondary" onclick={() => app.setView('diagnostics')}>
              <Icon name="activity" size={14} /> Catatan &amp; Diagnostik
            </button>
            <button class="btn btn-sm btn-secondary" onclick={() => app.setView('approvals')}>
              <Icon name="inbox" size={14} /> Perlu Persetujuan
            </button>
          </div>
        </section>
      </div>
    </AdvancedSection>

    <AdvancedSection
      title={groupData ? `Detail grup & daftar anggota (${participants.length})` : 'Detail grup & daftar anggota'}
      description="Nama, deskripsi, izin grup, semua peserta, peran admin, status bot admin, dan data teknis dari WhatsApp."
    >
      <div class="between detail-toolbar">
        <div class="cluster">
          {#if groupData}
            <Badge
              tone={groupData.botIsAdmin ? 'success' : 'warning'}
              icon={groupData.botIsAdmin ? 'shield-check' : 'alert-triangle'}
            >
              {groupData.botIsAdmin ? 'Bot adalah admin' : 'Bot bukan admin'}
            </Badge>
            <Badge tone="neutral" icon="users">{groupData.participantCount} peserta</Badge>
          {/if}
        </div>
        <div class="cluster">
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
            <strong>Gagal memuat detail grup</strong>
            <p class="break">{app.groupDetailsError}</p>
          </div>
          <button class="btn btn-sm btn-secondary" onclick={() => app.loadGroupDetails()}>
            Coba lagi
          </button>
        </div>
      {:else if !groupData}
        {#if app.groupDetailsBusy}
          <p class="small muted"><span class="spinner"></span> Memuat detail grup…</p>
        {:else if cachedGroup}
          <div class="alert alert-info">
            <Icon name="info" size={16} />
            <span>
              Info singkat sudah tersedia: <strong>{cachedGroup.subject || '—'}</strong> ·
              {cachedGroup.participantCount} peserta · {cachedGroup.adminCount} admin · bot
              {cachedGroup.botIsAdmin ? 'admin' : 'bukan admin'}. Klik
              <strong>Muat metadata</strong> untuk detail lengkap.
            </span>
          </div>
        {:else}
          <p class="small muted">
            Detail grup belum dimuat. Klik <strong>Muat metadata</strong> untuk mengambil data
            lengkap.
          </p>
        {/if}
      {:else}
        <div class="info-grid">
          <div class="info-fact">
            <span class="fact-label">Nama grup</span>
            <span class="fact-value">{groupData.subject || '—'}</span>
          </div>
          <div class="info-fact">
            <span class="fact-label">ID grup</span>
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
            <span class="fact-label">Nama diubah</span>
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
            <span class="fact-label">Pesan sementara (detik)</span>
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
            <span class="fact-label">Deskripsi grup</span>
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
            <h4 class="section-title">Status &amp; izin grup</h4>
            <div class="flag-grid">
              {#each GROUP_INFO_FLAGS as flag (flag.key)}
                {const value = $derived(groupData?.[flag.key])}
                <div class="flag-item">
                  <span class="small muted">{flag.label}</span>
                  <Badge
                    tone={value === true ? 'warning' : 'neutral'}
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
              Peran diambil dari data admin grup WhatsApp, bukan dari nama tampilan.
            </p>
          </div>
          <div class="cluster">
            <Badge tone="danger" icon="crown">{groupData.superAdminCount} superadmin</Badge>
            <Badge tone="warning" icon="shield">{groupData.adminCount} admin</Badge>
          </div>
        </div>

        {#if participants.length === 0}
          <p class="small muted">Data peserta belum tersedia.</p>
        {:else}
          <div class="table-wrap participants-table">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Nama / nomor</th>
                  <th>Peran</th>
                  <th>ID peserta</th>
                  <th>Nomor telepon</th>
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
                    <td class="mono small break">{participant.jid || participant.lid || '—'}</td>
                    <td class="mono small break">{participant.phoneNumber || '—'}</td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
        {/if}

        <details class="raw-details">
          <summary>Data mentah grup (JSON)</summary>
          <pre class="code-block">{prettyJson(groupData)}</pre>
        </details>
      {/if}
    </AdvancedSection>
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

  .group-summary-card {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
  }

  .head-main {
    display: flex;
    align-items: flex-start;
    gap: 14px;
    min-width: 0;
    flex: 1 1 420px;
  }

  .head-main h2 {
    font-size: 18px;
    font-weight: 710;
    line-height: 1.25;
  }

  .head-desc {
    margin-top: 5px;
    color: var(--text-soft);
    font-size: 13px;
    line-height: 1.55;
  }

  .editor-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 9px;
    margin-top: 18px;
    padding-top: 16px;
    border-top: 1px solid var(--border);
  }

  .advanced-groups {
    display: flex;
    flex-direction: column;
    gap: 20px;
  }

  .advanced-actions {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding-top: 4px;
  }

  .detail-toolbar {
    margin-bottom: 14px;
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
    font-size: 11px;
    font-weight: 650;
    letter-spacing: 0.03em;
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
    margin-top: 14px;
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
    font-size: 12px;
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
    margin-top: 18px;
  }

  .participants-table {
    margin-top: 6px;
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
