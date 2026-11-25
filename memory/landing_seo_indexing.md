# Landing SEO Indexing

Last updated: 2026-11-25

## 2026-11-25 — satu HTML untuk semua pengunjung (prerender bot dihapus)

Audit 25 Nov: Googlebot mendapat halaman berbeda dari manusia di 33/43 URL sitemap (/kontak,
/shop, /portfolio, /media, semua artikel) — title/H1/canonical lain, /kontak tanpa alamat & telepon,
tanpa tautan ke `/layanan/*` (risiko cloaking, sinyal NAP hilang). `functions/[[catchall]].js`
ditulis ulang:
- **Tidak ada deteksi User-Agent lagi.** /kontak, /shop, /portfolio, /layanan/* = berkas statis.
- **/media/:slug**: `article.html` diisi server untuk semua (title/meta/canonical/og:image, JSON-LD
  Article+Breadcrumb ber-id `schema-article`/`schema-breadcrumb`, isi artikel, paragraf "Layanan
  terkait" `.art-svc`, 3 artikel terkait) + `window.__ARTICLE__`; skrip halaman memakai data itu tanpa
  fetch dan merender ulang tanpa animasi (`data-ssr`). Fungsi teks wajib SAMA di kedua sisi:
  `judulHalamanArtikel`/`judulHalaman` (meta_title atau judul; meta_title yang berhenti DI TENGAH kata
  judul — "…Memilih yan" — diganti judul dipotong di batas kata, yang berhenti di batas kata dipakai apa
  adanya; akhiran merek dibuang; " | LACOS Advertising" hanya kalau total ≤ 60), `deskripsiArtikel`/
  `deskripsi` (≤ 155 di batas kata), `isKeywordList` (= `_isKwList` CMS: ≥ 2 koma DAN tak ada kata
  sambung di bagian mana pun — dulu cukup ≥ 2 koma, 21/25 meta description kalimat biasa dibuang),
  `LAYANAN`, `mdToHtml`.
- **/media**: + "Arsip semua artikel" (`<!-- ssr:arsip -->`, server) — daftar kartu skrip hanya 9+4.
- **/**: 4 kartu artikel terbaru diisi server untuk semua (skrip melewati fetch kalau sudah ada).
- API = `api.lacosindonesia.com` (bukan workers.dev). Sitemap 503 kalau artikel gagal diambil (dulu
  sitemap tanpa artikel ter-cache 1 jam). /shop tanpa produk → `noindex, follow` + keluar dari sitemap.
- Garis miring di akhir → 301. `/package.json`, `/tools/*`, `/functions/*` → 404. Header keamanan
  (nosniff, Referrer-Policy, Permissions-Policy, HSTS) dipasang di Function — `_headers` tidak berlaku
  untuk respons Function. `landing/sitemap.xml` (tak pernah disajikan) dihapus.
- **/layanan/cnc-router** (25 Nov, fokus pemilik: jasa CNC router lokal Madiun): halaman statis baru +
  `LAYANAN_SLUGS`, sitemap (prioritas 0,9), daftar layanan & penawaran JSON-LD beranda, tautan footer
  (partials), `LAYANAN` artikel (server & klien: `/cnc|router/i`, laser jadi `/laser|gravir/i`).
  Halaman layanan baru = berkas + LAYANAN_SLUGS + sitemap + footer partials + `HALAMAN_LAYANAN` worker.
- `SLUG_LAMA`: slug lama → tujuan, HANYA saat slug lama 404. Ganti slug di CMS persis ke tujuannya →
  URL lama otomatis 301. Juga artikel yang bersaing dengan halaman layanan (dihapus di CMS → 301 ke layanan).
- Title/description statis dipendekkan (≤ 60 / ≤ 160); `ROUTE_META['/']` dan `['/media']` MENIMPA tag
  HTML — samakan kalau mengubah salah satunya. SearchAction dihapus (sitelinks search box sudah mati).
- Beranda HP tidak memuat video seksi bawah (versi desktop ±33 MB). Unggahan media baru
  `Cache-Control: public, max-age=31536000, immutable` (berkas lama masih 4 jam → Cache Rule Cloudflare).

**Konversi (pemilik: datang ke lokasi / kontak):** alamat di menu & footer (partials) bertaut ke profil
Google Maps `https://maps.google.com/?cid=16327824644185725095`; akhir tiap artikel diberi kotak
`.art-visit` (server & skrip — `paragrafLayanan`) berisi alamat, jam buka, petunjuk arah, WhatsApp; tombol
"Petunjuk arah ke workshop" di cta-band artikel; /kontak memakai CID yang sama. `site.js` (v=2) mengirim
GA4 `get_directions` untuk klik Google Maps dan `contact` (`telepon_*`) untuk `tel:`, di samping
`contact` WhatsApp dan `generate_lead` yang sudah ada. Laporan Sabtu membacanya lewat GA4 Data API
(`GA4_PROPERTY_ID`, `docs/SEO_LAPORAN.md`). `apply-partials.mjs` hanya mengenali LF — salinan kerja
Windows (CRLF) harus diubah ke LF dulu.

Masih terbuka (butuh CMS/pemilik): slug cacat & judul/meta artikel lama (daftar di laporan audit,
lihat juga laporan SEO mingguan), artikel tipis < 250 kata, sampul hotlink 404
(`harga-bahan-baku-naik-semua-per-mei-2026`), kanibalisasi neon box/huruf timbul, kolom `updated_at`
untuk lastmod, nama bisnis seragam dengan Google Business Profile, og:image halaman non-artikel.
Uji lokal: `cd landing && npx wrangler@4.87.0 pages dev . --port 8799` (jalankan DARI `landing/`,
kalau tidak Functions tidak termuat).

## GSC Coverage Validation

File laporan:

- `C:/Users/Lacos.Adv/Downloads/lacosindonesia.com-Coverage-Validation-2026-06-01.zip`

Issue:

- `Halaman alternatif dengan tag kanonis yang tepat`

URL di laporan:

- `https://lacosindonesia.com/pcs`
- `https://lacosindonesia.com/shop`
- `https://www.lacosindonesia.com/`
- `https://lacosindonesia.com/kontak`
- URL unit mojibake square-meter variant
- `https://lacosindonesia.com/media`

Fix yang sudah live:

- `www.lacosindonesia.com` redirect 301 ke apex `https://lacosindonesia.com/`
- URL unit salah seperti `/pcs`, square-meter variants, dan mojibake variants redirect 301 ke homepage.
- `/shop`, `/kontak`, `/media`, dan `/media/:slug` punya canonical self.
- Response penting diberi `X-Robots-Tag: index, follow`.
- Googlebot mendapat prerender HTML unik untuk `/media`, `/shop`, `/kontak`, dan artikel media.

## GSC Coverage Drilldown

File laporan:

- `C:/Users/Lacos.Adv/Downloads/lacosindonesia.com-Coverage-Drilldown-2026-06-01.zip`

Issue:

- `Di-crawl - saat ini tidak diindeks`

URL di laporan:

- `https://lacosindonesia.com/media/jasa-neon-box-madiun-murah-dan-berkualitas`

Tanggal crawl Google:

- `2026-05-31`

Analisis:

- Ini bukan masalah canonical seperti laporan `/media` sebelumnya.
- Google sudah crawl URL artikel, tetapi belum memilih untuk memasukkannya ke index.
- Live Googlebot response sudah 200, canonical self, dan `index, follow`.
- Ada masalah kecil pada title prerender: brand suffix dobel, karena CMS `meta_title` sudah berisi `LACOS Indonesia`, lalu frontend menambahkan suffix lagi.

Fix 2026-06-01:

- `landing/functions/[[catchall]].js`: tambah `withBrandSuffix()` dan pakai di `renderArticle()`.
- `landing/index.html`: tambah `_withBrandSuffix()` dan pakai di `openArticle()`.
- Deploy ke Cloudflare Pages project `lacos-landing`.
- Tambah 404/noindex untuk path yang tidak dikenal agar URL palsu tidak fallback menjadi SPA homepage 200.
- `/media/:slug` yang tidak ada sekarang 404/noindex, bukan canonical self palsu.

Verifikasi live setelah deploy:

- URL artikel status `200`.
- Googlebot title sekarang tidak lagi punya suffix dobel. Live title: `Jasa Neon Box Madiun Berkualitas` plus brand `LACOS Indonesia` dari CMS.
- Canonical: `https://lacosindonesia.com/media/jasa-neon-box-madiun-murah-dan-berkualitas`.
- Header: `X-Robots-Tag: index, follow`.
- Header: `X-Prerendered: article`.
- H1: `Jasa Neon Box Madiun Murah dan Berkualitas untuk Semua Jenis Usaha`.
- `https://lacosindonesia.com/random-404-test` live 404 + `X-Robots-Tag: noindex, nofollow`.
- `https://lacosindonesia.com/media/nonexistent-slug-test` live 404 + `X-Robots-Tag: noindex, nofollow`.

Next action di Google Search Console:

- URL Inspection untuk URL artikel.
- Klik `Test live URL`.
- Jika hasil live hijau dan indexing allowed yes, klik `Request Indexing`.
- Untuk issue bucket `Di-crawl - saat ini tidak diindeks`, jangan tunggu validasi massal saja; dorong manual URL yang penting.

## Pending Manual Request Indexing

User melampaui kuota harian Request Indexing sebelum URL berikut sempat diminta:

- `https://lacosindonesia.com/media/neon-box-papan-nama-madiun`
- `https://lacosindonesia.com/media/vandel-custom-premium-jadi-pilihan-favorit-untuk-wisuda-dan-event-penghargaan`
- `https://lacosindonesia.com/media/custom-neon-box-jadi-tren-branding-modern-untuk-umkm-hingga-cafe-kekinian`
- `https://lacosindonesia.com/media/harga-bahan-baku-naik-semua-per-mei-2026`

Live check:

- Semua URL status `200`.
- Semua canonical self.
- Semua `X-Robots-Tag: index, follow`.
- Semua `X-Prerendered: article`.
- Semua sudah ada di `https://lacosindonesia.com/sitemap.xml`.

Prioritas request berikutnya saat kuota reset:

1. `neon-box-papan-nama-madiun`
2. `custom-neon-box-jadi-tren-branding-modern-untuk-umkm-hingga-cafe-kekinian`
3. `harga-bahan-baku-naik-semua-per-mei-2026`
4. `vandel-custom-premium-jadi-pilihan-favorit-untuk-wisuda-dan-event-penghargaan`

Catatan:

- `custom-neon-box...` punya spasi ganda di title/H1 dari data CMS.
- Artikel neon box berpotensi keyword cannibalization dengan artikel neon box lain; jika tetap sulit index, perkuat atau gabungkan topik.

## Homepage Headline Update

Update 2026-06-01:

- H1 homepage diganti dari `Industrial Creative Maker.` menjadi `Branding Dimulai dari yang Dilihat`.
- Hero subheadline diganti menjadi copy humanis yang tetap membawa keyword: `Membantu bisnis tampil lebih profesional... mulai dari neon box, papan nama toko, hingga huruf timbul.`
- Homepage meta description, OG description, Twitter description, dan route meta diselaraskan dengan subheadline baru.

Verifikasi live:

- Homepage status `200`.
- Canonical `https://lacosindonesia.com/`.
- `X-Robots-Tag: index, follow`.
- Title tetap `LACOS Advertising Madiun | Jasa Neon Box, Papan Nama Toko & Huruf Timbul`.
- H1 live `Branding Dimulai dari yang Dilihat`.
- H1 hero size diturunkan 10px di seluruh range responsive menjadi `clamp(50px, calc(8vw - 10px), 120px)`.
- H1 hero line-height diketatkan ke `0.94` agar spacing heading tidak terasa renggang setelah font diturunkan.
- Mobile hero buttons dibuat satu baris dengan `flex-wrap: nowrap` dan tombol lebih compact.

## Portfolio Brand Query Behavior

Update 2026-06-01:

- `landing/functions/[[catchall]].js` sekarang validasi `?brand=` pada `/portfolio`.
- Brand valid yang punya item, contoh `?brand=mixue`, tetap `200`.
- Brand kosong atau tidak punya item, contoh `?brand=test` dan `?brand=`, sekarang `404` + `X-Robots-Tag: noindex, nofollow`.
- Tujuannya mencegah query asal menjadi thin/duplicate portfolio page yang indexable.
- Brand logo marquee tetap mengambil logo dari CMS `public/brand-logos`, tetapi logo hanya clickable jika slug tersebut dipakai oleh item portfolio published (`portfolio.brand_slugs`).
- Contoh: `mixue` clickable dan `200`; `gudang-garam` saat ini logo CMS ada tapi belum ada portfolio item, jadi tidak dibuat clickable dan direct URL `404/noindex`.

## Browser Direct Article Route

Update 2026-06-02:

- Google sudah mengindeks artikel `jasa-papan-nama-madiun-murah-dan-berkualitas`, tetapi klik dari hasil Google membuka browser biasa yang menerima SPA shell.
- Root cause: `initPageFromUrl()` sebelumnya auto-run terlalu awal sebelum `API`, `mediaData`, dan dependency artikel selesai dideklarasikan.
- Fix di `landing/index.html`:
  - `initPageFromUrl()` diubah menjadi function biasa, tidak auto-run di tengah script.
  - Pemanggilan `initPageFromUrl()` dipindah ke blok `INIT` setelah `API`, `mediaData`, `openArticle()`, dan loader siap.
  - Direct article route memanggil `openArticle(slug, 'replace')`.
  - `popstate` memanggil `openArticle(slug, 'none')` supaya back/forward tidak menambah history entry baru.
- Syntax check inline scripts lolos.
- Live source sudah memuat `initPageFromUrl();`, `openArticle(articleMatch[1], 'replace')`, dan `openArticle(slug, 'none')`.
- Googlebot article prerender tetap `200`, canonical self, `index, follow`.
- Catatan verifikasi: Chrome/Edge headless di shell lokal langsung exit sebelum CDP target terbuka, jadi runtime DOM browser tidak bisa diverifikasi otomatis dari shell.

## GitHub Auto Deploy

Update 2026-06-02:

- Repo GitHub `https://github.com/lacosmadiun-gif/lacos-app` sekarang menjadi source of truth untuk landing page.
- Cloudflare Pages project `lacos-landing` sudah `Git Provider: Yes`.
- Production branch: `main`.
- File landing live disinkronkan ke repo `lacos-app/landing/`.
- Commit landing SEO/browser-route fix sudah dipush:
  - `845cb99 fix: stabilize landing SEO routes`
- Cloudflare Pages auto deploy sudah terverifikasi:
  - Deployment `https://9bf94a5d.lacos-landing.pages.dev`
  - Environment `Production`
  - Branch `main`
  - Source `845cb99`

Workflow baru:

1. Edit file di `lacos-app/landing/`.
2. Jalankan syntax check untuk `landing/index.html` dan `landing/functions/[[catchall]].js`.
3. Commit perubahan landing dan dokumentasi relevan.
4. Push ke `origin main`.
5. Cloudflare Pages otomatis deploy ke `lacos-landing`.
6. Verifikasi live `https://lacosindonesia.com`.

Jangan gunakan manual `wrangler pages deploy . --project-name lacos-landing` untuk landing kecuali emergency. Manual deploy bisa membuat production berbeda dari GitHub dan membuat session berikutnya mengejar state yang salah. Jika manual deploy terpaksa dilakukan, commit dan push state yang sama segera setelahnya.

## Service Page Rewrite from WhatsApp Insights

Update 2026-06-30:

- Rewrote three landing service pages from aggregated/anonymized WhatsApp export insights, without storing raw chat files in the repo:
  - `landing/layanan/neon-box.html`
  - `landing/layanan/huruf-timbul.html`
  - `landing/layanan/akrilik.html`
- Main intent patterns used:
  - price/DP/payment flow
  - size, layout, and proportion questions
  - material choices and thickness
  - install vs self-install
  - lead time and pickup questions
  - service/repair for dim or dead neon box lights
- Content changes:
  - More specific titles, meta descriptions, OG descriptions, and Service JSON-LD descriptions.
  - Added `Panduan Order` sections to reduce generic copy and answer what customers need to send before asking for a quote.
  - Replaced generic FAQs with questions based on real customer language, such as neon box per-unit vs per-meter pricing, DP/pelunasan, huruf timbul spons vs akrilik, file format, cutting-only akrilik, and outdoor sticker handling.
- Follow-up geo targeting:
  - Service page hero copy was expanded from only `Madiun` to `Madiun & Sekitarnya`.
  - Service JSON-LD `areaServed` now includes Madiun, Magetan, Ngawi, Ponorogo, Pacitan, and Jawa Timur.
  - Keep `Madiun` as the primary title/meta anchor; use Karesidenan Madiun and Jawa Timur as supporting coverage unless there are enough project-specific area pages later.
- Raw WhatsApp exports stayed outside the repo under the user's Downloads folder and should not be committed.
