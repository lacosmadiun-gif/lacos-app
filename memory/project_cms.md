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
- Gerbang = `hasPermission('marketing')`, subset `CHILD_IMPLIES_PARENT` ERP. **Hanya di klien.**
  Rute Worker konten (`/portfolio*`, `/articles*`, `/brand-logos*`, `/media/*`, `/ai/generate-*`,
  `/settings`) cuma menuntut login — celah lama, bukan akibat pemisahan. Rencana L12: gerbang
  `marketing` untuk *tulis* portfolio/articles/brand-logos/AI; jangan gerbang `/media/*` (dipakai
  Produk ERP) dan `/settings` (dipakai Settings ERP).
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

Fase 1: ERP **tidak diubah**, menu lama tetap jalan. Edit bersamaan ERP vs CMS = last-write-wins.
Fase 2 (setelah 1–2 minggu stabil): cabut menu konten dari ERP, ganti tautan "Buka CMS".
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
