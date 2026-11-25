# Laporan SEO mingguan

Tiap **Sabtu ±08.17 WIB** workflow `.github/workflows/seo-mingguan.yml` menjalankan
`scripts/seo/laporan-mingguan.mjs` dan membuat GitHub Issue berlabel `laporan-seo` di repo ini.
Pemilik repo di-mention di issue, jadi GitHub mengirim email. Laporan minggu sebelumnya ditutup
otomatis (tetap bisa dibaca di tab Issues → Closed). Jalankan kapan saja: tab **Actions → Laporan
SEO → Run workflow** (kalau laporan minggu itu sudah ada, skrip berhenti tanpa membuat dobel).

## Isi laporan

| Bagian | Sumber | Butuh |
|---|---|---|
| Postingan minggu itu, hari yang tidak terbit | API publik `/public/articles` | — |
| Kesehatan teknis semua URL sitemap (status, noindex, canonical, title, description, H1, JSON-LD) | diambil sebagai Googlebot | — |
| Kecepatan HP (PageSpeed Insights) beranda, `/layanan/neon-box`, artikel terbaru | API PageSpeed | `PSI_API_KEY` (tanpa kunci, kuota anonim Google sering habis) |
| Klik, tayangan, CTR, posisi vs minggu lalu; kueri & halaman teratas; kueri posisi 8–20; posisi kata kunci target (`worker/modules/seo-keywords.js`); status indeks artikel baru | Google Search Console API | `GSC_SERVICE_ACCOUNT` |
| Daftar yang perlu dilakukan | aturan dari temuan di atas | — |

Data Search Console baru lengkap ±3 hari kemudian, jadi bagian itu memakai 7 hari yang berakhir
3 hari sebelum laporan.

## Menyambungkan Google Search Console dan PageSpeed (sekali, ±10 menit)

Dilakukan pemilik akun Google yang memegang properti Search Console lacosindonesia.com.

1. Buka https://console.cloud.google.com → buat project baru, mis. `lacos-seo`.
2. **APIs & Services → Library** → aktifkan **Google Search Console API** dan **PageSpeed Insights API**.
3. **APIs & Services → Credentials → Create credentials → Service account** → nama `laporan-seo` →
   selesai tanpa peran. Buka service account itu → tab **Keys → Add key → Create new key → JSON**.
   Sebuah file `.json` terunduh — ini kunci rahasia, jangan dikirim lewat chat atau di-commit.
4. Salin alamat email service account (bentuknya `laporan-seo@lacos-seo.iam.gserviceaccount.com`).
   Buka https://search.google.com/search-console → properti lacosindonesia.com → **Setelan →
   Pengguna dan izin → Tambahkan pengguna** → tempel email itu → izin **Penuh**. Skrip hanya memakai
   scope baca (`webmasters.readonly`), jadi tidak bisa mengubah apa pun.
5. Kembali ke Google Cloud → **Credentials → Create credentials → API key** → **Edit API key →
   API restrictions → Restrict key → PageSpeed Insights API** → simpan, salin kuncinya.
6. Di GitHub repo `lacos-app` → **Settings → Secrets and variables → Actions → New repository secret**:
   - `GSC_SERVICE_ACCOUNT` = seluruh isi file `.json` dari langkah 3
   - `PSI_API_KEY` = kunci dari langkah 5
7. **Actions → Laporan SEO → Run workflow**. Issue baru muncul di tab Issues dalam ±3 menit.

Properti Search Console ditebak otomatis (`sc-domain:lacosindonesia.com`, lalu
`https://lacosindonesia.com/`). Kalau keduanya ditolak, laporan menulis penyebabnya; properti lain bisa
dipaksa lewat **Variables → `GSC_SITE_URL`**.

## Uji lokal

```sh
DRY_RUN=1 node scripts/seo/laporan-mingguan.mjs        # cetak laporan, tidak membuat issue
node --test scripts/seo/laporan-mingguan.test.mjs      # tes tanpa jaringan
```
