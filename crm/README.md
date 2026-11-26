# Lacos CRM

Frontend statis untuk `crm.lacosindonesia.com`. Semua data dan sesi berasal dari Worker ERP di `api.lacosindonesia.com`; aplikasi ini tidak memiliki database atau kanal WhatsApp tersendiri. Sampai adapter provider resmi dikonfigurasi, Inbox hanya menampilkan data nyata dan semua aksi kirim ditolak oleh Worker.

## Design system ERP

`tokens.css` dihasilkan dari blok `:root` dan `body.light` dalam `frontend/styles/_tokens.css`. `styles.css` memakai token itu untuk tipografi, warna, spasi, permukaan, status, dan kontrol. Tema memakai preferensi `theme` di `localStorage`, sama seperti ERP.

Sesudah token ERP berubah, jalankan:

```sh
node crm/tools/sync-erp-tokens.mjs
node crm/tools/sync-erp-tokens.mjs --check
```

Jangan mengedit `tokens.css` secara langsung. Tambahkan aturan layout dan komponen CRM di `styles.css` secara mobile-first.

**Dropdown = `.csel` ERP, bukan `<select>` native.** `csel.js` (salinan identik di `crm/` dan
`cms/`, CI menolak kalau berbeda) meng-upgrade otomatis tiap `<select>` di halaman — termasuk yang
dibuat JS belakangan — menjadi `.csel-trigger` + panel `.csel-dd` seperti `frontend/design-system.html`
§ Select. `<select>` aslinya tetap ada (tersembunyi, kelas `.csel-src`) dan tetap sumber nilai, jadi
tulis kode seperti biasa: `select.value = …`, ganti opsi dengan `replaceChildren`, dengar `change`.
Label ikut otomatis. Panel muncul di dalam `<dialog>` terdekat (top layer) atau di `<body>`. Kotak
cari muncul kalau opsinya ≥ 8. Pengecualian: `<select multiple>`, `size>1`, atau atribut `data-native`.
Di tes Playwright pilih lewat UI (klik `#id-trigger` → klik `.csel-item`), bukan `selectOption`.

## Navigasi & tombol kembali

Gestur geser-kembali Android = `history.back()`, jadi riwayat browser adalah tumpukan layar CRM
(`nav` di `app.js`). Inbox = dasar; halaman lain, profil kontak, chat & info kontak saat layar
penuh, laci menu, panel notifikasi, dan dialog masing-masing satu entri. Kembali menutup yang
teratas; dari Inbox kembali = keluar.

- Buka sesuatu yang menumpuk lewat `pushLayer(id, tutup)`; tutup dari UI lewat `dismiss(id)` —
  **jangan** memanggil fungsi tutupnya langsung, nanti entrinya tertinggal dan gestur berikutnya
  "mati". Pindah lewat menu/notifikasi `goPage()` (kembali → Inbox); tautan dari isi halaman
  `openPage()` (kembali → halaman asal). Jangan pakai `history.replaceState`/`pushState` sendiri;
  mengganti URL entri sekarang (chat dibuka/ditutup di desktop) lewat `setHash()`.
- Chat terbuka = `#inbox?c=<id>` (tautan, push, muat ulang). Di ponsel URL itu milik entri lapisan
  chat; di desktop menggantikan URL entri Inbox. Muat ulang saat chat layar penuh terbuka
  menjadikan entri teratas lapisan chat lagi, supaya kembali tetap menutupnya.
- `<dialog>` juga ditutup browser tanpa history (Escape, CloseWatcher di Chrome Android);
  event `close` membuang entrinya.
- Uji: blok "Tombol/gestur kembali" di `check-crm.mjs` (`page.goBack()` = gestur).

**Ciutkan menu & daftar chat (desktop ≥ 760 px).** Masing-masing punya tombol sendiri:
"Ciutkan menu" di bawah menu (→ deretan ikon 64 px; label tetap jadi nama tombol untuk pembaca
layar dan tooltip saat disorot) dan ikon panel di kepala daftar chat (→ rel 52 px berisi tombol
buka + jumlah belum dibaca). Bukan lapisan riwayat — tombol kembali tidak membukanya lagi. Pilihan
diingat per perangkat (`localStorage` `crm.navMini`, `crm.chatListMini`); `/` membuka daftar lagi
lalu fokus ke cari, J/K tetap jalan saat daftar ciut. Di ponsel tidak berlaku (menu = laci, chat =
layar penuh). Uji: blok "ciut" di `check-crm.mjs`.

## Ikon

Ikon dari `ICONS` (Lucide, SVG `currentColor`) lewat `icon(nama, ukuran)`. **Tanpa emoji** di UI —
label, chip, pratinjau, maupun pesan (aturan design system).

## Pengembangan lokal

Jalankan Worker pada `localhost:8787`, lalu layani folder `crm/` secara statis, misalnya `python -m http.server 8789 --directory crm`. URL API lokal dipilih otomatis jika hostname CRM `localhost` atau `127.0.0.1`.

## Uji

```sh
PW=$(npm root -g)/playwright node crm/tools/check-crm.mjs [folder-screenshot]
```

Tanpa server lokal: file `crm/` disajikan dari disk di `https://crm.test`, dan seluruh
`https://api.lacosindonesia.com/**` dicegat fixture. Request ke host lain dihitung sebagai error,
jadi "tidak ada yang sampai ke produksi" ikut dibuktikan. Mencakup Inbox, Pipeline (drag & drop,
draft order ERP), follow-up, kontak + nilai pelanggan, daftar kerja nomor WA, impor kontak
(`tools/fixtures/kontak.vcf`/`.csv`), laporan, notifikasi, sidebar/laci, tombol/gestur kembali,
375–1440 px dua tema.
Keluar dengan kode 1 kalau ada FAIL atau error console di luar `ALLOWED_ERRORS`. CI `crm.yml` (job `ui`)
menjalankannya di tiap PR dan sebelum deploy; versi Playwright dipin di workflow.

Fixture bermutasi sepanjang jalan (nomor tersimpan, kontak baru), jadi urutan blok bermakna;
tambahkan skenario baru di akhir. `CHROMIUM=/path/ke/chrome` kalau Playwright tidak menemukan
browser-nya sendiri.

Yang tetap wajib dicek manusia setelah deploy: login di domain asli, push notifikasi di HP
(termasuk iPhone dari Layar Utama), dan apa pun yang menyentuh kanal WhatsApp.

## Inbox

- **Thread = halaman terbaru.** `GET /crm/conversations/:id` mengirim 200 item terbaru (pesan + catatan
  internal digabung, urut naik), `has_more`, dan `before`; "Muat pesan lebih lama" meminta
  `?before=<created_at item tertua>`. UI menyimpan semua yang sudah dimuat per id, jadi poll 20 detik
  tidak menghapus halaman lama.
