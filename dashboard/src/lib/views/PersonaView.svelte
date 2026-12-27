<script>
  import Icon from '#lib/components/Icon.svelte'
  import Badge from '#lib/components/Badge.svelte'
  import Toggle from '#lib/components/Toggle.svelte'
  import EmptyState from '#lib/components/EmptyState.svelte'
  import {
    PERSONA_FIELD_GROUPS,
    PERSONA_LIMITS,
    formatPersonaBytes,
    getPersonaPath,
    parsePersonaExamples,
    setPersonaPath
  } from '#lib/persona.js'
  import { formatDateTimeMs, relativeMs } from '#lib/format.js'

  let { app } = $props()

  const draft = $derived(app.personaDraft)
  const meta = $derived(app.persona?.meta || null)
  const examplesCount = $derived(
    draft ? parsePersonaExamples(draft.examplesText).length : 0
  )
  const profileLength = $derived(draft ? String(draft.profile || '').trim().length : 0)
  const characterLength = $derived(draft ? String(draft.character || '').trim().length : 0)
  const fieldCount = $derived(
    PERSONA_FIELD_GROUPS.reduce((total, group) => total + group.fields.length, 0)
  )
  const updatedAt = $derived(
    meta?.updatedAt
      ? `${formatDateTimeMs(meta.updatedAt)} · ${relativeMs(meta.updatedAt)}`
      : 'Belum pernah'
  )
  const enabled = $derived(
    draft ? Boolean(draft.config?.enabled) : app.persona?.config?.enabled !== false
  )

  function valueOf(path) {
    return getPersonaPath(draft?.config || {}, path)
  }

  function setValue(path, value) {
    if (!draft) return
    setPersonaPath(draft.config, path, value)
  }

  function setNumber(path, raw, integer = false) {
    const text = String(raw ?? '').trim()
    if (text === '') {
      setValue(path, '')
      return
    }
    const num = Number(text)
    setValue(path, Number.isFinite(num) ? (integer ? Math.trunc(num) : num) : '')
  }

  function setPair(path, index, raw) {
    const existing = valueOf(path)
    const current = Array.isArray(existing) ? [...existing] : [0, 0]
    const text = String(raw ?? '').trim()
    current[index] = text === '' ? '' : Number(text)
    setValue(path, current)
  }

  function setLines(path, text) {
    setValue(
      path,
      String(text ?? '')
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
    )
  }

  function linesText(path) {
    const value = valueOf(path)
    return Array.isArray(value) ? value.join('\n') : ''
  }

  function linesCount(path) {
    const value = valueOf(path)
    return Array.isArray(value) ? value.filter((item) => String(item).trim()).length : 0
  }

  function fileInfo(key) {
    const info = meta?.files?.[key]
    if (!info) return '—'
    return `${info.exists ? formatPersonaBytes(info.size) : 'belum ada'} · ${
      info.updatedAt ? formatDateTimeMs(info.updatedAt) : '—'
    }`
  }
</script>

