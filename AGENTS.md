# AGENTS.md - Lacos App Agent Guide

This file is the first stop for any coding agent working in this repo.

## Read Order

Before changing code, read these root files in this order:

1. `AGENTS.md`
2. `README.md`
3. `PROJECT_CONTEXT.md`
4. `memory/MEMORY.md` for detailed module notes

If a task touches a specific area, also read the matching memory file:

- `landing/`: `memory/landing_v2_redesign.md`, `memory/landing_seo_indexing.md`
- `frontend/`: `frontend/modules/README.md`, `memory/project_frontend_architecture.md`
- `crm/`: `crm/README.md`, `memory/project_crm.md`
- `cms/`: `cms/README.md`, `memory/project_cms.md`, `docs/CMS_SPLIT_PLAN.md`
- `worker/`: `PROJECT_CONTEXT.md`
- `supabase/`: `memory/local_dev_supabase.md`, `memory/local_dummy_expected.md`

If docs conflict with code, inspect the code and explain the conflict before acting.

## Repo Map

- `landing/`: public website at `https://lacosindonesia.com`
- `frontend/`: desktop webapp for `app.lacosindonesia.com` / Cloudflare Pages `database-app-csk`
- `crm/`: responsive CRM for `crm.lacosindonesia.com` / Cloudflare Pages `lacos-crm`
- `cms/`: content CMS (portfolio, articles, media library, homepage hero, client logos) for `cms.lacosindonesia.com` / Cloudflare Pages `lacos-cms`
- `worker/`: Cloudflare Worker API `db-app-worker`
- `supabase/`: local Supabase config, migrations, and dummy seed
- `memory/`: detailed project notes and session history
- `scripts/`: local helper scripts
- root `_redirects`: Cloudflare Pages fallback rewrite to `frontend/index.html` if the webapp project publishes repo root

## Current High-Level State

- Landing page is live and connected to GitHub auto deploy from `main`.
- Desktop webapp Pages project `database-app-csk` is also connected to GitHub auto deploy from `main`.
- Landing SEO/article route fixes were pushed and verified on 2026-06-02.
- Every layer auto-deploys from `main`: Pages for `frontend/` and `landing/`, GitHub Actions (`.github/workflows/worker.yml`) for the Worker. Manual Wrangler deploy is a fallback, not the normal path.
- CRM Pages deploys from `main` through `.github/workflows/crm.yml`; its Worker API is shared with ERP at `api.lacosindonesia.com`. Keep `workers_dev = true` in `worker/wrangler.toml` while legacy clients still use the old Worker URL. WhatsApp is intentionally disconnected until a verified provider adapter is installed.
- CMS Pages deploys from `main` through `.github/workflows/cms.yml` (Direct Upload to `lacos-cms`). It is a port of the former ERP content pages and talks to the same Worker API. Since 2026-10-08 (Fase 2) those pages are **removed from ERP** — the ERP sidebar only has a "CMS Konten" link (`go('cms')` opens a new tab); do not re-add content pages to `frontend/`. ERP `pages/media.js` keeps only the shared `_mediaFiles` state + finishing library (product photos still use the bucket). Neon fonts, product photos, catalog/prices, PDF templates stay in ERP. The `marketing` gate is enforced in the CMS client and, since 2026-10-08 (L12), in the Worker for writes to `/portfolio*`, `/articles*`, `/brand-logos*`, `/ai/generate-*` (403 without it). `/media/*` and `/settings` are intentionally not gated (ERP Produk/Pengaturan use them).
- The separate **native mobile app** project was scrapped 2026-07-23. That is
  the only thing that was scrapped. This repo is one **responsive** web app —
  it is NOT desktop-only. The phone layout is first-class: sheet-style modals,
  `.mcard` list views, and a large `@media (--sampai-hp)` block all exist for
  it, and `frontend/styles/` is being converted to mobile-first. Read
  "Frontend CSS" below before touching any CSS.
  (This line used to read "repo is desktop webapp only now", which is read
  first by every agent and steered at least one into shipping 41 `!important`
  worth of desktop-first mobile overrides. Do not shorten it back.)