- **Konteks pelanggan** di panel info: nilai pelanggan, peluang terbuka (`opportunities` dari
  `/crm/contacts/:key`, tanpa sinkron ERP), dan 3 order terakhir. Peluang yang baru dibuat langsung
  menawarkan "Lanjut buat draft order".
- **Deep link** `#inbox?c=<id percakapan>` membuka chat itu; hash mengikuti chat yang sedang terbuka.
- **Daftar chat diciutkan (desktop) = rel avatar ala Telegram** (`renderRail`): avatar tiap chat di
  daftar — filter, pencarian, dan urutan sama — dengan badge belum dibaca, chat terbuka disorot,
  nama di tooltip, klik = buka chat.
- **Avatar = foto profil WhatsApp kalau ada** (lihat *Foto profil WhatsApp lewat Whapi* di bawah),
  selain itu inisial berwarna — di daftar, rel, kepala chat, panel info, dan profil kontak.

### Triase, SLA, pembagian chat (`features.inbox_triage`)

- **State turunan, bukan kolom status:** *perlu dibalas* = ada pesan masuk sesudah
  `greatest(pesan keluar terakhir, handled_at)` (`waiting_since` di `crm_inbox_list_v2`); *menunggu
  pelanggan* = `waiting_customer_at` > pesan masuk terakhir; *ditunda* = `snoozed_until` > sekarang dan
  belum ada pesan masuk sejak `snoozed_at`. Pesan masuk membangunkan chat dengan sendirinya. Rumus
  yang sama ada di `worker/modules/crm/sla.js` (`triageState`) dan `crm/app.js` (`triage`).
- **SLA** dihitung dalam **menit kerja** (`sla.js`): jam kerja & target dari `settings.crm_policy`,
  hari libur dari kalender perusahaan HR (`attendance_calendar` + `workDates`). Worker mengirim
  `sla_warn_at`/`sla_due_at` ABSOLUT, frontend hanya membandingkan dengan jam. Giliran yang mulai
  sebelum `crm_policy.sla_since` tidak diberi SLA (riwayat yang diimpor tidak tampil terlambat).
- **"Sudah dibalas di HP"** (`PATCH {handled:true}`), *Menunggu pelanggan*, dan *Selesai* menutup
  giliran (`handled_at`) dan mencatat audit `conversation_handled {waiting_since, minutes, sla, within}`
  — sumber laporan waktu tangani selama CRM belum mengirim pesan sendiri.
- **Pembagian otomatis** (`inbound.js`): penanggung jawab yang masih boleh menangani Inbox → pemilik
  peluang terbuka nomor itu → bergilir di antara anggota `crm_assignment` (giliran =
  `last_assigned_at` tertua). PATCH bersyarat `assignee_id=is.null`, jadi "Ambil"
  (`POST /crm/conversations/:id/claim`, 409 kalau kalah cepat) selalu menang.
- **Notifikasi:** `crm_message` saat pesan masuk (webhook → `ctx.waitUntil(onInbound)`; satu per
  giliran, `ref_id` = `<id chat>@<waiting_since>`; pesan > 60 menit atau sebelum `sla_since` diabaikan),
  `crm_sla` (cron, saat lewat ambang peringatan), `crm_snooze` (cron, tunda habis). Penerima:
  penanggung jawab; chat tanpa PJ → semua pemegang `crm:view` + `crm:inbox_manage`. Push membuka
  `#inbox?c=<id>`.
- **Pengaturan Inbox** (ikon di daftar chat, admin saja): `GET/PATCH /crm/settings`. `PUT /settings` ERP
  menolak perubahan `crm_policy` (dan kolom lain di luar daftar penulis UI-nya — lihat CLAUDE.md), jadi
  kebijakan Inbox hanya berubah lewat sini.
- `GET /crm/users?scope=crm` = semua user aktif ber-`crm:view` (admin ikut) dengan tanda `can_inbox`.

### Kolaborasi (`features.inbox_collab`)

- **@mention di catatan internal:** ketik `@` di mode catatan, pilih rekan. Id yang dipilih disimpan
  di state (bukan di-parse dari teks) dan hanya dikirim kalau teks `@Nama`-nya masih ada.
  Worker memvalidasi (pengguna aktif ber-`crm:view`, maksimal 10), menyimpan ke
  `crm_notes.mentions`, lalu memberi tahu tiap orang yang disebut kecuali penulis
  (`crm_mention`, `ref_id` = `<id chat>@note:<id catatan>`, push ke `#inbox?c=`). Nama yang disebut
  disorot di catatan, dirender lewat text node.
- **Aksi massal:** tombol "Pilih" → centang chat → Tugaskan / Label (+/−) / Tunda / Selesai.
  `POST /crm/conversations/bulk {ids ≤ 100, action}` berbasis himpunan: satu PATCH `id=in.(…)` atau
  satu RPC `crm_conversation_labels`, lalu satu insert audit (termasuk `conversation_handled` untuk
  giliran yang ditutup). Loop per chat sengaja dihindari karena kena batas subrequest Workers.
- **Pintasan keyboard** (perangkat ber-pointer halus saja, `?` untuk daftar): J/K pindah chat,
  E selesai, W menunggu pelanggan, Z tunda, A ambil, L label, N catatan, R balas (jadi catatan
  selama WhatsApp belum terhubung), `/` cari, Esc tutup. Diabaikan saat mengetik atau dialog terbuka.
- Deteksi "sedang dibuka orang lain" ditunda sampai ada ≥ 2 CS.

### Cari isi pesan (`features.inbox_search`)

- Kotak cari di daftar chat tetap mencocokkan nama/nomor seketika. Mulai 3 huruf, isi pesan dan
  catatan internal ikut dicari (jeda 300 ms) lewat `GET /crm/search?q=` → RPC `crm_search`.
  Hasilnya muncul sebagai bagian **"Di isi pesan"** di bawah baris chat, dari SEMUA chat (tidak ikut
  chip filter), 30 terbaru.
- Kata kunci dipecah jadi token huruf/angka (maks 6, huruf tunggal dibuang); tiap token = awalan
  kata, semua wajib ada. Konfigurasi `simple` tanpa stemming karena chat campur bahasa dan singkatan.
- Cuplikan dari `ts_headline` menandai kata yang cocok dengan karakter kontrol U+0002/U+0003, bukan
  HTML. UI memecahnya jadi text node + `<mark>`, jadi isi pesan tidak pernah dirender sebagai markup.
- Klik hasil = buka chat, lalu gulir dan sorot pesan/catatannya. Detail chat hanya membawa 200 item
  terbaru; yang lebih lama dimuat lewat kursor `before` (sama dengan "Muat pesan lebih lama"),
  paling banyak 10 halaman.