<div class="page-stack fade-in">
  <section class="card card-pad persona-head">
    <div class="head-main">
      <span class="icon-box tone-accent"><Icon name="sparkles" size={22} /></span>
      <div>
        <div class="cluster title-row">
          <h2>Persona Celia</h2>
          <Badge tone={enabled ? 'success' : 'neutral'} icon={enabled ? 'check-circle' : 'pause'}>
            {enabled ? 'Persona aktif' : 'Persona nonaktif'}
          </Badge>
          <Badge
            tone={app.personaDirty ? 'warning' : 'neutral'}
            icon={app.personaDirty ? 'pen-line' : 'check'}
          >
            {app.personaDirty ? 'Ada perubahan belum disimpan' : 'Tersinkron'}
          </Badge>
        </div>
        <p class="head-desc">
          Edit isi persona (<span class="mono">persona.md</span>,
          <span class="mono">character.md</span>, <span class="mono">examples.json</span>) dan
          konfigurasi <span class="mono">config.persona</span> langsung dari web. Field config lain
          dan rahasia tidak diubah. Celia tetap mengaku sebagai AI bila ditanya.
        </p>
      </div>
    </div>
    <div class="cluster head-actions">
      <button
        class="btn btn-secondary btn-sm"
        onclick={() => app.reloadPersonaFromDisk()}
        disabled={app.personaBusy || app.personaLoading}
      >
        {#if app.personaBusy}
          <span class="spinner"></span>
        {:else}
          <Icon name="refresh-cw" size={14} />
        {/if}
        Muat ulang dari disk
      </button>
      <button
        class="btn btn-ghost btn-sm"
        onclick={() => app.resetPersonaDraft()}
        disabled={!app.personaDirty || app.personaBusy}
      >
        <Icon name="rotate-ccw" size={14} /> Buang perubahan
      </button>
      <button
        class="btn btn-primary btn-sm"
        onclick={() => app.savePersonaDraft()}
        disabled={app.personaBusy || app.personaLoading || !app.personaDirty}
      >
        {#if app.personaBusy}
          <span class="spinner"></span>
        {:else}
          <Icon name="save" size={14} />
        {/if}
        Simpan persona
      </button>
    </div>
  </section>

  {#if app.personaError}
    <div class="alert alert-danger" role="alert">
      <Icon name="alert-triangle" size={17} />
      <div class="grow">
        <strong>Gagal memuat persona</strong>
        <p class="break">{app.personaError}</p>
      </div>
      <button
        class="btn btn-sm btn-secondary"
        onclick={() => app.loadPersona({ notify: true })}
      >
        Coba lagi
      </button>
    </div>
  {/if}

  {#if app.personaLoading && !draft}
    <section class="card card-pad">
      <p class="small muted"><span class="spinner"></span> Memuat persona…</p>
    </section>
  {:else if !draft}
    <section class="card card-pad">
      <EmptyState
        icon="sparkles"
        title="Persona belum dimuat"
        description="Muat data persona dari server untuk mulai mengedit profil, karakter, contoh, dan config."
      >
        <button
          class="btn btn-sm btn-primary"
          onclick={() => app.loadPersona({ notify: true })}
          disabled={app.personaLoading}
        >
          <Icon name="refresh-cw" size={13} /> Muat persona
        </button>
      </EmptyState>
    </section>
  {:else}
    <section class="card card-pad">
      <div class="card-head">
        <div>
          <h3 class="card-title">Berkas persona</h3>
          <p class="card-sub">
            Teks disimpan apa adanya (newline dinormalisasi) dan divalidasi ulang backend.
          </p>
        </div>
        <Badge tone="neutral" icon="clock">Diperbarui {updatedAt}</Badge>
      </div>

      <div class="grid-2 persona-files">
        <label class="field">
          <span class="field-label">
            persona.md
            <span class="count-pill">{profileLength}/{PERSONA_LIMITS.profileMaxChars}</span>
          </span>
          <textarea
            class="textarea persona-textarea"
            rows="10"
            bind:value={app.personaDraft.profile}
            disabled={app.personaBusy}
            placeholder="Profil singkat Celia…"
          ></textarea>
          <span class="field-hint">File: {fileInfo('profile')}</span>
        </label>
        <label class="field">
          <span class="field-label">
            character.md
            <span class="count-pill">{characterLength}/{PERSONA_LIMITS.characterMaxChars}</span>
          </span>
          <textarea
            class="textarea persona-textarea"
            rows="10"
            bind:value={app.personaDraft.character}
            disabled={app.personaBusy}
            placeholder="Karakter dan gaya bicara Celia…"
          ></textarea>
          <span class="field-hint">File: {fileInfo('character')}</span>
        </label>
      </div>

      <label class="field examples-field">
        <span class="field-label">
          examples.json
          <span class="count-pill">
            {examplesCount}/{PERSONA_LIMITS.examplesMaxItems} contoh
          </span>
        </span>
        <textarea
          class="textarea"
          rows="5"
          bind:value={app.personaDraft.examplesText}
          disabled={app.personaBusy}
          placeholder="Satu contoh percakapan per baris…"
        ></textarea>
        <span class="field-hint">
          Satu contoh per baris, maks {PERSONA_LIMITS.examplesMaxItems} contoh, tiap contoh maks
          {PERSONA_LIMITS.exampleMaxChars} karakter. File: {fileInfo('examples')}
        </span>
      </label>
    </section>

    <section class="card card-pad">
      <div class="card-head">
        <div>
          <h3 class="card-title">Konfigurasi persona</h3>
          <p class="card-sub">
            {fieldCount} field dari whitelist backend; nilai divalidasi tipe, rentang, dan daftar
            sebelum ditulis.
          </p>
        </div>
        <Badge tone="accent" icon="sliders">config.persona</Badge>
      </div>

      <div class="persona-groups">
        {#each PERSONA_FIELD_GROUPS as group (group.id)}
          <details class="persona-group" open={group.id === 'identity'}>
            <summary class="persona-summary">
              <span class="summary-main">
                <strong>{group.title}</strong>
                <span class="small muted">{group.description}</span>
              </span>
              <span class="summary-meta">
                <Badge tone="neutral">{group.fields.length} field</Badge>
                <span class="chev"><Icon name="chevron-down" size={16} /></span>
              </span>
            </summary>
            <div class="persona-fields">
              {#each group.fields as field (field.path)}
                {#if field.type === 'boolean'}
                  <Toggle
                    label={field.label}
                    hint={field.hint}
                    checked={Boolean(valueOf(field.path))}
                    onToggle={(checked) => setValue(field.path, checked)}
                    disabled={app.personaBusy}
                  />
                {:else if field.type === 'select'}
                  <label class="field">
                    <span class="field-label">{field.label}</span>
                    <select
                      class="select"
                      value={valueOf(field.path)}
                      onchange={(event) => setValue(field.path, event.currentTarget.value)}
                      disabled={app.personaBusy}
                    >
                      {#each field.options as option (option.value)}
                        <option value={option.value}>{option.label}</option>
                      {/each}
                    </select>
                    <span class="field-hint">{field.hint}</span>
                  </label>
                {:else if field.type === 'text'}
                  <label class="field">
                    <span class="field-label">{field.label}</span>
                    <input
                      class="input"
                      type="text"
                      maxlength={field.maxLength}
                      value={valueOf(field.path) ?? ''}
                      oninput={(event) => setValue(field.path, event.currentTarget.value)}
                      disabled={app.personaBusy}
                    />
                    <span class="field-hint">{field.hint}</span>
                  </label>
                {:else if field.type === 'int' || field.type === 'float'}
                  <label class="field">
                    <span class="field-label">{field.label}</span>
                    <input
                      class="input"
                      type="number"
                      min={field.min}
                      max={field.max}
                      step={field.type === 'int' ? 1 : (field.step ?? 'any')}
                      value={valueOf(field.path) ?? ''}
                      oninput={(event) =>
                        setNumber(field.path, event.currentTarget.value, field.type === 'int')}
                      disabled={app.personaBusy}
                    />
                    <span class="field-hint">{field.hint} · rentang {field.min}–{field.max}</span>
                  </label>
                {:else if field.type === 'pair'}
                  <div class="field field-wide">
                    <span class="field-label">{field.label}</span>
                    <div class="pair-inputs">
                      <input
                        class="input"
                        type="number"
                        min={field.min}
                        max={field.max}
                        value={valueOf(field.path)?.[0] ?? ''}
                        oninput={(event) => setPair(field.path, 0, event.currentTarget.value)}
                        disabled={app.personaBusy}
                        aria-label={`${field.label} minimum`}
                      />
                      <span class="muted">–</span>
                      <input
                        class="input"
                        type="number"
                        min={field.min}
                        max={field.max}
                        value={valueOf(field.path)?.[1] ?? ''}
                        oninput={(event) => setPair(field.path, 1, event.currentTarget.value)}
                        disabled={app.personaBusy}
                        aria-label={`${field.label} maksimum`}
                      />
                    </div>
                    <span class="field-hint">{field.hint} · rentang {field.min}–{field.max}</span>
                  </div>
                {:else if field.type === 'lines'}
                  <label class="field field-wide">
                    <span class="field-label">
                      {field.label}
                      <span class="count-pill">
                        {linesCount(field.path)}/{field.maxItems}
                      </span>
                    </span>
                    <textarea
                      class="textarea textarea-sm"
                      rows="3"
                      value={linesText(field.path)}
                      oninput={(event) => setLines(field.path, event.currentTarget.value)}
                      disabled={app.personaBusy}
                      placeholder="Satu item per baris"
                    ></textarea>
                    <span class="field-hint">{field.hint}</span>
                  </label>
                {/if}
              {/each}
            </div>
          </details>
        {/each}
      </div>
    </section>

    <section class="card card-pad">
      <div class="between footer-row">
        <div class="small muted footer-note">
          <strong>Catatan:</strong> simpan menulis file di folder <span class="mono">persona/</span> dan
          <span class="mono">config/config.json</span> lalu memuat ulang ke runtime. Field rahasia dan
          config lain tidak ikut berubah. Tindakan tercatat di audit log.
        </div>
        <div class="cluster">
          <button
            class="btn btn-ghost"
            onclick={() => app.resetPersonaDraft()}
            disabled={!app.personaDirty || app.personaBusy}
          >
            <Icon name="rotate-ccw" size={15} /> Buang perubahan
          </button>
          <button
            class="btn btn-primary"
            onclick={() => app.savePersonaDraft()}
            disabled={app.personaBusy || app.personaLoading || !app.personaDirty}
          >
            {#if app.personaBusy}
              <span class="spinner"></span>
            {:else}
              <Icon name="save" size={15} />
            {/if}
            Simpan persona
          </button>
        </div>
      </div>
    </section>
  {/if}
</div>

<style>
  .persona-head {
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
    flex: 1 1 460px;
  }

  .title-row h2 {
    font-size: 18px;
    font-weight: 700;
  }

  .head-desc {
    margin-top: 5px;
    color: var(--text-soft);
    font-size: 13px;
    line-height: 1.55;
    max-width: 780px;
  }

  .head-actions {
    align-items: flex-start;
  }

  .persona-files {
    gap: 16px;
  }

  .persona-textarea {
    min-height: 220px;
    font-family: var(--font-sans);
  }

  .examples-field {
    margin-top: 16px;
  }

  .persona-groups {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .persona-group {
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface-2);
    overflow: hidden;
  }

  .persona-summary {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 12px 14px;
    cursor: pointer;
    list-style: none;
  }

  .persona-summary::-webkit-details-marker {
    display: none;
  }

  .persona-summary:hover {
    background: var(--surface-3);
  }

  .summary-main {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .summary-main strong {
    font-size: 13px;
    font-weight: 650;
    color: var(--text);
  }

  .summary-meta {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    flex: 0 0 auto;
  }

  .chev {
    display: inline-flex;
    color: var(--muted);
    transition: transform 0.18s var(--ease);
  }

  .persona-group[open] .chev {
    transform: rotate(180deg);
  }

  .persona-fields {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
    padding: 14px;
    border-top: 1px solid var(--border);
    background: var(--surface-1);
  }

  .field-wide {
    grid-column: 1 / -1;
  }

  .pair-inputs {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .pair-inputs .input {
    flex: 1 1 0;
    min-width: 0;
  }

  .footer-row {
    align-items: flex-start;
  }

  .footer-note {
    max-width: 720px;
    line-height: 1.55;
  }

  @media (max-width: 900px) {
    .persona-files,
    .persona-fields {
      grid-template-columns: 1fr;
    }
  }
</style>
