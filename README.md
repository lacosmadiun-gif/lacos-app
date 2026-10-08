# Lacos App

Monorepo for LACOS Indonesia:

- Public landing website
- Responsive ERP webapp
- CRM workspace
- Cloudflare Worker API
- Supabase-backed database workflows

## Start Here

For any agent or developer, root documentation is the entrypoint:

1. `AGENTS.md` - agent rules, safety rules, deployment rules
2. `CLAUDE.md` - finance/HR accounting model, deploy procedure, CSS & migration guards
3. `PROJECT_CONTEXT.md` - architecture, routes, workflows, gotchas
4. `memory/MEMORY.md` - detailed module documentation index

Do not assume `memory/` has been read. Root docs must be enough to prevent the next session from making dangerous deploy or cleanup decisions.

## Folder Map

| Folder | Purpose | Deploy Target |
|---|---|---|
| `landing/` | Public website and SEO/article routes | Cloudflare Pages `lacos-landing` |
| `frontend/` | Desktop webapp | Cloudflare Pages `database-app-csk` |
| `crm/` | CRM Inbox, Pipeline, Campaign; ERP design system tokens | Cloudflare Pages `lacos-crm` |
| `cms/` | Content CMS: portfolio, articles, media library, homepage hero, client logos | Cloudflare Pages `lacos-cms` |
| `worker/` | Cloudflare Worker API | Worker `db-app-worker` |
| `supabase/` | Supabase config, production-aligned migration history, local seed | DB workflow; seed is local only |
| `memory/` | Detailed notes and audits | Documentation |
| `scripts/` | Local helper scripts | Local tooling |
| `_redirects` | Cloudflare Pages fallback rewrite | Keeps webapp root working if Pages publishes repo root |

## Production Map

| System | URL / Name |
|---|---|
| Landing | `https://lacosindonesia.com` |
| Landing Pages project | `lacos-landing` |
| Desktop webapp (canonical) | `https://app.lacosindonesia.com` |
| Desktop webapp (Pages domain) | `https://database-app-csk-dt8.pages.dev` |
| Webapp Pages project | `database-app-csk` |
| CRM | `https://crm.lacosindonesia.com` |
| CRM Pages project | `lacos-crm` |
| CMS | `https://cms.lacosindonesia.com` |
| CMS Pages project | `lacos-cms` |
| Worker API (canonical) | `https://api.lacosindonesia.com` |
| Worker API (legacy, still enabled) | `https://db-app-worker.lacosmadiun.workers.dev` |
| Supabase | `bliujbwzqyhiedqmcdnl.supabase.co` |
| GitHub repo | `https://github.com/lacosmadiun-gif/lacos-app` |

## Current Important State

- Landing is now GitHub-connected. Push to `main` triggers Cloudflare Pages auto deploy for `lacos-landing`.
- Desktop webapp is also GitHub-connected. Push to `main` triggers Cloudflare Pages auto deploy for `database-app-csk`.
- Manual Wrangler deploy for Pages projects should only be used in emergencies.
- Desktop webapp local source is advanced and not safe to deploy alone.
- Worker and DB schema must be checked before promoting advanced webapp frontend.
- Worker auto-deploys from `main` via `.github/workflows/worker.yml` (push touching `worker/**`). Manual Wrangler deploy is a fallback only.
- CRM auto-deploys from `main` via `.github/workflows/crm.yml` (push touching `crm/**`); its design tokens are generated from `frontend/styles/_tokens.css`.
- CRM shares ERP auth and data through the canonical Worker API. WhatsApp sending/webhook remains disconnected until a provider and the Lacos number are verified; no demo chat or send queue is created.
- CMS auto-deploys from `main` via `.github/workflows/cms.yml` (push touching `cms/**`); tokens are generated from `frontend/styles/_tokens.css` like CRM. Release order: Worker CORS allowlist first, then Pages project `lacos-cms`, then the custom domain. See `cms/README.md` and `docs/CMS_SPLIT_PLAN.md`.
- Mobile project was scrapped 2026-07-23; `mobile/` no longer exists in this repo.
- `supabase/migrations/` is now aligned with the linked production migration history.
- `supabase/seed.sql` and `supabase/local-only-migrations/` are local-dev assets, not production migrations.
- Production DB delta for the advanced webapp was applied and tracked as `supabase/migrations/20260602072327_production_webapp_advanced_delta.sql`.
- Local `npx.cmd supabase db reset` passes on `main` after adding the pre-history baseline, advanced Worker compatibility migration, and RLS hardening migration.
- Production RLS hardening has been applied for backend-owned public tables; browser Supabase roles no longer need direct table access for the current Worker-backed app path.
- Production DB cleanup has removed duplicate task/deadline indexes, fixed `update_updated_at_column` function search path, fixed finance RLS initplan policies, and cleared SQL advisor warnings. The remaining linked advisor warning is `auth_leaked_password_protection`, handled in Supabase Auth settings.
- Cleanup history is documented in `memory/repo_cleanup_audit.md`.

## Local Dev

### Prerequisites (install sekali per device)