### Asisten AI (`features.ai`)

Tiga tugas, dari chat (ikon bintang di kepala chat) atau dari **percakapan yang ditempel** (ikon yang sama
di kepala daftar chat — berguna selama WhatsApp belum tersambung):

| Tugas | Hasil | Aksi (selalu diklik CS) |
|---|---|---|
| Ringkas | ringkasan, kebutuhan, langkah berikut | Simpan sebagai catatan internal |
| Draf balasan | draf (boleh disunting) + hal yang harus dicek | Salin. "Masukkan ke balasan" hanya kalau WA tersambung |
| Ekstrak pesanan | judul, tenggat, lokasi, item | Buat peluang → draft order ERP berisi item tersebut |

- **Model:** Claude Opus 5.5 (`claude-opus-5-5`), effort `low`, keluaran JSON terstruktur, refusal fallback
  sisi server (`fallbacks: "default"`). Kode: `worker/modules/crm/ai.js` (SDK `@anthropic-ai/sdk`, dipin)
  dan `ai-tasks.js` (prompt, skema, transkrip, pemetaan — tanpa SDK).
- **Privasi:** isi chat yang diproses dikirim **hanya ke Anthropic** (bukan Groq yang dipakai AI artikel
  CMS). Draf balasan tidak membaca catatan internal. Transkrip dibingkai sebagai data; perintah di dalamnya
  diabaikan. Hasil hanya ditampilkan lewat `textContent`.
- **Harga** item hasil ekstraksi selalu `harga_jual` katalog ERP saat itu. Model hanya melihat katalog
  bernomor tanpa harga dan memilih nomor; nomor tak dikenal → item kustom berharga 0.
- **Biaya & batas:** tiap panggilan dicatat di `crm_ai_runs` (append-only: token, `cost_usd`, model yang
  menjawab, penolakan). Input yang sama (chat + referensi + tanggal) dijawab dari cache tanpa biaya. Batas
  30 panggilan/jam/orang dan `ai_daily_limit` per hari WIB untuk seluruh tim (bawaan 100). Pemakaian hari
  ini/bulan ini tampil di Pengaturan Inbox.
- **Menyalakan:** pasang secret Worker `CRM_ANTHROPIC_API_KEY` (cadangan: `ANTHROPIC_API_KEY`), lalu admin
  menyalakan "Asisten AI" di Pengaturan Inbox (`crm_policy.ai_enabled`, bawaan mati). Tanpa kunci, tabel,
  atau saklar → `features.ai` false dan semua tombol AI tersembunyi.
- `POST /crm/ai {task, conversation_id} | {task, text}` (`crm:inbox_manage`). Teks tempel 20–20.000
  karakter (lebih panjang ditolak, tidak dipotong diam-diam); chat panjang memakai 200 item terbaru
  sampai 20.000 karakter (`truncated:true`).

## Angka penjualan hanya untuk izin penjualan/keuangan (2026-10-12)

Aturan sama dengan uang order ERP (`worker/modules/order-money.js`): nilai pelanggan (total order,
dibayar, sisa tagihan), estimasi nilai peluang, total & harga item order ERP, SPH, dan Laporan hanya
untuk peran ber-`all` / `penjualan*` / `keuangan*` / `payables:view` (`moneyOk` di
`worker/modules/crm/handler.js`, `moneyOn` di `app.js`). Peran lain — mis. Desainer yang membantu CS
di Inbox (`crm:view` + `crm:inbox_manage`) — tetap menerima kontak, peluang, dan order **tanpa
angkanya**: Worker membuang field uangnya (bukan hanya disembunyikan di layar), segmen nilai diurutkan
per jumlah order, `/crm/reports` 403 dan menu Laporan disembunyikan, `POST …/erp-order` (menyusun
harga) 403, dan `amount_estimate` kiriman mereka diabaikan supaya nilai lama tidak tertimpa. Harga
katalog (`/crm/catalog`, asisten AI "ekstrak") tidak termasuk — sama dengan ERP. Tes:
`worker/tests/crm-uang.test.mjs`, skenario `[desainer]` di `check-crm.mjs`.

## Fitur yang bergantung pada ERP

- **Penawaran** adalah draft order ERP (dibuat lewat handler order ERP) dan SPH-nya dibuat di ERP. CRM tidak menyimpan dokumen penawaran sendiri; tautan "Buka order & SPH di ERP" memakai `?order=<id>#penjualan`.
- **Status order ERP mengalir balik** ke tahap peluang (Deal / Gagal) saat Pipeline atau Laporan dibuka dan lewat cron 5 menit.
- **Notifikasi** memakai tabel `notifications` dan push ERP. `sw.js` dan `site.webmanifest` di folder ini diperlukan supaya push bisa jalan dari `crm.lacosindonesia.com` (termasuk iPhone setelah "Tambah ke Layar Utama").
- **Nilai pelanggan** dihitung dari order ERP dengan rumus total yang sama seperti daftar order ERP; penawaran dan order batal tidak dihitung.
- **Izin** diatur di User Manager ERP, grup "CRM". `crm:view` wajib untuk izin CRM lain.
- **Nomor WhatsApp** adalah kunci kontak CRM. ERP menolak konfirmasi order tanpa nomor WA; nomor pelanggan lama diisi dari daftar kerja "Nomor belum valid", profil, tautan chat, atau impor kontak HP (vCard/CSV, diproses di browser).
- **Penawaran yang dibuat langsung di ERP** otomatis masuk Pipeline kalau pelanggannya bernomor; yang belum bisa masuk ditampilkan di atas Pipeline beserta alasannya.

## Migrasi CRM

`20261008103950_crm_conversation_reads`, `20261008104009_crm_quick_replies`, `20261008104036_crm_opportunity_details`, `20261008174245_crm_inbox_triase` (2026-10-08), `20261009000018_crm_inbox_kolaborasi`, `20261009001932_crm_inbox_cari`, dan `20261009091022_crm_inbox_ai` (2026-10-09), `20261012100336_crm_wa_name`, dan `20261012190132_crm_avatars` (2026-10-12) diterapkan ke produksi (nama file = versi yang tercatat di `supabase_migrations`). Worker dan UI tetap mendeteksinya lewat `/crm/health` → `features`, sehingga database tanpa migrasi itu (misalnya lingkungan lokal) tetap berjalan tanpa fitur terkait.

## Rilis

Urutan aman: migrasi Supabase → Worker pada domain API → penyesuaian ERP/landing → Pages CRM. Jangan mempublikasikan frontend CRM sebelum skema dan Worker yang cocok aktif. Kredensial dan webhook WhatsApp hanya boleh berada di Worker setelah provider dan nomor tervalidasi.

## Nomor kantor lewat Dualhook (kanal resmi sejak 2026-10-13)

