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

# 3. Landing page (kalau ada perubahan landing/)
cd landing ; wrangler pages deploy . --project-name lacos-landing
```

**Jangan skip `npm install` di worker** — opentype.js bundled via npm, bukan CDN.
