# Laporan SEO mingguan

Tiap **Sabtu ±08.17 WIB** workflow `.github/workflows/seo-mingguan.yml` menjalankan
`scripts/seo/laporan-mingguan.mjs` dan membuat GitHub Issue berlabel `laporan-seo` di repo ini.
Pemilik repo di-mention di issue, jadi GitHub mengirim email. Laporan minggu sebelumnya ditutup
otomatis (tetap bisa dibaca di tab Issues → Closed). Jalankan kapan saja: tab **Actions → Laporan
SEO → Run workflow** (kalau laporan minggu itu sudah ada, skrip berhenti tanpa membuat dobel).

**Versi PDF (sejak 25 Nov 2026):** sesudah issue dibuat, `scripts/seo/laporan-pdf.mjs` mencetak laporan
yang sama ke PDF A4 (Chrome bawaan runner) → Google Drive folder **Laporan SEO Lacos** (secret
`RCLONE_DRIVE_TOKEN` yang sama dengan backup) + artefak run 90 hari, lalu issue diberi komentar
tautannya. Run uji (`uji` = true) menaruh PDF di `Laporan SEO Lacos/uji/` dan tidak membuat issue.

**Crawl:** bagian kesehatan teknis memakai `scripts/seo/crawl.mjs` — semua URL sitemap diambil sebagai
Googlebot + setiap tautan internal di halaman-halaman itu diperiksa (tautan rusak 4xx/5xx beserta
halaman asalnya). Agent cloud penjaga harian menjalankan crawl yang sama setiap pagi
(`memory/otomasi_jadwal.md`). Lokal: `node scripts/seo/crawl.mjs` (atau `--json`).

## Isi laporan

| Bagian | Sumber | Status |
|---|---|---|
| Postingan minggu itu, hari yang tidak terbit | API publik `/public/articles` | jalan |
| Konversi: petunjuk arah, WhatsApp/telepon, form — total & dari Google | Google Analytics 4 Data API | tersambung 25 Nov 2026 (properti 404215952) |
| Klik, tayangan, CTR, posisi vs minggu lalu; kueri & halaman teratas; kueri posisi 8–20; posisi kata kunci target (`worker/modules/seo-keywords.js`); status indeks artikel baru | Google Search Console API | tersambung 25 Nov 2026 |
| Kesehatan teknis semua URL sitemap (status, noindex, canonical, title, description, H1, JSON-LD) + tautan internal rusak | `scripts/seo/crawl.mjs`, diambil sebagai Googlebot | jalan |
| Kecepatan HP (PageSpeed Insights) beranda, `/layanan/neon-box`, artikel terbaru | PageSpeed Insights API | tersambung 25 Nov 2026 |
| Daftar yang perlu dilakukan | aturan dari temuan di atas | jalan |

Data Search Console baru lengkap ±3 hari kemudian, jadi bagian itu memakai 7 hari yang berakhir
3 hari sebelum laporan.

## Akses Google — tanpa kunci (sudah dipasang 25 Nov 2026)

Tidak ada kunci JSON atau API key yang disimpan di mana pun. GitHub Actions masuk ke Google lewat
**Workload Identity Federation**:

| | Nilai |
|---|---|
| Akun Google pemilik | lacosmadiun@gmail.com |
| Project Google Cloud | `lacos-seo-laporan` (nomor 505805025039, tanpa organisasi) |
| API aktif | Search Console, PageSpeed Insights, Analytics Data, IAM Credentials, Security Token Service, IAM |
| Service account | `laporan-seo@lacos-seo-laporan.iam.gserviceaccount.com` — tanpa peran project |
| Pool / provider | `github` / `lacos-app`, issuer `https://token.actions.githubusercontent.com`, syarat `assertion.repository == 'lacosmadiun-gif/lacos-app'` |
| Izin impersonasi | Workload Identity User untuk `principalSet://…/attribute.repository/lacosmadiun-gif/lacos-app` |
| Search Console | service account = pengguna **Penuh** di `sc-domain:lacosindonesia.com` (skrip hanya scope baca) |

Workflow memakai `google-github-actions/auth@v2` → token sementara 30 menit (scope Search Console baca,
Analytics baca, openid) → `GOOGLE_ACCESS_TOKEN`. PageSpeed memakai token yang sama (kuota project, bukan
kuota anonim); `PSI_API_KEY` opsional. Mencabut akses: hapus pengguna di Search Console, atau nonaktifkan
pool `github` di Google Cloud → IAM → Workload Identity Federation. Repo/fork lain tidak bisa memakainya
(syarat provider).

Cadangan (tidak dipakai): skrip masih menerima secret `GSC_SERVICE_ACCOUNT` berisi JSON kunci.

## Konversi: datang ke workshop & kontak (Google Analytics 4)

Tujuan artikel = pembaca **datang ke workshop** atau **menghubungi**. Situs mengirim event GA4
(`landing/assets/v2/site.js`): `get_directions` (klik petunjuk arah Google Maps — alamat di menu &
footer, kotak "Mau lihat contoh bahan…" di akhir tiap artikel, tombol di bawah artikel, /kontak),
`contact` (klik WhatsApp / telepon), `generate_lead` (form konsultasi). Laporan Sabtu menghitungnya
per minggu, total dan yang datang dari Google, plus halaman pertama yang mereka buka.

Sudah tersambung (25 Nov 2026): properti GA4 **Lacos Advertising** (ID `404215952`, aliran web
lacosindonesia.com), service account = **Pengakses lihat saja**, ID properti ditulis di workflow
(`GA4_PROPERTY_ID_BAWAAN`; variable `GA4_PROPERTY_ID` bisa menimpanya). `contact` dan `generate_lead`
sudah peristiwa utama (bersama `qualify_lead`). `get_directions` baru dikirim sejak 25 Nov — begitu
muncul di **Admin → Peristiwa → Peristiwa terbaru** (±24 jam), klik bintangnya supaya ikut jadi
peristiwa utama. Laporan menghitung jumlah event-nya dengan atau tanpa bintang.

Kunjungan yang benar-benar sampai ke lokasi paling akurat dilihat di **Google Business Profile →
Performa** (permintaan rute, panggilan, klik situs) — angka itu belum bisa dibaca otomatis.

Properti Search Console ditebak otomatis (`sc-domain:lacosindonesia.com`, lalu
`https://lacosindonesia.com/`); properti lain bisa dipaksa lewat **Variables → `GSC_SITE_URL`**.

## Uji lokal

```sh
DRY_RUN=1 node scripts/seo/laporan-mingguan.mjs        # cetak laporan tanpa data Google, tidak membuat issue
node --test scripts/seo/laporan-mingguan.test.mjs      # tes tanpa jaringan
```
