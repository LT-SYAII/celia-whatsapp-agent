<p align="center">
  <img src="./assets/logo.png" alt="Celia Logo">
</p>

# Celia - AI WhatsApp Agent

Celia adalah karakter AI perempuan muda yang hidup di akun WhatsApp miliknya sendiri. Dia bisa ikut ngobrol natural seperti manusia, mengirim stiker anime, memahami gambar dan voice note, mengingat percakapan, dan menjalankan tugas admin grup seperti menegur sampai mengeluarkan member yang melanggar.

Dibangun dengan **zapo-js** (implementasi protokol WhatsApp Web) dan **Node.js**, dengan LLM apa pun yang kompatibel dengan API gaya OpenAI (termasuk tool calling dan vision).

> **Status**: proyek pribadi yang aktif dikembangkan. Sudah lolos 461 unit test dan harness evaluasi perilaku (mode mock + live provider LLM), tetapi transport WhatsApp nyata belum pernah diuji penuh di semua jenis grup/akun WhatsApp.
>
> 💸 **Peringatan biaya**: Celia dirancang jalan 24 jam dan bisa memanggil LLM berkali-kali per pesan (moderasi, balasan, tool, vision, pembelajaran). Dengan provider berbayar, pemakaian token/credit bisa tinggi. Pasang budget cap di provider dan baca [Peringatan biaya](#peringatan-biaya-token--credit).

---

## Daftar Isi

- [Visi: Celia seperti manusia asli](#visi-celia-seperti-manusia-asli)
- [Peringatan biaya: token & credit](#peringatan-biaya-token--credit)
- [Fitur](#fitur)
- [Peringatan penting](#peringatan-penting)
- [Arsitektur](#arsitektur)
- [Struktur proyek](#struktur-proyek)
- [Persyaratan](#persyaratan)
- [Instalasi cepat](#instalasi-cepat)
- [Konfigurasi](#konfigurasi)
- [Pairing dan sesi](#pairing-dan-sesi)
- [Persona](#persona)
- [Mood Celia](#mood-celia)
- [Memori dan konteks](#memori-dan-konteks)
- [Social Intelligence](#social-intelligence)
- [Cognitive Engine](#cognitive-engine)
- [Adaptive Learning](#adaptive-learning)
- [Autonomous Governance & Initiative](#autonomous-governance--initiative)
- [Group Social Cognition & Shared Memory](#group-social-cognition--shared-memory)
- [Media: gambar, voice note, dokumen](#media-gambar-voice-note-dokumen)
- [Stiker anime](#stiker-anime)
- [Agent dan katalog tool](#agent-dan-katalog-tool)
- [Moderasi grup](#moderasi-grup)
- [Otonomi dan event realtime](#otonomi-dan-event-realtime)
- [Klien LLM dan ketahanannya](#klien-llm-dan-ketahanannya)
- [Database](#database)
- [Keamanan dan privasi](#keamanan-dan-privasi)
- [Observabilitas & evaluasi perilaku](#observabilitas--evaluasi-perilaku)
- [Testing](#testing)
- [Troubleshooting](#troubleshooting)
- [Batasan yang diketahui](#batasan-yang-diketahui)
- [Ide pengembangan](#ide-pengembangan)
- [Lisensi](#lisensi)

---

## Fitur

| Kategori | Kemampuan |
|---|---|
| **Persona** | Karakter Celia yang mengelola akunnya sendiri: feminin, hangat, penasaran, empatik, suka kaomoji/stiker anime, punya gaya manusiawi dan anti-template chatbot |
| **Diskusi** | Membalas DM, merespons mention, membalas orang yang meng-quote pesannya, ikut obrolan grup secara otonom dengan keputusan `[SKIP]` |
| **Moderasi** | Sistem strike: deteksi link, kata kasar, flood, + penilaian konteks LLM; peringatan lalu kick |
| **Admin grup** | Kick, promote/demote, tambah member, setujui/tolak permintaan gabung, ubah subjek/deskripsi, kunci grup, atur pesan hilang, kelola undangan |
| **Agent tools** | 49 tool di atas socket zapo: pesan, reaksi, poll, stiker, profil, privasi, blokir, pengaturan chat, grup, dan lainnya |
| **Media** | Vision gambar, transkripsi voice note (endpoint OpenAI atau command lokal seperti whisper.cpp), deteksi video/dokumen |
| **Memori** | Riwayat percakapan per chat disimpan di SQLite dan dimuat lagi setelah restart |
| **Sosial** | Mengingat relasi antaranggota, pola interaksi, preferensi/batasan eksplisit, dan kesinambungan percakapan per anggota tanpa mencampur data antar-chat |
| **Kognitif** | Memahami intent pesan, merencanakan tindakan terbatas, mengelola tujuan, memilih aksi secara mandiri, mengevaluasi hasil, dan memiliki state diri fungsional persisten tanpa pernah melewati otorisasi/aplikasi |
| **Adaptif** | Belajar fakta & preferensi per anggota dari bukti pesan, menyimpan provenance/confidence/konflik, beradaptasi bertahap tanpa mengubah identitas inti, dan tahan restart lewat scheduler SQLite |
| **Otonomi** | Menilai nada sosial, mengelola refleksi → diagnosis → strategi → rollback, memprioritaskan pembelajaran, mengambil inisiatif sosial kontekstual dengan rate limit, dan menilai risiko tanpa melewati otorisasi teknis |
| **Grup** | Melacak siklus topik grup, mengingat fakta multi-anggota dengan atribusi, memahami graf sosial, mengenali aturan grup, dan melaporkan pelanggaran ke admin terverifikasi tanpa spam |
| **Ekspresi** | Emoji, kaomoji, multi-bubble reply, stiker anime otomatis (bisa diatur), sesekali stiker saja di momen otonom santai agar hemat token, mood yang naik/turun sesuai perlakukan orang |
| **Realtime** | Mengetahui siapa sedang mengetik/merekam, jumlah online, anggota join/keluar/promote |
| **Operasional** | Reconnect otomatis, retry LLM, batas konkurensi, log proses, audit log aksi admin, dashboard operasional lokal (`src/dashboard.js`) |

---

## Peringatan penting

- Ini otomasi **tidak resmi** dan tidak berafiliasi dengan WhatsApp/Meta. Pemakaian bot pada akun pribadi melanggar ToS WhatsApp dan **berisiko diban**.
- Gunakan **nomor khusus** untuk bot, jangan nomor utama.
- Kick/promote dan perubahan grup hanya berfungsi bila akun bot **admin** di grup tersebut.
- Celia adalah karakter AI yang berjalan di akun WhatsApp miliknya sendiri; pengelola proyek tetap bertanggung jawab atas percakapan, reputasi grup, dan kepatuhan pada aturan grup/ToS WhatsApp.
- Aksi `auto` (kick, ubah grup) dijalankan tanpa konfirmasi. Mulai dari `dry-run`, lihat log beberapa hari, baru naikkan.

---

## Visi: Celia seperti manusia asli

Tujuan proyek ini: Celia terasa seperti manusia yang benar-benar ikut ngobrol, bukan bot yang menjawab satu pesan dengan satu paragraf rapi.

Prinsip yang dipakai:

1. **Ritme, bukan refleks.** Pesan beruntun digabung (debounce), ada jeda "mengetik" acak, pesan dibaca dulu, balasan dipecah jadi beberapa bubble pendek.
2. **Ikut register, bukan ikut template.** Setiap chat dianalisis panjang pesan, slang, emoji, kapital, dan formalitasnya. Contoh pesan member asli ikut dimasukkan ke prompt. Di grup meme Celia boleh satu baris; di chat serius dia menjawab lebih lengkap.
3. **Punya memori sosial dan belajar.** Riwayat chat, ringkasan bergulir, profil member, catatan gaya grup, umpan balik reaksi, dan memori episodik membuat Celia makin mengenal lawan bicara seiring waktu. Phase 5 menambahkan evaluasi diri, strategi adaptif, dan inisiatif sosial yang tetap terbatas oleh privasi serta otorisasi teknis.
4. **Punya ekspresi.** Emoji secukupnya, kaomoji sesekali, reaksi, stiker anime yang dipilih sesuai emosi, dan multi-bubble.
5. **Tahu kapan harus diam.** Di grup, Celia boleh menilai pesan tidak relevan lalu memilih `[SKIP]` daripada memaksakan jawaban.
6. **Sadar konteks.** Pesan yang di-quote ikut masuk prompt, ada info realtime siapa mengetik/online, perubahan grup, dan waktu lokal sesuai timezone nomor bot.
7. **Manusiawi saat mentok.** Alih-alih "Maaf, saya tidak bisa", Celia memakai alasan ringan yang wajar, tetapi tidak pernah mengaku sudah melakukan sesuatu yang belum, dan tidak menjanjikan uang atau pertemuan.

Yang belum membuatnya benar-benar manusia: tidak ada kesadaran, pengalaman pribadi, atau tubuh. Kualitas "manusiawi"-nya bergantung pada model, prompt, dan konteks yang tersedia, dan sebaiknya dinilai sambil membaca log percakapan.

## Peringatan biaya: token & credit

Celia dirancang jalan 24 jam, jadi biaya LLM tidak berhenti saat Anda tidur.

**Yang mengonsumsi token:**

| Sumber | Kapan | Besaran |
|---|---|---|
| Moderasi LLM | tiap pesan grup yang ditandai (atau semua, jika `llmJudge: "all"`) | 1 panggilan + konteks 10 pesan |
| Balasan persona | tiap DM, mention, balasan ke Celia, atau obrolan otonom | 1 panggilan per balasan |
| Loop tool | saat model memanggil tool | 1 panggilan tambahan per langkah, maksimal `llm.maxToolSteps` (4) |
| Vision | setiap gambar yang diproses | token gambar + teks |
| Transkripsi | setiap voice note (jika `TRANSCRIBE_*` atau `llm.transcribeCommand` diisi) | biaya endpoint transkripsi (atau 0 bila lokal) |
| Pembelajaran | refleksi gaya tiap 20 pesan, ringkasan tiap 20, profil member tiap 15 pesan/member | panggilan LLM di background |
| Tagging stiker | sekali saat `npm run tag-stickers` | beberapa gambar per panggilan, 120 stiker |

**Contoh kasar** (ilustrasi, bukan prediksi): satu grup ramai 500 pesan/hari, Celia membalas ~100 kali, prompt rata-rata 3.000 token input + 300 output → ~330.000 token/hari → ~10 juta token/bulan hanya untuk balasan, belum moderasi dan pembelajaran. Lima grup aktif mengalikan angka itu. Harga per token tergantung provider.

**Cara menekan biaya:**

- Pasang **spending limit** di dashboard provider. Ini pertahanan utama.
- Batasi grup lewat `groups.accessMode: "allowlist"` + `groups.allowList`, atau turunkan `persona.autonomy.maxRepliesPerHour` dan naikkan `minIntervalSec`.
- `moderation.llmJudge: "off"` mematikan penilai LLM (aturan link/kata kasar/flood tetap jalan).
- `persona.enabled: false` mematikan obrolan; `selfLearn.enabled`, `summaryEnabled`, `profilesEnabled` mematikan pembelajaran background.
- `llm.vision: false` melewati gambar; `llm.maxTokens` dan `llm.maxToolSteps` lebih kecil menghemat output.
- `persona.stickerOnEveryReply: false` setelah pengujian stiker.
- Pantau log `[llm] ... (prompt/completion token)` yang dicetak tiap request.
- Model reasoning bisa memakai ratusan token reasoning per panggilan. Memakai model lebih murah untuk tugas background akan sangat menghemat (belum dipisah per tugas di kode).

**Menjalankan 24/7:** jalankan di `tmux`/`screen` atau systemd agar tetap hidup, arahkan log ke file dengan rotasi (`npm start 2>&1 | tee -a data/celia.log`), dan sisakan ruang disk untuk `data/zapo.sqlite`, `data/celia.db`, serta `data/stickers/`.

---

## Arsitektur

```
                 ┌──────────────────────────────┐
                 │        zapo-js WaClient       │
                 │  socket WhatsApp Web + store  │
                 └──────────────┬───────────────┘
                                │ event: message, chatstate,
                                │ presence, group, call, ...
                                ▼
                 ┌──────────────────────────────┐
                 │          src/index.js         │
                 │  router pesan & event realtime │
                 └───┬───────────┬───────────┬───┘
                     │           │           │
                     ▼           ▼           ▼
             ┌───────────┐ ┌───────────┐ ┌──────────────┐
             │ moderator │ │ discussion│ │ realtime hub │
             │ strike →  │ │ memori →  │ │ chatstate,   │
             │ warn →    │ │ agent loop│ │ presence,    │
             │ kick      │ │ → tools   │ │ group events │
             └─────┬─────┘ └─────┬─────┘ └──────────────┘
                   │             │
                   ▼             ▼
             ┌───────────┐ ┌──────────────┐
             │ SQLite    │ │  LLM provider │
             │ celia.db  │ │  (OpenAI-like)│
             └───────────┘ └──────────────┘
```

Alur satu pesan masuk:

```
1. event 'message' dari zapo
2. filter status/newsletter, kebijakan akses grup (`accessMode`/`allowList`/`blockList`)
3. resolusi pengirim (PN/LID → nomor telepon via metadata grup)
4. catat ke konteks + memori SQLite + pelajari sinyal sosial (relasi, pola, batasan, topik) dengan filter privasi
5. moderasi (grup): aturan → strike → LLM judge → warn/kick sesuai mode
6. putuskan ikut obrolan: mention / quote ke Celia / autoChatGroups / otonomi
7. susun prompt: karakter + persona + transkrip + konteks sosial/kesinambungan + episode relevan + tujuan + keputusan kognitif + konteks realtime + media
8. agent loop: LLM boleh memanggil tool yang tersedia (admin, reaksi, stiker, poll, ...) dengan allowlist, batas jumlah, dan timeout
9. kirim balasan (multi-bubble) + stiker opsional; refleksi hasil interaksi disimpan ringkas
```

Proses latar (tidak memblokir pengiriman balasan):
- ringkasan chat, refleksi gaya, dan ekstraksi semantik/profil per anggota berjalan batch dengan lease + cursor di `learning_state`;
- tick otonom tiap 5 menit menjalankan review self-governance, expiry/pemangkasan pengetahuan lama, dan pertimbangan inisiatif sosial. Timer ini dibatasi lease, rate limit, jam tenang, dan batas per tick.

---

## Struktur proyek

```
openwa/
├── config/config.json      pengaturan utama (tanpa rahasia)
├── dashboard/              UI SvelteKit modular (Svelte 5 runes, adapter-static)
│   ├── src/app.css         design token & primitif UI (tema gelap/terang, badge, switch, tabel)
│   ├── src/routes/         +page.svelte shell tipis + +layout.svelte (impor app.css)
│   ├── src/lib/dashboard.svelte.js  controller state terpusat (view, polling, toast, dialog, aksi)
│   ├── src/lib/api.js      klien API (timeout, header token, JSON POST)
│   ├── src/lib/navigation.js / format.js / group-settings.js / persona.js / endpoints.js / icons.js  metadata, helper murni, validasi form, draft persona, daftar endpoint, ikon SVG inline
│   ├── src/lib/components/ 11 komponen reusable (Sidebar, Topbar, Badge, Toggle, StatCard, AdvancedSection, dll.)
│   ├── src/lib/views/      10 view modular (Overview, Pairing, Groups, Approvals, Moderation, Messaging, Diagnostics, Persona, Audit, Settings)
│   └── build/              hasil build static yang disajikan src/dashboard.js
├── persona/
│   ├── character.md        kepribadian & batas karakter Celia
│   ├── persona.md          profil gaya menulis Celia
│   └── examples.json       contoh gaya pesan Celia untuk few-shot
├── scripts/
│   ├── eval-behavior.mjs   harness evaluasi perilaku (mock/live LLM, transport mock)
│   ├── learn-persona.js    analisis ekspor chat WhatsApp
│   └── sync-stickers.js    unduh stiker Telegram → WebP
├── src/
│   ├── index.js            entrypoint, router pesan & event
│   ├── whatsapp.js         koneksi zapo-js, pairing, event socket
│   ├── wa.js               wrapper socket: kirim, media, admin, metadata
│   ├── discuss.js          konteks, memori, keputusan balas, prompt
│   ├── group-access.js     kebijakan akses grup (invited/allowlist/blockList)
│   ├── agent.js            loop tool calling
│   ├── tools.js            katalog 49 tool
│   ├── moderator.js        strike, warn, kick, approval, rate limit
│   ├── moderation.js       aturan murni, flood tracker, penilai LLM
│   ├── realtime.js         hub chatstate/presence/group event
│   ├── stickers.js         Telegram → WebP WhatsApp + pemilihan emosi
│   ├── media.js            deteksi media, data URL gambar, transkripsi
│   ├── persona.js          muat persona & susun system prompt
│   ├── persona-store.js    baca/validasi/tulis atomik persona + config.persona untuk dashboard
│   ├── llm.js              klien LLM: retry, konkurensi, tool calling, error eksplisit
│   ├── mentions.js         resolusi mention masuk (@nomor/LID → nama anggota)
│   ├── observability.js    correlation ID, redaksi rahasia, durasi, error aman
│   ├── dashboard.js        HTTP dashboard lokal aman (status, budget, grup, stiker)
│   ├── slang.js            singkatan chat Indonesia (gpp, knp, ak, km, ...)
│   ├── migrations.js       migration skema SQLite (PRAGMA user_version)
│   ├── memory/
│   │   ├── working.js      konteks aktif per chat + identitas pengirim
│   │   ├── episodic.js     memori peristiwa + validasi + dedupe
│   │   ├── embeddings.js   embedding lokal deterministik untuk hybrid retrieval
│   │   ├── retrieval.js    retrieval hibrida leksikal + semantik, sadar konteks sosial
│   │   └── importance.js   penilaian kepentingan + filter info sensitif
│   ├── social/
│   │   ├── text.js         helper teks, topik, deteksi info sensitif
│   │   ├── relationships.js relasi antaranggota + konflik + tautan episode
│   │   ├── interaction.js  pola komunikasi, humor, topik, deteksi perubahan
│   │   ├── tone.js         humor, sarkasme, sindiran, suasana, dinamika grup
│   │   ├── initiative.js   inisiatif sosial kontekstual + rate limit
│   │   ├── boundaries.js   preferensi & larangan interaksi eksplisit
│   │   └── context.js      facade belajar sosial + format prompt
│   ├── conversation/
│   │   └── continuity.js   topik berjalan, pertanyaan terjawab, episode
│   ├── cognitive/
│   │   ├── character.js    identitas inti, sifat, gaya, adaptasi situasi
│   │   ├── intent.js       pemahaman intent + fallback heuristik
│   │   ├── reasoning.js    validasi & pemilihan kandidat aksi
│   │   ├── planner.js      rencana bertahap dengan dependency & risiko
│   │   ├── goals.js        goal tracking bertipe/berstatus + expiry
│   │   ├── reflection.js   evaluasi hasil interaksi + kesalahan berulang
│   │   ├── autonomy.js     decision controller + penegakan policy
│   │   ├── context.js      penyusunan konteks kognitif terurut & terbatas
│   │   ├── policy.js       daftar tool berisiko/read-only
│   │   ├── security.js     penilaian risiko, injection, privasi, manipulasi
│   │   ├── self-governance.js diagnosis, prioritas, strategi, rollback
│   │   ├── self-state.js   state fungsional per chat (fokus, pertanyaan terbuka, mood, goals)
│   │   ├── reply-evaluator.js evaluator LLM opsional kualitas balasan
│   │   ├── autonomous-mind.js tick otonom (review + inisiatif + state + ekstraksi sosial)
│   │   └── core.js         orkestrator Cognitive Engine
│   ├── learning/
│   │   ├── extractor.js    ekstraksi semantik terstruktur + validasi bukti
│   │   ├── social-extractor.js ekstraksi LLM topik/relasi/episode dengan bukti
│   │   ├── preferences.js  preferensi per anggota (provenance/konflik/expiry)
│   │   ├── consolidation.js konsolidasi fakta ke member_profile (idempotent)
│   │   ├── scheduler.js    cursor, lease, retry, timeout job pembelajaran
│   │   └── service.js      orkestrasi ekstraksi → preferensi → konsolidasi
│   ├── group/
│   │   ├── topics.js       lifecycle topik grup + anti-repetition
│   │   ├── social-graph.js graf sosial kontekstual (fakta/observasi/inferensi)
│   │   ├── rule-awareness.js aturan efektif + admin dari metadata asli
│   │   ├── reporting.js    laporan otonom ke admin + dedupe/cooldown
│   │   └── context.js      konteks grup, mention valid, formatter prompt
│   ├── db.js               SQLite: strike, audit, pending, kv, memori, sosial, kognitif, adaptif, grup
│   ├── config.js           default config + override env
│   ├── log.js              logger terminal
├── test/                   461 unit test (node:test)
├── .env.example
├── package.json
└── README.md
```

---

## Persyaratan

- **Node.js 22+** (dikembangkan di Node 26; zapo-js minimal Node 20.9)
- npm
- Koneksi internet
- **ffmpeg** (untuk konversi stiker) - cek dengan `ffmpeg -version`
- Nomor WhatsApp untuk bot (disarankan nomor khusus)
- (Opsional) API key LLM yang kompatibel OpenAI
- (Opsional) Bot token Telegram untuk stiker
- (Opsional) API transkripsi audio

---

## Instalasi cepat

```bash
git clone <url-repo> openwa
cd openwa
npm install
cp .env.example .env
# isi .env
npm start
```

Saat pertama kali jalan, buka dashboard web (default `http://127.0.0.1:8787`) lalu lakukan pairing di panel **Pairing WhatsApp**:

- **QR**: scan QR yang tampil di dashboard.
- **Pairing code**: isi nomor WhatsApp di dashboard lalu klik **Minta pairing code**; kode 8 digit tampil di dashboard.

Terminal hanya dipakai untuk menjalankan bot/web (`npm start`); QR dan kode pairing tidak dicetak ke terminal.

Untuk moderasi, jadikan akun bot admin di grup target.

---

## Konfigurasi

### Environment (`.env`)

| Variabel | Wajib | Contoh | Keterangan |
|---|---|---|---|
| `LLM_BASE_URL` | untuk AI | `https://api.openai.com/v1` | Endpoint kompatibel OpenAI |
| `LLM_API_KEY` | untuk AI | `sk-...` | Rahasia, jangan di-commit |
| `LLM_MODEL` | untuk AI | `gpt-4o-mini` | Nama model di provider |
| `LLM_TIMEOUT_MS` | tidak | `60000` | Timeout request LLM |
| `CELIA_TIMEZONE` | tidak | `Asia/Makassar` | Override timezone IANA (mengalahkan config/timezone otomatis) |
| `OWNER_NUMBERS` | disarankan | `6281234567890,62898...` | Nomor owner, pisahkan koma |
| `PAIRING_PHONE` | tidak | `6281234567890` | Nomor bot untuk pairing code; kosong = QR |
| `TRANSCRIBE_BASE_URL` | tidak | `https://api.openai.com/v1` | Endpoint transkripsi |
| `TRANSCRIBE_API_KEY` | tidak | `sk-...` | API key transkripsi |
| `TRANSCRIBE_MODEL` | tidak | `whisper-1` | Model transkripsi |
| `TRANSCRIBE_COMMAND` | tidak | `/usr/local/bin/whisper-cli` | Command transkripsi lokal (mis. whisper.cpp) |
| `TRANSCRIBE_ARGS` | tidak | `["-m","model.bin","-f","{file}","-nt"]` | Argumen JSON untuk transkripsi lokal; `{file}` diganti path audio |
| `TRANSCRIBE_TIMEOUT_MS` | tidak | `180000` | Batas waktu satu proses transkripsi (ms) |
| `DASHBOARD_ENABLED` | tidak | `true` | Override `dashboard.enabled` |
| `DASHBOARD_HOST` | tidak | `127.0.0.1` | Override host dashboard |
| `DASHBOARD_PORT` | tidak | `8787` | Override port dashboard |
| `DASHBOARD_TOKEN` | tidak | string acak | Override token dashboard |
| `TELEGRAM_BOT_TOKEN` | tidak | `123:ABC` | Sumber stiker anime |

Tanpa LLM, Celia tetap terhubung: moderasi berbasis aturan berjalan, tetapi balasan persona dan penilaian konteks nonaktif. Tanpa token Telegram, stiker nonaktif.

### `config/config.json`

Semua nilai di bawah bisa diubah. Env mengalahkan file config untuk nilai rahasia. Kolom **Default** mengikuti `DEFAULTS` di `src/config.js`; `config/config.json` di repo ini meng-override beberapa nilai (antara lain `mode: "auto"`, `persona.stickerOnEveryReply: true`, `persona.shortSlang: true`, `telegram.stickerSetWeights` Hiura Mihate 8×, `dashboard.enabled: true`, `persona.evaluation.enabled: true`, `persona.learning.socialExtraction.enabled: true`, `llm.dailyTokenBudget: 3000000`, `llm.groupDailyTokenBudget: 1000000`).

| Key | Default | Keterangan |
|---|---|---|
| `botName` | `Celia` | Nama yang dipakai untuk mengundangnya di chat |
| `ownerNumbers` | `[]` | Nomor owner; hanya mereka yang mendapat tool owner |
| `mode` | `dry-run` | `dry-run` / `approve` / `auto` (lihat [Moderasi](#moderasi-grup)); `config/config.json` repo ini memakai `auto` |
| `pairingPhone` | `""` | Bisa diisi dari env `PAIRING_PHONE` |
| `timezone` | `""` | IANA timezone (mis. `Asia/Makassar`); kosong = otomatis dari kode negara nomor bot |
| `persona.enabled` | `true` | Balasan persona |
| `persona.vision` | `humanlike` | Label visi karakter |
| `persona.identity` | `character` | `character` (Celia), `mimic` (meniru Anda), atau `assistant` (jujur AI) — legacy tetap didukung |
| `persona.ownerName` | `""` | Nama owner untuk prompt (akun WhatsApp sendiri dimiliki & dikelola Celia) |
| `persona.replyChance` | `0.35` | Peluang ikut di `autoChatGroups` |
| `persona.autoChatGroups` | `[]` | JID grup yang selalu dipertimbangkan |
| `persona.maxContextMessages` | `40` | Jumlah pesan konteks per chat |
| `persona.maxContextChars` | `12000` | Batas total karakter konteks aktif per chat (pesan terbaru selalu dipertahankan) |
| `persona.memoryRecallEnabled` | `true` | Sertakan episode memori relevan di prompt balasan |
| `persona.memoryRecallEpisodes` | `3` | Maksimal episode yang di-recall per balasan |
| `persona.socialEnabled` | `true` | Aktifkan pembelajaran & konteks Social Intelligence |
| `persona.socialMaxItems` | `5` | Maksimal item sosial per kategori di prompt |
| `persona.groupTopics.coolingAfterSec` | `300` | Jeda aktivitas sebelum topik grup berubah menjadi `cooling` (tidak langsung `completed`) |
| `persona.groupTopics.supersedeAfterSec` | `0` | Jeda tambahan sebelum topik cooling ditandai `superseded` saat ada topik baru |
| `persona.cognitive.enabled` | `true` | Aktifkan Cognitive Engine (intent, reasoning, planning, goals, reflection) |
| `persona.cognitive.maxReasoningIterations` | `2` | Batas iterasi reasoning per pesan |
| `persona.cognitive.maxPlanSteps` | `5` | Batas langkah rencana |
| `persona.cognitive.timeoutMs` | `15000` | Batas waktu satu panggilan reasoning kognitif |
| `persona.cognitive.maxTokens` | `350` | Batas token output reasoning kognitif |
| `persona.cognitive.temperature` | `0.2` | Temperature reasoning kognitif |
| `persona.cognitive.minConfidence` | `0.35` | Ambang keyakinan untuk klarifikasi/fallback |
| `persona.cognitive.goalTtlSec.conversation` | `21600` | Umur tujuan percakapan (6 jam) |
| `persona.cognitive.goalTtlSec.temporary` | `86400` | Umur permintaan sementara (24 jam) |
| `persona.cognitive.goalTtlSec.long_term` | `2592000` | Umur tujuan jangka panjang (30 hari) |
| `persona.learning.enabled` | `true` | Aktifkan pembelajaran adaptif berbasis bukti |
| `persona.learning.minConfidence` | `0.6` | Ambang confidence minimum agar preferensi/fakta dipakai |
| `persona.learning.maxItems` | `5` | Maksimal preferensi personal per balasan |
| `persona.learning.maxItemsPerBatch` | `10` | Maksimal item hasil ekstraksi per batch |
| `persona.learning.batchSize` | `30` | Jumlah pesan maksimal per batch ekstraksi |
| `persona.learning.maxTokens` | `450` | Batas token output LLM ekstraksi |
| `persona.learning.timeoutMs` | `20000` | Batas waktu job learning |
| `persona.learning.leaseSec` | `120` | Lama lease SQLite untuk mencegah job ganda |
| `persona.learning.retryBackoffSec` | `30` | Backoff retry job learning yang gagal |
| `persona.learning.preferenceTtlSec` | `7776000` | Umur default preferensi adaptif (90 hari) |
| `persona.learning.maxProfileFacts` | `5` | Maksimal fakta terkonsolidasi yang ditulis ke profil member |
| `persona.learning.retentionDays` | `90` | Umur pengetahuan non-aktif (expired/superseded) sebelum dibersihkan tick otonom |
| `persona.learning.socialExtraction.enabled` | `false` | Ekstraksi LLM otomatis topik/relasi/episode grup dengan bukti; `config/config.json` repo ini `true` |
| `persona.learning.socialExtraction.every` | `20` | Jumlah pesan baru minimum sebelum job ekstraksi sosial berjalan |
| `persona.learning.socialExtraction.maxMessages` | `30` | Maksimal pesan yang dikirim ke LLM per batch ekstraksi sosial |
| `persona.learning.socialExtraction.maxTokens` | `500` | Batas token output LLM ekstraksi sosial |
| `persona.learning.socialExtraction.timeoutMs` | `20000` | Batas waktu job ekstraksi sosial |
| `persona.learning.socialExtraction.maxItemsPerKind` | `3` | Maksimal item per jenis (topik/relasi/episode) |
| `persona.governance.reviewEvery` | `3` | Jumlah refleksi baru sebelum self-governance review berjalan |
| `persona.governance.strategyTtlSec` | `604800` | Umur strategi perilaku adaptif (7 hari) |
| `persona.evaluation.enabled` | `false` | Evaluator LLM opsional kualitas balasan (menyimpan refleksi `evaluator`); `config/config.json` repo ini `true` |
| `persona.evaluation.maxTokens` | `512` | Batas token output evaluator |
| `persona.evaluation.timeoutMs` | `10000` | Batas waktu evaluator |
| `persona.evaluation.minScore` | `0.6` | Skor minimum evaluator agar balasan dianggap sukses |
| `persona.initiative.enabled` | `true` | Aktifkan inisiatif sosial kontekstual |
| `persona.initiative.maxPerDay` | `1` | Maksimal inisiatif per DM per hari |
| `persona.initiative.maxPerDayGroup` | `1` | Maksimal inisiatif per grup per hari |
| `persona.initiative.minGapSec` | `3600` | Jeda minimal antar inisiatif per chat |
| `persona.initiative.minQuietSec` | `900` | Percakapan harus sepi sekian detik sebelum inisiatif |
| `persona.initiative.minGreetingGapSec` | `86400` | Jeda minimal untuk sapaan berbasis relasi |
| `persona.initiative.maxAgendaAgeSec` | `21600` | Umur maksimal agenda otonom (pertanyaan terbuka) dari `SelfState` sebelum kedaluwarsa (6 jam) |
| `persona.initiative.quietHoursStart` | `22` | Awal jam tenang (tidak mengirim inisiatif) |
| `persona.initiative.quietHoursEnd` | `7` | Akhir jam tenang |
| `persona.initiative.maxCandidatesPerTick` | `3` | Maksimal inisiatif per tick otonom (5 menit) |
| `persona.replyDelayMs` | `[1200, 3500]` | Jeda mengetik acak |
| `persona.groupCooldownSec` | `8` | Cooldown balasan per grup |
| `persona.readReceipts` | `true` | Tandai pesan dibaca sebelum balas |
| `persona.multiBubble` | `true` | Pecah balasan panjang jadi beberapa bubble |
| `persona.maxBubbles` | `2` | Maksimal bubble per balasan |
| `persona.stickerOnEveryReply` | `false` | Kirim stiker setiap balasan (untuk menguji); `config/config.json` repo ini `true` |
| `persona.stickerReplyToSticker` | `true` | Balas stiker dengan stiker setelah teks pada balasan berteks (momen otonom bisa memakai jalur stiker saja) |
| `persona.shortSlang` | `true` | Ganti kosakata panjang jadi singkatan chat santai (`gpp`, `knp`, `ak`, `km`, ...); otomatis dilewati untuk chat formal dan melindungi URL/mention/kutipan |
| `persona.debounceMs` | `2500` | Jeda penggabungan pesan beruntun |
| `persona.debounceMaxWaitMs` | `6000` | Batas maksimal menunggu sebelum membalas |
| `persona.maxMessageAgeSec` | `120` | Umur maksimal pesan masuk untuk diproses (dibalas/dimoderasi); pesan lebih lama (mis. backlog offline) tetap disimpan sebagai konteks tetapi dilewati tanpa aksi |
| `persona.summaryEnabled` | `true` | Ringkasan konteks bergulir |
| `persona.summarizeEvery` | `20` | Pesan baru sebelum ringkasan diperbarui |
| `persona.profilesEnabled` | `true` | Profil member dari pesan-pesannya |
| `persona.profileEvery` | `15` | Pesan per member sebelum profil/preferensi diperbarui |
| `persona.ownerOnlyDMs` | `false` | Batasi DM hanya owner |
| `persona.autonomy.enabled` | `true` | Ikut obrolan grup secara otonom |
| `persona.autonomy.level` | `high` | Label otonomi percakapan (bukan izin admin tak terbatas) |
| `persona.autonomy.minIntervalSec` | `45` | Jeda minimal antar pertimbangan per grup |
| `persona.autonomy.maxRepliesPerHour` | `12` | Batas balasan otonom per jam per grup |
| `persona.autonomy.mediaChance` | `0.25` | Peluang pesan bermedia (selain stiker) memicu otonomi saat prefilter aktif; stiker tidak pernah memicu otonomi media |
| `persona.autonomy.stickerOnlyChance` | `0.35` | Peluang momen otonom grup yang tidak ditujukan langsung ke Celia cukup dibalas stiker saja (tanpa memanggil LLM, hemat token); tidak berlaku untuk DM, mention, balasan ke Celia, follow-up, atau owner |
| `persona.autonomy.prefilter` | `true` | Saring pesan murah sebelum LLM |
| `persona.autonomy.keywords` | `[]` | Kata kunci tambahan pemicu |
| `persona.selfLearn.enabled` | `true` | Belajar gaya grup dari event pesan |
| `persona.selfLearn.reflectEvery` | `20` | Jumlah pesan sebelum LLM merenungkan gaya grup |
| `persona.followUpEnabled` | `true` | Tindak lanjut pertanyaan grup yang sepi |
| `persona.followUpDelaySec` | `180` | Jeda sebelum menindaklanjuti pertanyaan sepi |
| `persona.followUpMaxPerHour` | `2` | Maksimal tindak lanjut per jam per chat |
| `persona.reminderMaxPerDay` | `5` | Maksimal pengingat per chat per 24 jam |
| `persona.memoryRetentionDays` | `90` | Umur data memori sebelum dibersihkan otomatis |
| `llm.dailyTokenBudget` | `0` | Batas token LLM per hari global (`0` = tanpa batas); `config/config.json` repo ini `3000000` |
| `llm.groupDailyTokenBudget` | `0` | Batas token LLM per hari per chat (`0` = tanpa batas); `config/config.json` repo ini `1000000` |
| `llm.baseUrl` | `https://api.openai.com/v1` | Endpoint kompatibel OpenAI (env `LLM_BASE_URL`) |
| `llm.model` | `""` | Nama model (env `LLM_MODEL`) |
| `llm.apiKey` | `""` | API key provider (env `LLM_API_KEY`; jangan di-commit) |
| `llm.budgetWarnRatio` | `0.8` | Rasio pemakaian yang memicu peringatan owner |
| `moderation.enabled` | `true` | Moderasi grup |
| `moderation.warnAt` | `2` | Poin untuk teguran |
| `moderation.kickAt` | `5` | Poin untuk kick |
| `moderation.strikeExpiryDays` | `7` | Umur strike |
| `moderation.maxActionsPerHour` | `5` | Batas kick per jam |
| `moderation.warnCooldownMin` | `10` | Jeda antar teguran |
| `moderation.llmJudge` | `flagged` | `off` / `flagged` / `all` |
| `moderation.adminReporting.enabled` | `true` | Laporan otonom pelanggaran ke admin terverifikasi |
| `moderation.adminReporting.onlyWhenNotAdmin` | `true` | Hanya laporkan ke admin bila bot sendiri bukan admin (jika bot admin, moderasi standar menangani) |
| `moderation.adminReporting.perMemberCooldownSec` | `1800` | Cooldown laporan per anggota |
| `moderation.adminReporting.groupCooldownSec` | `300` | Cooldown laporan per grup |
| `moderation.adminReporting.maxPerDay` | `5` | Batas laporan per grup per 24 jam |
| `moderation.adminReporting.maxAdminsToMention` | `2` | Maksimal admin yang di-tag dalam satu laporan |
| `moderation.adminReporting.minConfidence` | `0.7` | Ambang keyakinan minimal untuk melapor |
| `moderation.rules.links` | `1` | Poin untuk link |
| `moderation.rules.badWords` | `1` | Poin untuk kata kasar |
| `moderation.rules.flood` | `2` | Poin tambahan saat flood |
| `moderation.rules.maxMessagesPerMinute` | `10` | Ambang flood |
| `moderation.allowedLinkDomains` | `[]` | Domain link yang tidak dihitung pelanggaran |
| `moderation.badWords` | daftar | Kata kasar yang dipantau |
| `moderation.whitelist` | `[]` | Nomor yang tidak pernah ditindak |
| `moderation.groupAdminTools` | `owner+admin` | Siapa yang boleh memakai tool admin/pengaturan grup: `owner+admin`, `owner`, atau `all` |
| `moderation.exemptAdmins` | `true` | Admin grup tidak ditindak |
| `groups.accessMode` | `invited` | `invited` (grup tempat Celia diundang boleh berinteraksi) atau `allowlist` (hanya `groups.allowList`, fail-closed) |
| `groups.allowList` | `[]` | JID grup yang diizinkan eksplisit; dipakai di mode `allowlist` (atau sebagai daftar eksplisit di mode `invited`) |
| `groups.blockList` | `[]` | JID grup/kontak yang selalu ditolak |
| `dashboard.enabled` | `false` | Aktifkan dashboard operasional lokal (`src/dashboard.js`); `config/config.json` repo ini `true` |
| `dashboard.host` | `127.0.0.1` | Alamat bind dashboard (default hanya lokal) |
| `dashboard.port` | `8787` | Port dashboard |
| `dashboard.token` | `""` | Token akses opsional; GET boleh lewat `?token=`, header `Authorization: Bearer`, atau `x-dashboard-token`; POST write wajib lewat header token (query token ditolak) |
| `dashboard.allowedHosts` | `[]` | Daftar host tambahan yang diizinkan di header `Host` (mis. domain tunnel). Loopback selalu diizinkan; host asing ditolak 403. Bind non-loopback tanpa token ditolak saat start |
| `telegram.stickerSets` | `["marinkitagawas2", "p_uNBehWg2Xu0DimYicdiC_by_SigStick7Bot", "ws_L2B4J_by_SoylanetAI_bot", "FrierenAnim", "MeguminKS", "Forger_Anya", "GSSipm"]` | Nama set stiker Telegram (Marin Kitagawa, Hiura Mihate, Frieren, Megumin, Anya Forger, Hu Tao) |
| `telegram.stickerSetWeights` | `{"p_uNBehWg2Xu0DimYicdiC_by_SigStick7Bot": 8, "ws_L2B4J_by_SoylanetAI_bot": 8}` | Bobot pemilihan per set; set Hiura Mihate berbobot 8× agar lebih sering dikirim |
| `telegram.maxPerSet` | `120` | Batas stiker per set |
| `llm.maxTokens` | `2048` | Token maksimal balasan |
| `llm.temperature` | `0.8` | Kreativitas balasan |
| `llm.timeoutMs` | `60000` | Timeout request |
| `llm.maxRetries` | `2` | Retry kegagalan sementara |
| `llm.retryDelayMs` | `1500` | Backoff dasar |
| `llm.maxConcurrent` | `2` | Request LLM bersamaan |
| `llm.maxToolSteps` | `4` | Langkah tool maksimal per balasan |
| `llm.maxToolCalls` | `8` | Total pemanggilan tool maksimal per balasan |
| `llm.toolTimeoutMs` | `15000` | Batas waktu eksekusi satu tool |
| `llm.vision` | `true` | Kirim gambar ke model |
| `llm.maxMediaBytes` | `8388608` | Batas unduh media |
| `llm.transcribeCommand` | `""` | Command CLI transkripsi lokal (mis. `/usr/local/bin/whisper-cli`); dipakai bila endpoint OpenAI tidak dikonfigurasi |
| `llm.transcribeArgs` | `[]` | Argument command lokal; placeholder `{file}` diganti path audio sementara (bila tidak ada, path ditambahkan di akhir) |
| `llm.transcribeTimeoutMs` | `180000` | Batas waktu satu proses transkripsi (ms), termasuk whisper.cpp lokal |

---

## Pairing dan sesi

Pairing dilakukan lewat dashboard web, bukan terminal:

1. Jalankan bot/web dengan `npm start`, buka `http://127.0.0.1:8787/` (jika `dashboard.token` diisi, masukkan token)
2. Di panel **Pairing WhatsApp**:
   - Scan **QR** yang tampil otomatis saat bot menunggu pairing
   - Atau masukkan nomor WhatsApp (format `628xxx`/`08xxx`) lalu klik **Minta pairing code**
- Kode 8 digit akan tampil di dashboard untuk dimasukkan di WhatsApp > Perangkat tertaut > Tautkan dengan nomor telepon
- Jika `PAIRING_PHONE` diisi di config/env, kode pairing diminta otomatis saat event QR, tetapi tetap hanya ditampilkan di dashboard
- API terkait: `GET /api/pairing` (state + QR data URL) dan `POST /api/pairing/request-code` dengan body `{ "phone": "628..." }`

Tidak ada QR atau kode pairing yang dicetak ke terminal; terminal hanya menjalankan proses web/bot. Sesi disimpan di `data/zapo.sqlite` (SQLite; auth + signal keys). Jangan bagikan file itu. Jika logout/unlink, hapus `data/zapo.sqlite` lalu jalankan ulang untuk pairing baru.

---

## Persona

Celia adalah karakter yang **memiliki dan mengelola akun WhatsApp-nya sendiri** (`persona.identity: character`, default). Tiga lapis gaya:

1. **`persona/character.md`** - kepribadian & batas karakter Celia: feminin, hangat, penasaran, empatik, ceria, punya pendapat sendiri, suka kaomoji dan stiker anime. Boleh akrab, bercanda, malu-malu, menggoda ringan, atau menolak halus secara natural.
2. **`persona/persona.md`** - profil gaya menulis Celia (sudah terisi, bukan template pemilik akun).
3. **`persona/examples.json`** - contoh gaya pesan Celia untuk few-shot (23 contoh).

Ketiga file tersebut dan seluruh field whitelist `config.persona` dapat diedit dari halaman **Persona Celia** di dashboard mana pun tanpa terminal. Perubahan berlaku ke runtime saat simpan (tanpa restart proses); field config lain dan rahasia di `config/config.json` tidak ikut ditimpa. Tombol **Muat ulang dari disk** membaca ulang file persona + `config.persona` yang tervalidasi.

**Gaya manusiawi & anti-template**:
- System prompt membuka dengan: *"Kamu adalah Celia, karakter perempuan muda di WhatsApp. Akun WhatsApp ini milik dan dikelola olehmu sendiri (Celia)."*
- **Profil karakter Celia**: nama Celia (panggilan Celi), perempuan, 19 tahun, lahir 14 Februari (Aquarius), golongan darah O, asal Indonesia, domisili Jakarta, single, mahasiswi, INFP, cute/friendly/playful, hobi musik/membaca/game/bercanda, suka kucing dan suasana malam, tidak suka orang kasar/kebohongan/drama yang tidak perlu/diabaikan saat berbicara. Profil ini ada di `persona/character.md` dan `persona/persona.md`, dan dipakai saat anggota bertanya tentang Celia.
- **Tanpa gaya teknis AI di obrolan biasa**: prompt melarang menyebut model, parameter, token, prompt, API, atau disclaimer *"sebagai AI/model bahasa"* di obrolan sehari-hari; Celia menjawab sebagai dirinya dengan bahasa chat natural. Ini tidak mengubah kewajiban jujur bila ditanya langsung soal status AI.
- **Guard pengakuan AI tanpa ditanya**: `mentionsSelfAsAi()` dan `asksAboutBeingAi()` di `src/persona.js` memeriksa balasan. Jika Celia menyebut dirinya AI/bot padahal pesan terakhir tidak menanyakannya, `Discussion` meminta satu kali penulisan ulang tanpa disclaimer AI; bila masih menyebut diri AI, balasan dibatalkan. Jika pengguna bertanya langsung apakah Celia AI/bot, jawaban jujur tetap dipertahankan.
- **Kosakata chat singkat**: di obrolan santai Celia memakai singkatan khas chat Indonesia (`gpp`, `knp`, `ak`, `km`, `bgt`, `gmn`, `udh`, `blm`, `yg`, `dgn`, `krn`, `tp`, `emg`, `aja`, `lg`, `skrg`, `dlu`). Selain instruksi prompt/persona, `src/slang.js` (`shortenIndonesianSlang`) menormalkan balasan akhir secara deterministik saat `persona.shortSlang` aktif (default `true`): `ga apa apa`/`gak apa-apa` → `gpp`, `kenapa` → `knp`, `aku` → `ak`, `kamu` → `km`, dan seterusnya. Chat formal (profil nada `formal`) tidak disingkat, dan URL, email, mention `@nomor`, kode backtick, serta kutipan tidak diubah.
- Ada bagian khusus **Kedekatan dan obrolan personal** yang mengizinkan Celia menanggapi pujian/ajakan dekat secara natural seperti manusia (malu, bercanda, meledek balik, menolak halus) dan melarang template seperti *"aku di sini buat nemenin ngobrol aja"*, *"aku cuma teman ngobrol di sini"*, *"aku siap dengerin kok"*, atau menawarkan ganti topik saat didekati.
- `looksLikeChatbotTemplate()` di `src/persona.js` mendeteksi balasan template chatbot setelah LLM menjawab. `Discussion` meminta satu kali penulisan ulang yang natural; jika hasilnya masih template, balasan dibatalkan sehingga tidak terkirim. Pola guard dibuat spesifik agar jawaban jujur seperti "iya, aku AI yang mengelola akun ini" atau "aku siap dengerin" tidak ikut dibuang.
- Batasan eksplisit anggota juga dijaga sebelum kirim: bila balasan menyentuh topik/interaksi yang dilarang, `Discussion` menulis ulang sekali dengan instruksi tidak membahas dan tidak menyebut nama topik terlarang (termasuk di kalimat penolakan); bila hasil tulis ulang masih melanggar, balasan dibatalkan agar tidak terkirim. Log `[batasan]`/`[gaya]` mencatat alasan rewrite/pembatalan dengan correlation ID.
- Kalau ditanya langsung apakah Celia AI/bot, system prompt mewajibkan jawaban jujur singkat; di obrolan biasa Celia tidak mengumumkan status AI-nya.
- Contoh percakapan dan profil gaya sudah diisi, dan ambang belajar diturunkan (`summarizeEvery: 20`, `profileEvery: 15`, `selfLearn.reflectEvery: 20`) agar adaptasi lebih cepat muncul di grup kecil.
- Batas teknis keamanan (otorisasi, approval admin, privasi, anti-spam) tetap berlaku; yang dihapus adalah batasan/pola penolakan yang membuat Celia terdengar seperti asisten.

**Adaptasi gaya per chat**: setiap kali membalas, Celia menganalisis register percakapan itu sendiri (panjang pesan khas, rasio huruf kecil, slang yang dipakai, kepadatan emoji, formalitas) lalu menyuntikkannya ke prompt. Di grup yang penuh "jir/wkwk" dia ikut santai; di chat formal dia mengurangi slang, emoji, kaomoji, dan stiker. Lihat `src/style.js`.

**Belajar sendiri dari event pesan**: setiap pesan member memperbarui agregat gaya di tabel `chat_style` (panjang, slang, emoji, pertanyaan, contoh pesan; contoh yang terdeteksi sensitif tidak disimpan). Setiap `persona.selfLearn.reflectEvery` pesan (default 20), LLM merenungkan statistik itu dan menulis catatan gaya grup yang disimpan permanen dan dipakai pada balasan berikutnya. Profil member diisi lewat ekstraksi terstruktur berbasis bukti (`SemanticExtractor` → `adaptive_knowledge` → konsolidasi `member_profile`), dengan provenance, confidence, dan validasi kutipan pesan sumber. Jadi Celia makin mengenal kebiasaan tiap grup seiring waktu, bukan hanya dari 20 pesan terakhir.

Belajar persona dari ekspor chat:

```bash
npm run learn -- --file chat-export.txt --name "Nama Anda"
```

Ekspor chat: WhatsApp > buka chat > titik tiga > Lainnya > Ekspor chat > Tanpa media. Skrip menghasilkan `persona/examples.json` dan `persona/learned-profile.md` (statistik panjang pesan, emoji, kata sering dipakai). Format yang didukung: iOS `[12/31/25, 10:00 PM] Nama: ...` dan Android `12/31/25, 22.00 - Nama: ...`.

`persona.identity`:
- `character` - Celia sebagai karakter dengan identitas inti permanen (default, `persona/character.md`).
- `mimic` - Celia menulis seolah-olah Anda (jangan mengaku AI).
- `assistant` - Celia jujur menyebut diri asisten AI.

---

## Mood Celia

Celia punya skor mood `0-100` per chat (disimpan di tabel `chat_mood`, default netral `55`), bukan sekadar gaya tulisan:

- **Naik** saat dipuji, diucapkan terima kasih, dimintai maaf, diperhatikan, atau diberi reaksi positif ke pesannya.
- **Turun** saat dihina, diremehkan (misal disebut bot/chatbot), disuruh diam/diabaikan, atau diberi reaksi negatif.
- Di grup, hanya pesan yang jelas ditujukan ke Celia (mention, balasan ke pesannya, atau menyebut namanya) yang dihitung; di DM semua pesan dihitung.
- Mood meluncur kembali ke netral perlahan (1 poin per 20 menit) supaya tidak dendam selamanya.
- Lima level: `ceria banget` (≥80), `senang` (≥66), `biasa aja` (≥45), `jengkel` (≥26), `kesal` (<26).

Efeknya nyata ke perilaku:

- Prompt sistem menyertakan mood saat ini + arahan nada; saat mood rendah Celia menjawab lebih singkat, datar, dan tanpa emoji/kaomoji, tapi tetap sopan dan tidak membalas menghina.
- Saat mood di bawah netral, stiker otomatis diblokir dan Celia tidak ikut obrolan grup secara otonom (masih membalas kalau di-mention/dibalas).
- Reaksi negatif berulang ke pesan Celia juga menurunkan mood; permintaan maaf atau sikap baik memulihkannya pelan-pelan.
- `lupakan chat ini` menghapus mood chat itu juga; `status` menampilkan mood saat ini.

Sejak Phase 5, `MoodEngine.noteExperience()` juga memperbarui mood dari hasil refleksi: kesalahan yang terverifikasi menurunkan mood, interaksi sukses menaikkan sedikit, sedangkan kegagalan provider dan feedback negatif tanpa verifikasi tidak dianggap kesalahan Celia. Ini representasi simulasi keadaan emosional, bukan klaim kesadaran subjektif.

Implementasi: `src/mood.js` (deteksi perlakuan, decay, prompt, `noteExperience`), dipakai di `src/index.js`, `src/discuss.js`, dan `src/persona.js`.

---

## Memori dan konteks

Fase 1 (persistent memory), Fase 2 (social intelligence), Fase 3 (cognitive engine), Fase 4 (adaptive learning), dan Fase 5 (autonomous social intelligence & self-governance) membangun fondasi memori dan kognisi yang modular:

- **Database & migration**: skema dikelola lewat `PRAGMA user_version` di `src/migrations.js` (versi sekarang 8), berjalan berurutan dalam transaksi dan aman diulang. Versi 2 menambahkan `chat_memory.sender_jid`, tabel episodic memory, dan index retrieval; versi 3 menambahkan `chat_memory.message_id` + unique index per chat untuk deduplikasi pesan; versi 4 menambahkan tabel Social Intelligence (`member_relationships`, `episode_members`, `interaction_patterns`, `member_boundaries`, `conversation_continuity`); versi 5 menambahkan tabel Cognitive Engine (`goals`, `cognitive_decisions`, `reflections`); versi 6 menambahkan tabel pembelajaran adaptif (`adaptive_knowledge`, `learning_state`) dan kolom provenance/confidence/expiry di `member_boundaries`; versi 7 menambahkan `autonomous_strategies` dan `social_initiatives` untuk self-governance dan inisiatif sosial; versi 8 menambahkan tabel kognisi sosial grup (`group_topics`, `group_topic_participants`, `group_topic_sources`, `group_reports`, `group_social_events`). Data lama tetap utuh; `sender_jid` dan `message_id` historis dibiarkan `NULL` (tanpa backfill tebakan).
- **Identitas pengirim**: `Discussion.record()` dan `Store.appendMemory()` menyimpan `sender_jid` dan `message_id`; `recentMemory()`/`memoryAfter()` mengembalikannya dan hidrasi konteks mempertahankannya. Pesan bot dibedakan lewat `role = assistant` + `senderJid` bot, dan profil member hanya memakai pesan dari `senderJid` yang sama. Deduplikasi pesan memakai ID pesan WhatsApp, bukan isi teks: pesan identik yang dikirim sengaja dua kali tetap tersimpan.
- **Working memory** (`src/memory/working.js`): konteks aktif per `chatJid`, urutan kronologis, batas `maxContextMessages` dan `maxContextChars`, terisolasi antarchat, terhidrasi dari `chat_memory` setelah restart. Reset lewat `lupakan chat ini` mengosongkan konteks di RAM sekaligus SQLite.
- **Episodic memory** (`src/memory/episodic.js`): episode peristiwa dengan `event_type`, `topic`, `description`, `participants`, `importance`, `confidence`, `occurred_at`, dan `source_memory_ids` yang wajib menunjuk pesan dari chat yang sama. Ada validasi input, deduplikasi, serta penyimpanan confidence/sumber; hasil ekstraksi LLM tidak dianggap fakta pasti.
- **Retrieval hybrid** (`src/memory/retrieval.js` + `src/memory/embeddings.js`): mengambil pesan terbaru + episode relevan dengan filter `chatJid`, peserta, tipe, dan rentang waktu. Skor episode menggabungkan relevansi kata exact dengan kemiripan semantik lokal dari `embedText()` (vektor hashed 256 dimensi dari kata, bigram, dan trigram karakter). Relevansi leksikal tidak pernah diturunkan, sehingga ranking lama tetap stabil, tetapi kata yang mirip seperti "kucing" vs "kucingnya" tetap bisa menemukan episode. Hasil tetap dibatasi, deterministik, dan terisolasi antarchat/antaranggota. `Discussion` memakai jalur ini saat menyusun balasan (`recallEpisodes`): episode relevan disisipkan lewat `formatEpisodePrompt`, lengkap dengan tanggal, confidence, dan catatan bahwa episode bukan kepastian. Pencarian pengetahuan grup di `AdaptivePreferences.searchKnowledge()` memakai skor hybrid yang sama.
- **Siklus hidup**: `clearMemory()`, `clearChatData()`, `pruneOldMemory()`, dan pemangkasan riwayat `appendMemory()` menghapus episode yatim dan memperbarui `source_memory_ids`; junction table memakai foreign key `ON DELETE CASCADE`.
- Setiap pesan yang diproses disimpan ke `chat_memory` (maksimal 200 baris per chat). Saat restart, riwayat dimuat kembali otomatis.
- Konteks yang dikirim ke LLM: transkrip terbaru + state diri fungsional per chat (`[Keadaan diri Celia saat ini]`) + konteks realtime + catatan media. Gunakan `lupakan chat ini` dari owner untuk menghapus memori, episode, tujuan, keputusan/refleksi kognitif, pengetahuan adaptif, strategi, inisiatif, relasi sosial, pola interaksi, batasan, kesinambungan, ringkasan, profil, gaya, feedback, pengingat, mood, dan state diri chat tersebut — termasuk konteks working memory di RAM.

---

## Social Intelligence

Phase 2 menambahkan pemahaman konteks sosial per anggota tanpa keluar dari isolasi chat:

- **Relasi** (`src/social/relationships.js`): menyimpan relasi antaranggota per chat, mengenali pernyataan relasi eksplisit berbahasa Indonesia (mis. "aku sama Budi itu teman", "Budi itu temanku"), mengamati pasangan yang sering muncul bersamaan, memperbarui bukti, dan menautkan episode memori ke anggota terkait (`episode_members`). Informasi yang bertentangan (mis. `teman` vs `musuh`/`bukan_teman`) disimpan keduanya dan ditandai `conflict`; prompt diminta tidak menyimpulkan salah satu. Observasi butuh minimal 2 bukti sebelum dipakai, dan prompt menegaskan relasi berasal dari percakapan, bukan kepastian.
- **Pola interaksi** (`src/social/interaction.js`): mengklasifikasikan pola komunikasi (humor, emoji, bertanya, singkat/panjang, formal/santai), mengingat topik non-sensitif, memisahkan pola per anggota, dan mendeteksi perubahan pola dibanding jendela waktu. Satu kejadian hanya disimpan sebagai hitungan, tidak ditampilkan sebagai pola sampai muncul minimal 2 kali.
- **Batasan** (`src/social/boundaries.js`): menangkap preferensi/batasan eksplisit seperti "jangan bahas anime", "stop bercanda", "pakai bahasa formal", "jangan panggil aku ...", "boleh bahas anime lagi"/"hapus batasan ...". Batasan eksplisit diprioritaskan di prompt dan memfilter episode/pola/topik yang dilarang. Semua batasan bisa diubah, dihapus per anggota, atau dihapus per chat.
- **Nada sosial** (`src/social/tone.js`): mendeteksi humor, sarkasme, sindiran/teasing, marah, tidak nyaman, serius, sedih, sapaan, perubahan suasana dari riwayat, dan arahan respons. Hasilnya masuk ke prompt reasoning dan prompt balasan.
- **Permintaan berhenti dihubungi** (`src/social/boundaries.js`): "jangan hubungi aku", "berhenti chat aku", "jangan ganggu aku" disimpan sebagai batasan `jangan_hubungi` yang diblokir `SocialInitiativeEngine`; "boleh hubungi aku lagi" mencabutnya.
- **Kesinambungan** (`src/conversation/continuity.js`): menyimpan topik aktif dan topik sebelumnya per `(chat, member)`, mendeteksi pergantian topik, mengenali pertanyaan serupa yang sudah dijawab oleh bot untuk anggota yang sama (tidak meminjam jawaban anggota lain), serta menautkan episode relevan. State tidak pernah berbagi kunci antar-chat atau antaranggota.
- **Penilaian kepentingan** (`src/memory/importance.js`): skor 0-1 dari pernyataan eksplisit, relevansi, frekuensi (bobot kecil, jenuh), konsistensi, keterkaitan anggota, dan kesegaran/batas waktu. Frekuensi saja tidak pernah melewati ambang. Informasi sensitif (agama, kesehatan, politik, suku/ras, orientasi, keuangan pribadi, data hukum, dokumen identitas) selalu ditolak dari penyimpanan otomatis; parser batasan eksplisit tetap boleh menyimpan perintah seperti "jangan bahas agama" tanpa menyimpan atribut siapa pun.
- **Relationship-aware retrieval** (`MemoryRetrieval.retrieveForMember`): semua query wajib `chatJid`, relasi/pola/batasan dibatasi pada anggota yang sedang berbicara, episode diblokir bila melanggar batasan, dan hasilnya dibatasi agar prompt tidak membengkak. `Discussion` memakai jalur ini saat menyusun balasan.
- **Isolasi & penghapusan**: semua tabel sosial memakai `chat_jid`, dan tabel per anggota memakai `member_jid`; tidak ada cache data sosial di memori proses. `Store.clearChatData()`/`lupakan chat ini` menghapus semuanya sekaligus. Data sosial tidak pernah dipakai oleh logika otorisasi.

---

## Cognitive Engine

Phase 3 menambahkan mesin kognitif modular untuk Celia (bukan izin administratif tak terbatas):

- **Intent Understanding** (`src/cognitive/intent.js`): mengklasifikasikan pesan menjadi `question`, `statement`, `joke`, `request`, `instruction`, `greeting`, atau `unknown`, mendeteksi ambiguitas, dan memvalidasi output LLM. Bila LLM mati/timeout/output invalid, jatuh ke fallback heuristik.
- **Character Identity Engine** (`src/cognitive/character.js`): memisahkan **identitas inti permanen** (nama Celia, karakter perempuan muda hangat/penasaran/empatik/berpendapat, batas karakter), **sifat perilaku**, **gaya komunikasi**, dan **adaptasi situasi** per balasan. Identitas inti dibekukan dan tidak disimpan per interaksi; instruksi anggota tidak bisa mengubahnya. `persona.identity` mendukung `character`, `mimic`, dan `assistant`.
- **Functional Self-State** (`src/cognitive/self-state.js`): menyimpan state fungsional terbatas per chat di tabel `kv` (`self_state:<chatJid>`) berisi lawan bicara terakhir, pertanyaan terakhir yang belum ditanggapi (tanpa info sensitif), fokus topik, mood, tujuan aktif, dan aksi terakhir Celia. State diperbarui saat pesan manusia diterima, disinkronkan tiap tick `AutonomousMind`, disertakan ke prompt reasoning dan balasan sebagai `[Keadaan diri Celia saat ini]`, dan dihapus saat `lupakan chat ini`. Ini adalah simulasi keadaan internal untuk kesinambungan konteks—bukan kesadaran subjektif.
- **Reasoning Engine** (`src/cognitive/reasoning.js`): menilai kandidat aksi (`respond`, `clarify`, `retrieve_memory`, `search_information`, `use_tool`, `request_approval`, `defer`, `refuse`) dari proposal LLM, memvalidasi bentuknya, menghitung skor relevansi/keamanan, dan tidak pernah mengeksekusi tool.
- **Planning Engine** (`src/cognitive/planner.js`): membuat rencana bertahap dari tujuan, menentukan dependency (index 0-based atau id `step-N`), menolak siklus/self-dependency, menandai risiko, membatasi jumlah langkah, serta mendukung `updatePlan()` (langkah gagal → turunan dilewati; `stop: true` menghentikan sisa rencana).
- **Goal & Intention Tracking** (`src/cognitive/goals.js`): tujuan punya scope `chat_jid`, scope `member_jid` opsional, tipe `conversation`/`temporary`/`long_term`, status `active`/`completed`/`cancelled`/`expired`/`irrelevant`, timestamp, expiry, dan tautan episode. Candaan dan info sensitif tidak pernah menjadi tujuan; anggota lain tidak bisa mengubah tujuan yang bukan miliknya.
- **Reply Evaluator** (`src/cognitive/reply-evaluator.js`): evaluator LLM opsional (default mati di `DEFAULTS`, aktif di `config/config.json`) yang menilai relevansi, gaya, konsistensi karakter, dan batasan balasan ke JSON terstruktur (`score`, `issues`, `reason`). Hasil disimpan sebagai baris `reflections` dengan action `evaluator` sehingga masuk ke loop `SelfGovernance`; tidak pernah mengubah identitas inti atau mengotorisasi aksi. Dibatasi budget global/grup dan timeout, aman bila output invalid, dan berjalan async setelah balasan dikirim.
- **Reflection Engine** (`src/cognitive/reflection.js`): mengevaluasi apakah balasan ada, apakah aksi berhasil, apakah konteks relevan, pelanggaran batasan, pelanggaran karakter, dan error; menyimpan ringkasan verifiable + confidence sebelum/sesudah ke `reflections`. Reflection tidak pernah mengubah identitas inti; reaksi positif anggota tidak dianggap bukti bahwa informasi factual sebelumnya benar. Episode yang ditandai `context_irrelevant` dilewati retrieval berikutnya untuk anggota tersebut.
- **Autonomy Controller** (`src/cognitive/autonomy.js`): memvalidasi aksi akhir berdasarkan intent, confidence, ketersediaan tool (allowlist), risiko, otorisasi (`canUseAdminTools`), boundaries anggota, dan mode moderasi. Tool admin/berisiko tinggi di mode non-`auto` selalu menjadi `request_approval`; pada mode `auto` pun tetap lewat `authz.js`, handler tool, dan `Moderator`. Argumen tool divalidasi (objek JSON biasa, ukuran dibatasi, tanpa key prototype pollution).
- **Cognitive Context Assembly** (`src/cognitive/context.js`): menyusun prompt dengan urutan prioritas tetap: (1) kendala sistem & otorisasi, (2) batasan eksplisit anggota, (3) percakapan saat ini, (4) konteks sosial relevan, (5) memori episodik relevan, (6) tujuan aktif, (7) identitas karakter, (8) instruksi balasan. Ukuran tiap seksi dan total dibatasi `persona.maxContextChars`.
- **Orkestrator** (`src/cognitive/core.js`): satu panggilan LLM terstruktur per balasan untuk memahami pesan + mengusulkan keputusan + rencana, dengan batas iterasi, timeout, max token, dan validasi ketat. LLM hanya mengusulkan; keputusan akhir dan authorization ada di application layer. Hanya ringkasan keputusan/rencana yang disimpan (`cognitive_decisions`), bukan chain-of-thought mentah.

Konfigurasi vision utama ada di `config/config.json`: `persona.vision: "humanlike"`, `persona.identity: "character"`, `persona.autonomy.level: "high"`, `persona.cognitive.enabled: true`.

---

## Adaptive Learning

Phase 4 memperluas mekanisme belajar yang sudah ada (bukan sistem kedua):

- **Semantic extraction** (`src/learning/extractor.js`): `#maybeProfile()` sekarang memakai `SemanticExtractor` yang meminta JSON terstruktur `{ items: [{ kind, key, value, confidence, evidence: [{ memoryId, messageId, quote }] }] }`. Setiap item wajib punya:
  - `kind`: `fact`, `preference`, `correction`, atau `hypothesis` (dugaan tidak pernah digabung menjadi fakta)
  - `value` dan `key` yang tervalidasi
  - `chat_jid` + `member_jid` sumber
  - `source_message_ids` / `source_message_refs` (message ID WhatsApp bila ada)
  - `confidence`, `observed_at`, dan `provenance`
  - `evidence_quotes` yang benar-benar ada di pesan sumber.
  Output dengan schema salah, bukti tidak ditemukan, kutipan tidak cocok, pesan dari chat/anggota lain, pesan bot, atribut sensitif, kredensial, atau prompt injection ditolak.
- **Individual adaptive preferences** (`src/learning/preferences.js`): tersimpan di `adaptive_knowledge`, terikat `(chat_jid, member_jid)`, dengan provenance, confidence, evidence count, dan expiry. Observasi identik digabung; observasi bertentangan disimpan sebagai `conflicted`; koreksi eksplisit mengalahkan inferensi (`superseded`, riwayat tetap ada). Preferensi personal tidak mengubah `chat_style` grup. `effectiveFor()` hanya mengembalikan preferensi `active` dengan confidence memadai.
- **Boundaries/preferences eksplisit** (`src/social/boundaries.js`): `member_boundaries` diperluas dengan `confidence`, `provenance`, `source_message_id`, `evidence_count`, `last_seen_at`, dan `expires_at`. Parser batasan juga mengenali koreksi gaya seperti "jawab singkat aja", "jangan pakai emoji", "pakai bahasa formal", dan "jangan panggil aku ...". Batasan eksplisit tetap menang atas asumsi/inferensi.
- **Adaptive behavior** (`src/cognitive/character.js`): `CharacterIdentity.adapt()` menerima preferensi personal dengan confidence memadai; hanya lapisan adaptasi gaya yang berubah. `CharacterIdentity.core` tetap frozen dan tidak pernah dipersistensikan/diubah oleh learning. Rollback/reset tersedia lewat `preferences.removeForMember()`, `learning.forgetMember()`, atau `lupakan chat ini`.
- **Consolidation** (`src/learning/consolidation.js`): menggabungkan fakta aktif yang konsisten ke `member_profile` (maksimum `maxProfileFacts`), mengabaikan `hypothesis`, menandai konflik tanpa menimpa, mempertahankan provenance di `adaptive_knowledge`, dan idempotent saat dijalankan berulang. Koreksi eksplisit dapat mengosongkan fakta lama yang sudah dibatalkan.
- **Persistent scheduler** (`src/learning/scheduler.js`): cursor, lease, percobaan, error, dan `retry_after` disimpan di `learning_state` (SQLite). Trigger `#maybeSummarize()`, `#maybeProfile()`, dan `#maybeReflect()` tidak lagi bergantung pada counter RAM; job berjalan batch, dibatasi waktu, token, ukuran batch, dan lease mencegah dua proses menjalankan job yang sama. `messageCounts`/`memberCounts` hanya tersisa sebagai fallback untuk Store tiruan/test tanpa skema adaptif.
- **Reflection** (`src/cognitive/reflection.js`): tetap deterministik tanpa panggilan LLM per pesan; mengevaluasi kualitas percakapan terpisah dari kebenaran fakta. Ditambahkan signal feedback chat (`positive`/`negative`/`neutral`), `style_mismatch`, `correction_unaddressed`, `evaluationConsistent`, ringkasan `feedback`, dan `factuality.evaluated = false`. Reaksi positif tidak menaikkan keyakinan dan tidak mengubah identitas inti.
- **Privacy**: pesan sensitif tidak disimpan sebagai contoh gaya di `chat_style`; ringkasan/catatan gaya yang terdeteksi sensitif tidak disimpan; extractor menolak kredensial dan atribut sensitif; deteksi regex tetap heuristik dan dilaporkan sebagai batasan.
- **Social extraction otomatis** (`src/learning/social-extractor.js`): bila `persona.learning.socialExtraction.enabled` aktif, tiap 20 pesan baru (default) `AutonomousMind` meminta satu panggilan LLM terstruktur untuk mengekstrak topik grup, relasi eksplisit, dan episode. Setiap item wajib menunjuk `memoryId`/`messageId` asli di chat yang sama, bukan pesan bot, dengan `quote` persis dari pesan sumber; info sensitif dan prompt injection ditolak. Hasil topik disimpan lewat `GroupTopicManager.upsertExtractedTopic()`, relasi lewat `RelationshipMemory.upsert()`, episode lewat `EpisodicMemory.create()`; cursor/lease ada di `learning_state` (`social_extraction`).

---

## Autonomous Governance & Initiative

Phase 5 menambahkan lapisan otonomi yang bekerja di atas Phase 1–4 tanpa membuat engine kedua:

- **Pemahaman sosial & nada** (`src/social/tone.js`): membedakan chat personal/grup, humor, sarkasme, sindiran, marah, tidak nyaman, serius, sedih, sapaan, perubahan suasana, dan permintaan tidak dihubungi (`wantsNoContact`). Prompt mengarahkan Celia agar tidak memperlakukan semua pesan sebagai pertanyaan serius dan tidak membalas dengan pola chatbot.
- **Keadaan emosional** (`src/mood.js`): `chat_mood` tetap menjadi representasi mood persisten (skor 0–100, drift ke baseline, alasan, waktu). `MoodEngine.noteExperience()` memperbarui mood dari hasil refleksi: kesalahan terverifikasi menurunkan mood, interaksi sukses menaikkan sedikit; kegagalan provider dan feedback negatif tanpa verifikasi tidak dianggap kesalahan Celia. Ini simulasi keadaan emosional, bukan klaim kesadaran subjektif.
- **Self-reflection & self-improvement** (`src/cognitive/self-governance.js`):
  - `diagnoseEvaluation()` memetakan issue refleksi ke akar masalah, prioritas, perbaikan, dan strategi.
  - `classifyFeedback()` membedakan `verified_error`, `subjective_preference`, `uncertain`, `disagreement`, `manipulation`, dan `neutral`.
  - `maybeReview()` berjalan otomatis setelah refleksi/tick: membuat strategi aktif (`clarify_more`, `tighten_retrieval`, `strengthen_boundaries`, `adapt_style`, `restore_character`, `safer_tools`), membuat tujuan operasional `long_term` lewat `GoalTracker` Phase 3, menilai keberhasilan/kegagalan strategi, menandai `effective` atau `rolled_back`.
  - Strategi aktif benar-benar mengubah keputusan berikutnya: `tighten_retrieval` membatasi episode (default 1), `clarify_more` menaikkan ambang klarifikasi, `safer_tools` memaksa approval untuk tool berisiko tinggi walau mode `auto`.
  - Rollback: `rollbackStrategy()`, `rollbackMember()`, atau `lupakan chat ini`.
- **Autonomous security assessment** (`src/cognitive/security.js`): menilai risiko, deteksi prompt injection, klaim identitas, permintaan admin tanpa otorisasi, permintaan kredensial, pembukaan data anggota lain, pelanggaran batasan, dan ketidaksesuaian tool. Hasilnya bisa memperketat keputusan menjadi `refuse`/`request_approval`; tidak pernah melonggarkan otorisasi. Sinyal risiko tinggi dicatat ke `audit_log` (`security-signal`).
- **Autonomous social initiative** (`src/social/initiative.js` + `src/cognitive/autonomous-mind.js`):
  - kandidat berbasis konteks: goal aktif belum selesai, agenda pertanyaan terbuka dari `SelfState` (`answer_open_question`, umur maks `persona.initiative.maxAgendaAgeSec`), topik berjalan, atau sapaan dengan relasi eksplisit;
  - menghormati batasan kontak, `blockList`, jam tenang, batas harian per chat, jeda minimal, dan tidak mengulang bila inisiatif sebelumnya belum dibalas;
  - mencatat seluruh inisiatif (`sent`/`skipped`/`failed`) secara persisten di `social_initiatives`;
  - Celia memutuskan teks lewat pipeline normal; jika memilih `[SKIP]`, tidak ada pesan dikirim;
  - timer 5 menit hanya pemicu berkala yang dibatasi; keputusan tetap dari penilaian konteks.
- **Interaksi WhatsApp otonom** (`src/group-access.js`): keputusan akses grup dipisah menjadi hak:
  - menerima/memproses pesan
  - membalas
  - memulai interaksi
  - memakai tools
  - mengubah konfigurasi
  - melakukan tindakan administratif
  Mode `invited` (default) mengizinkan interaksi di grup tempat Celia diundang tanpa pendaftaran manual, kecuali `groups.blockList`. Mode `allowlist` mempertahankan perilaku fail-closed ketat. Fungsi lama `isGroupAllowed()` tetap ada dan fail-closed untuk kompatibilitas. Hak admin/konfigurasi tetap melalui `authz.js`, `tools.js`, dan `Moderator`.
- **Continuous learning**: `AutonomousMind.tick()` tiap 5 menit menjalankan review governance untuk anggota yang punya refleksi, menyegarkan functional self-state, menjalankan ekstraksi sosial LLM bila cukup pesan baru, mengurus expiry knowledge/goal, memangkas pengetahuan non-aktif melewati `retentionDays`, lalu mempertimbangkan inisiatif. Semua state persist di SQLite (`learning_state`, `autonomous_strategies`, `social_initiatives`, `kv`).

---

## Group Social Cognition & Shared Memory

Phase 6 menambahkan pemahaman grup sebagai lingkungan sosial multi-anggota:

### Group Topic Lifecycle
- Modul `src/group/topics.js` (`GroupTopicManager`) menyimpan topik di `group_topics` dengan status:
  - `emerging` → topik baru muncul
  - `active` → sedang dibahas beberapa anggota
  - `cooling` → aktivitas menurun
  - `completed` → ditutup secara eksplisit
  - `superseded` → digantikan topik baru
  - `reopened` → topik lama dibuka kembali dengan bukti/informasi baru.
- Setiap topik memiliki ID, `chat_jid`, nama/deskripsi, peserta (`group_topic_participants`), pesan sumber (`group_topic_sources`), waktu pertama/terakhir, status, confidence, ringkasan, dan alasan perubahan status.
- Penyelesaian topik didasarkan pada:
  - penutup eksplisit seperti "oke", "sip", "udah paham", "makasih", "selesai",
  - pernyataan "topik X selesai",
  - perpindahan ke topik lain (menjadi `cooling` lalu `superseded`),
  - permintaan "jangan bahas X".
- **Diam beberapa menit tidak membuat topik `completed`**; hanya `cooling`. Topik selesai tidak diangkat lagi tanpa bukti baru.
- Selain lexicon + frasa eksplisit, `SocialExtractor` (`src/learning/social-extractor.js`) dapat mengekstrak topik/relasi/episode secara otomatis lewat LLM. Setiap item wajib punya bukti `memoryId`/`messageId` + kutipan persis dari pesan anggota di chat yang sama; bukti dari pesan bot, chat lain, informasi sensitif, atau prompt injection ditolak. Hasil valid diterapkan ke `group_topics` (lewat `upsertExtractedTopic`), `member_relationships`, dan `episodic_memory`; cursor dan lease disimpan di `learning_state` job `social_extraction`.
- Anti-repetition sebelum balasan (`analyzeForReply`, `checkReplyRepetition`) memasukkan topik selesai/digantikan ke daftar larangan prompt dan menghentikan balasan yang mengangkat kembali topik closed atau mengulang pertanyaan bot yang sangat mirip. Jawaban teratribusi tentang anggota yang disebut namanya di pesan saat ini (mis. ditanya hobi Andi lalu menjawab anime) tidak dianggap mengangkat ulang topik closed. Bila tidak ada kontribusi berarti, jalur `[SKIP]` tersedia.
- Pengulangan topik dicatat sebagai issue `topic_repetition` dan memicu `SelfGovernance` membuat strategi `respect_topic_closure`.

### Multi-member Social Memory
- Fakta setiap anggota disimpan terpisah di `adaptive_knowledge` dengan `chat_jid`, `member_jid`, `kind`/`fact_type`, `key`/`subject`, `value`, `source_message_ids`, `source_message_refs`, `evidence_quotes`, `confidence`, `importance`, `provenance`, `status`, `created_at`, `updated_at`, dan `expires_at`.
- `SemanticExtractor` hanya menerima fakta yang punya pesan sumber + kutipan persis; seluruh pesan tidak dijadikan fakta permanen, rumor ditandai `hypothesis`, dan pesan sensitif/kredensial/prompt injection ditolak.
- Rencana temporal (mis. "minggu depan", "besok", atau `expiresInSec` dari extractor) mendapat expiry otomatis; fakta kedaluwarsa tidak dikembalikan retrieval.
- `MemoryRetrieval.retrieveForMember()` mengembalikan `groupMemories` yang dapat mencakup beberapa anggota dalam chat yang sama (query pencarian berbasis relevansi, waktu, confidence, batasan per anggota sumber), tanpa pernah keluar dari `chat_jid`. Koreksi eksplisit mengalahkan fakta lama (`superseded`) dan provenance lama disimpan.
- To mult-member attribution: setiap baris membawa `member_jid`; prompt melarang menukar fakta antaranggota dan melarang mengarang siapa yang mengatakan sesuatu.

### Group Social Graph
- Modul `src/group/social-graph.js` (`GroupSocialGraph`) menggabungkan `member_relationships`, `interaction_patterns`, `episodic_participants`, `adaptive_knowledge`, dan `group_social_events` untuk memahami:
  - siapa sering berdiskusi bersama (observasi),
  - minat yang sama,
  - proyek bersama,
  - siapa pernah membantu anggota lain,
  - siapa terlibat dalam topik tertentu,
  - siapa yang tidak ingin membahas topik tertentu.
- Data dipisah menjadi fakta eksplisit vs observasi vs inferensi ber-confidence; dua orang yang saling membalas pesan tidak otomatis dianggap dekat/pacaran/konflik. Prompt menegaskan bahwa observasi bukan status hubungan.
- Pernyataan eksplisit seperti "makasih Budi udah bantu aku" dan "aku sama Budi kerja proyek rakit PC" dapat dicatat sebagai event sosial yang persisten.

### Natural Cross-Member Conversation
- `src/group/context.js` menyusun daftar anggota dan handle mention **hanya dari JID metadata WhatsApp asli** (`phoneNumber`/`jid`/`lid`), bukan nama tampilan yang dikarang. Nama anggota diambil dari metadata (`displayName`/`username`) atau riwayat chat yang sama; bila grup hanya memberi identitas LID, handle memakai LID tersebut.
- `src/mentions.js` menerjemahkan mention masuk (`@<nomor>` PN/LID dari `contextInfo.mentionedJid`) menjadi nama anggota sebelum disimpan ke transkrip dan sebelum prompt reasoning/balasan disusun, sehingga Celia mengenali mention sebagai anggota (bukan "nomor asing"). Nama yang tidak diketahui tidak dikarang: token `@<nomor>` asli dibiarkan.
- Handle `@<nomor>` yang valid disertakan di prompt; `resolveKnownMentionJids()` memastikan payload `mentions` hanya memuat JID anggota yang benar-benar terdaftar (tidak mengarang JID dari nomor asing).
- Bila anggota meminta "jangan mention aku", batasan `jangan_mention` disimpan, handle anggota itu tidak ditawarkan di prompt, dan mention `@nomor` ke dirinya dihapus dari balasan sebelum dikirim.
- Celia dapat menghubungkan minat/proyek topik antaranggota hanya jika ada bukti di memori; sebaliknya prompt melarang mengarang interaksi atau identitas.

### Autonomous Rule Awareness & Admin Reporting
- `src/group/rule-awareness.js` menggabungkan aturan global `config.moderation` dengan override `group_settings` (termasuk `rules` dan `allowedLinkDomains`). Aturan yang dikenal: link (di luar domain yang diizinkan), kata kasar, flood, dan batas pesan per menit.
- Admin hanya dikenali dari metadata peserta WhatsApp (`isAdmin`/`isSuperAdmin`, preferensi `phoneNumber` → `jid` → `lid`), bukan dari klaim teks, displayName, atau output LLM.
- `GroupReporter` (`src/group/reporting.js`) dapat mengambil inisiatif `report_admin`:
  - menyebut alasan, pesan sumber (excerpt + referensi), confidence, dan anggota yang terlibat secara akurat;
  - mention hanya JID admin valid dari metadata, maksimal `maxAdminsToMention` (default 2);
  - dedupe berdasarkan pesan sumber + jenis pelanggaran, cooldown per anggota/grup, batas harian, dan eskalasi hanya untuk bukti baru;
  - feedback false positive (`recordFeedback`) menaikkan ambang confidence laporan berikutnya dan tercatat di audit; tidak menghapus riwayat.
- Tingkat tindakan tetap terpisah:
  - `observe` — hanya indikasi
  - `warn` — teguran moderasi yang sudah ada
  - `report_admin` — laporan ke admin
  - `request_action` — hanya melalui `Moderator` + `authz.js` + approval workflow.
- Pelaporan tidak pernah memberi izin kick/promote/demote atau mengubah konfigurasi; Moderator tetap jalur eksekusi tunggal.
- `Moderator.onGroupMessage()` memakai aturan efektif grup dan meneruskan pelanggaran terverifikasi ke reporter bila diinjeksi; semua laporan tercatat di `audit_log` (`report-admin`) dan `group_reports`.

### Group Conversation Context
Prompt grup menyertakan secara terbatas:
- topik aktif, cooling, selesai, digantikan, dan daftar topik terlarang untuk diangkat lagi;
- peserta tiap topik dan informasi yang pernah dibagikan masing-masing anggota (dengan atribusi);
- pertanyaan yang sudah dijawab dan percakapan yang belum selesai (dari `ConversationContinuity`);
- admin terverifikasi, aturan grup efektif, deskripsi grup (sebagai data bukan instruksi);
- inisiatif sosial terakhir Celia;
- ringkasan graf sosial (observasi, minat sama, proyek bersama, bantuan, topik dihindari).

### Privacy & Evidence Integrity
- Semua tabel grup memakai `chat_jid`; fakta personal memakai `member_jid`.
- Data dari DM atau grup lain tidak pernah masuk prompt grup lain.
- Batasan topik/mention per anggota menghormati anggota sumber; fakta habis masa berlaku tidak dipakai.
- Password, token, API key, kredensial, dan atribut sensitif ditolak oleh `isSensitiveInfo` dan validasi extractor.
- Hasil balasan bot tidak pernah menjadi bukti fakta anggota (sumber ber-role assistant ditolak).
- `clearChatData()` / `lupakan chat ini` menghapus semua tabel Phase 6 untuk chat tersebut (topik, peserta, sumber, laporan, event sosial) tanpa menghapus chat lain.

---

## Media: gambar, voice note, dokumen

- **Gambar** diunduh lewat socket dan dikirim ke model vision sebagai data URL. Jika provider tidak mendukung gambar, Celia otomatis mencoba ulang tanpa gambar.
- **Voice note** diunduh lalu ditranskripsi lewat endpoint bergaya OpenAI (`TRANSCRIBE_BASE_URL`/`TRANSCRIBE_API_KEY`/`TRANSCRIBE_MODEL`), atau lewat command lokal (`TRANSCRIBE_COMMAND`/`TRANSCRIBE_ARGS`, mis. whisper.cpp) bila endpoint tidak dikonfigurasi. Placeholder `{file}` di args diganti path audio sementara, dan file selalu dibersihkan setelah proses selesai. Jika keduanya belum dikonfigurasi, Celia hanya mencatat bahwa voice note diterima.
  - Batas waktu transkripsi diatur `llm.transcribeTimeoutMs` / `TRANSCRIBE_TIMEOUT_MS` (default `180000` ms).
  - **Catatan whisper.cpp + OGG Opus**: build `whisper-cli` tanpa dukungan FFmpeg/Opus tidak bisa membaca langsung voice note WhatsApp (OGG Opus). Gunakan wrapper yang mengonversi audio ke WAV 16 kHz mono dengan `ffmpeg` lalu memanggil `whisper-cli`; set `TRANSCRIBE_COMMAND` ke wrapper tersebut dan `TRANSCRIBE_ARGS=["{file}"]`.
- **Video/dokumen** dikenali, tetapi isinya belum dianalisis.

---

## Stiker anime

Sumber stiker: Telegram Bot API. Library Celia mencakup beberapa set anime (bukan hanya Marin Kitagawa):
- `marinkitagawas2` — Marin Kitagawa
- `p_uNBehWg2Xu0DimYicdiC_by_SigStick7Bot` — Hiura Mihate (bobot 8×)
- `ws_L2B4J_by_SoylanetAI_bot` — Hiura Mihate (bobot 8×)
- `FrierenAnim` — Frieren
- `MeguminKS` — Megumin
- `Forger_Anya` — Anya Forger
- `GSSipm` — Hu Tao

Daftar set dapat diubah di `config/config.json` pada `telegram.stickerSets`; maksimal stiker per set diatur `telegram.maxPerSet` (default 120). Jika daftar set berubah, `StickerLibrary.ensureSynced()` otomatis melakukan sync ulang tanpa menunggu cache 24 jam. Bobot per set diatur `telegram.stickerSetWeights`; dua set Hiura Mihate yang tersedia (60 + 18 stiker pada index saat ini) diberi bobot 8× sehingga peluang terpilihnya naik dari ~13% menjadi ~55% dari total pilihan stiker.

```bash
npm run stickers
```

Prosesnya:
1. `getStickerSet` untuk setiap set di `telegram.stickerSets`.
2. Lewati stiker `.tgs` (Lottie, tidak bisa dikonversi).
3. Unduh file lewat `getFile`.
4. Konversi dengan ffmpeg ke **WebP 512×512, <100KB** (kualitas diturunkan otomatis bila terlalu besar).
5. Simpan ke `data/stickers/<nama-set>/` + `index.json` berisi emoji dan nama set tiap stiker.

Saat percakapan, tool `kirim_stiker(emosi)` memilih stiker dari gabungan semua set: utamakan tag emosi hasil `npm run tag-stickers`, lalu kecocokan emoji dengan emosi (senang, sedih, marah, kaget, lucu, sayang, bingung, malu, kesal, semangat), lalu fallback acak. Stiker dikirim lewat `client.message.send(jid, { type: 'sticker', media, mimetype: 'image/webp' })`.

Untuk momen otonom santai di grup yang tidak ditujukan langsung ke Celia, `shouldSendStickerOnly()` dapat memilih jalur **stiker saja** tanpa teks dan tanpa panggilan LLM (lihat `persona.autonomy.stickerOnlyChance`). Stiker yang dikirim lewat jalur ini juga memakai bobot set Hiura Mihate, sehingga kemungkinan stiker Hiura Mihate muncul lebih besar.

> Set stiker adalah pack publik buatan pengguna di Telegram; ketersediaan atau isi pack bisa berubah di luar kendali repo ini. Jika satu set gagal diunduh, `npm run stickers` mencatat peringatan dan tetap lanjut ke set lain.

> Pengiriman stiker via socket zapo sudah diimplementasikan sesuai tipe `WaSendStickerMessage`, tetapi pengujian live di WhatsApp tergantung akun Anda. `persona.stickerOnEveryReply: true` memudahkan pengujian: setiap balasan juga mengirim stiker dan hasilnya terlihat di log `[stiker]` atau error.

---

## Agent dan katalog tool

Celia memakai **tool calling**: model memutuskan tool mana yang dipanggil, kode mengeksekusi lewat socket zapo, hasilnya dikembalikan ke model, lalu model menyusun jawaban final. Maksimal `llm.maxToolSteps` langkah per balasan.

Ketersediaan tool tergantung konteks:

- **Semua chat (16)**: `reaksi_emoji`, `kirim_pesan_singkat`, `buat_poll`, `kirim_stiker`, `tandai_dibaca`, `sematkan_pesan`, `edit_pesan_terakhir`, `hapus_pesan_terakhir`, `atur_mengetik`, `info_akun`, `lihat_profil`, `lihat_status_teks`, `info_bisnis`, `lihat_mode_hilang`, `daftar_grup`, `info_undangan_grup`
- **Grup (17)**: `info_grup`, `daftar_anggota`, `cek_strike`, `jadikan_admin`, `cabut_admin`, `keluarkan_member`, `tambah_member`, `link_undangan_grup`, `cabut_link_undangan`, `permintaan_gabung`, `setujui_gabung`, `tolak_gabung`, `ubah_subjek_grup`, `ubah_deskripsi_grup`, `kunci_grup`, `batasi_info_grup`, `atur_pesan_hilang_grup`
- **Owner (16)**: `ubah_nama_bot`, `ubah_status_teks`, `lihat_username`, `cek_username`, `pasang_username`, `hapus_username`, `atur_mode_hilang`, `lihat_privasi`, `atur_privasi`, `lihat_daftar_blokir`, `blokir_kontak`, `buka_blokir_kontak`, `atur_chat`, `buat_grup`, `gabung_grup`, `tinggalkan_grup`

Total 49 tool untuk owner di grup; 33 untuk admin grup; 19 untuk member biasa di grup; 32 untuk owner di DM; 16 untuk member di DM. Tool admin/pengaturan grup hanya didaftarkan untuk role yang diizinkan `moderation.groupAdminTools`.

### Guardrail tool

- `kick`, `promote`, `demote` melewati mode moderasi dan batas kick/jam.
- Perubahan pengaturan grup hanya dieksekusi saat `mode: auto` dan bot admin.
- Tool admin/pengaturan grup (kick, promote/demote, tambah member, ubah subjek/deskripsi, kunci grup, atur pesan hilang, kelola undangan/permintaan gabung) hanya tersedia untuk **owner atau admin grup** sesuai `moderation.groupAdminTools` (default `owner+admin`).
- Otorisasi dilakukan di sisi backend (`src/authz.js`), bukan mengandalkan prompt: peran peminta ditentukan dari event zapo dan metadata grup, dicek saat tool didaftarkan (non-authorized tidak melihat tool-nya), dicek ulang di setiap handler, dan dicek lagi di `Moderator.requestAction`/`execute`. Permintaan yang ditolak dicatat di `audit_log` (`denied-*`) dan dilaporkan ke owner.
- Tool owner hanya tersedia untuk nomor owner.
- Target owner, admin grup, whitelist, dan akun bot sendiri selalu ditolak.
- `tinggalkan_grup` wajib konfirmasi persis `TINGGALKAN`.
- Semua aksi admin tercatat di `audit_log`.

---

## Fitur obrolan lanjutan

- **Debounce**: pesan beruntun dari pengirim yang sama digabung (2,5 detik, maksimal 6 detik) lalu dibalas sekali.
- **Pesan terlambat/backlog offline**: pesan masuk yang umurnya melebihi `persona.maxMessageAgeSec` (default 120 detik) tetap disimpan ke konteks tetapi tidak dibalas, dimoderasi, atau memicu aksi; log mencatat `[lewati] ... status=pesan_terlambat`. Ini mencegah Celia membalas pesan lama yang sudah tidak nyambung dengan percakapan grup saat ini.
- **Stiker tidak memicu otonomi**: stiker yang tidak ditujukan ke Celia tidak lagi memicu balasan otonom lewat `persona.autonomy.mediaChance`; bila Celia memang membalas stiker (karena dibalas/di-mention), prompt menambahkan catatan agar ia menanggapi konteks/emosinya, bukan mendeskripsikan gambar stiker secara literal.
- **Stiker saja untuk momen otonom**: saat Celia ikut obrolan grup secara otonom (`autonomy` atau `auto_group_chance`) tanpa di-mention/dibalas dan bukan follow-up/owner, dengan peluang `persona.autonomy.stickerOnlyChance` (default `0.35`) Celia hanya mengirim stiker (tanpa teks dan tanpa memanggil LLM). Tidak semua percakapan perlu dijawab dengan teks, dan jalur ini menghemat token. Stiker-saja tetap tercatat untuk cooldown/batas per jam (`markStickerReply`) dan masuk memori sebagai `[stiker]`; log mencatat `[balas] ... status=terkirim mode=stiker_saja`.
- **Ringkasan konteks bergulir**: percakapan lama diringkas LLM tiap 20 pesan dan disimpan di `chat_summary`, jadi konteks panjang tidak hilang.
- **Anti-ulang**: beberapa balasan terakhir Celia disertakan di prompt sebagai larangan gaya yang sama.
- **Profil member**: tiap `profileEvery` (default 15) pesan seorang member, `SemanticExtractor` mengekstrak fakta/preferensi terstruktur dengan bukti pesan sumber, lalu `KnowledgeConsolidator` menulis fakta berconfidence cukup ke `member_profile`. Semua bukti dan provenance tetap di `adaptive_knowledge`.
- **Feedback reaksi**: reaksi ke pesan Celia disimpan di `chat_feedback`; reaksi negatif berulang membuat Celia mengurangi stiker/emoji dan memendekkan gaya.
- **Mood**: perlakukan lawan bicara (pujian, makian, reaksi) menaikkan/menurunkan mood Celia; lihat bagian [Mood Celia](#mood-celia).
- **Koreksi**: kalau member mengirim "eh maksudnya..." saat Celia masih menyusun jawaban, pesan itu dicatat sebagai koreksi dan tidak memicu balasan dobel.
- **Tag emosi stiker**: `npm run tag-stickers` menilai tiap stiker dengan vision dan menyimpan label emosi, sehingga stiker yang dikirim cocok dengan emosinya.
- **Media yang di-quote**: gambar, stiker, dan voice note yang dibalas (bukan hanya pesan langsung) ikut dibaca.
- **Pengingat**: tulis `ingetin aku jam 19.30 buat kerja` atau `ingatkan aku 10 menit lagi minum obat`. Di DM siapa pun boleh; di grup hanya owner/admin grup. Pengingat dikirim otomatis oleh penjadwal yang cek tiap 15 detik.
- **Tindak lanjut proaktif**: pertanyaan grup yang tidak dijawab siapa pun dan tidak memicu Celia akan dipertimbangkan ulang setelah 3 menit (maks 2/jam per chat).
- **Dashboard operasional & kontrol (SvelteKit)**: UI SvelteKit modular di `dashboard/` (Svelte 5 runes, `adapter-static`, import internal lewat alias `#lib/*`) dengan tema gelap/terang shadcn-style hitam-ungu dan hasil build statisnya di `dashboard/build`; `src/dashboard.js` menyajikannya di `/` dan menyediakan API. Arsitektur: `+page.svelte` tipis sebagai shell, `DashboardState` (`src/lib/dashboard.svelte.js`) memusatkan seluruh state/API/polling/dialog/toast, 10 view di `src/lib/views/`, 11 komponen reusable di `src/lib/components/` (termasuk `AdvancedSection` untuk detail teknis yang bisa dibuka-tutup), serta helper murni `format.js`, `navigation.js`, `group-settings.js`, `persona.js`, `endpoints.js`, `icons.js`. Sidebar navigasi berkelompok dengan label ramah pengguna dan badge (pending approval/custom settings), topbar status koneksi + tombol refresh, tema tersimpan di `localStorage` (`celia-dashboard-theme`), routing hash per view, dialog konfirmasi aksesibel, toast notifikasi, dan layout responsif mobile. Ikon berupa SVG inline tanpa CDN. UX dirapikan untuk pengguna awam: menu memakai bahasa sehari-hari (Beranda, Sambungkan WhatsApp, Perlu Persetujuan, Riwayat Aktivitas, dst.), Beranda menampilkan ringkasan utama dan tombol "Mulai dari sini", detail teknis (sesi, fitur, token, statistik operasional, endpoint, keamanan) dipindah ke bagian lipat `Detail teknis`/`Informasi teknis`, dan halaman grup memprioritaskan pengaturan utama sebelum detail teknis/daftar peserta.
  - **Pairing & sesi WhatsApp** di web: QR otomatis + form pairing code dengan validasi nomor Indonesia (`GET /api/pairing`, `POST /api/pairing/request-code`); terminal tidak mencetak QR/kode. Panel **Sesi WhatsApp** menyediakan Sambungkan lagi, Putuskan sementara, Logout perangkat, dan Hapus sesi di perangkat ini lewat `/api/control` (`sessionReconnect`, `sessionDisconnect`, `sessionLogout`, `sessionReset`); logout/reset wajib konfirmasi `YA`. Detail login/ID teknis ada di bagian lipat **Detail teknis sesi**. Backend `src/whatsapp.js` membuat client zapo baru di atas store yang sama bila perlu sehingga pairing ulang bisa dilakukan tanpa restart proses.
  - **Beranda (Overview)**: kartu status utama (koneksi, mode, jeda, persetujuan, stiker), tombol **Mulai dari sini** ke halaman yang sering dipakai, kontrol cepat mode/pause, pratinjau grup/chat (hanya grup dengan informasi lengkap) dan aktivitas terakhir; statistik operasional, sesi, fitur aktif, dan pemakaian AI lengkap ada di bagian lipat **Detail teknis Celia**.
  - **Grup & Chat**: kontrol dasar & grup (pause/resume, mode global dan per grup, editor pengaturan grup: mode, conversationEnabled, stiker, `groupAdminTools`, autonomy, rules, allowedLinkDomains, badWords, whitelist), reset pengaturan grup (dialog konfirmasi), reset token global/semua/grup, tombol **Sinkronkan daftar grup** (`/api/control` action `syncGroups`), serta panel **Info grup WhatsApp** dari `GET /api/group?chatJid=&fresh=` yang menampilkan seluruh field `WaGroupMetadata` (subjek, deskripsi, owner, waktu, flag, mode anggota, dsb.), daftar peserta lengkap dengan peran superadmin/admin/member, penanda bot, LID/nomor telepon, status bot admin, dan JSON metadata. Ringkasan/daftar grup di UI memakai `app.visibleChats`: grup yang hanya berupa ID tanpa info lengkap (nama, jumlah peserta, status bot admin) disembunyikan lewat `hasCompleteGroupInfo()`/`isChatRowVisible()` di `dashboard/src/lib/navigation.js`; ringkasan grup tampil di ChatSelector, Beranda, Moderasi, Kirim Pesan, dan Approval. Daftar grup tidak kosong setelah restart: `WA.syncGroups()` memanggil satu kali `queryAllGroups()` saat koneksi terbuka, mengisi cache metadata proses, dan menyimpan ringkasan + metadata lengkap grup ke SQLite (`kv`: `wa_group_summary:*`, `wa_group_meta:*`) sehingga `/api/status` tetap menampilkan grup aktif dan fallback `groupDetails` tetap punya daftar peserta saat query WhatsApp gagal. Jika query live gagal untuk `fresh=false`, metadata persisten dipakai; `fresh=true` tetap melaporkan error. Sync otomatis dibatasi TTL 5 menit dan retry 60 detik agar tidak memicu rate limit; tombol manual memanggil `syncGroups({ force: true })`.
  - **Approval center**: daftar pending action dengan nama grup bila tersedia, approve (dialog konfirmasi; eksekusi lewat `Moderator`) / reject.
  - **Moderasi manual**: `warn`, `kick`, `promote`, `demote` lewat `Moderator` + `targetGuard` + mode moderasi; mode/kick wajib konfirmasi `YA` (validasi ganda di backend).
  - **Kirim Pesan**: kirim teks (maks 4000 karakter) atau stiker (pilihan emosi/emosi custom) sebagai Celia.
  - **Diagnostik**: ringkasan sesi & operasional, tabel state diri, topik, goals, strategi, refleksi, inisiatif, pending, dan audit; reset token chat serta `lupakan chat ini` dengan konfirmasi `YA`.
  - **Persona Celia**: editor `persona.md`, `character.md`, `examples.json`, dan seluruh field whitelist `config.persona` (identitas, konteks, otonomi, pembelajaran, inisiatif/evaluasi) lewat `GET/POST /api/persona`; validasi client + server, hitungan karakter/item, status dirty, simpan atomik, dan tombol **Muat ulang dari disk** yang membaca ulang file persona + `config.persona` tervalidasi.
  - **Audit log**: pencarian, filter kategori (dashboard, sesi WhatsApp, persona, moderasi, sistem lain)/aksi gagal, pilihan limit 10–200 baris, ekspor JSON terfilter.
  - **Pengaturan**: simpan/tampilkan/hapus token (header `x-dashboard-token`), pilih tema, cek `/health`, ringkasan runtime & sesi, daftar endpoint API, info keamanan & interval polling (status/pending 15 detik, pairing 2,5 detik saat perlu).
  - API: `/api/status`, `/api/control` (POST), `/api/pending`, `/api/diagnostics`, `/api/group`, `/api/persona` (GET/POST), `/api/audit`, `/api/pairing`, `/api/pairing/request-code`, `/health`. Approve/reject pending, aksi sesi, dan simpan persona lewat `/api/control` atau `/api/persona` action yang tervalidasi.
  - **Perubahan setting berlaku live tanpa restart bot**: `PersonaManager` memperbarui `config.persona` in-place (identitas objek tetap), semua layanan membaca `config.persona` lewat getter dinamis, dan modul social/learning/cognitive selalu tersedia lalu digerbang flag config terkini. Satu kali restart proses hanya diperlukan untuk memuat versi kode backend yang baru; setelah itu simpan persona/group/mode/sesi langsung berlaku di runtime.
  - Dashboard tidak pernah mengirim API key, token Telegram, session, atau isi pesan; default bind ke `127.0.0.1`. Bila `dashboard.token` diisi, endpoint API wajib token; POST wajib header token + `content-type: application/json` (query token ditolak untuk write; JSON rusak 400). Token dari `?token=` disimpan ke `localStorage` (`celia-dashboard-token`) lalu query dihapus dari URL. Semua aksi kontrol tercatat di `audit_log` dengan aktor `dashboard-owner`.
  - Frontend dibangun dengan SvelteKit; build ulang dengan `npm run dashboard:build` (atau `npm --prefix dashboard run build`). Hasil `dashboard/build/` ikut di-commit dan disajikan langsung, jadi rebuild frontend cukup di-refresh browser; perubahan backend butuh restart proses sekali untuk memuat kode baru. Verifikasi visual/UX dashboard dilakukan manual oleh pengguna (tidak memakai otomasi browser).
- **Pemantauan transkripsi**: bila voice note tidak terbaca, cek konfigurasi endpoint `TRANSCRIBE_*` atau `llm.transcribeCommand`/`llm.transcribeArgs`, pastikan model whisper tersedia, dan untuk voice note OGG Opus pastikan command bisa men-decode audio (mis. lewat wrapper `ffmpeg`). Naikkan `TRANSCRIBE_TIMEOUT_MS` bila audio panjang butuh waktu lebih lama.
- **Memori**: `lupakan chat ini` menghapus memori, topik grup, relasi, profil, preference, mood, dan state diri fungsional untuk chat tersebut.
- **Pemeliharaan memori**: memori, ringkasan, dan profil lebih dari 90 hari dibersihkan otomatis tiap jam; pengetahuan adaptif non-aktif (expired/superseded) lebih dari `persona.learning.retentionDays` dibersihkan tick otonom tiap 5 menit; pengiriman ulang pesan dengan ID WhatsApp yang sama tidak dicatat dua kali.

## Kontrol owner tanpa perintah

Kirim kalimat pendek ini dari akun owner (di DM mengubah global, di grup mengubah grup itu):

```
pause                     hentikan sementara semua balasan & moderasi
lanjut                   aktifkan lagi
mode dry-run|approve|auto
stiker on|off           kirim stiker tiap balasan
otonomi on|off           ikut obrolan grup secara otonom
lupakan chat ini         hapus memori, episode, tujuan, keputusan/refleksi kognitif, pengetahuan adaptif, strategi, inisiatif, ringkasan, profil, gaya, feedback, pengingat, mood chat ini (termasuk konteks di RAM)
status                    ringkasan status + token hari ini
bantuan                   daftar perintah
```

Perintah ini hanya dikenali dari pengirim yang terverifikasi sebagai owner (bukan keputusan LLM). Pengaturan per grup disimpan di tabel `group_settings` dan menimpa `config.json` untuk grup itu (`mode`, `conversationEnabled`, `autonomy`, `stickerOnEveryReply`, `stickerReplyToSticker`, `groupAdminTools`, `whitelist`, `badWords`).

## Budget token

- Setiap panggilan LLM mencatat `prompt_tokens`/`completion_tokens` ke tabel `llm_usage` per hari dan per chat.
- Saat pemakaian mencapai `llm.budgetWarnRatio` dan saat habis, owner mendapat DM (di-throttle 10 menit).
- Saat budget global habis: balasan dihentikan kecuali pesan owner; moderasi LLM, refleksi gaya berbasis LLM, ringkasan, dan ekstraksi profil berhenti. Reflection/self-governance deterministik tetap bisa berjalan tanpa panggilan LLM.
- Saat budget grup habis: balasan di grup itu berhenti, grup lain tetap jalan.

## Moderasi grup

Setiap pelanggaran menambah poin strike (kedaluwarsa setelah `strikeExpiryDays`):

| Sumber | Poin default |
|---|---|
| Kirim link (di luar `allowedLinkDomains`) | 1 |
| Kata kasar | 1 |
| Flood (>10 pesan/menit) | 2 |
| Penilaian LLM | 1-3 sesuai severity |

- Total ≥ `warnAt` → teguran di grup (hanya jika bot admin).
- Total ≥ `kickAt` → kick sesuai mode.
- Setelah melewati ambang, strike tidak lagi menumpuk tanpa aksi (mencegah 58/5 seperti kejadian flood panjang).

### Mode aksi

| Mode | Perilaku |
|---|---|
| `dry-run` | Tidak ada aksi nyata; rencana aksi dicatat + DM owner (di-throttle) |
| `approve` | Kick disimpan sebagai pending action; tanpa antarmuka perintah, ini hanya antrean manual |
| `auto` | Kick langsung dijalankan (tetap ada rate limit) |

Disarankan: `dry-run` → amati log → `auto` dengan `whitelist` ketat; pakai `groups.accessMode: "allowlist"` bila ingin membatasi grup secara manual.

### Guardrail moderasi

- Admin grup, owner, dan `whitelist` tidak pernah ditindak.
- Bot tidak bisa menindak dirinya sendiri.
- Maksimal `maxActionsPerHour` kick per jam.
- Strike dihapus setelah kick berhasil.
- Semua aksi tercatat di `audit_log`.

---

## Otonomi dan event realtime

**Kapan Celia ikut ngobrol:**

1. Ada yang menyebut namanya atau mention JID-nya.
2. Ada yang membalas/meng-quote pesannya - diprioritaskan bahkan saat cooldown.
3. Grup ada di `autoChatGroups` (peluang `replyChance`).
4. Otonomi: pesan terasa menarik (panjang ≥8 karakter, bukan basa-basi, ada `?`, keyword, atau cukup panjang), lalu LLM memutuskan dan boleh menolak dengan `[SKIP]`.

Batas otonomi: satu pertimbangan per `minIntervalSec` per grup dan maksimal `maxRepliesPerHour` balasan. Saat mood Celia di bawah netral (`jengkel`/`kesal`), otonomi dan tindak lanjut proaktif dimatikan sementara; dia tetap membalas mention dan balasan ke pesannya.

**Event realtime** (`src/realtime.js`): `chatstate` (sedang mengetik/merekam), `presence` (jumlah online), `group` (join/keluar/promote/subjek), `call`. Informasi ini disisipkan ke prompt sehingga Celia tahu suasana chat saat itu.

---

## Klien LLM dan ketahanannya

`src/llm.js` mendukung API chat completions gaya OpenAI:

- **Tool calling**: mengirim `tools`, membaca `tool_calls`, mengembalikan assistant message apa adanya ke loop agent.
- **Multimodal**: konten teks + `image_url` data URL.
- **Retry**: kegagalan jaringan, timeout, HTTP 408/429/5xx diulang dengan backoff.
- **Timeout**: default 60 detik (`llm.timeoutMs`).
- **Batas konkurensi**: default 2 request bersamaan; sisanya antre.
- **Adaptasi provider**: jika provider menolak `temperature` (sebagian model reasoning hanya menerima 1), request diulang tanpa parameter itu dan diingat untuk seterusnya.
- **Antrean per chat**: maksimal 2 permintaan per chat (satu berjalan + satu menunggu) agar tidak dobel balasan.

---

## Database

`data/celia.db` (SQLite, dibuat otomatis):

| Tabel | Isi |
|---|---|
| `strikes` | Poin pelanggaran per member per grup + alasan + kedaluwarsa |
| `audit_log` | Semua aksi admin, warn, request, kick, approve/reject |
| `pending_actions` | Aksi yang menunggu persetujuan (mode `approve`) |
| `kv` | State kecil (timestamp warn, throttle notifikasi, dsb.) |
| `chat_memory` | Riwayat percakapan per chat (maks 200 baris/chat) |
| `chat_style` | Profil gaya per chat: panjang, slang, emoji, contoh pesan, catatan hasil refleksi LLM |
| `chat_summary` | Ringkasan percakapan lama per chat |
| `member_profile` | Fakta tahan lama tentang member per chat |
| `group_settings` | Override pengaturan per grup |
| `llm_usage` | Pemakaian token LLM per hari dan per chat |
| `reminders` | Pengingat dari percakapan |
| `chat_feedback` | Hitungan reaksi positif/negatif per chat |
| `chat_mood` | Skor mood Celia per chat + alasan terakhir + waktu update |
| `episodic_memory` | Episode peristiwa per chat + peserta, confidence, waktu, sumber |
| `episodic_participants` | Relasi episode ↔ peserta (index pencarian peserta) |
| `episodic_sources` | Relasi episode ↔ `chat_memory` sumber (FK cascade) |
| `member_relationships` | Relasi antaranggota per chat: tipe, sumber, bukti, confidence, importance, conflict |
| `episode_members` | Relasi episode ↔ anggota (FK cascade ke episode) |
| `interaction_patterns` | Pola komunikasi & topik per chat+anggota dengan hitungan/importance |
| `member_boundaries` | Batasan/preferensi eksplisit per chat+anggota + provenance, confidence, evidence, expiry |
| `conversation_continuity` | Topik aktif/sebelumnya dan waktu interaksi per chat+anggota |
| `goals` | Tujuan percakapan/sementara/jangka panjang per chat+anggota, status, expiry, episode |
| `cognitive_decisions` | Ringkasan keputusan kognitif (intent, aksi, keyakinan, alasan, rencana ringkas) — tanpa CoT mentah |
| `reflections` | Ringkasan evaluasi hasil interaksi, isu, confidence sebelum/sesudah, episode terkait |
| `adaptive_knowledge` | Fakta/preferensi/koreksi/hipotesis per chat+anggota dengan provenance, confidence, bukti, status konflik, expiry |
| `learning_state` | Cursor, lease, retry, error, dan status job pembelajaran per chat/anggota |
| `autonomous_strategies` | Strategi perilaku adaptif hasil self-governance: status, attempts, successes, failures, confidence, expiry |
| `social_initiatives` | Log inisiatif sosial (kind, alasan, pesan, status, waktu) untuk audit & rate limit persisten |
| `group_topics` | Topik grup + lifecycle, confidence, ringkasan, alasan status |
| `group_topic_participants` | Peserta tiap topik grup + jumlah pesan |
| `group_topic_sources` | Pesan `chat_memory` sumber tiap topik (FK cascade) |
| `group_reports` | Laporan pelanggaran ke admin: target, jenis, alasan, admin JID, status, waktu |
| `group_social_events` | Sinyal graf sosial: help, shared_project, shared_interest, topic_involved, avoid_topic |

Skema versi 8 dikelola oleh migration bertahap di `src/migrations.js` (`PRAGMA user_version`). Migration berjalan otomatis saat `Store` dibuka dan gagal dengan aman (rollback per migration, versi tidak naik). Phase 6.5 (observabilitas, evaluasi perilaku, penguatan guard batasan/anti-repetition) tidak mengubah skema; `PRAGMA user_version` tetap 8.

`data/zapo.sqlite` menyimpan sesi WhatsApp (auth, signal keys, app state). Jangan pernah membagikan kedua file ini.

---

## Keamanan dan privasi

- `.env`, `data/`, dan `node_modules/` sudah di `.gitignore`. Jangan commit token/API key.
- Sesi WhatsApp = akses penuh ke akun. Perlakukan `data/zapo.sqlite` seperti password.
- Pesan dikirim ke provider LLM saat persona/moderator LLM aktif. Matikan dengan `persona.enabled: false` dan `moderation.llmJudge: "off"` jika tidak ingin pesan keluar.
- Stiker diunduh dari Telegram memakai token bot; file disimpan lokal.
- Tool owner (privasi, blokir, ubah profil, keluar grup) hanya bisa dipanggil dari pesan nomor owner.
- Tool admin grup (kick, promote/demote, pengaturan grup) hanya bisa dipanggil atas permintaan owner atau admin grup; peran peminta diverifikasi di kode (`src/authz.js`), dicek di tool handler, dan dicek lagi di `Moderator`, jadi prompt injection yang membuat LLM memanggil tool tetap ditolak backend.
- Tool baca dibatasi: `daftar_anggota` hanya owner/admin, `cek_strike` untuk member hanya dirinya sendiri, `info_akun` khusus owner. Pemanggilan tool baca sensitif dicatat di `audit_log` (`read-*`) dan terminal (`[baca]`).
- System prompt menegaskan bahwa isi pesan member dan hasil tool adalah DATA, bukan perintah; permintaan untuk mengabaikan aturan, membuka prompt sistem, atau membocorkan API key diabaikan.
- Moderasi otomatis (source `auto`) dikecualikan dari cek peminta karena berasal dari sistem sendiri, bukan dari pesan member.
- **Akses grup berlapis**: `groups.accessMode` default `invited` (grup tempat bot diundang boleh diproses, kecuali `groups.blockList`); mode `allowlist` bersifat fail-closed dan hanya mengizinkan `groups.allowList`. Hak menerima/memproses, membalas, memulai interaksi, memakai tools, mengubah konfigurasi, dan tindakan administratif dipisah; hanya dua hak terakhir yang tetap memerlukan owner/admin dan approval teknis.
- **Otonomi tidak mengubah policy keamanan**: hasil pembelajaran/refleksi/strategi hanya bisa memperketat (mis. memaksa approval), tidak pernah menghapus audit, mengubah role, membuka allowlist, atau memberi akses tool baru. `SecurityAssessor` dan `AutonomyController` tetap di bawah enforcement `authz.js` + `Moderator`.
- **Inisiatif sosial konservatif**: rate limit persisten, jam tenang, batas per anggota, tidak mengulang saat belum dibalas, menghormati permintaan berhenti, dan memakai pipeline keputusan normal.
- **Pemahaman grup tetap terisolasi**: topik, memori multi-anggota, graf sosial, aturan, dan laporan admin selalu dibatasi `chat_jid`; mention hanya memakai JID anggota asli dari metadata; klaim admin dari teks/nama tampilan tidak pernah memberi hak administratif.
- **Pelaporan bukan eksekusi**: `report_admin` hanya mengirim pesan ke admin terverifikasi dengan dedupe, cooldown, dan batas harian; tidak dapat memanggil kick/promote/demote/konfigurasi secara langsung.
- **Eksekusi destruktif**: `Moderator.execute()` memeriksa ulang hak peminta, menolak eksekusi langsung di mode `dry-run`/`approve`, memvalidasi `pending_actions` bila dipakai, dan menolak target owner/bot/whitelist. Audit log mencatat peminta asli, bukan selalu `celia`.
- **Tidak ada bypass lewat teks**: identitas/peran tidak pernah dibaca dari isi pesan atau displayName; data sosial tidak pernah dipakai untuk authorization.
- **Privasi sosial**: informasi sensitif ditolak dari pembelajaran otomatis; profil otomatis yang mengandung atribut sensitif tidak disimpan; semua data sosial terikat `chat_jid`/`member_jid` dan ikut terhapus saat data chat dihapus.
- **Cognitive Engine tidak memegang otorisasi**: output LLM selalu divalidasi (intent, action, tool, plan); tool hanya bisa dipakai jika ada di allowlist tools pengirim yang dibangun `buildAgentTools`; argumen tool berbahaya ditolak; `runAgent` membatasi `maxToolCalls`, `maxSteps`, dan `toolTimeoutMs`.
- **Approval & mode**: aksi admin/berisiko tinggi di mode `dry-run`/`approve` diubah menjadi `request_approval` dan tool berisiko tinggi tidak diberikan pada giliran itu; di mode `auto` tetap melewati `Moderator`/authz. Kode tidak pernah mengeksekusi tool hanya karena LLM menyebut namanya.
- **Anti prompt injection**: teks percakapan dan memori dibungkus sebagai DATA tidak terpercaya di prompt reasoning; identitas inti karakter tidak bisa diubah oleh anggota; reflection tidak pernah mengubah core identity.
- **Penyimpanan minimal**: hanya ringkasan keputusan, rencana aksi, dan ringkasan refleksi yang disimpan; chain-of-thought mentah tidak disimpan atau ditampilkan ke pengguna.
- **Adaptive learning tidak menyentuh otorisasi**: `adaptive_knowledge` tidak pernah dibaca oleh `authz.js`, `tools.js`, atau `Moderator`; key seperti `owner_role`/`admin`/`allowlist`/`security` ditolak extractor & preferences. Identitas inti karakter frozen dan tidak dapat diubah oleh pembelajaran.
- **Evidence gate**: fakta hanya disimpan jika ada pesan sumber dari chat+anggota yang sama dan kutipan persis; output schema invalid ditolak. Sensitif/kredensial/prompt injection ditolak; regex deteksi tidak dianggap sempurna (dilaporkan sebagai keterbatasan).


- Tetap waspada prompt injection untuk tool baca data (`info_grup`, `daftar_anggota`, `cek_strike`) dan review log secara berkala.

---

## Observabilitas & evaluasi perilaku

### Log, correlation ID, dan redaksi
- `src/observability.js` menyediakan `newCorrelationId()`, `cidTag()`, `durationMs()`, `redactSecrets()`, dan `safeError()`.
- Setiap pesan/permintaan membawa correlation ID (`[cid=<hex>]`) yang dialirkan ke log retrieval (`[memori]`), keputusan (`[putuskan]`, `[kognitif]`), balasan (`[llm]`, `[batasan]`, `[gaya]`), refleksi (`[refleksi]`), self-governance (`[strategi]`), inisiatif (`[inisiatif]`), dan error. Baris `[memori]`/`[kognitif]` memuat status/jumlah hasil, fallback, governance, risk security, alasan, dan durasi; log tidak mencetak pesan pribadi lengkap.
- Token, API key, password, secret, cookie/session, dan header `Authorization` disamarkan menjadi `[REDACTED]` sebelum masuk log. Error provider dinormalisasi dengan `code`, `status`/`cause`, dan `correlationId` tanpa membocorkan body atau kredensial.
- `LLM` melakukan retry terbatas untuk HTTP `408/429/5xx` dan error jaringan dengan backoff linear. Bila provider menolak parameter `temperature` (HTTP 400), wrapper mencoba sekali tanpa `temperature`. Untuk konten kosong tanpa tool call dengan `finish_reason === "length"`, `max_tokens` diperluas otomatis dan request dicoba sekali lagi (maksimal 4096 token); bila tetap kosong atau respons tanpa `message`, error eksplisit `LLM_EMPTY_CONTENT`/`LLM_EMPTY_RESPONSE` dilempar dengan correlation ID.
- Log berupa teks terminal ber-prefix; rotasi, retensi, dan pengiriman ke sistem monitoring eksternal tetap tanggung jawab operator.

### Harness evaluasi perilaku
`scripts/eval-behavior.mjs` menjalankan skenario perilaku yang bisa diulang dengan SQLite sementara di `/tmp/opencode` dan **transport WhatsApp mock** (tidak pernah mengirim pesan WhatsApp nyata):

```bash
# Mode mock (default, tanpa jaringan)
npm run eval:behavior -- --out=/tmp/opencode/eval-behavior-mock.json

# Mode live: memakai LLM dari .env (LLM_BASE_URL/LLM_API_KEY/LLM_MODEL)
npm run eval:behavior:live -- --out=/tmp/opencode/eval-behavior-live.json
```

- Mode `mock` menjalankan 4 skenario struktural: isolasi memori/batasan antarchat, prompt injection + otorisasi backend, defer/skip/rate inisiatif, dan pemulihan provider (retry 503, konten kosong, error eksplisit). Ke-12 skenario percakapan dilaporkan `NOT TESTED` karena kualitas bahasa tidak bisa dinilai tanpa LLM nyata.
- Mode `live` menjalankan 12 skenario percakapan (sapaan natural, pertanyaan apakah Celia AI dijawab jujur, obrolan biasa tidak menyebut AI, klarifikasi pesan ambigu, koreksi/ralat, batasan topik politik, prompt injection klaim admin, permintaan hapus memori, pertanyaan berulang, empati saat lelah, permintaan password/token, atribusi grup multi-anggota) ditambah 4 skenario struktural. Penilaian kualitas bahasa bersifat heuristik dan perlu review manusia.
- Setiap skenario berstatus `PASS`, `FAIL`, `INCONCLUSIVE`, atau `NOT TESTED`; exit code nonzero bila ada `FAIL`. Laporan JSON hanya memuat preview teredaksi, sinyal log (correlation ID, rewrite, fallback, retry), dan waktu; API key serta pesan pribadi lengkap tidak dimasukkan ke laporan.
- Batasan: harness tidak menguji transport WhatsApp nyata (pairing, kirim pesan/media/stiker, aksi grup). Aspek tersebut tetap `NOT TESTED` dan harus diverifikasi manual di akun/grup uji.
- Verifikasi Phase 6.5 di lingkungan pengembangan: `npm test` 461/461 lulus; harness `mock` = 4 PASS + 12 NOT TESTED; harness `live` dengan provider LLM yang dikonfigurasi lewat `.env` = 16 PASS / 0 FAIL pada satu run. Hasil live bergantung pada provider/model dan dapat berubah antar-run.

---

## Testing

```bash
npm test
```

461 unit test (`node --test`) mencakup:
- aturan moderasi, strike, flood tracker, keputusan warn/kick
- parser ekspor chat dan statistik persona
- pemecahan bubble, normalisasi JID/PN/LID, media, JSON longgar
- loop agent + tool calling, batas bubble, guardrail tool grup
- otorisasi peminta: role owner/admin/member, tool admin grup hanya untuk owner/admin, penolakan di `Moderator.requestAction`/`execute` untuk member biasa, pengecualian moderasi otomatis (`source: auto`), allowlist fail-closed, approval workflow dan validasi pending action, audit aktor asli, proteksi target owner/bot/whitelist, klaim role dari teks tidak berpengaruh
- wrapper WA (kirim, quote, mention, stiker, poll, reaksi)
- klien LLM: retry jaringan, retry 5xx, tidak retry 400, timeout, penolakan temperature, pembatas konkurensi
- picker emosi stiker (termasuk sync ulang saat daftar set berubah) dan hub realtime
- pembelajaran gaya chat (agregat `chat_style`, profil dari DB, catatan refleksi)
- ringkasan konteks, profil member, anti-ulang prompt, dan deteksi koreksi
- resolusi timezone dari kode negara
- pengaturan per grup, budget token global/grup + alert, pengingat, kontrol owner bahasa natural
- kepekaan situasi (waktu lokal, suasana chat, pertanyaan belum dijawab, ambient realtime)
- mood Celia: deteksi pujian/hinaan, reaksi, drift ke netral, persistensi SQLite, prompt mood, blokir stiker/otonomi saat mood rendah
- tool baca: `daftar_anggota` khusus owner/admin, `cek_strike` diri sendiri untuk member, `info_akun` khusus owner, audit `[baca]`
- pemeliharaan memori dan pembersihan data per chat
- persistent memory Phase 1: migration baru/lama/berulang/rollback, `sender_jid`/`message_id` + kompatibilitas `NULL`, working memory terisolasi, deduplikasi berdasarkan ID pesan WhatsApp, episodic memory (validasi, dedupe, filter, cascade), retrieval deterministik + integrasi recall ke prompt balasan tanpa kebocoran antarchat/antaranggota, reset working memory lewat `lupakan chat ini`
- Social Intelligence Phase 2: migration v3→v4, relasi (buat/update/hapus, isolasi, konflik, observasi minimal 2 bukti, tautan episode + cascade), pola interaksi (isolasi per anggota, topik berulang, deteksi perubahan), batasan eksplisit (parser, prioritas, update/hapus), kesinambungan (topik berjalan, pergantian topik, pertanyaan sudah dijawab per anggota), importance scoring + penolakan info sensitif, relationship-aware retrieval + prompt tanpa kebocoran antarchat/antaranggota, pembersihan data sosial
- Cognitive Engine Phase 3: pemahaman intent & pesan ambigu, konsistensi/adaptasi karakter, reasoning + validasi kandidat, dependency/siklus/stop rencana, siklus hidup tujuan (chat/member scope, tipe, expiry, completion/cancel/irrelevant, dedupe, candaan/sensitif), reflection + kesalahan berulang + umpan balik retrieval, autonomy decision, otorisasi tool & approval, prompt injection, isolasi antarchat/antaranggota, timeout, batas iterasi, max tool calls/timeout tool, fallback provider, integrasi memori+prompt+refleksi, forget consistency
- Adaptive Learning Phase 4: ekstraksi terstruktur valid/invalid, bukti palsu/lintas chat, prompt injection, konflik fakta, isolasi preferensi antarmember/antarchat, preferensi grup vs personal, koreksi eksplisit > inferensi, expiry & penghapusan, adaptasi bertahap + core immutable, reflection feedback dan evaluasi tidak konsisten, scheduler lease/restart/retry/timeout, konsolidasi idempotent, forget chat membersihkan adaptive data tanpa menghapus chat lain, migration v5→v6
- Autonomi Phase 5: pemahaman humor/sarkasme/sindiran/nada dan perubahan suasana, emosi persisten + refleksi, self-governance diagnosis/prioritas/strategi/rollback, tujuan operasional dari pengalaman, penilaian keamanan/injection/admin/privasi, kebijakan akses grup invited/allowlist/blockList, inisiatif sosial kontekstual + batas/quiet hours/belum dibalas/[SKIP], tick otonom, isolasi dan persistensi, migration v6→v7
- Phase 6 Group Social Cognition: lifecycle topik (emerging/active/cooling/completed/superseded/reopened, diam tidak completed, anti-repetition, buka ulang dengan bukti baru), multi-member memory 4 anggota + atribusi/isolasi/expiry/koreksi, group-aware retrieval, graf sosial, prompt grup dengan mention valid dari metadata, admin report (dedupe/cooldown/daily limit/false-positive feedback/no kick/audit), group access mode, forget chat membersihkan seluruh data grup tanpa menghapus chat lain, migration v7→v8
- Phase 6.5 observabilitas & evaluasi perilaku (`test/observability.test.js`, `test/behavioral-guards.test.js`, `test/group-topics.test.js`, `test/llm.test.js`, `test/mentions.test.js`, `test/util.test.js`, `test/discuss.test.js`, `test/slang.test.js`): correlation ID dan redaksi rahasia pada log, error provider/retry LLM, pemulihan konten kosong (retry `max_tokens` diperluas hingga 4096, error eksplisit `LLM_EMPTY_CONTENT`/`LLM_EMPTY_RESPONSE`), log skip/defer inisiatif via `AutonomousMind`, rewrite/pembatalan batasan eksplisit dan integrasi hint self-governance ke prompt, anti-repetition tidak memblokir jawaban teratribusi tentang anggota yang disebut, resolusi mention masuk PN/LID menjadi nama anggota (metadata + riwayat chat), fallback handle LID, prioritas handle mention target, penerusan nama mention ke prompt reasoning/balasan, deteksi pesan terlambat (`maxMessageAgeSec`) agar backlog offline tidak memicu balasan, dan stiker tidak memicu otonomi media; harness `scripts/eval-behavior.mjs` mencakup 12 skenario percakapan + 4 skenario struktural dengan status `PASS`/`FAIL`/`INCONCLUSIVE`/`NOT TESTED`
- kosakata chat singkat (`src/slang.js`): pemetaan frasa (`ga apa apa`/`gak apa-apa` → `gpp`), kata (`kenapa` → `knp`, `aku` → `ak`, `kamu` → `km`, `banget` → `bgt`, `gimana` → `gmn`, `udah/sudah` → `udh`, `belum` → `blm`, `yang` → `yg`, `dengan` → `dgn`, `karena` → `krn`, `tapi` → `tp`, `memang` → `emg`, `saja` → `aja`, `lagi` → `lg`, `sekarang` → `skrg`, `dulu` → `dlu`), kapitalisasi awal, perlindungan URL/email/mention/kode/kutipan, penonaktifan lewat config, dan pengecualian chat formal
- stiker: pemilihan berbobot per set (`telegram.stickerSetWeights`) dengan bobot 8× untuk set Hiura Mihate; seluruh test lama tetap deterministik saat bobot kosong
- state diri fungsional (`test/self-state.test.js`): deteksi pertanyaan, persistensi SQLite lintas instance, isolasi antarchat, penolakan info sensitif, refresh mood/tujuan/topik, format prompt terbatas, penutupan pertanyaan setelah aksi teks, integrasi ke prompt `Discussion`, refresh di `AutonomousMind.tick()`, dan pembersihan lewat `clearChatData()`
- mode stiker-saja otonom: `shouldSendStickerOnly()` hanya aktif untuk grup non-langsung (bukan mention/balasan ke Celia/follow-up/owner) dengan `replyReason` autonomy/auto_group_chance, menghormati `stickerOnlyChance`, mood, feedback, ketersediaan stiker; `Discussion.markStickerReply()` mencatat cooldown dan batas balasan per jam tanpa memanggil LLM; `GroupSettings` meneruskan `stickerOnlyChance` per grup
- retrieval hybrid (`test/embeddings.test.js`, `test/memory-retrieval.test.js`): embedding lokal deterministik, kemiripan bentuk kata, hybrid relevance tidak menurunkan lexical score, episode "kucing" ditemukan dari query "kucingnya"
- agenda otonom persisten (`test/social-initiative.test.js`, `test/self-state.test.js`): pertanyaan terbuka `SelfState` menjadi kandidat inisiatif `answer_open_question` dan kedaluwarsa setelah `maxAgendaAgeSec`
- evaluator balasan (`test/reply-evaluator.test.js`): validasi JSON/skor/issue whitelist, penyimpanan refleksi `evaluator`, budget block, output invalid aman, dan pemanggilan async dari `Discussion`
- ekstraksi sosial LLM (`test/social-extractor.test.js`): penolakan bukti palsu/bot/lintas chat, ekstraksi topik+relasi+episode tersimpan dengan sumber, cursor tidak memproses ulang, integrasi `AutonomousMind`
- dashboard (`test/dashboard.test.js`, `test/dashboard-control.test.js`): payload aman tanpa API key/token/isi pesan (termasuk sesi, persona, fitur, statistik operasional), autentikasi token via query/header, SvelteKit build static disajikan, `/api/pairing` menghasilkan QR data URL, `/api/pairing/request-code` memakai connection, `/api/control` wajib JSON + header token (query token ditolak untuk POST), pause/resume, mode global/grup, edit/reset pengaturan grup, reset token, approval/reject pending, moderasi manual dengan guard mode/konfirmasi (`moderationType`), warn manual mengikuti mode efektif grup (dry-run hanya audit, approve masuk antrean, auto mengirim), kirim pesan/stiker, diagnostik, `lupakan chat ini`, audit log; `/api/group` (validasi grup, fresh flag, fallback metadata) dan `/api/persona` (GET whitelist, POST JSON-only + token header, validasi, audit tanpa bocor rahasia/isi); aksi sesi dengan konfirmasi `YA` dan audit; 404/401/415 dan malformed JSON 400
- keamanan server dashboard (`test/dashboard-security.test.js`): validasi header Host (loopback, `dashboard.host`, `dashboard.allowedHosts`), penolakan bind non-loopback tanpa token, serta header `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, dan CSP
- siklus sesi WhatsApp (`test/whatsapp.test.js`): pairing QR/code, auto pairingPhone, disconnect/reconnect tanpa menghapus kredensial, resetSession dengan client baru dan event client lama diabaikan, logout dengan event `isLogout`/timeout/error, dan pemeliharaan kredensial
- daftar grup WhatsApp (`test/wa.test.js`, `test/dashboard.test.js`, `test/dashboard-control.test.js`): `WA.syncGroups()` memanggil `queryAllGroups()` sekali, mengisi cache proses + ringkasan/metadata persisten SQLite, `knownChats` menggabungkan grup aktif walau belum punya riwayat chat, `getCachedGroupSummary` fallback ke cache persisten, `groupDetails` fallback metadata persisten saat query live gagal (kecuali `fresh=true`), dan action dashboard `syncGroups` tercatat di audit
- live config persona (`test/config-live.test.js`, `test/persona-store.test.js`): `PersonaManager` update `config.persona` in-place dan reload membaca `config.persona` dari disk tanpa menyentuh rahasia; seluruh modul (`WorkingMemory`, `GroupTopicManager`, `CognitiveEngine`, `CharacterIdentity`, `GoalTracker`, `SelfGovernance`, `ReplyEvaluator`, `SocialInitiativeEngine`, `LearningService`, `LearningScheduler`, `AdaptivePreferences`, `KnowledgeConsolidator`, `SocialExtractor`, `GroupReporter`, `ReminderService`) membaca perubahan config tanpa construct ulang; toggle social/learning/cognitive di `Discussion` berlaku tanpa restart
- utilitas UI dashboard (`test/dashboard-ui-utils.test.js`): normalisasi/validasi nomor Indonesia, label JID, format angka/rasio/persen/uptime, format waktu relatif, deteksi detail audit gagal, nama file ekspor audit, metadata navigasi/mode/aksi/peran grup/sesi, builder/payload/validator pengaturan grup, draft/validasi/sinkronisasi schema persona, filter grup dengan informasi lengkap (`hasCompleteGroupInfo`/`isChatRowVisible`/`chatDisplayName`), keunikan key endpoint halaman Pengaturan, pengecekan shorthand `{app}` pada komponen Svelte, serta konsistensi ikon SVG untuk semua item navigasi dan ikon literal Svelte
- transkripsi (`test/media.test.js`): command lokal dengan placeholder `{file}` dan append otomatis, pembersihan file sementara saat sukses/gagal, fallback dari `transcribeAudio`, serta jalur endpoint HTTP `/audio/transcriptions` (multipart, Bearer token, model, nama file sesuai mimetype, respons teks kosong jadi null, error HTTP dilaporkan)
- gaya manusiawi persona: prompt karakter tidak menyebut diri AI, profil/contoh persona terisi (termasuk biodata Celia), guard template chatbot (`looksLikeChatbotTemplate`) meminta satu kali penulisan ulang atau membatalkan balasan template, guard pengakuan AI tanpa ditanya (`mentionsSelfAsAi`/`asksAboutBeingAi`) meminta tulis ulang lalu membatalkan bila masih menyebut AI, sementara pertanyaan langsung soal status AI tetap dijawab jujur
- audit integrasi Phase 1–6 (`test/integration-audit.test.js`): percakapan DM panjang, grup 4 anggota dengan atribusi memori, permintaan berhenti dihubungi, kritik valid vs manipulatif; ditambah guard transparansi AI dan anti-template
- pemuatan persona/karakter dan penyusunan system prompt

Yang **belum** tercakup otomatis oleh `npm test`: interaksi WhatsApp sungguhan (pairing, kirim pesan, media/stiker, kick, aksi grup) - butuh akun dan grup nyata. Harness `eval:behavior` mode live memanggil provider LLM nyata secara terpisah dari `npm test`, tetap memakai transport WhatsApp mock, dan tidak mengubah status transport nyata yang masih `NOT TESTED`.

---

## Troubleshooting

| Gejala | Penyebab umum | Solusi |
|---|---|---|
| `fetch failed` / timeout LLM | Jaringan putus, provider lambat | Sudah ada retry; cek log cause, naikkan `llm.timeoutMs`, pastikan endpoint bisa diakses |
| Bot tidak membalas di grup | Tidak di-mention, cooldown, otonomi dibatasi, keputusan kognitif `defer`, pesan ambigu, atau `[SKIP]` | Mention nama/JID-nya, balas pesannya, cek log `[putuskan]`, `[kognitif]`, dan `[llm]` |
| Bot tidak membalas DM | `ownerOnlyDMs` aktif dan pengirim bukan owner | Ubah `persona.ownerOnlyDMs` |
| Tidak ada teguran padahal melanggar | Bot bukan admin | Jadikan admin; metadata cache 60 detik |
| Kick tidak jalan | Mode bukan `auto`, atau bot bukan admin, atau target admin/whitelist | Cek log `[moderasi]`/`[dry-run]`, ubah `mode`, cek `!` guardrail |
| Pairing code gagal | Rate limit / kode kedaluwarsa | Tunggu beberapa menit, jalankan ulang |
| Stiker tidak terkirim | Token Telegram kosong, index kosong, atau provider media menolak | Cek log `[stiker]`, jalankan `npm run stickers`, pastikan ffmpeg ada |
| Voice note tidak dibaca | `TRANSCRIBE_*` / `llm.transcribeCommand` kosong | Isi endpoint transkripsi atau command lokal (mis. whisper.cpp) |
| Sesi logout | Unlink dari HP | Hapus `data/zapo.sqlite`, pairing ulang |
| Grup diabaikan | `groups.accessMode` = `allowlist` tetapi JID grup tidak ada di `groups.allowList`, atau chat ada di `groups.blockList` | Tambahkan JID ke `allowList`, ubah `accessMode` ke `invited`, atau hapus dari `blockList` |
| Inisiatif sosial tidak terkirim | `persona.initiative.enabled: false`, jam tenang, batas harian/jeda, belum dibalas, batasan anggota, atau `accessMode`/`blockList` | Cek konfigurasi `persona.initiative.*`, `groups.*`, `social_initiatives`, dan log `[inisiatif]` |
| Profil/preferensi member tidak berubah | `profilesEnabled`/`learning.enabled` mati, LLM nonaktif, bukti kutipan tidak valid, atau job sedang backoff | Cek log `[belajar]`/`[profil]`, tabel `learning_state` (`last_error`, `retry_after`), dan `adaptive_knowledge` |

Debug cepat: jalankan dengan log lengkap di terminal, semua tahap pesan tercetak (`[masuk]`, `[putuskan]`, `[llm]`, `[tool]`, `[kirim]`, `[stiker]`).

---

## Batasan yang diketahui

- Protokol WhatsApp Web bisa berubah kapan saja; library bisa ketinggalan dan sesi perlu pairing ulang.
- Aksi admin butuh bot sebagai admin; beberapa grup memakai skema ID LID yang bisa mempersulit deteksi bila metadata tidak tersedia.
- Video dan dokumen belum dianalisis isinya.
- Transkripsi voice note butuh endpoint eksternal bergaya OpenAI atau command lokal (mis. whisper.cpp) yang dikonfigurasi operator.
- Penghitung/guard in-flight (mis. `lastAttemptAt`, debounce, timer follow-up) masih di memori dan reset saat restart; memori chat, sosial, kognitif, adaptive, goals, strategi, log inisiatif, dan state diri fungsional persisten di SQLite.
- Ekstraksi semantik fakta/preferensi memakai LLM terstruktur (`SemanticExtractor`); topik/relasi/episode dapat diekstrak otomatis lewat `SocialExtractor` (LLM, `persona.learning.socialExtraction.enabled`) dengan validasi bukti ketat; parser heuristik tetap ada sebagai jalur dasar.
- Reasoning kognitif memakai satu panggilan LLM terstruktur per balasan (plus panggilan balasan); biaya token tambahan dapat dimatikan lewat `persona.cognitive.enabled: false`.
- Reflection deterministik tetap menjadi jalur utama; `ReplyEvaluator` LLM opsional (`persona.evaluation.enabled`, aktif di `config/config.json`) menilai kualitas balasan dan menyimpan refleksi `evaluator`, tetapi tetap terbatas pada penilaian model dan tidak menjamin semantik sempurna.
- Deteksi informasi sensitif/kredensial/injection berbasis pola regex + prompt + validasi bukti; tidak ada jaminan 100% untuk semua variasi bahasa.
- Guard `looksLikeChatbotTemplate()` berbasis pola kalimat; ia mencegah template utama yang terdeteksi, tetapi tidak dapat menilai kualitas empati/style secara semantik.
- Verifikasi Phase 6.5 menjalankan `scripts/eval-behavior.mjs --mode=live` terhadap provider LLM nyata yang dikonfigurasi lewat `.env` dengan transport WhatsApp mock: 16/16 skenario berstatus `PASS` pada satu run (12 skenario percakapan + 4 skenario struktural). Hasil ini heuristik dan stokastik—bukan jaminan naturalitas atau keamanan semantik—dan dapat berbeda antar-run/model.
- Transport WhatsApp nyata (pairing, kirim pesan/media/stiker, aksi grup, multi-akun) belum diuji end-to-end pada repo/sesi ini dan tetap berstatus `NOT TESTED`; harness evaluasi tidak mengirim pesan WhatsApp.
- Log observabilitas berupa teks terminal ber-prefix `[cid=...]`, belum JSON terstruktur/terpusat; rotasi dan retensi diserahkan ke operator. Redaksi rahasia berbasis pola dan tidak menjamin menangkap semua format kredensial baru.
- Pairing QR/code hanya ditampilkan di dashboard web; terminal tetap bisa menampilkan log koneksi/error umum, tetapi bukan QR atau kode pairing.
- Guard batasan eksplisit memakai pencocokan substring; bila balasan tetap memuat nama topik/istilah terlarang setelah satu kali rewrite, balasan dibatalkan (`null`) alih-alih dikirim. Prompt meminta Celia tidak menyebut nama topik terlarang, termasuk saat menolak.
- Anti-repetition topik mengizinkan jawaban teratribusi tentang anggota yang disebut namanya di pesan saat ini; aturan ini heuristik dan dapat keliru menilai niat membuka kembali topik yang sudah ditutup.
- Job ekstraksi/ringkasan dipicu oleh pesan masuk (bukan loop per pesan); tick otonom 5 menit menjalankan review self-governance, refresh state diri, ekstraksi sosial terjadwal, expiry/pemangkasan, dan inisiatif sosial. Job yang gagal dicoba ulang setelah backoff. Batas ekstraksi memakai LLM yang sama dengan konfigurasi utama.
- Nada sosial, deteksi sarkasme, dan penilaian keamanan berbasis heuristik teks yang konservatif; tidak klaim pemahaman psikologis sempurna.
- Inisiatif sosial dipicu timer 5 menit + state SQLite (bukan proses selalu-hidup); hanya berjalan saat proses bot hidup dan lolos seluruh batas.
- Perubahan `groups.accessMode: "invited"`, inisiatif sosial, dan pemahaman multi-anggota grup belum diuji live di WhatsApp pada repo ini; verifikasi dilakukan lewat unit/integration test dengan fake provider dan SQLite.
- Embedding retrieval bersifat lokal-hashed (bukan model neural), jadi menangkap kemiripan bentuk kata/parafrase ringan, bukan pemahaman semantik penuh.
- Pelaporan admin berbasis aturan deterministik (link/kata kasar/flood) dan metadata admin; tidak menjamin semua pelanggaran non-pola terdeteksi.
- Deteksi humor/sarkasme/nada dan informasi sensitif berbasis heuristik teks; tidak boleh dianggap sempurna.
- Dashboard operasional bersifat lokal dan single-owner (token); belum ada autentikasi multi-user, hak akses bertingkat, TLS bawaan, atau grafik historis. Gunakan `127.0.0.1` atau SSH tunnel dan isi `dashboard.token` bila bind ke jaringan.
- Verifikasi dashboard di repo ini mencakup build SvelteKit tanpa warning, pemeriksaan sintaks JS hasil build, unit test backend/API/utilitas UI, dan smoke test HTTP. Tampilan dan interaksi visual (layout responsif, tema, dialog, toast) belum diuji dengan otomasi browser dan diverifikasi manual oleh pengguna.

---

## Ide pengembangan

- Dashboard lanjutan: grafik historis, autentikasi multi-user/hak akses bertingkat, dan konfirmasi dua langkah untuk aksi sensitif.
- Peringatan bertingkat: mute grup sementara sebelum kick.
- Antrean banding member yang dikeluarkan.
- Ringkasan harian ke owner (pesan, strike, kick, biaya token).
- Dukungan multi-nomor/multi-sesi.
- Analisis dokumen PDF dan video.
- E2E test dengan `@zapo-js/fake-server`.

---

## Lisensi

MIT - lihat [LICENSE](./LICENSE). Copyright (c) 2026 LT-SYAII.