Kirimi tidak meneruskan pesan yang diketik CS di WA Business HP kantor, dan juga tidak meneruskan riwayat chat. Data produksi 12–13 Okt: 45 pesan masuk, 0 balasan HP. Karena itu nomor kantor dipindah ke **Dualhook** (Developer $12/bulan, tanpa markup per pesan).

Dualhook hanya lapisan konfigurasi. Lewat *Webhook Override*, Meta mengirim event Cloud API asli **langsung** ke Worker `https://api.lacosindonesia.com/crm/webhook/<CRM_WEBHOOK_PATH_TOKEN>`, termasuk `smb_message_echoes` (balasan HP) dan `history` (riwayat ≤ 180 hari, sekali saat sambung). Kirim pesan dan unduh media memakai Runtime API Dualhook `https://api.dualhook.com/v25.0/…` dengan kunci `dh_live_…`, yang terikat ke satu nomor.

- **Penerima** (`dualhook-webhook.js`):
  - GET handshake memakai `CRM_WEBHOOK_VERIFY_TOKEN`.
  - POST disimpan utuh ke R2 `crm-webhooks/quarantine/` **sebelum** dijawab 200, lalu diproses sesudah respons (`dualhook.js`).
  - Berhasil → salinan karantina dihapus, karena isinya sudah di `crm_messages`.
  - Field yang belum diproses (event akun/template) → `crm-webhooks/meta/pending/<field>/`.
  - Envelope dengan id WABA/nomor yang tidak cocok dengan secret → **disimpan** di `pending/invalid/` (200), bukan ditolak. Dulu 403, dan Meta membuang event yang ditolak terlalu lama.
  - **Status untuk admin:** buka `https://api.lacosindonesia.com/crm/channel/status` saat login. Isinya:
    - `missing`: nama secret yang belum lengkap;
    - `storage`: jumlah dan waktu terakhir per karantina/pending;
    - `seen`: id WABA/nomor dari event terbaru;
    - `ids_match`.
  - Saat menguras karantina, berkas > 512 KB (potongan riwayat) dipindah ke `pending/large/` tanpa di-parse, supaya batas CPU paket gratis tidak menyumbat antrean.
  - Gagal (DB) → tetap di karantina. Tiap webhook berikutnya menguras 3 berkas dari karantina dan dari `pending/history`/`pending/smb_app_state_sync` (yang tersimpan sebelum impornya ada).
  - **Admin: Pengaturan Inbox → "Proses yang tersimpan"** (`POST /crm/channel/replay`, 5 berkas — atau satu potongan > 512 KB, demi batas CPU — per panggilan; tombol mengulang sampai habis) — ditambah `pending/large/` (≤ 8 MB) dan `pending/invalid/` (dicek ulang; id yang masih salah tetap di tempat). Tombol hanya muncul kalau ada yang menunggu.
- **`messages`**:
  - Pesan pelanggan → Inbox (`provider_message_id` `wa:<wamid>`, `provider_payload.provider='dualhook'`), `created_at` = waktu WhatsApp.
  - Teks dan media diunduh lewat `/v25.0/<media_id>/content`, karena URL CDN Meta tidak pernah dibuka langsung.
  - Lokasi (dengan link peta), kartu kontak, jawaban tombol, reaksi, dan jenis baru tampil sebagai penanda.
  - `contacts[].profile.name` → `wa_name`.
  - Nomor kantor, nomor luar +62, dan BSUID tanpa nomor dilewati.
  - `onInbound`: buka lagi, tugaskan, beri tahu. Pesan > 1 jam (replay) tidak memberi tahu.
- **`statuses`**: dicocokkan lewat wamid; status hanya naik. `failed` menyimpan `error` dan `error_code` Meta untuk tooltip centang gagal.
- **`smb_message_echoes`** (diketik di HP kantor):
  - Dicatat sebagai pesan **keluar** (`provider='wa_app'`, status `sent`), dengan label **HP** di gelembung.
  - Karena itu chat otomatis keluar dari "Perlu dibalas"; tidak perlu lagi menekan "Sudah dibalas di HP".
  - Edit dan hapus dari HP memperbarui pesan aslinya.
  - `message_echoes` (echo pesan API = pesan CRM sendiri) diabaikan.
- **`history`** (riwayat ≤ 180 hari, dikirim Meta sekali sesudah nomor disambungkan, berpotong-potong) → RPC `crm_import_wa_history`, 500 baris per panggilan, idempoten:
  - Arah dari pengirim (`from` = nomor kantor → keluar, `provider='wa_app'`, status dari `history_context.status`); pesan pelanggan → masuk, `provider='wa_history'` — **tidak** dihitung untuk jendela 24 jam.
  - Tanpa `onInbound`: tidak membuka ulang chat, tidak menugaskan, tidak memberi tahu, tidak memicu SLA.
  - Chat yang dibuat impor: `handled_at` = pesan terakhir (tidak "Perlu dibalas"), `closed` kalau pesan terakhirnya > 3 hari lalu, dan penanda "sudah dibaca" untuk semua pengguna CRM (`all`/`crm:view`) — tidak banjir belum dibaca. Chat yang sudah ada hanya mendapat pesannya.
  - Wamid yang sudah ada (termasuk `kirimi-waba:<wamid>` dari masa Kirimi) dilewati.
  - Media riwayat (`media_placeholder`) hanya penanda — Meta tidak mengirim filenya.
  - Pemilik menolak berbagi riwayat (error 2593109) → `crm_audit` `wa_history_declined`.
- **`smb_app_state_sync`** (kontak di HP kantor) → nama mengisi `wa_name` chat yang **belum** bernama; kontak yang dihapus diabaikan.
- **Media gagal diunduh** → `provider_payload.media_error` (`no_api_key`, `http_401`, `too_large`, `type_…`, `timeout`, …) supaya penyebabnya bisa dicek di DB.
- **Kirim**:
  - `POST /v25.0/<CRM_PHONE_NUMBER_ID>/messages`: teks, gambar, atau dokumen sebagai `link` bertanda tangan (sama dengan jalur WABA lama).
  - **Lampiran apa pun** (📎, ≤ 10 MB = CHECK `crm_attachments.byte_size`). Yang ada di daftar Meta dikirim sebagai file asli: gambar JPG/PNG ≤ 5 MB, PDF, TXT, Word, Excel, PowerPoint (`WABA_SEND_MIME`). Selebihnya — **CorelDraw**, AI, PSD, ZIP, WebP, gambar > 5 MB — ditolak Meta (131053), jadi dikirim sebagai **pesan teks berisi link unduhan pendek** `https://api.lacosindonesia.com/f/<kode>` (kode acak base62 10 karakter di `crm_file_links`, migrasi `20261013135330`, **berlaku 7 hari**): `📎 nama.cdr (4,0 MB) / Unduh: … / Link berlaku 7 hari.` Link gagal disimpan → 503, tidak ada yang terkirim. Di CRM tercatat sebagai lampiran (`media_type='link'`, gelembung "link unduhan").
  - `/f/<kode>` publik (`file-links.js`): selalu unduhan (`application/octet-stream`, `attachment`, `nosniff`); kedaluwarsa = 410 dengan kalimat untuk pelanggan, selain itu 404 polos; kode berbentuk salah tidak sampai ke DB.
  - Unggahan jenis tak dikenal disimpan `application/octet-stream` — termasuk `image/x-cdr` yang bukan gambar. Gelembung dokumen baru mengunduh berkasnya saat diklik.
  - 4xx = pasti ditolak, dengan alasan dan kode Meta. 5xx, timeout, atau jawaban tanpa wamid = belum pasti.
  - Jendela 24 jam dihitung dari pesan masuk lewat kanal resmi mana pun (Kirimi WABA atau Dualhook), karena jendela itu milik nomor, bukan provider.
  - Dualhook didahulukan kalau Kirimi WABA juga masih menyala. `/crm/health` → `provider:'dualhook'`.

