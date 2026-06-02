# Deploy Workflow — Debug First, Deploy Last

Kalau webapp kelihatan broken di prod (fitur hilang, tampilan awal, modul tidak ada):
**Tanya dulu: "Lokal oke? Sudah deploy belum?"** — sebelum mulai debug syntax, HTML structure, module files, dll.

**Why:** Session 13 — buang banyak token ngecek JS syntax, div count, module files, padahal masalahnya cuma deployed version lama yang belum di-update.

**How to apply:** Deployed version ≠ local file. Selalu konfirmasi state deploy sebelum investigasi lebih jauh.

**Worker deploy**: Sejak session 16, worker pakai `opentype.js` npm package. Sebelum `wrangler deploy`, pastikan `npm install` sudah dijalankan di `worker/` kalau baru clone atau ada dependency baru.

## Urutan Deploy

```powershell
# 1. Worker dulu (kalau ada perubahan worker/)
cd worker ; npm install ; wrangler deploy

# 2. Frontend webapp
cd frontend ; wrangler pages deploy . --project-name database-app-csk

```

**Jangan skip `npm install` di worker** — opentype.js bundled via npm, bukan CDN.

## Landing Page Deploy - GitHub Auto Deploy

Mulai 2026-06-02, `lacos-landing` sudah connect ke GitHub repo:

- Repo: `https://github.com/lacosmadiun-gif/lacos-app`
- Branch production: `main`
- Source folder yang relevan: `landing/`
- Cloudflare Pages project: `lacos-landing`
- Domain: `https://lacosindonesia.com`

Workflow normal untuk landing sekarang:

```powershell
cd "D:\Lacos WebApp - Codex\lacos-app"
git add -- landing/index.html landing/functions/[[catchall]].js memory
git commit -m "..."
git push origin main
```

Cloudflare Pages otomatis deploy setelah push ke `main`. Verifikasi dengan:

```powershell
wrangler pages deployment list --project-name lacos-landing
```

Deploy otomatis pertama yang diverifikasi:

- Commit: `845cb99 fix: stabilize landing SEO routes`
- Deployment: `https://9bf94a5d.lacos-landing.pages.dev`
- Environment: Production
- Branch: `main`
- Source: `845cb99`

Jangan pakai manual `wrangler pages deploy . --project-name lacos-landing` untuk landing kecuali emergency. Manual deploy bisa membuat production berbeda dari GitHub. Kalau terpaksa manual deploy, commit dan push file yang sama segera setelahnya agar Git tetap menjadi source of truth.
