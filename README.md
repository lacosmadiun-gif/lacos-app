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
3. `PROJECT_STATE_2026-06-02.md` - latest known state and cleanup status
4. `WEBAPP_PROOF_OF_STATE_2026-06-01.md` - local advanced webapp proof of state
5. `memory/MEMORY.md` - detailed module documentation index

Do not assume `memory/` has been read. Root docs must be enough to prevent the next session from making dangerous deploy or cleanup decisions.

## Folder Map

| Folder | Purpose | Deploy Target |
|---|---|---|
| `landing/` | Public website and SEO/article routes | Cloudflare Pages `lacos-landing` |
| `frontend/` | Desktop webapp | Cloudflare Pages `database-app-csk` |
| `worker/` | Cloudflare Worker API | Worker `db-app-worker` |
| `mobile/` | Quasar + Capacitor mobile app | Android build / mobile dev |
| `supabase/` | Local Supabase config, migrations, seed | Local dev only unless explicitly curated |
| `memory/` | Detailed notes and audits | Documentation |
| `scripts/` | Local helper scripts | Local tooling |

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
- `supabase/seed.sql` and local dummy schema are local-dev assets, not production migrations.
- Production DB delta for the advanced webapp is prepared in `supabase/migrations/20260602072327_production_webapp_advanced_delta.sql`; review `PROJECT_STATE_2026-06-02.md` before applying.
- Current cleanup work is documented in `PROJECT_STATE_2026-06-02.md` and `memory/repo_cleanup_audit_2026-06-02.md`.

## Local Dev

Read `memory/local_dev_supabase.md` before starting local Supabase. Short version:

```powershell
# Start Supabase local from repo root
npx supabase start

# Frontend static server
python -m http.server 8788 --directory frontend

# Worker local
cd worker
wrangler dev --port 8787 --local
```

Local URLs:

- Frontend: `http://localhost:8788`
- Worker: `http://localhost:8787`
- Supabase API: `http://127.0.0.1:54321`
- Supabase Studio: `http://127.0.0.1:54323`

Dummy login:

```text
admin@local.test
password123
```

## Deploy

Pages normal deploy for `frontend/` and `landing/`:

```powershell
git add frontend/<changed-files> landing/<changed-files> AGENTS.md README.md PROJECT_CONTEXT.md PROJECT_STATE_2026-06-02.md memory/<relevant-docs>
git commit -m "..."
git push origin main
```

Cloudflare deploys `database-app-csk` and `lacos-landing` automatically after the push.

Worker deploy:

```powershell
cd worker
npm install
wrangler deploy
```

Manual `wrangler pages deploy` for webapp or landing is emergency-only. If manual deploy is used, commit and push the same source state immediately afterward.

## Cleanup Warning

The repo currently has mixed uncommitted changes. Do not use:

```powershell
git add .
```

Use topic branches and `git add -p`. See `PROJECT_STATE_2026-06-02.md` for the recommended order.
