# AGENTS.md - Lacos App Agent Guide

This file is the first stop for any coding agent working in this repo.

## Read Order

Before changing code, read these root files in this order:

1. `AGENTS.md`
2. `README.md`
3. `PROJECT_CONTEXT.md`
4. `PROJECT_STATE.md`
5. `memory/MEMORY.md` for detailed module notes

If a task touches a specific area, also read the matching memory file:

- `landing/`: `memory/landing_seo_indexing.md`
- `frontend/`: `WEBAPP_PROOF_OF_STATE.md`, `frontend/modules/README.md`, `memory/project_frontend_architecture.md`, `memory/project_penjualan_bugfix_plan.md`
- `worker/`: `PROJECT_CONTEXT.md`, `memory/project_mobile.md`
- `mobile/`: `memory/project_mobile.md`
- `supabase/`: `memory/local_dev_supabase.md`, `memory/local_dummy_expected.md`
- repo cleanup: `memory/repo_cleanup_audit.md`

If docs conflict with code, inspect the code and explain the conflict before acting.

## Repo Map

- `landing/`: public website at `https://lacosindonesia.com`
- `frontend/`: desktop webapp for `app.lacosindonesia.com` / Cloudflare Pages `database-app-csk`
- `worker/`: Cloudflare Worker API `db-app-worker`
- `mobile/`: Quasar + Capacitor mobile app
- `supabase/`: local Supabase config, migrations, and dummy seed
- `memory/`: detailed project notes and session history
- `scripts/`: local helper scripts
- root `_redirects`: Cloudflare Pages fallback rewrite to `frontend/index.html` if the webapp project publishes repo root

## Current High-Level State

- Landing page is live and connected to GitHub auto deploy from `main`.
- Desktop webapp Pages project `database-app-csk` is also connected to GitHub auto deploy from `main`.
- Landing SEO/article route fixes were pushed and verified on 2026-06-02.
- Webapp local source in this repo is more advanced than the currently safe production baseline.
- Webapp advanced changes must be promoted as a coordinated set: DB migration, Worker, then frontend.
- Worker is not Git-auto-deployed yet; Worker deploy remains manual via Wrangler.
- Mobile project is currently pending; do not edit or test `mobile/` unless the mobile project is explicitly resumed.
- Supabase active migrations in `supabase/migrations/` are production-history aligned; local-only legacy migrations live in `supabase/local-only-migrations/`.
- Production RLS hardening is already applied for backend-owned public tables; browser Supabase roles should not be reopened unless a direct browser Supabase client requirement is proven.
- Production DB cleanup has removed duplicate task/deadline indexes, fixed `update_updated_at_column` function search path, fixed finance RLS initplan policies, and removed permissive backend-owned table policies from linked advisor. Linked advisor currently only reports `auth_leaked_password_protection`, which is a Supabase Auth dashboard setting.
- The working tree currently contains mixed uncommitted work across docs, Supabase local dev, Worker correctness, and frontend UI.

Read `PROJECT_STATE.md` before deciding what to commit, deploy, or clean.

## Hard Safety Rules

- Do not deploy from repo root.
- Do not run `git add .` for cleanup work.
- Do not push large cleanup directly to `main`.
- Do not apply `supabase/seed.sql` to production.
- Do not move or apply files from `supabase/local-only-migrations/` to production.
- Do not put local-only migrations back into `supabase/migrations/`; that folder must stay aligned with the linked production migration history.
- Do not delete `supabase/migrations/20260501000000_pre_history_manual_baseline.sql`; it represents schema that existed before remote migration history started and is required for local `db reset`.
- Do not reopen direct `anon`/`authenticated` table access on Worker-owned tables unless a browser Supabase client requirement is proven.
- Do not deploy advanced `frontend/` without the matching Worker and DB schema.
- Do not touch `mobile/` while the mobile project is pending. If the mobile project is resumed, check Worker impact in `memory/project_mobile.md` before deploying shared endpoint changes.
- Do not manually deploy `frontend/` or `landing/` with Wrangler unless it is an emergency; normal Pages deploy is GitHub push to `main`.
- Do not revert user or previous-agent changes unless explicitly asked.
- Keep landing, desktop webapp, mobile, Worker, and Supabase changes separated by commit/branch where possible.

## Deployment Rules

Pages normal workflow for `frontend/` and `landing/`:

```powershell
git add frontend/<changed-files> landing/<changed-files> AGENTS.md README.md PROJECT_CONTEXT.md PROJECT_STATE.md memory/<relevant-docs>
git commit -m "..."
git push origin main
```

Cloudflare Pages projects `database-app-csk` and `lacos-landing` auto deploy from `main`.

The `database-app-csk` Pages project should publish the desktop webapp from `frontend/`. Root `_redirects` is a fallback guard so repo-root publish drift does not make `/` return 404.

Advanced webapp production promotion workflow:

1. Audit production DB.
2. Create small production migration.
3. Deploy Worker first.
4. Smoke test Worker endpoints.
5. Push `frontend/` changes to `main` so Pages deploys `database-app-csk`.
6. Smoke test `app.lacosindonesia.com`.

For production DB changes, create a production-specific migration and verify with:

```powershell
npx.cmd supabase migration list --linked
npx.cmd supabase db push --linked --dry-run
```

Worker deploy:

```powershell
cd worker
npm install
wrangler deploy
```

Manual `wrangler pages deploy` for Pages projects is emergency-only and must be followed by a commit/push of the same source state.

## Git Rules

Recommended branches:

- `main`: production-ready.
- `repo/cleanup-state-audit`: current audit branch.
- `docs/root-documentation`: root documentation consolidation.
- `local-dev/supabase-*`: local Supabase tooling.
- `fix/worker-order-finance-*`: Worker correctness.
- `fix/frontend-order-modal-*`: frontend order modal.
- `chore/repo-hygiene-*`: ignored files, artifact cleanup, encoding cleanup.

For staging:

```powershell
git status -sb
git diff --stat
git add -p
git diff --cached --stat
```

## UI Rules

- No emoji in UI labels, badges, buttons, sidebar, placeholders, or warnings.
- Use flat SVG icons with `currentColor`.
- Do not add decorative UI work unrelated to the task.
- For mobile, follow the design system in `CLAUDE.md` and `memory/project_mobile.md`.

## Local Dev Quick Facts

- Frontend local: `http://localhost:8788`
- Worker local: `http://localhost:8787`
- Supabase API local: `http://127.0.0.1:54321`
- Supabase Studio local: `http://127.0.0.1:54323`
- Dummy login: `admin@local.test / password123`

Read `memory/local_dev_supabase.md` before running local Supabase reset.
