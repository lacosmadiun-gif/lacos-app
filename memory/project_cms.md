# CMS Konten Lacos — `cms.lacosindonesia.com`

Dipisah dari ERP 2026-10-08 (Fase 1). Rencana teknis lengkap: `docs/CMS_SPLIT_PLAN.md`.
Petunjuk pakai & uji: `cms/README.md`.

## Apa yang pindah

Portofolio, Artikel (blog), Media Library, hero video/poster beranda, logo klien.
Semuanya konten murni yang dibaca landing lewat `/public/*` — landing tidak perlu diubah.

**Tetap di ERP:** font neon (`settings.neon_font_divisors` dipakai menghitung harga simulator
`/public/neon/calc`), foto produk, katalog/harga, template PDF, finishing library. Leads ada di CRM.

## Bentuk

Statis tanpa build, pola sama dengan `crm/`: classic scripts dengan fungsi global + `onclick`
inline, karena kodenya port dari `frontend/modules/pages/*` yang ditulis begitu. Signature global
ERP dipertahankan (`api(method, path, body)`, `toast`, `oModal/cModal`, `showConfirm`,
`WORKER_URL`, `authHeaders`) supaya port bisa dibandingkan baris demi baris. Perbedaan ditandai
komentar `CMS:`.

Tampilan = design system ERP (token di-generate + CSS komponen disalin apa adanya dari
`frontend/assets/app.css`), bukan look landing v2 — ini alat kerja padat-data, dan tim sudah
terbiasa dengan ERP/CRM.

## Auth & izin

- Cookie sesi host-only di `api.lacosindonesia.com`, `Secure; SameSite=Lax`. `cms.` ↔ `api.` same-site
  → `credentials:'include'` cukup. Satu-satunya perubahan Worker: allowlist CORS
  `https://cms.lacosindonesia.com` (tanpa itu, penjaga Origin menolak login dengan 403).
- Boot sama dengan ERP: `/auth/me` → `/auth/refresh` → `/auth/me` → login. Refresh di jam ke-7
  (token 8 jam). Bearer fallback untuk Safari macOS dan mode dev `?api=prod`.
