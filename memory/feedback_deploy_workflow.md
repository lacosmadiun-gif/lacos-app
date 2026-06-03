# Deploy Workflow — Debug First, Deploy Last

Kalau webapp kelihatan broken di prod (fitur hilang, tampilan awal, modul tidak ada):
**Tanya dulu: "Lokal oke? Sudah deploy belum?"** — sebelum mulai debug syntax, HTML structure, module files, dll.

**Why:** Session 13 — buang banyak token ngecek JS syntax, div count, module files, padahal masalahnya cuma deployed version lama yang belum di-update.

**How to apply:** Deployed version ≠ local file. Selalu konfirmasi state deploy sebelum investigasi lebih jauh.

**Worker deploy**: Sejak session 16, worker pakai `opentype.js` npm package. Sebelum `wrangler deploy`, pastikan `npm install` sudah dijalankan di `worker/` kalau baru clone atau ada dependency baru.

## Urutan Promote Advanced Webapp

```powershell
# 1. Worker dulu kalau ada perubahan worker/
cd worker ; npm install ; wrangler deploy

# 2. Frontend webapp via GitHub auto deploy
cd ..
git add -- frontend/<changed-files> memory/<relevant-docs>
git commit -m "..."
git push origin main
```

**Jangan skip `npm install` di worker** — opentype.js bundled via npm, bukan CDN.

## Pages Deploy - GitHub Auto Deploy

Mulai 2026-06-02, Pages projects berikut sudah connect ke GitHub repo:

- Repo: `https://github.com/lacosmadiun-gif/lacos-app`
- Branch production: `main`
- Cloudflare Pages project `lacos-landing`
  - Source folder relevan: `landing/`
  - Domain: `https://lacosindonesia.com`
- Cloudflare Pages project `database-app-csk`
  - Source folder relevan: `frontend/`
  - Domain: `https://app.lacosindonesia.com`

Workflow normal untuk landing/webapp frontend sekarang:

```powershell
cd "D:\Lacos WebApp - Codex\lacos-app"
git add -- landing/<changed-files> frontend/<changed-files> memory/<relevant-docs>
git commit -m "..."
git push origin main
```

Cloudflare Pages otomatis deploy setelah push ke `main`. Verifikasi dengan:

```powershell
wrangler pages deployment list --project-name lacos-landing
wrangler pages deployment list --project-name database-app-csk
```

Deploy otomatis pertama yang diverifikasi:

- Commit: `845cb99 fix: stabilize landing SEO routes`
- Deployment: `https://9bf94a5d.lacos-landing.pages.dev`
- Environment: Production
- Branch: `main`
- Source: `845cb99`

Deploy otomatis webapp yang diverifikasi:

- Project: `database-app-csk`
- Git Provider: `Yes`
- Latest production deployment observed: branch `main`, source `4329af2`
- Previous production deployment observed: branch `main`, source `845cb99`

Jangan pakai manual `wrangler pages deploy` untuk `lacos-landing` atau `database-app-csk` kecuali emergency. Manual deploy bisa membuat production berbeda dari GitHub. Kalau terpaksa manual deploy, commit dan push file yang sama segera setelahnya agar Git tetap menjadi source of truth.

## Build Watch Paths (Cloudflare Pages)

Dikonfigurasi 2026-06-03 agar setiap project hanya trigger deploy kalau folder relevannya yang berubah:

| Project | Build watch path |
|---|---|
| `database-app-csk` | `frontend/**` |
| `lacos-landing` | `landing/**` |

Tanpa ini, semua project deploy setiap kali ada push ke `main` meski file yang berubah tidak relevan. Konfigurasikan di: Cloudflare Pages → project → Settings → Build → Build watch paths.

Catatan: Worker `db-app-worker` belum ikut workflow GitHub auto deploy. Perubahan `worker/` masih deploy manual:

```powershell
cd worker
npm install
wrangler deploy
```