Konfigurasi Worker (**Secret**):

| Secret | Isi |
|---|---|
| `CRM_DUALHOOK_ENABLED` | `true` |
| `CRM_WABA_ID`, `CRM_PHONE_NUMBER_ID` | id dari Dualhook → Connection |
| `CRM_DUALHOOK_API_KEY` | Connection → Overview → Outbound API key, `dh_live_…`; hanya untuk kirim dan unduh media |
| `CRM_WEBHOOK_PATH_TOKEN`, `CRM_WEBHOOK_VERIFY_TOKEN` | sudah terpasang |
| `CRM_WHATSAPP_PRODUCTION_NUMBER`, `APP_SECRET` | sudah ada |

Tanpa kunci `dh_live_`, pesan tetap masuk Inbox, tapi media hanya tampil sebagai penanda dan kirim dari CRM mati. Matikan Kirimi: `CRM_KIRIMI_WABA_ENABLED=false`.

Tes: `worker/tests/crm-dualhook.test.mjs`; UI: skenario `[dualhook]` di `check-crm.mjs`.

Sesudah impor riwayat, "Mulai hitung SLA dari sekarang" di Pengaturan Inbox membuat laporan waktu tangani hanya menghitung percakapan baru.

**Belum:** notifikasi admin untuk event akun (`account_update`, `phone_number_quality_update` — masih di R2 `pending/`).

### Template WhatsApp untuk chat di luar jendela 24 jam (2026-11-13)

Lewat API, Meta hanya menerima **template yang sudah disetujui** di luar jendela 24 jam. Composer yang dulu
buntu ("balas dari WA Business di HP") kini menampilkan tombol **Kirim template** → pilih template → isi
variabel → pratinjau + perkiraan biaya → kirim. Saran membalas dari WA Business di HP kantor tetap ada
(gratis, tidak terikat 24 jam). Kode: `worker/modules/crm/wa-templates.js`, `dualhook.js`
(`sendDualhookTemplate`, `templateEvent`), rute di `handler.js`, UI `composerNoteEls` / `waTemplateDialog`
di `app.js`. Migrasi `20261113093012_crm_template_whatsapp` (expand saja).

- **Template dibuat & diajukan di luar CRM** — dashboard Dualhook (menu Templates) atau WhatsApp Manager
  (business.facebook.com). Meta yang menyetujui; CRM hanya membaca. WABA tetap milik portofolio Meta Lacos.
- **Sinkron** (`syncWaTemplates`): `GET https://api.dualhook.com/v25.0/<CRM_WABA_ID>/message_templates`
  (`fields=id,name,language,status,category,components,rejected_reason`, 100 per halaman, kursor `after`)
  → upsert `crm_templates` per `provider_template_id`: `wa_name`, `language`, `category`
  (utility/marketing/authentication), `components` (disaring), `provider_status` (huruf kecil: approved,
  pending, rejected, paused, disabled, deleted, …), `provider_reason`, `provider_synced_at`. Nama CRM =
  nama Meta (+ ` (en_US)` kalau bukan `id`; bentrok dengan template lokal → ` · WA`). Template yang hilang
  dari WABA → `deleted` (baris tidak dihapus). Dipanggil saat pemilih template dibuka kalau sinkron
  terakhir > 10 menit, tombol "Muat ulang dari WhatsApp", atau `POST /crm/templates/sync` (Campaign →
  "Sinkron template WhatsApp"; `crm:inbox_manage` atau `crm:campaign_manage`). Dualhook gagal → daftar
  terakhir tetap tampil + alasannya.
- **Status lewat webhook:** `message_template_status_update` dan `template_category_update` tidak bisa
  di-override — Meta mengirimnya ke Dualhook, yang meneruskannya ke endpoint kita dalam envelope Meta
  (satu change per request). Diproses di `processMetaPayload`: PATCH status/alasan/kategori per
  `provider_template_id`, `crm_audit` `wa_template_event`, dan bell + push ke admin untuk
  disetujui/ditolak/dijeda/dinonaktifkan (`type='crm_channel'`). Template yang belum tersinkron
  dilewati (sinkron berikutnya mengambilnya utuh). `message_template_quality_update` tetap di `pending/`.
- **Rute** (izin `crm:inbox_manage`, migrasi terpasang, saklar menyala — selain itu 403/503):
  - `GET /crm/conversations/:id/templates[?refresh=1]` → `{mode, cost, synced_at, sync_error, allow:{marketing,
    utility}, window:{open, until, blocks}, templates:[{id, wa_name, language, category, sendable, why, header,
    body, footer, buttons, params:[{key, label, example, max, prefix?}]}]}` — hanya yang `approved`.
  - `POST /crm/conversations/:id/template {template_id, params:{'header.1'|'body.1'|'body.nama'|'button.0': nilai}}`
    → dicatat seperti pesan keluar biasa (`sendRecorded`): `kind='template'`, `body` = teks yang dilihat
    pelanggan (header + isi + footer), `provider_payload.template {id, name, language, category, values}`,
    `queued → sent` + `wa:<wamid>`; ditolak pasti (4xx) → baris dihapus + alasan Meta; belum pasti →
    `failed`. Centang terkirim/dibaca/gagal dari webhook `statuses` seperti pesan biasa. Audit
    `dualhook_message_sent {template, category}`. Chat otomatis keluar dari "Perlu dibalas".