- Supabase active migrations in `supabase/migrations/` are production-history aligned; local-only legacy migrations live in `supabase/local-only-migrations/`.
- Production RLS hardening is already applied for backend-owned public tables; browser Supabase roles should not be reopened unless a direct browser Supabase client requirement is proven.
- Production DB cleanup has removed duplicate task/deadline indexes, fixed `update_updated_at_column` function search path, fixed finance RLS initplan policies, and removed permissive backend-owned table policies from linked advisor. Linked advisor currently only reports `auth_leaked_password_protection`, which is a Supabase Auth dashboard setting.
- Exception found by the 2026-09-30 HR audit: the `*_arsip_*` snapshot tables (created with `CREATE TABLE ... AS`) never had RLS enabled. Migration `20260930100000_rls_tabel_arsip.sql` fixes this; until it is applied to production, the "advisor is clean" claim above is not true. Re-run the linked advisor after applying it.
- HR / payroll / absensi use EXACT permission checks (`worker/modules/hr-common.js`), not `hasPermission`, and never role names. Read `memory/project_hr_attendance_payroll.md` before touching them.
- The working tree currently contains mixed uncommitted work across docs, Supabase local dev, Worker correctness, and frontend UI.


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
- Do not manually deploy `frontend/` or `landing/` with Wrangler unless it is an emergency; normal Pages deploy is GitHub push to `main`.
- Do not publish CRM frontend before its matching DB migration and Worker are live. Keep CRM tables Worker-owned and private R2 objects inaccessible without CRM permission.
- Do not publish the CMS frontend before the Worker allowlists `https://cms.lacosindonesia.com` (login from CMS is rejected 403 by the Origin write guard otherwise).
- Do not revert user or previous-agent changes unless explicitly asked.
- Keep landing, desktop webapp, Worker, and Supabase changes separated by commit/branch where possible.

## Deployment Rules

Pages normal workflow for `frontend/` and `landing/`:

```powershell
git add frontend/<changed-files> landing/<changed-files> AGENTS.md README.md PROJECT_CONTEXT.md memory/<relevant-docs>
git commit -m "..."
git push origin main
```

Cloudflare Pages projects `database-app-csk` and `lacos-landing` auto deploy from `main`.

**Changed anything under `frontend/modules/` or `frontend/styles/`? Bump the
asset version:**

```bash
node frontend/tools/asset-version.js --set 20260807-short-summary
```

Cache-busting here is **two-tier, and the outer tier gates the inner one**:
`index.html` loads `module-manifest.js` with its own hardcoded `?v=` token,
and that manifest is what sets `APP_MODULE_VERSION` for every other module.
Bumping `APP_MODULE_VERSION` alone does NOT reach returning users — their
browser still has the old manifest, which tells it to load the old modules.
This has already happened once (2026-08-07). CI fails if the tokens drift;
the rationale is in `frontend/tools/asset-version.js`.

Note: `sw.js` caches nothing (push notifications only, no `fetch` handler),
so these URL tokens are the only thing controlling asset freshness.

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

Worker deploy is automatic — push to `main` touching `worker/**` runs the bundle
gate then deploys. Fallback only, if Actions is down:

```powershell
cd worker
npm install
npm run deploy   # NOT `wrangler deploy` — npm run deploy runs the branch guard first
```

Migrations are gated too: `node scripts/migration-gate.js` (also `.github/workflows/db.yml`)
rejects a `REFERENCES` or `ALTER TABLE` against a table no migration ever created.
That check exists because a migration referencing `public.employees` — a table that
never existed — was recorded as applied while actually having failed.

Manual `wrangler pages deploy` for Pages projects is emergency-only and must be followed by a commit/push of the same source state.

## Git Rules

Recommended branches:

- `main`: production-ready.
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

## Frontend CSS

**`frontend/assets/app.css` is a BUILD ARTIFACT.** Edit `frontend/styles/`,
then `cd frontend && npm run css`. Editing `assets/app.css` directly works
until the next build silently overwrites it. CI fails the build if the two
are out of sync.

**Write mobile-first.** Base rule = narrowest state, enhance upward with
`min-width` (`@media (--dari-tablet)`, `@media (--dari-900)`). Do NOT
write a desktop base and override it in a `max-width` block.

That is not a style preference — it is the direct cause of nearly every
`!important` in this file. A `max-width` override has to beat the base rule,
and the reflex is to reach for `!important` even when plain cascade order
already wins. Measured: of 41 `!important` added this way in two commits,
**38 were beating nothing at all**.

Before committing CSS:

```bash
cd frontend && npm run css
node frontend/tools/css-debt.js          # ratchet — angka hanya boleh turun
```

Enable the hook once per clone so this runs automatically:

```bash
git config core.hooksPath .githooks
```

Visual changes must be checked with `frontend/tools/css-regression.html`
(take a baseline before, compare after). Full detail, including the utility
layer and the table/inline codemods: `frontend/styles/README.md` and the CSS
sections of `CLAUDE.md`.

## Local Dev Quick Facts

- Frontend local: `http://localhost:8788`
- Worker local: `http://localhost:8787`
- Supabase API local: `http://127.0.0.1:54321`
- Supabase Studio local: `http://127.0.0.1:54323`
- Dummy login: `admin@local.test / password123`

Read `memory/local_dev_supabase.md` before running local Supabase reset.
