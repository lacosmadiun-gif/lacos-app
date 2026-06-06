# Lacos App

Monorepo for LACOS Indonesia:

- Public landing website
- Desktop webapp
- Cloudflare Worker API
- Supabase-backed database workflows
- Quasar/Capacitor mobile app

## Start Here

For any agent or developer, root documentation is the entrypoint:

1. `AGENTS.md` - agent rules, safety rules, deployment rules
2. `PROJECT_CONTEXT.md` - architecture, routes, workflows, gotchas
3. `PROJECT_STATE.md` - latest known state and cleanup status
4. `WEBAPP_PROOF_OF_STATE.md` - local advanced webapp proof of state
5. `memory/MEMORY.md` - detailed module documentation index

Do not assume `memory/` has been read. Root docs must be enough to prevent the next session from making dangerous deploy or cleanup decisions.

## Folder Map

| Folder | Purpose | Deploy Target |
|---|---|---|
| `landing/` | Public website and SEO/article routes | Cloudflare Pages `lacos-landing` |
| `frontend/` | Desktop webapp | Cloudflare Pages `database-app-csk` |
| `worker/` | Cloudflare Worker API | Worker `db-app-worker` |
| `mobile/` | Quasar + Capacitor mobile app | Android build / mobile dev |
| `supabase/` | Supabase config, production-aligned migration history, local seed | DB workflow; seed is local only |
| `memory/` | Detailed notes and audits | Documentation |
| `scripts/` | Local helper scripts | Local tooling |
| `_redirects` | Cloudflare Pages fallback rewrite | Keeps webapp root working if Pages publishes repo root |

## Production Map

| System | URL / Name |
|---|---|
| Landing | `https://lacosindonesia.com` |
| Landing Pages project | `lacos-landing` |
| Desktop webapp | `https://app.lacosindonesia.com` |
| Webapp Pages project | `database-app-csk` |
| Worker | `https://db-app-worker.lacosmadiun.workers.dev` |
| Supabase | `bliujbwzqyhiedqmcdnl.supabase.co` |
| GitHub repo | `https://github.com/lacosmadiun-gif/lacos-app` |

## Current Important State

- Landing is now GitHub-connected. Push to `main` triggers Cloudflare Pages auto deploy for `lacos-landing`.
- Desktop webapp is also GitHub-connected. Push to `main` triggers Cloudflare Pages auto deploy for `database-app-csk`.
- Manual Wrangler deploy for Pages projects should only be used in emergencies.
- Desktop webapp local source is advanced and not safe to deploy alone.
- Worker and DB schema must be checked before promoting advanced webapp frontend.
- Worker is not Git-auto-deployed yet; deploy Worker manually with Wrangler.
- Mobile project is currently pending; do not include `mobile/` in cleanup unless it is explicitly resumed.
- `supabase/migrations/` is now aligned with the linked production migration history.
- `supabase/seed.sql` and `supabase/local-only-migrations/` are local-dev assets, not production migrations.
- Production DB delta for the advanced webapp was applied and tracked as `supabase/migrations/20260602072327_production_webapp_advanced_delta.sql`; review `PROJECT_STATE.md` before any future DB push.
- Local `npx.cmd supabase db reset` passes on `main` after adding the pre-history baseline, advanced Worker compatibility migration, and RLS hardening migration.
- Production RLS hardening has been applied for backend-owned public tables; browser Supabase roles no longer need direct table access for the current Worker-backed app path.
- Production DB cleanup has removed duplicate task/deadline indexes, fixed `update_updated_at_column` function search path, fixed finance RLS initplan policies, and cleared SQL advisor warnings. The remaining linked advisor warning is `auth_leaked_password_protection`, handled in Supabase Auth settings.
- Current cleanup work is documented in `PROJECT_STATE.md` and `memory/repo_cleanup_audit.md`.

## Local Dev

### Prerequisites

- **Docker Desktop** — harus running sebelum mulai
- **Node.js** — untuk npx
- **wrangler** — sudah ada jika pernah deploy worker (`npm i -g wrangler`)
- **supabase CLI** — `npm i -g supabase` atau via npx

Jika Docker Desktop error saat start (dockerInference socket error):

```powershell
# Kill semua proses Docker lalu hapus stale socket
Get-Process | Where-Object { $_.Name -like "*docker*" } | Stop-Process -Force
Remove-Item "$env:LOCALAPPDATA\Docker\run" -Recurse -Force -ErrorAction SilentlyContinue
# Buka Docker Desktop lagi
Start-Process "C:\Program Files\Docker\Docker\Docker Desktop.exe"
```

### Jalankan Local Dev (3 terminal terpisah)

```powershell
# Terminal 1 — Supabase local (dari root repo)
npx supabase start
# Jika ada migration baru yang belum diapply:
npx supabase db push --local

# Terminal 2 — Worker (dari folder worker/)
cd worker
npx wrangler dev --port 8787

# Terminal 3 — Frontend (dari folder frontend/)
cd frontend
npx serve . -p 3000
```

Buka **http://localhost:3000** di browser.

### Local URLs

| Service | URL |
|---|---|
| Frontend | `http://localhost:3000` |
| Worker API | `http://localhost:8787` |
| Supabase REST | `http://127.0.0.1:54321` |
| Supabase Studio | `http://127.0.0.1:54323` |

### Login

```
Email    : admin@local.test
Password : password123
```

User ini punya role `admin` (akses penuh). Data dari `supabase/seed.sql` — ada dummy orders, materials, customers, dan 3 bulan data audit.

### Catatan Penting

- **Session hilang** jika wrangler dev di-restart — logout dan login ulang di browser
- **CORS** — frontend di port 3000 sudah diwhitelist di worker. Port lain perlu ditambah ke `worker/index.js` di `getAllowedOrigin()`
- **`supabase db reset`** — apply ulang semua migrations + seed dari awal (data lokal hilang)
- **`supabase db push --local`** — apply hanya migration baru tanpa reset data
- Supabase containers persist setelah Docker Desktop restart, tidak perlu `supabase start` ulang jika container masih ada

## Deploy

Pages normal deploy for `frontend/` and `landing/`:

```powershell
git add frontend/<changed-files> landing/<changed-files> AGENTS.md README.md PROJECT_CONTEXT.md PROJECT_STATE.md memory/<relevant-docs>
git commit -m "..."
git push origin main
```

Cloudflare deploys `database-app-csk` and `lacos-landing` automatically after the push.

The `database-app-csk` Pages project should publish `frontend/`. Root `_redirects` rewrites repo-root publishes to `frontend/index.html` as a safety guard; Worker deploys still run from `worker/`.

Worker deploy:

```powershell
cd worker
npm install
wrangler deploy
```

Manual `wrangler pages deploy` for webapp or landing is emergency-only. If manual deploy is used, commit and push the same source state immediately afterward.

## Repo Hygiene

The repo is currently clean, but cleanup and deploy work should stay topic-based. Do not use:

```powershell
git add .
```

Use explicit paths or `git add -p`, keep cleanup separate from behavior changes, and read `PROJECT_STATE.md` before deploy or DB work.