- **Aturan kirim:**
  - Jendela 24 jam masih terbuka → 409 (balasan biasa gratis). Mode uji tetap boleh.
  - **Marketing** hanya ke nomor ber-opt-in (`crm_marketing_consents.status='opted_in'`).
  - **Utilitas** = lanjutan percakapan/pesanan: pelanggan pernah menulis ke nomor kantor (termasuk riwayat HP).
  - Autentikasi, header gambar/video/dokumen, tombol selain balasan cepat/telepon/URL, dan karosel
    belum didukung (tampil dengan alasannya, tidak bisa dipilih).
  - Variabel: wajib terisi, tanpa baris baru/tab/> 4 spasi beruntun (aturan Meta), judul ≤ 60 dan isi
    ≤ 1024 karakter sesudah diisi, akhiran link tanpa spasi. Variabel bernama `nama`/`name` diisi nama
    depan kontak.
- **Biaya:** tiap template terkirim ditagih Meta ke metode pembayaran akun WhatsApp kantor (Dualhook tidak
  memungut per pesan). Dialog menampilkan perkiraan `TEMPLATE_COST` di `wa-templates.js` (Juli 2026, dari
  daftar tarif mitra Meta, belum PPN: marketing ± Rp586, utilitas ± Rp357) — ganti di situ kalau tarif
  berubah. Tagihan resmi di Meta Business Suite. Tanpa metode pembayaran Meta menolak template (131042).
- **Saklar** Secret `CRM_TEMPLATES_ENABLED` (butuh kanal Dualhook siap kirim): `test` = hanya ke nomor
  `CRM_KIRIMI_TEST_RECIPIENT` (tombol "Kirim template (uji)", juga di dalam jendela), `true` = semua chat,
  selain itu mati (tombol tidak tampil, rute 503). `/crm/health` → `templates:{mode, cost, numbers?}` dan
  `features.wa_templates` (probe kolom migrasi).
- Tes: `worker/tests/crm-wa-templates.test.mjs` (spesifikasi variabel, payload Cloud API, sinkron, webhook,
  rute lewat emulator PostgREST, migrasi di PGlite); UI: skenario `[template]` dan `[template uji]` di
  `check-crm.mjs`. Emulator `scripts/postgrest-emulator.mjs` kini mendukung upsert `on_conflict` dan kolom
  JSON `kolom->>kunci`.

## Nomor kantor: WABA Coexistence lewat Kirimi (12–13 Okt 2026, digantikan Dualhook)

Nomor kantor tersambung ke Meta sebagai **WABA Coexistence** lewat Kirimi (Meta Tech Provider). Nomornya tetap dipakai di **WA Business HP kantor**; Kirimi tercantum di *Perangkat Tertaut*. CRM memakai jalur API-nya: `worker/modules/crm/kirimi-waba.js` (kirim, link media, jendela 24 jam) dan `kirimi-waba-webhook.js` (event). Pilot QR di bawah tetap terpisah dan tetap menolak nomor kantor.

Menjaga sambungan Coexistence: buka WA Business di HP kantor **minimal sekali per 14 hari**; jangan hapus Kirimi dari Perangkat Tertaut, jangan instal ulang aplikasi, dan jangan verifikasi ulang nomornya — semua itu memutus API.

- **Saluran aktif** = `CRM_KIRIMI_WABA_ENABLED=true` + kredensial + id. `/crm/health` → `channel:'connected'`, `provider:'kirimi_waba'`, `campaigns:false` (kirim campaign/template massal belum dibangun — rute `/crm/campaigns/:id/send` tetap 503, UI menampilkan "Kirim campaign belum tersedia"), `reply:{max_text:4096, max_caption:1024, window_hours:24}`. Badge: "WhatsApp kantor terhubung".
- **Jendela 24 jam** (aturan Meta untuk API): balasan bebas hanya dalam 24 jam sejak pesan masuk terakhir lewat WABA. Satu penilai, `replyRoute` → thread GET `reply:{via, open, until, reason}` dan rute kirim memakai hasil yang sama. Di luar jendela (atau pelanggan belum pernah menulis ke nomor kantor sejak CRM tersambung) → 422 dengan alasan, mode Balas mati, composer menyarankan **balas dari WA Business di HP** (aplikasi tidak terikat 24 jam). Sisa < 3 jam → "Jendela balas 24 jam tutup pukul …".
- **Jalur per chat:** nomor uji yang terakhir menulis ke perangkat QR dummy tetap dibalas lewat QR; begitu menulis ke nomor kantor, balasannya lewat WABA. Chat lain = WABA.
- **Kirim** `POST /v1/waba/messages/reply {waba_id, to, message}` — teks ≤ 4096; lampiran = **link**, bukan unggahan: Worker membuat `https://api.lacosindonesia.com/crm/media/<attachment_id>?exp&sig` (HMAC kunci `APP_SECRET`, berlaku 1 jam, tanpa sesi) yang diunduh Meta. Hanya JPG/PNG (WebP = stiker di Cloud API) dan PDF, caption ≤ 1024. Rute `/crm/media/` publik: tanda tangan salah/kedaluwarsa/jenis lain = 404 polos. Pencatatan `queued → sent` sama dengan pilot QR (ditolak = baris dihapus, belum pasti = `failed` + "cek WA Business HP"). Jawaban Kirimi belum terdokumentasi: wamid dicari di `data`; `crm_audit` `waba_message_sent` mencatat `wamid_found` + nama field `data` supaya bisa dicek.
- **Webhook** `https://api.lacosindonesia.com/crm/kirimi-waba-webhook/<CRM_KIRIMI_WABA_WEBHOOK_PATH_TOKEN>` (Kirimi → Akun WhatsApp → WABA → tab Webhook; tanpa signature, path = rahasia, ≥ 32 karakter). Format = "Contoh Payload" tab itu:
  - `message` (`deviceId` = `CRM_KIRIMI_WABA_PHONE_ID`, `isFromMe=false`, `msgId` wamid) → Inbox, `provider_message_id` `kirimi-waba:<wamid>`, `provider_payload.provider='kirimi_waba'`. Teks; media (`mediaUrl` https → lampiran privat; dokumen jenis lain mis. `.cdr`/Word disimpan sebagai `application/octet-stream` = unduhan); jenis yang tidak bisa ditampilkan (lokasi, kartu kontak, jawaban tombol, reaksi) **tidak dibuang** — tampil sebagai penanda `[Lokasi — buka WhatsApp di HP untuk melihat]` (`provider_payload.wa_type`). `name` → `wa_name`. Pesan baru → buka lagi chat, tugaskan, notifikasi (`onInbound`).
  - `message.sent` / `.ack` / `.failed` → status pesan CRM. Dicocokkan lewat wamid; kalau belum ada (jawaban API tanpa wamid) → pesan CRM ke nomor itu yang belum ber-wamid, terlama dulu, 15 menit terakhir (wamid ditempel). `message.failed` tanpa `msgId` → pesan CRM terbaru ke nomor itu yang masih antre/terkirim (30 menit) — `error` + `error_code` Meta disimpan dan tampil di tooltip centang gagal (131047 = lewat 24 jam, 131026 = nomor tidak bisa menerima, dst.).
  - `account.banned`, `account.alerts`, `account.review_update` ≠ APPROVED, `phone_number.quality_update` ≠ GREEN, template REJECTED/PAUSED/DISABLED atau kualitas RED/YELLOW → `crm_audit` `waba_account_event` + bell & push ke admin (`type='crm_channel'`, satu per event+waktu). Sisanya hanya `crm_audit`. `wabaId` wajib = `CRM_KIRIMI_WABA_ID`.
  - Tombol **Test** di dashboard Kirimi mengirim contoh ber-`msgId` tetap → dijawab "OK (contoh Kirimi diterima, tidak disimpan)", tidak jadi chat "Budi (Test)". Jangan menekan Test untuk event `account.banned`/`account.alerts` — itu membuat notifikasi admin sungguhan.
  - Pesan yang diketik di **HP kantor** (`isFromMe=true`) belum ada di contoh Kirimi → arsip `crm-webhooks/kirimi-waba/lain/` + **bentuknya** di `crm_audit` (`kirimi_waba_event_shape`, tanpa isi/nomor). Sampai formatnya terlihat, balasan dari HP tidak tercatat di Inbox — tandai "Sudah dibalas" di CRM.
  - Pesan & status yang ditangani tidak diarsip ke R2 (isinya sudah di `crm_messages`). Gagal menyimpan → arsip `gagal/` + 503 supaya Kirimi mengulang.

