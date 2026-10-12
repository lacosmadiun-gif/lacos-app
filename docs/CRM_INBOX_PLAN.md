# Inbox CRM tingkat lanjut: triase & SLA, kolaborasi tim, konteks & aksi dari chat, AI asisten

> Rencana yang disetujui pemilik pada 2026-10-08 (teks asli, ditujukan kepadanya). Satu PR per fase,
> merge menunggu persetujuannya.
>
> **Status:** Fase 0 selesai (PR #29), Fase 1 selesai (PR #32), Fase 2 selesai (PR #33), Fase 3 selesai
> (PR #34). Fase 4 dikerjakan; migrasi `20261009091022_crm_inbox_ai` sudah di produksi. Penyimpangan
> Fase 4: satu rute `POST /crm/ai` untuk chat maupun teks tempel (bukan `/crm/conversations/:id/ai`);
> katalog dikirim ke model **tanpa harga**; catatan internal tidak dikirim untuk draf balasan; pengaturan
> `ai_enabled`/`ai_daily_limit` di `crm_policy` (jsonb, tanpa kolom baru). Penyimpangan Fase 3: detail
> chat **tidak** diberi `around=<id>`. Lompat ke pesan lama memakai kursor `before` yang sudah ada,
> diulang di browser sampai pesannya termuat (maks 10 halaman = 2.000 item); satu jalur halaman
> saja, tanpa celah antara halaman "sekitar" dan halaman terbaru. `crm_search` menerima
> `p_terms text[]` (token yang sudah dibersihkan Worker), bukan `p_q`. Mention memakai `ref_id`
> `<id chat>@note:<id catatan>` (bukan id catatan saja) supaya rute notifikasi sama untuk semua tipe chat. Fase 1 sesuai teks, dengan tambahan: "Selesai" dan "Menunggu pelanggan" juga
> menutup giliran (`handled_at`), supaya chat yang dibuka lagi oleh pesan baru tidak membawa giliran
> lama yang sudah terlambat. Penyimpangan Fase 0 dari teks di bawah:
> - `erpOrderDialog` tidak diberi `{prefill, after}`. Sesudah draft order dibuat, peluang segar dicari
>   lewat `findOpportunity()` (Inbox membaca `opportunities` kontak chat, halaman lain
>   `/crm/opportunities`), jadi `after` tidak diperlukan. `prefill` baru ditambahkan di Fase 4, saat ada
>   pemakainya (ekstraksi AI).
> - `notifRoute(n)` sudah berupa fungsi, tapi rute chat (`['inbox',{c}]`) baru dipakai saat Fase 1
>   membuat notifikasi `crm_message`.

## Context
Kamu bertanya fitur apa yang umum ada di inbox CRM yang matang (Chatwoot, Intercom, Zendesk, Qontak, Respond.io, Kommo). Dari situ kamu memilih keempat kelompok yang bisa jalan **tanpa WhatsApp tersambung**.

**Yang sudah ada:**
- Daftar dan thread bergaya WA, penanda belum dibaca.
- Filter Semua / Belum dibaca / Milik saya / Terbuka / Selesai; cari nama atau nomor.
- Catatan internal, quick reply `/pintasan`.
- Penugasan, label, status selesai, lampiran.
- Follow-up, simpan sebagai lead, tautkan pelanggan lama.

**Yang belum ada:**
- Status antara dan SLA.
- Pembagian chat otomatis.
- Mention, aksi massal, shortcut.
- Konteks pelanggan di samping chat.
- Cari isi pesan.
- AI.

**Keputusanmu:**

| Hal | Pilihan |
|---|---|
| Model AI | **Claude Opus 5.5** (`claude-opus-5-5`) |
| SLA | **15 menit** (peringatan di 10), dihitung hanya di **jam kerja Senin–Sabtu 08.00–17.00 WIB**. Berlaku untuk tiap giliran pelanggan, bukan cuma pesan pertama. |
| Auto-assign | **Pemilik dulu** (pemilik peluang terbuka kontak itu, lalu penanggung jawab sebelumnya), sisanya **bergilir** ke yang ikut pembagian |

**Hal yang perlu kamu tahu sebelum menyetujui:**
- **Belum ada lalu lintas chat.** Per Okt 2026: 1 CS aktif, 0 percakapan, kanal WA belum tersambung (kirim → 503; yang memasukkan pesan hanya pilot Kirimi — sejak 12 Okt chat nomor uji Kirimi juga bisa dibalas dari Inbox, lihat `crm/README.md`). Fitur ini disiapkan supaya langsung jalan begitu kanal tersambung, dan dibuat tetap berguna sekarang:
  - tombol **"Sudah dibalas di HP"** menutup giliran SLA, karena tanpa pesan keluar semua chat akan tampil "terlambat" selamanya;
  - **"Tempel percakapan"** untuk AI.
- **Deteksi "sedang dibuka orang lain" ditunda** sampai ada ≥ 2 CS. Dengan 1 CS fitur ini tidak punya pengguna, dan biaya polling-nya nyata. Bagian lain Kolaborasi tetap dikerjakan.
- **Biaya AI (Opus 5.5, $4/$20 per juta token).**
  - Per panggilan ≈ $0,05–0,10 (Rp 800–1.600) termasuk transkrip, dan untuk ekstraksi juga katalog produk.
  - Dibatasi 30 panggilan/jam/user plus batas harian organisasi.
  - Hasil di-cache per percakapan, jadi membuka ulang tidak bayar lagi.
- **Privasi:** chat pelanggan dikirim **hanya ke Anthropic**, tidak ke Groq (yang dipakai AI artikel CMS). Dicatat di README dan memory.
- **Refusal fallback:** permintaan Opus 5.5 memakai *refusal fallback* sisi server (`fallbacks: "default"`). Kalau model menolak sebuah permintaan, Anthropic mengulangnya otomatis dengan model cadangan.

## Aturan yang dipegang semua fase
- **Migrasi:**
  - expand-only, satu migrasi per fase;
  - tanpa kata "drop" sama sekali, termasuk di komentar (alat Supabase menggantung pada `DROP`);
  - RLS on + revoke anon/authenticated + grant service_role;
  - blok `RAISE EXCEPTION`;
  - "kode online menabrak?" dijawab per migrasi. Worker lama tidak mengenal objek baru, jadi aman.
- **Fitur muncul hanya kalau `/crm/health` → `features.*` true.** Worker turun ke v1 kalau objek baru belum ada; pola `probe()` di `worker/modules/crm/handler.js:85-95`, di-memo ±60 detik.
- **Satu PR per fase, merge menunggu persetujuanmu.** Tiap fase:
  - `npm run test:crm` (file tes baru didaftarkan di `worker/package.json`);
  - `crm/tools/check-crm.mjs` (skenario baru di akhir);
  - tanpa scroll samping di 375 px;
  - token aset CRM dinaikkan.
- **Teks dari pelanggan selalu lewat `textContent`**, tidak pernah `innerHTML`.

## Fase 0 — perbaikan & konteks (tanpa migrasi)

**Bug "200 pesan tertua":**
- **Detail chat:** `handler.js:476-478` kini mengambil **200 pesan & catatan terbaru** (urut turun lalu dibalik, jadi frontend lama tetap jalan), plus `has_more` dan kursor `before`.
- **`refreshChat`:** di `crm/app.js:407` bandingkan id pesan terakhir, bukan jumlah pesan. Halaman lama yang sudah dimuat disimpan terpisah supaya tidak tertimpa poll.
- **UI:** tombol "Muat pesan lebih lama".

**Panel "Konteks pelanggan" di info chat:**
- `/crm/contacts/:key` menambah `opportunities` terbuka, berupa satu select tanpa `syncFromErp`. **Bukan** lewat `/crm/opportunities`, karena endpoint itu menjalankan sinkron ERP.
- `renderInfo` (`app.js:427`) memakai ulang `valueCard`/`payBadge`/`orderRow` (`app.js:1418-1452`) dalam varian ringkas, plus daftar peluang terbuka dengan tahap dan nilai.

**Aksi dari chat:**
- `opportunityDialog` (`app.js:652-661`) mengembalikan peluang yang dibuat. Respons POST-nya selama ini dibuang.
- Setelah itu ditawarkan **"Lanjut buat draft order"**.
- `erpOrderDialog(o, {prefill, after})` (`app.js:1005`) diberi opsi `prefill` dan `after`, supaya Inbox ikut segar.

**Deep link:**
- `#inbox?c=<id>` dikenali `routeTo`/`routeFromHash`/bootstrap.
- `notifRoutes` (`app.js:1088`) jadi fungsi per notifikasi, supaya notifikasi bisa membuka chat tertentu.

## Fase 1 — Triase, SLA & auto-assign

**Migrasi `crm_inbox_triase`:**
- **Kolom baru `crm_conversations`:** `handled_at`, `waiting_customer_at`, `snoozed_until`, `snoozed_at`, `assigned_at`.
- **State diturunkan, tidak disimpan sebagai boolean:**
  - "menunggu pelanggan" = `waiting_customer_at` > pesan masuk terakhir;
  - "ditunda" = `snoozed_until > now()` dan belum ada pesan masuk sejak `snoozed_at`;
  - pesan masuk otomatis "membangunkan" chat tanpa ada yang menulis.
- **Index & tabel pendukung:**
  - index `crm_notes(conversation_id, created_at)` (selama ini tanpa index);
  - `settings.crm_policy jsonb`: jam kerja, target SLA, flag AI, `sla_since`;
  - tabel `crm_assignment(user_id, enabled, last_assigned_at)`.
- **`crm_inbox_list_v2(p_user) RETURNS jsonb`:**
  - semua chat **terbuka** + N terakhir yang selesai;
  - `waiting_since` = pesan masuk tertua setelah `greatest(pesan keluar terakhir, handled_at)`;
  - kolom baru ikut otomatis lewat `to_jsonb(c)`, jadi tidak pernah butuh v3.

**Worker:**
- **`worker/modules/crm/sla.js`** (fungsi murni):
  - jam kerja diambil dari `crm_policy`;
  - hari libur dari `attendance_calendar` / `workDates()` yang sudah ada (`attendance-policy.js:53`), bukan aturan kalender kedua;
  - menghasilkan `sla_warn_at` dan `sla_due_at` absolut, sehingga frontend cukup membandingkan dengan jam, tanpa menyalin logika jam kerja.
- **`worker/modules/crm/inbound.js` `onInbound()`:**
  - membuka lagi chat yang selesai;
  - auto-assign: pemilik peluang terbuka → penanggung jawab sebelumnya → bergilir di antara yang ikut pembagian;
  - notifikasi `crm_message` + push: satu per giliran menunggu, bukan per pesan; chat belum ditugaskan → semua pemegang izin inbox, sekali;
  - **penjaga impor riwayat:** hanya pesan < 60 menit dan sesudah `sla_since`;
  - dipanggil dari `kirimi-webhook.js` dengan `ctx.waitUntil` (`ctx` dioper dari `worker/index.js:2986`).
- **`handler.js`:**
  - daftar memakai v2 → v1 → daftar polos;
  - PATCH menerima `snoozed_until` (≤ 30 hari), `waiting_customer`, dan `handled`;
  - "Sudah dibalas" dan "Selesai" mencatat audit `conversation_handled {waiting_since, menit_kerja, sla}`, sumber laporan SLA tanpa pesan keluar;
  - `POST /crm/conversations/:id/claim`: PATCH bersyarat `assignee_id=is.null`, 409 kalau sudah diambil orang (pola `handler.js:583`);
  - `GET/PATCH /crm/settings` (PATCH khusus admin);
  - `GET /crm/users?scope=crm` (semua user aktif ber-`crm:view` + flag `can_inbox`). `/crm/users` lama hanya role CS, sehingga admin tidak bisa dipilih.
- **`reminders.js` (cron 5 menit):**
  - notifikasi chat yang bangun dari tunda;
  - peringatan SLA. Ini cadangan; peringatan utama dikirim saat pesan masuk karena cron bisa telat 5 menit;
  - assign penampung untuk chat terbuka yang belum ditugaskan.
- **Celah `PUT /settings` ERP:**
  - `index.js:1220-1236` saat ini tanpa cek izin, jadi user ERP mana pun bisa menulis kolom apa saja;
  - **minimal**: kunci `crm_policy` dibuang dari body supaya kebijakan CRM hanya lewat `/crm/settings`;
  - pengetatan penuh `PUT /settings` dicatat sebagai temuan, tidak dikerjakan di sini.

**Laporan:** bagian Inbox berisi menunggu dibalas, lewat SLA, per agen, dan rata-rata waktu tangani (dari audit).

**`crm/app.js`:**
- **Chip filter:** "Perlu dibalas" (default), "Belum ditugaskan", "Menunggu pelanggan", "Ditunda", Semua, Selesai. Di HP, deretan chip bergulir horizontal.
- **Badge SLA:** di baris chat dan kepala chat, berupa teks + `aria-label`, bukan warna saja.
- **Urutan:** Terbaru / Paling lama menunggu.
- **Dialog tunda** dengan preset: 1 jam, besok 09.00, Senin 09.00, atau pilih sendiri.
- **Tombol:** "Sudah dibalas di HP" dan "Ambil".
- **Dialog Pengaturan Inbox (admin):** jam kerja, target SLA, siapa ikut pembagian.
- Semua tersembunyi kalau `features.inbox_triage` false.

## Fase 2 — Kolaborasi tim

**Migrasi `crm_inbox_kolaborasi`:**
- `crm_notes.mentions uuid[]`;
- RPC label massal (`array_append`/`array_remove`).

**@mention:**
- Mode catatan: picker `@`, salinan `quickReplyPicker` (`app.js:326-371`).
- Id yang dipilih disimpan di state, tidak di-parse dari teks.
- Server memvalidasi bahwa user aktif dan ber-`crm:view`.
- Notifikasi `crm_mention` (`ref_id` = id catatan) + push yang membuka `#inbox?c=`.

**Aksi massal:**
- Tombol "Pilih" → kotak centang + bilah bawah: Tugaskan, Label +/−, Selesai, Tunda.
- `POST /crm/conversations/bulk`, ≤ 100 chat, **berbasis himpunan**: satu PATCH `id=in.(…)` + satu insert audit. Loop per baris kena batas subrequest Workers.

**Shortcut keyboard + bantuan `?`:**
- Tombol: J/K pindah chat, E selesai, W menunggu pelanggan, Z tunda, A ambil, L label, N catatan, R balas, `/` cari.
- R jatuh ke catatan selama WA belum tersambung.
- Diabaikan di input, dialog, atau saat Ctrl/Meta/Alt ditekan; hanya aktif di perangkat ber-pointer halus.

**Deteksi tabrakan:** ditunda sampai ≥ 2 CS, lalu menumpang poll 20 detik dengan TTL ±50 detik.

## Fase 3 — Cari isi pesan

**Migrasi `crm_inbox_cari`:**
- index GIN `to_tsvector('simple', body)` di `crm_messages` dan `crm_notes`. Tanpa `pg_trgm`, karena PGlite tidak mendukungnya;
- `crm_search(p_q, p_limit) RETURNS jsonb`:
  - query prefix dari token `[\p{L}\p{N}]+` yang sudah disanitasi;
  - cuplikan via `ts_headline` dengan penanda karakter kontrol, dirender lewat `textContent`.

**Endpoint & UI:**
- `GET /crm/search?q=` (≥ 3 huruf, `crm:view`);
- detail chat menerima `around=<id pesan>` untuk lompat ke pesan lama;
- bagian **"Di isi pesan"** di bawah daftar; klik membuka chat, menggulir ke pesan, dan menyorotnya.

## Fase 4 — AI asisten (Claude Opus 5.5)

**Migrasi `crm_inbox_ai`:**
- tabel append-only `crm_ai_runs`: user, chat, tugas, `input_hash`, hasil, token, `stop_reason`, fallback;
- index `(user_id, created_at)`;
- tabel ini sekaligus jadi cache, pembatas pemakaian, catatan biaya, dan audit.

**`worker/modules/crm/ai.js`:**
- **Pemasangan:**
  - memakai SDK resmi `@anthropic-ai/sdk` (versi dipin di `worker/package.json`; dicek lewat gate dry-run);
  - **diinjeksi** ke `createCrmHandler` seperti `erp`, sehingga tes handler tidak memuat SDK;
  - kunci `CRM_ANTHROPIC_API_KEY` dengan cadangan ke `ANTHROPIC_API_KEY`.
- **Bentuk permintaan:**
  - `claude-opus-5-5`, `effort: 'low'`, thinking adaptif bawaan (tidak dikirim);
  - structured output `json_schema` dengan `additionalProperties:false` (batas nilai ditegakkan di server);
  - `betas: ['server-side-fallback-2026-07-01']` + `fallbacks: 'default'`;
  - `max_tokens` cukup lega karena thinking ikut terhitung;
  - `stop_reason` dicek: `refusal` → 422, `max_tokens` → 502;
  - timeout 60 detik, retry 1×.
- Panggilan langsung SDK ditulis setelah memuat ulang panduan Claude API saat implementasi.
- **Keamanan isi:** transkrip dibingkai sebagai data, bukan perintah. Hasil hanya ditampilkan, tidak pernah memicu aksi otomatis.

**`POST /crm/conversations/:id/ai {task}`** (`crm:inbox_manage`), plus mode **"Tempel percakapan"** (≤ 20 ribu karakter):

| Tugas | Keluaran |
|---|---|
| `ringkas` | ringkasan, kebutuhan, langkah berikut |
| `balas` | draf balasan berdasarkan `crm_quick_replies` (harga/alamat/jam yang disetujui tim). Selama WA belum tersambung **hanya tombol Salin**, karena memasukkannya ke composer mode catatan akan tersimpan sebagai catatan |
| `ekstrak` | item: `katalog_no` dari katalog bernomor, ukuran, jumlah, bahan, catatan; tenggat, lokasi. Server memetakan ke `product_id`; **harga selalu dari katalog, tidak pernah dari model**. Mengisi dialog peluang + `erpOrderDialog` (Fase 0) |

**Kendali biaya:**
- `features.ai` = kunci ada **dan** `crm_policy.ai_enabled` **dan** tabel ada;
- 30 panggilan/jam/user + batas harian organisasi;
- cache per (chat, tugas, input).

## Dokumentasi
- **`crm/README.md`:** daftar migrasi, fitur, pengaturan, aliran data AI ke Anthropic.
- **`memory/project_crm.md`** diperbarui.
- **`CLAUDE.md` bagian migrasi:**
  - catatan "alat Supabase menggantung pada DROP, jadi pecah migrasi atau jalankan di SQL Editor";
  - catatan "fungsi RPC baru kembalikan `jsonb` supaya kolom baru tidak butuh versi baru".
- **CI `crm.yml`:** menjalankan `check-crm.mjs` sungguhan (Playwright + Chromium), bukan cuma `node --check`.

## Verifikasi
- **Per migrasi:**
  - PGlite di `worker/tests/crm-migration.test.mjs`: dijalankan dua kali (idempoten), state turunan, `waiting_since`, index FTS terpakai (`EXPLAIN`);
  - `migration-gate`;
  - setelah diterapkan: advisor dan `postgres_logs`.
- **Worker:** `crm-handler` (urutan pesan + kursor, PATCH tunda/tangani, klaim 409, massal, cari, AI dengan klien palsu: refusal, max_tokens, JSON rusak, pemetaan katalog, cache, 429, saklar mati).
- **`crm-sla.test.mjs` baru:** jam kerja, lintas hari, hari libur, Minggu.
- **Uji lain:** `crm-reminders`, `crm-kirimi-pilot`.
- **UI:** `check-crm.mjs`:
  - chip, badge, tunda, ambil, konteks, buat peluang → draft order;
  - mention, massal, shortcut, cari (termasuk kasus XSS), AI ter-mock;
  - 375/1280 dua tema, tanpa error console;
  - satu panggilan AI sungguhan ke Anthropic setelah deploy, dicek biayanya di `crm_ai_runs`.
