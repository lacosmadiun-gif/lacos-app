# Lacos CMS

Frontend statis untuk `cms.lacosindonesia.com` — tempat tim mengelola **konten** situs
lacosindonesia.com: Portofolio, Artikel, Media Library, serta media beranda (hero video/poster)
dan logo klien. Semua data dan sesi berasal dari Worker ERP di `api.lacosindonesia.com`;
CMS tidak punya database sendiri.

Yang **tidak** pindah ke sini (tetap di ERP): font neon (kalibrasi harga simulator), foto produk,
katalog & harga, template PDF, leads (di CRM). Rencana lengkap: `docs/CMS_SPLIT_PLAN.md`.

## Isi folder

| File | Asal (berkas ERP aslinya dihapus 2026-10-08 — lihat riwayat git) |
|---|---|
| `index.html` | shell CMS + markup halaman/modal yang disalin dari `frontend/index.html` |
| `app.js` | runtime: `api()`, auth + Bearer fallback, izin, `toast`, modal, `showConfirm`, tema, router hash |
| `media-utils.js` | port `frontend/modules/core/media-utils.js` |
| `pages/media.js` | port bagian Media Library dari `frontend/modules/pages/media.js` |
| `pages/portfolio.js` | port `pages/portfolio.js` |
| `pages/blog.js` | port `pages/blog.js` |
| `pages/site.js` | port `pages/hero-media-settings.js` + `pages/brand-logos.js` + picker hero |
| `styles.css` | dasar & kerangka CMS + **salinan CSS komponen ERP** + penyesuaian CMS |
| `tokens.css` | HASIL GENERATE dari `frontend/styles/_tokens.css` — jangan diedit |

Perbedaan dari kode ERP ditandai komentar `CMS:` supaya port mudah dibandingkan dengan aslinya.
Yang diganti: custom select ERP → `<select>` native, datepicker + dial jam → `<input type="date">`
dan `<input type="time">`, objek `cfg` → `SITE`, scroll `.content` → `window`.

Router: `#portofolio`, `#artikel`, `#media`, `#situs`.

## Akses

Login memakai akun ERP. Cookie sesi milik `api.lacosindonesia.com` dan *same-site* dengan
`cms.lacosindonesia.com`, jadi login di salah satu app (ERP/CRM/CMS) berlaku di semuanya — begitu
juga **Keluar**. Gerbang aplikasi = izin `marketing` (sama dengan menu Portofolio/Blog/Media lama di ERP);
akun tanpa izin itu melihat layar "tidak punya izin".

> Sejak 2026-10-08 Worker juga menegakkan izin `marketing` untuk menulis portfolio, artikel, logo
> klien, dan AI (403 tanpa izin). Media dan pengaturan situs masih cukup login karena dipakai ERP.

Login dari `*.pages.dev` (preview) gagal CORS — normal. Pakai domain kustom.

## Design system ERP

Sesudah token ERP berubah:

```sh
node cms/tools/sync-erp-tokens.mjs
node cms/tools/sync-erp-tokens.mjs --check
```

CSS komponen di `styles.css` bagian 2 adalah salinan aturan `frontend/assets/app.css` yang
selektornya dipakai CMS. Kalau tampilan komponen itu diubah di ERP dan CMS harus ikut, salin ulang
aturannya — jangan menulis versi sendiri.

**Jangan menulis atribut `style=` baru.** Bagian 4 `styles.css` berisi kelas `cms-*` yang
menggantikan 129 dari 145 `style=` sisa salinan ERP — tiap kelas berisi deklarasi persis sama dengan atribut
yang digantikannya (dibuktikan nol selisih computed style di 46 keadaan layar). Yang tetap inline
hanya `style="display:none"` yang di-toggle JS lewat `el.style.display` (state, bukan gaya) dan
nilai dinamis `${...}`. CI `cms.yml` menolak kalau jumlah `style="` naik dari 16.

## Uji

```sh
PW=$(npm root -g)/playwright node cms/tools/check-cms.cjs [folder-screenshot]
```

Seluruh `https://api.lacosindonesia.com/**` dicegat fixture — tidak ada request ke produksi.
Mencakup login/keluar, layar tanpa izin, CRUD portofolio, artikel terjadwal, upload/hapus media,
poster hero & logo, tema, serta 1440/390 px tanpa scroll samping.

Yang tetap wajib dicek manusia setelah deploy: login/refresh/logout di domain asli, upload R2
sungguhan, AI generate, auto-publish terjadwal (cron), Safari/iOS.

## Pengembangan lokal

Layani folder `cms/` secara statis, mis. `python3 -m http.server 8790 --directory cms`.

- Worker lokal di `localhost:8787` dipakai otomatis.
- `http://localhost:8790/?api=prod` memakai API produksi lewat token Bearer (cookie tidak ikut
  dari localhost). **Ini data asli** — hati-hati menyimpan/menghapus.

## Rilis

Deploy oleh `.github/workflows/cms.yml` (Direct Upload ke project Pages `lacos-cms`) untuk push ke
`main` yang menyentuh `cms/**`. Urutan pertama kali:

1. Worker dengan origin `https://cms.lacosindonesia.com` di allowlist CORS sudah live.
2. Project Pages `lacos-cms` (Direct Upload, production branch `main`) dibuat otomatis oleh langkah
   pertama job deploy bila belum ada — `wrangler pages project create` dengan secret repo.
3. Merge → Action "CMS Pages" → "Deployment complete".
4. Custom domain `cms.lacosindonesia.com` di project `lacos-cms`.