Konfigurasi Worker (semua **Secret** — id Meta dan nomor kantor bukan kredensial, tapi variabel teks biasa terhapus saat deploy): `CRM_KIRIMI_USER_CODE`, `CRM_KIRIMI_SECRET` (sama dengan pilot QR), `CRM_KIRIMI_WABA_ID` (WABA ID di menu Akun WhatsApp), `CRM_KIRIMI_WABA_PHONE_ID` (`deviceId`/`phoneNumberId` di contoh payload WABA), `CRM_WHATSAPP_PRODUCTION_NUMBER` (nomor kantor `62…`), `CRM_KIRIMI_WABA_WEBHOOK_PATH_TOKEN`, lalu `CRM_KIRIMI_WABA_ENABLED=true` terakhir. Mematikan saklar = Inbox kembali ke "belum terhubung" tanpa menyentuh data. Tes: `worker/tests/crm-kirimi-waba.test.mjs`; UI: skenario `[waba]` di `check-crm.mjs`.

## Foto profil WhatsApp lewat Whapi (2026-10-12)

API resmi (WABA lewat Kirimi, juga Cloud API Meta) **tidak memberi foto profil pelanggan** — webhook
hanya membawa nama. Keputusan pemilik: ambil lewat **Whapi.Cloud** (API tidak resmi berbasis WhatsApp
Web) dengan **nomor WhatsApp pribadi pemilik** yang ditautkan sebagai perangkat — bukan nomor kantor.
Risiko blokir/kehilangan nomor itu diterima pemilik. Whapi hanya membaca foto yang privasinya
**"Semua orang"**; pelanggan lain tetap inisial.

- **Pemicu = `GET /crm/avatars`** (CRM memintanya saat dibuka dan tiap 10 menit): satu putaran di latar
  belakang (`ctx.waitUntil`, `runCrmAvatars` di `worker/modules/crm/avatars.js`) — foto hanya perlu selama CRM
  dipakai. **Sengaja bukan cron:** paket gratis Cloudflare membatasi 5 cron trigger per akun (Worker lain di
  akun ini sudah memakai cron) dan menumpang cron 5 menit memakan batas 50 subrequest milik pengingat.
  Putaran berikutnya paling cepat 5 menit sesudah cek terakhir (berapa pun tab yang terbuka); maks. 3 nomor,
  chat yang aktif 30 hari terakhir, terbaru dulu. Cek ulang: ada foto 7 hari, tanpa foto 14 hari, gagal 1 hari.
- **Kuota harian** `CRM_WHAPI_DAILY_LIMIT` (bawaan 30, per hari WIB) = baris `crm_avatars` yang dicek hari ini
  — Sandbox gratis Whapi 1.000 request/bulan. Paket berbayar → naikkan (mis. 300).
- `GET https://gate.whapi.cloud/contacts/<nomor>/profile` (Bearer) → `icon_full`, cadangan `icon`. Berkas
  https, ≤ 1 MB, jenis dari isi berkas (JPEG/PNG/WebP), disalin ke R2 privat `crm-avatars/<nomor>` (URL
  WhatsApp kedaluwarsa 1–2 hari). Berkas sama = tidak diunggah ulang; foto dihapus pelanggan = berkas dihapus;
  gagal mengecek ulang = foto lama tetap.
- **Whapi menolak:** 401/403 (token) → jeda sejam; 402 (kuota Whapi habis) → berhenti sampai besok; 429/5xx/
  jaringan → putaran berhenti. 401/402 dicatat `crm_audit` `whapi_avatar_paused`.
- **Tabel** `crm_avatars` (migrasi `20261012190132_crm_avatars`, service_role saja): `status` ok/none/error,
  `version` (16 hex sha-256), `error`, `checked_at`. Belum diterapkan = pengambilan diam, peta kosong.
- **Rute** (izin `crm:view`): `GET /crm/avatars` → `{avatars:{nomor:versi}}`; `GET /crm/avatars/:nomor` →
  gambar (`private, immutable`, `nosniff`, jenis selain JPEG/PNG/WebP = `octet-stream`).
- **UI:** peta dimuat saat buka dan paling sering 10 menit sekali. Foto diunduh sekali per versi (cookie
  sesi), dikecilkan ke 128 px, disimpan sebagai data URL — daftar yang digambar ulang tiap polling tidak
  berkedip ke inisial. Gagal = inisial, tidak diulang sampai versinya berubah.

Menyalakan: daftar di whapi.cloud → buat channel → pindai QR dari WhatsApp nomor pribadi (*Perangkat
Tertaut*) → simpan token channel sebagai **Secret** `CRM_WHAPI_TOKEN` di Worker `db-app-worker` (jangan
ditempel di chat/repo). Tanpa secret itu pengambilan diam. Sandbox Whapi mensyaratkan aktivitas berkala di
nomornya. Tes: `worker/tests/crm-avatars.test.mjs`; UI: skenario `[foto]` di `check-crm.mjs`.

## Pilot Kirimi QR (nomor uji saja)

Jalur QR Kirimi adalah **unofficial**, terpisah dari WABA resmi, dan dipakai untuk **mengembangkan CRM** dengan nomor dummy. Tanpa kanal resmi, campaign, broadcast, dan pesan ke kontak ERP tidak bisa dikirim; yang terbuka hanya percakapan dengan **nomor uji** yang terdaftar di Worker (maks. 5 nomor tim):