- **Docker Desktop** — https://www.docker.com/products/docker-desktop — harus running sebelum mulai
- **Node.js 22+** — https://nodejs.org — wrangler 4.87 menolak jalan di bawah Node 22
- **wrangler** — `npm i -g wrangler`
- **supabase CLI** — `npm i -g supabase` (atau pakai `npx supabase` tanpa install global)

### Setup Pertama Kali (fresh clone)

```powershell
# 1. Clone
git clone https://github.com/lacosmadiun-gif/lacos-app.git
cd lacos-app

# 2. Install dependencies worker
cd worker
npm install
cd ..

# 3. Buat .dev.vars dari template (berisi kredensial local Supabase default)
copy worker\.dev.vars.example worker\.dev.vars
```

File `worker/.dev.vars` sudah berisi URL dan key Supabase local yang benar — tidak perlu diubah.

### Jalankan Local Dev (3 terminal terpisah)

Pastikan **Docker Desktop sudah running** sebelum mulai.

```powershell
# Terminal 1 — Supabase local (dari root repo)
npx supabase start
# Pertama kali: Docker akan pull images (~1–2 GB), tunggu beberapa menit
# Setelah up, apply seed data:
npx supabase db reset
# Jika sudah ada data dan hanya ingin apply migration baru saja:
# npx supabase db push --local

# Terminal 2 — Worker (dari folder worker/)
cd worker
npx wrangler dev --port 8787

# Terminal 3 — Frontend (dari folder frontend/)
cd frontend
npx serve . -p 3000
```

Buka **http://localhost:3000** di browser.

### Login

```
Email    : admin@local.test
Password : password123
```

Role `admin` — akses penuh. Data seed mencakup dummy orders, materials, customers, dan 3 bulan data audit.

### Local URLs

| Service | URL |
|---|---|
| Frontend | `http://localhost:3000` |
| Worker API | `http://localhost:8787` |
| Supabase Studio | `http://127.0.0.1:54323` |
| Supabase REST | `http://127.0.0.1:54321` |

### Troubleshooting

**Docker Desktop error saat start** (dockerInference socket error):

```powershell
Get-Process | Where-Object { $_.Name -like "*docker*" } | Stop-Process -Force
Remove-Item "$env:LOCALAPPDATA\Docker\run" -Recurse -Force -ErrorAction SilentlyContinue
Start-Process "C:\Program Files\Docker\Docker\Docker Desktop.exe"
```

**NetworkError / semua API 401 setelah wrangler restart** — session hilang karena local KV reset. Logout dan login ulang di browser.

**Port lain untuk frontend** — jika pakai port selain 3000, tambahkan ke `worker/index.js` fungsi `getAllowedOrigin()`.

**`supabase start` gagal** — pastikan Docker Desktop sudah fully running (tunggu sampai ikon Docker di taskbar tidak lagi animasi loading).

### Catatan

- `supabase db reset` — drop + recreate DB, apply semua migrations, jalankan seed (data lokal hilang)
- `supabase db push --local` — apply hanya migration baru, data tetap
- Supabase containers persist setelah Docker restart — `supabase start` hanya perlu dijalankan sekali per session Docker, bukan setiap buka terminal

## Deploy

Pages normal deploy for `frontend/` and `landing/`:

```powershell
git add frontend/<changed-files> landing/<changed-files> AGENTS.md README.md PROJECT_CONTEXT.md memory/<relevant-docs>
git commit -m "..."
git push origin main
```

Cloudflare deploys `database-app-csk` and `lacos-landing` automatically after the push.

The `database-app-csk` Pages project should publish `frontend/`. Root `_redirects` rewrites repo-root publishes to `frontend/index.html` as a safety guard; Worker deploys still run from `worker/`.

Worker deploy is automatic: any push to `main` touching `worker/**` runs the
bundle gate and then deploys. No manual step.

Fallback only (Actions down):

```powershell
cd worker
npm install
npm run deploy   # NOT `wrangler deploy` — npm run deploy runs the branch guard first
```

Manual `wrangler pages deploy` for webapp or landing is emergency-only. If manual deploy is used, commit and push the same source state immediately afterward.

## CI Guards

Every guard runs on pull requests and on pushes to `main`, scoped by path.

| Workflow | Triggered by | Enforces |
|---|---|---|
| `css.yml` | `frontend/**` | `assets/app.css` matches a build of `styles/`; CSS debt ratchet; bootstrap asset versions |
| `worker.yml` | `worker/**` | Worker bundles (`wrangler deploy --dry-run`), then deploys to production |
| `db.yml` | `supabase/migrations/**` | No `REFERENCES`/`ALTER TABLE` against a table no migration ever created; no clashing timestamps |

`db.yml` exists because migration history can lie: a migration that referenced
`public.employees` (a table that never existed) failed, yet was recorded as
applied — leaving the Tools module silently broken in production. Run it
locally with `node scripts/migration-gate.js`.

These guards are also available as a pre-commit hook, opt-in per clone:

```powershell
git config core.hooksPath .githooks
```

## Repo Hygiene

The repo is currently clean, but cleanup and deploy work should stay topic-based. Do not use:

```powershell
git add .
```

Use explicit paths or `git add -p`, and keep cleanup separate from behavior changes.
