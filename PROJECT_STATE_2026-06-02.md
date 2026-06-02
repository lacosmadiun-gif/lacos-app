# Project State - 2026-06-02

This file captures the latest project state in the repo root so new agents do not need to discover it from `memory/` first.

## Branch And Baseline

- Current cleanup branch: `repo/cleanup-state-audit`
- Production source branch for landing: `main`
- Last known base before cleanup audit: `4329af2 docs: record landing auto deploy workflow`
- GitHub repo: `https://github.com/lacosmadiun-gif/lacos-app`

## Landing Page State

Landing page is live and connected to GitHub auto deploy.

- Domain: `https://lacosindonesia.com`
- Cloudflare Pages project: `lacos-landing`
- Production branch: `main`
- Source folder: `landing/`
- Normal deploy: commit and push to `main`
- Manual Wrangler deploy: emergency only

SEO/indexing fixes already handled:

- Canonical fixes for `/media`, `/media/:slug`, `/shop`, and `/kontak`
- `www` to apex redirect
- Bad unit URLs such as `/pcs` redirected
- Unknown routes return `404` plus `noindex`
- Nonexistent article slugs return `404` plus `noindex`
- Googlebot receives prerendered article HTML
- Direct browser article route fixed so Google result clicks do not open a blank SPA shell
- Homepage headline updated to `Branding Dimulai dari yang Dilihat`
- Portfolio `?brand=` invalid/empty query now returns `404/noindex`

Reference: `memory/landing_seo_indexing_2026-06-01.md`

## Webapp Pages State

Desktop webapp Pages is also connected to GitHub auto deploy.

- Domain: `https://app.lacosindonesia.com`
- Cloudflare Pages project: `database-app-csk`
- Project domains: `database-app-csk-dt8.pages.dev`, `app.lacosindonesia.com`
- Git Provider: `Yes`
- Production branch observed in latest deployments: `main`
- Latest production deployment observed: source `4329af2`
- Previous production deployment observed: source `845cb99`
- Normal Pages deploy: commit and push to `main`
- Manual Wrangler Pages deploy: emergency only

Worker is not part of this Pages auto deploy. Worker remains manually deployed via `wrangler deploy`.

## Webapp State

`lacos-app` contains a more advanced desktop webapp state than the old live-safe source.

Important:

- Do not deploy `frontend/` advanced source alone.
- Advanced frontend expects matching Worker routes and DB schema.
- Promote advanced webapp in this order: DB audit/migration, Worker deploy, Worker smoke test, push frontend to trigger Pages deploy.
- Do not deploy from repo root.

Reference: `WEBAPP_PROOF_OF_STATE_2026-06-01.md`

## Current Working Tree Categories

The working tree contains mixed work across several areas:

1. Documentation and proof of state
   - Root docs
   - `memory/*`
   - local proof/audit files

2. Supabase local dev
   - `supabase/config.toml`
   - `supabase/seed.sql`
   - local dummy migration
   - local expected results

3. Worker correctness
   - auth cookie behavior
   - multi `Set-Cookie`
   - order status guards
   - payment/inflow linkage
   - hutang/outflow linkage
   - finance HPP and cashflow logic
   - purchase/stock mutation behavior

4. Frontend desktop webapp
   - order modal UX and correctness
   - material/stok UI fixes
   - finance account preload
   - CMS article SEO helper
   - modal stacking/custom select behavior

5. Repo hygiene
   - `.npm-cache/_cacache/tmp/probe.txt` is tracked
   - `backups/supabase-fullsql/roles.sql` is tracked
   - `.npm-cache/` should be ignored
   - decide whether `backups/` should be ignored or curated

Full audit: `memory/repo_cleanup_audit_2026-06-02.md`

## Local Smoke Test

Latest local smoke test: `SMOKE_TEST_2026-06-02.md`

Result summary:

- Supabase local reset succeeded.
- Worker local and frontend local started successfully.
- Auth, orders, payment create/delete, finance, pembukuan, mobile-used list endpoints, status guard, and final-order item guard passed.
- Remaining gaps before production: production DB migration, manual Worker deploy, live Worker smoke test, browser/UI regression, and mobile regression.

## Recommended Cleanup Order

1. Commit root documentation and memory documentation first.
2. Commit local dev scaffold.
3. Commit Supabase local dummy schema/seed separately and label it local-only.
4. Commit Worker infra fixes.
5. Commit payment/finance/hutang linkage.
6. Commit order/stock correctness.
7. Commit frontend order modal/material/finance UI changes.
8. Commit CMS article SEO helper.
9. Clean ignored artifacts and encoding/dead code.

Use `git add -p`. Do not use `git add .`.

## Production Safety Checklist

Before production deploy:

- Confirm whether the change is landing, webapp frontend, Worker, mobile, or DB.
- For landing and webapp frontend, use GitHub auto deploy from `main`.
- For Worker changes, check mobile impact in `memory/project_mobile.md`.
- Worker deploy is still manual via Wrangler.
- For DB changes, create a production-specific migration. Do not use local seed.
- For webapp advanced frontend, verify required Worker endpoints and DB schema first.
- For cleanup commits, avoid mixing behavior changes with formatting, encoding, or artifact removal.

## Local Dev Quick Check

Expected local URLs:

- Frontend local: `http://localhost:8788`
- Worker local: `http://localhost:8787`
- Supabase API local: `http://127.0.0.1:54321`
- Supabase Studio local: `http://127.0.0.1:54323`

Expected local login:

```text
admin@local.test
password123
```

Reference: `memory/local_dev_supabase.md`