- **Balas dari Inbox** (`POST /crm/conversations/:id/send`, izin `crm:inbox_manage`) — hanya kalau `phone_norm` percakapan ada di daftar nomor uji; selain itu tetap 503 tanpa menulis apa pun. UI mengaktifkan mode Balas hanya untuk chat itu (`health.test_channel.numbers`), badge menjadi "WhatsApp uji (Kirimi)".
- **Kirim pesan uji** (`POST /crm/pilot/send {message, to}`, admin + `crm:campaign_approve`) — memulai chat ke salah satu nomor uji; pesannya tercatat di Inbox dan chatnya terbuka.
- Teks 1–1200 karakter (batas perangkat QR menurut SDK Kirimi). Pesan dicatat `queued` dulu, lalu: diterima Kirimi → `sent` (`provider_message_id` `kirimi:<device>:<message_id>`); ditolak pasti (4xx/`success:false`) → baris dihapus, teks tetap di composer; belum pasti (jaringan/5xx/jawaban tak terbaca) → `failed` + "cek HP sebelum kirim ulang". Tidak ada kirim ulang otomatis. Kirim membawa `clientMsgId` = id baris `crm_messages`; webhook `message.sent` / `message.ack` / `message.failed` memperbarui status baris itu (lihat di bawah). Penolakan menyebut alasan Kirimi (`message` + HTTP, mis. "Invalid secret key · HTTP 401") di toast dan `crm_audit.details.reason`.
- **Kirim lampiran** (📎, tempel, atau seret ke panel chat): berkas diunggah dulu ke `POST /crm/conversations/:id/attachments` (lampiran privat chat itu), lalu `send {body: caption opsional, attachment_id}` mengambilnya dari R2 dan mengirim lewat `POST /v1/send-message-file` Kirimi (multipart). Hanya gambar JPG/PNG/WebP dan PDF (`KIRIMI_SEND_MIME`), ≤ 10 MB; pesan `kind='media'` dengan `provider_payload.attachment_id`/`media_type`. Kirim gagal → coba lagi memakai lampiran yang sama (tidak diunggah ulang).

Aktifkan hanya setelah nomor uji (bukan nomor operasional) dipasangkan lewat QR di dashboard Kirimi dan `device_id`-nya dicocokkan manual.

Konfigurasi Worker — isi semuanya sebagai **Secret** di Cloudflare (Workers → `db-app-worker` → Settings → Variables and Secrets), jangan masuk repo. Variabel teks biasa yang diisi lewat dashboard bisa terhapus saat deploy otomatis dari GitHub (tidak ada `keep_vars`); Secret tidak. `CRM_KIRIMI_USER_CODE`, `CRM_KIRIMI_SECRET`, `CRM_KIRIMI_DEVICE_ID`, `CRM_KIRIMI_TEST_SENDER` (nomor dummy), `CRM_KIRIMI_TEST_RECIPIENT` (nomor tim; beberapa boleh, dipisah koma), `CRM_WHATSAPP_PRODUCTION_NUMBER` (nomor kantor — pengaman, pilot mati kalau nomor ini muncul di sisi mana pun), `CRM_KIRIMI_WEBHOOK_PATH_TOKEN`, lalu `CRM_KIRIMI_PILOT_ENABLED=true` terakhir. Semua nomor memakai format `62...`; nomor uji harus berbeda dari dummy dan dari nomor kantor. Flag mati secara default. Endpoint Kirimi terdokumentasi di [kirimi.id/docs](https://kirimi.id/docs).

Isi kolom **Webhook URL** di Kirimi dengan `https://api.lacosindonesia.com/crm/kirimi-webhook/<token>`, dengan `CRM_KIRIMI_WEBHOOK_PATH_TOKEN` acak minimal 32 karakter. **Webhook Masuk** Kirimi (`/wb/...`) adalah arah sebaliknya dan tidak dipakai CRM; jika URL itu pernah dibagikan, buat ulang. Kirimi tidak menyebut signature callback; token path ini adalah kredensial dan tidak boleh masuk log, tiket, atau repo. Format event mengikuti **Contoh Payload** di dashboard Kirimi (tab Webhook). Semua payload masuk arsip R2 privat dulu (`lacos-crm-private`, `crm-webhooks/kirimi-quarantine/`); yang bertindak di CRM hanya event dari `deviceId` perangkat uji:

- `message` dari salah satu nomor uji, `isFromGroup=false`, `isFromMe=false`, `msgId` valid → Inbox (`msgId` = kunci deduplikasi). `messageType=text` + `mediaUrl=''` → teks. Jenis lain dengan `mediaUrl` https → `kind='media'`, isi = caption; berkasnya diunduh sesudah respons ke lampiran privat chat itu (`crm_attachments`, ≤ 10 MB, jenis dari header atau tanda tangan byte: gambar, PDF, audio, MP4). Sesudah tersimpan, lampiran ditautkan ke pesannya (`provider_payload.attachment_id`) dan tampil di gelembung: gambar (klik = besar), stiker tanpa gelembung, pemutar suara/video, PDF bernama. Gagal unduh = pesan tetap tampil "Media". Tanpa `mediaUrl` (reaksi, dsb.) → arsip saja. Field `name` (nama profil WhatsApp) disimpan best-effort ke `crm_conversations.wa_name` (migrasi `20261012100336_crm_wa_name`) dan dipakai di Inbox selama nomornya belum jadi kontak ERP.
- `message.sent` → `sent` dan `provider_message_id` = `kirimi:<device>:<msgId>` (id yang dipakai `message.ack`); juga membetulkan `failed` dari hasil kirim yang belum pasti. `message.ack` (`delivered` / `read`) → centang sampai/dibaca. `message.failed` → `failed` + `errorCode` di `provider_payload`. Dicocokkan lewat `clientMsgId` lalu `msgId`, hanya ke pesan keluar ber-`provider_payload.provider='kirimi_qr'`; status hanya naik (yang sudah sampai/dibaca tidak jadi gagal).
- Tetap arsip saja: pesan yang diketik di HP dummy (`isFromMe`, formatnya belum ada di contoh), `connection.*`, `qr`, `logged_out`, `group.*`. Untuk `isFromMe` dicatat **bentuknya** ke `crm_audit` (`action='kirimi_event_shape'`): nama field, jenisnya, dan peran nilai yang mirip nomor (`perangkat`/`nomor_uji`/`kantor`/`lain`) — tanpa isi pesan atau nomor — supaya formatnya bisa dicocokkan sebelum balasan dari HP dimasukkan ke Inbox.

Jangan menyalin payload pelanggan ke log atau tiket.
