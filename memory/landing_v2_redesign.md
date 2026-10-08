# Landing v2 — desain baru lacosindonesia.com

Rombak total 2026-10 (referensi layout & animasi wiemer.store, tema campuran: dasar terang,
bagian gelap/neon, loader merah logo putih). Semua 15 halaman memakai sistem yang sama.
`assets/css/main.css` dan `assets/js/main.js` **tidak dimuat lagi** oleh halaman mana pun; berkasnya
dibiarkan untuk klien yang masih menyimpan cache lama. Catatan `landing_multipage_rebuild.md`
(override main.js) hanya berlaku untuk versi lama.

## Struktur

- Aksen `--accent` = `#cd232c` = merah logo (diagonal kanan mark), satu merah brand dengan cetak & logo; hover `--accent-deep` `#b11c24`. Dulu `#c02428`/`#a61d21` (diseragamkan 2026-10-08). UI aplikasi ERP memakai `#e8293a` — versi layar gelap, lihat `frontend/styles/_tokens.css`.
- `assets/v2/site.css` + `site.js` — design system & animasi. GSAP 3.13.0 + ScrollTrigger,
  SplitText, CustomEase, InertiaPlugin, Observer, Lenis 1.3.4 (jsDelivr, versi dipin).
- Animasi dipasang lewat atribut: `split-text`, `fade-text`, `fade-block`, `data-hero-headline`,
  `data-marquee` (`="manual"` + `LACOS.marquee(el)`), `data-dots-stage`, `data-tabs`, `data-parallax`,
  `data-logo-wall`, `data-lead`, `data-track`. Tanpa GSAP (CDN gagal) → konten tetap tampil statis.
- `window.LACOS`: `API`, `WA`, `esc`, `rupiah`, `waLink`, `toast`, `lead.{open,submit,done}`,
  `track`, `reveal`, `marquee`, `lenis`, `ready`.
- `assets/v2/partials.html` — head, ikon, loader, nav, menu, footer, scripts. Disalin ke tiap
  halaman di antara penanda `<!-- v2:x --><!-- /v2:x -->` oleh `node landing/tools/apply-partials.mjs`
  (`--cek` untuk memeriksa saja). `<body data-nav="/path">` menandai menu aktif. **Edit partials,
  lalu jalankan tool — jangan edit salinannya di halaman.**
- `tools/check-page.cjs` — Playwright: error konsol, scroll samping, gambar rusak, screenshot
  1440 & 390. `PW=$(npm root -g)/playwright node landing/tools/check-page.cjs /kontak out/kontak`.

## Perilaku yang wajib tetap

- Lead: `POST /public/leads {nama, whatsapp, brief, marketing_opt_in}` lalu GA `generate_lead`.
  Klik `a[href*="wa.me/"]` → GA `contact` (method dari `data-track`).
- GA hanya dimuat di host `lacosindonesia.com`.
- `functions/[[catchall]].js`: noindex per host (`INDEXABLE_HOST`) — preview `*.pages.dev`
  noindex, produksi index. Karena itu baris `X-Robots-Tag` di `_headers` dihapus. Prerender bot
  beranda butuh penanda persis `<div id="home-media-featured"></div>` dan
  `<div class="side-news" id="home-media-sidebar"></div>`. `/?p=` → 301 `/estimasi`.
- Beranda dari CMS: hero video/poster (`/public/site-settings`), slider foto (`/public/portfolio`,
  tanpa video & gambar AI), dinding logo klien (`/public/brand-logos`, logo bertaut ke
  `/portfolio?brand=` hanya bila brand punya proyek).
- `/estimasi`: perilaku simulator identik dengan versi lama (harga & deep link diuji round-trip).

## Ulasan Google (sejak 2026-10-08)

- Worker `GET /public/google-reviews` (`worker/modules/google-reviews.js`) → Places API (New) Place
  Details: rating, jumlah ulasan, maks 5 ulasan pilihan Google. Cache edge 6 jam (Place ID 30 hari).
- Butuh secret Worker `GOOGLE_PLACES_KEY` (Google Cloud, billing aktif, key dibatasi ke Places API
  (New)). Opsional var `GOOGLE_PLACE_ID`; tanpa itu ID dicari sekali via Text Search
  `GOOGLE_PLACE_QUERY` (default "LACOS Advertising Madiun") — pastikan hasilnya profil yang benar.
- Tanpa kunci / gagal → 503/502, beranda memakai judul cadangan di markup ("4.9 dari 5.", dicek manual di Google Maps 2026-10-08 — perbarui manual) + 6 kartu cadangan (diperbarui 2026-10-08 dari screenshot tab Ulasan → Terbaru yang dikirim user: ulasan terbaru
  di urutan pertama, lalu ulasan bintang 5 yang isinya paling konkret 2021–2024; teks persis aslinya; ulasan
  bintang 3 tanggal 8 Agu 2025 tidak dipasang).
  Google Maps tanpa login hanya memberi tampilan terbatas — pembaruan berikutnya juga lewat screenshot user. Tautan "Lihat semua ulasan" = profil Google Maps CID 16327824644185725095. Kunci sempat dipasang lalu DIHAPUS (billing Google Cloud butuh prepayment) — rute kini 503.
  Ulasan < 3 → rating & jumlah dari Google, kartu tetap cadangan.
- Teks ulasan ditampilkan apa adanya + nama penulis bertaut ke profilnya (ketentuan Google).
  JSON-LD beranda **sengaja tanpa** `aggregateRating`/`review` (dihapus 2026-10-08: warisan situs lama
  "5 dari 10" tidak cocok dengan Google 4,9, dan ulasan LocalBusiness di situs sendiri = self-serving).
  Jangan ditambahkan lagi.

## Masih terbuka saat rilis

Foto/angka spesifikasi/cerita Tentang sebagian placeholder; katalog Huruf Timbul "Mulai Rp 0/cm"
(data); logo Danantara berkas putih (dibalik lewat heuristik nama file); logo Gudang Garam &
Kota Madiun pudar; pemutaran video H.264 belum dicek manusia.