- Gerbang = `hasPermission('marketing')`, subset `CHILD_IMPLIES_PARENT` ERP — di klien CMS **dan**,
  sejak L12 (2026-10-08), di Worker: request tulis (non-GET) ke `/portfolio*`, `/articles*`,
  `/brand-logos*`, `/ai/generate-*` tanpa izin `marketing` → 403 (`worker/index.js`, blok "KONTEN
  SITUS"). GET tetap cukup login. `/media/*` dan `/settings` sengaja TIDAK digerbang — dipakai
  Produk dan Pengaturan ERP.
- Logout di satu app (ERP/CRM/CMS) mengeluarkan semuanya — cookie-nya sama.

## Perubahan perilaku dibanding ERP (disengaja)

- Hapus file media di luar folder konten (`portfolio`, `articles`, `uploads`, `brand-logos`) diberi
  peringatan — bucket `lacos-media` dipakai bersama foto produk ERP.
- `/media/delete` yang gagal tidak lagi diklaim "File dihapus" (ERP tidak memeriksa status).
- Picker hero menunggu daftar media dimuat (ERP memanggil `loadMedia()` tanpa await → picker kosong
  kalau Library belum pernah dibuka).
- Upload XHR mengirim header Bearer (ERP belum).
- Modal artikel < 1120 px bisa digulir (di ERP panel Publikasi terpotong); baris artikel & modal
  portofolio ditata ulang di HP.

## Transisi

Fase 1 (rilis 2026-10-08): CMS live, menu lama ERP masih ada.
Fase 2 (2026-10-08, hari yang sama atas permintaan user): halaman Portfolio, Blog & Artikel,
Media Library (termasuk hero & logo klien) **dicabut dari ERP**. Sidebar, flyout, dan menu "Lainnya"
mobile kini hanya punya "CMS Konten" → `go('cms')` membuka `https://cms.lacosindonesia.com/` di tab
baru (izin `marketing`). Hash lama `#portfolio`/`#blog`/`#media` jatuh ke halaman awal biasa.
Yang sengaja dipertahankan di ERP: `core/media-utils.js`, `pages/media.js` (hanya `_mediaFiles` +
library finishing — dipakai foto produk & modal finishing), entri izin `portfolio/blog/media` di
`CHILD_IMPLIES_PARENT` (masih dipakai role lama). CSS komponen lama (`.pf-*`, `.bl-*`, `.bla-*`,
`.media-thumb*`, `.mscr-*`) masih ada di `_core.css` — menghapusnya wajib lewat harness regresi CSS.
Fase 3: konten landing yang masih hardcoded (FAQ, ulasan, spesifikasi, Tentang, hotspot) jadi
editable lewat tabel generik `site_sections`.

## Rilis pertama (urutan)

1. Merge commit worker CORS ke `main` → deploy otomatis → `curl -H 'Origin: https://cms.lacosindonesia.com'`
   harus memantulkan `access-control-allow-origin`.
2. Buat Pages project `lacos-cms` (Direct Upload, production branch `main`).
3. Merge `cms/` + `.github/workflows/cms.yml` → Action "CMS Pages".
4. Custom domain `cms.lacosindonesia.com`.
5. Uji manual: login/refresh/logout, portofolio + foto, artikel terjadwal, upload/hapus media,
   poster hero (`/public/site-settings` cache 300 s), logo + slug, akun tanpa `marketing`.

**Postingan otomatis (2026-11-25):** `worker/modules/auto-post.js`, dipanggil cron 5 menit di
`scheduled()`. Mulai 09.00 WIB, sekali per hari:
1. kata kunci target dari `worker/modules/seo-keywords.js` (114 target hasil riset: autocomplete
   Google, SERP, Search Console) yang belum dipakai (slug = kata kunci, atau frasa ada di judul) —
   prioritas tinggi dulu, `musim` hanya di jendelanya (`MUSIM`), layanan bergiliran;
2. foto sampul dari Portofolio tayang + Media Library (`portfolio/`, `articles/`, `uploads/`, gambar
   ≥ 30 KB) yang cocok dengan layanan kata kunci, utamakan yang belum jadi sampul;
3. Claude Opus 5.5 (`fallbacks: 'default'`, JSON terstruktur — pola sama dengan `crm/ai.js`; kunci
   `ANTHROPIC_API_KEY`, cadangan `CRM_ANTHROPIC_API_KEY`), Groq cadangan, menulis 1.000–1.400 kata
   dengan aturan SEO on-page + aturan suara `/ai/generate-article`; ditolak kalau judul tanpa kata
   kunci / menyapa "kamu" / terlalu pendek; tautan ke `/layanan/*` dipastikan ada;
4. simpan ke `articles` langsung terbit, slug = kata kunci.
Status harian di KV `SESSIONS` kunci `autopost:YYYY-MM-DD` (percobaan, `rencana` slug, `galat`,
`keyword`, `penulis`); maks 6 percobaan/hari; penjaga `rencana` mencegah dobel. Gagal di percobaan
terakhir / tanpa kunci AI → lonceng ERP `type='auto_post'`, `ref_id` = tanggal, sekali per hari, ke
Admin + pemegang `marketing`.
**Tujuan konversi (pemilik 25 Nov 2026): pembaca datang ke workshop atau menghubungi.** Pemilihan kata
kunci menimbang maksud pencarian (`BOBOT_INTENT`: komersial-info/lokal di atas informasional, "X adalah"
diturunkan); prompt mengarahkan ke Madiun & sekitarnya, menyebut sekali manfaat melihat bahan langsung,
dan CTA penutup wajib memuat tautan petunjuk arah Google Maps (CID profil bisnis) + WhatsApp. Folder app tidak punya
foto pekerjaan, jadi sumbernya hanya CMS. Kata kunci "jasa/harga/toko/cetak X madiun" milik halaman
layanan — jangan dimasukkan ke rencana (kanibalisasi). Tes: `node --test worker/tests/auto-post.test.mjs`
(belum masuk workflow CI). Tidak ada perubahan di `cms/` — artikel otomatis tampil di daftar Artikel
seperti biasa dan bisa diedit/dihapus di sana.
**Fokus CNC router (pemilik 25 Nov 2026: "fokus mengejar jasa CNC di lokal Madiun dan sekitarnya";
mesin yang ada = CNC router saja, bukan CNC laser/plasma).** `FOKUS_LAYANAN = ['cnc-router']` di
`auto-post.js`: kata kunci layanan fokus +2 kecuali artikel terbaru sudah CNC (bersama −1,5 "dua artikel
terbaru") → di luar musim CNC kira-kira selang sehari; musim yang sedang berjalan (+3) tetap bisa
mengalahkannya. Klaster `KLASTER_CNC` (14 kata kunci) di depan `KATA_KUNCI` + "laser cutting vs cnc
router" dipindah ke `cnc-router`/tinggi. Halaman layanan baru `/layanan/cnc-router` (pemilik
"jasa cnc router madiun" — jangan jadi kata kunci artikel). Ukuran meja mesin & harga sengaja tidak
ditulis (belum dikonfirmasi pemilik).
**Perapian artikel CMS (25 Nov 2026, disetujui pemilik).** 5 artikel yang bersaing dengan halaman layanan
dijadikan draft (tidak dihapus) → `SLUG_LAMA` 301 ke /layanan/neon-box & /layanan/huruf-timbul; 6 slug
cacat diganti persis ke tujuan `SLUG_LAMA`; meta title terpotong/daftar kata kunci diganti, meta kosong
diisi, 2 kategori kosong diisi, judul huruf kecil/spasi ganda/titik akhir dirapikan, sampul hotlink mati
"Harga bahan baku naik" → `uploads/milky-white-acrylic-cb7450.jpg`, "LADOCS" → "LACOS" di artikel jasa papan
nama. Tanggal terbit tidak bergeser. Sisa: slug artikel otomatis pertama berakhir "-dan" (dibiarkan,
butuh entri `SLUG_LAMA` kalau diganti); 2 sampul masih foto Google Maps (lh3, masih tampil).
**Pemilih media CMS memuat SELURUH library** (`_muatSemuaMedia` di `cms/pages/media.js`): `/media/list`
100 file per halaman; dulu sampul artikel, foto portofolio, dan media beranda hanya bisa memilih 100
pertama (urut kunci — "uploads/…" terakhir). Halaman Media tetap "Load More". `check-cms.cjs` §6 menguji
library 124 file; fixture kini berhalaman seperti Worker. `check-cms` tidak dijalankan CI (CI hanya
sintaks/scope/gaya); lokal di Windows: Playwright di folder sementara + `executablePath` Edge.

**Laporan SEO mingguan (2026-11-25):** `.github/workflows/seo-mingguan.yml` tiap Sabtu 08.17 WIB →
GitHub Issue `laporan-seo` (pemilik di-mention → email). Isi & cara menyambungkan Search Console /
PageSpeed: `docs/SEO_LAPORAN.md`.

**Navigasi (2026-10-09):** sidebar mengikuti pola CRM/ERP (ikon + label, pintasan Buka landing/ERP, blok akun dengan peran dan tombol Keluar). Di bawah 760px sidebar menjadi laci dari tombol menu di topbar. `setNav()` ada di `cms/app.js` (scope global bersama — cek gabungan skrip di CI). `cms/tools/check-cms.cjs` bagian 5 menguji laci dan perataan ikon.
