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

Latest local smoke test: 2026-06-02 on branch `repo/cleanup-state-audit`.

Local stack:

- Supabase local started at `http://127.0.0.1:54321`.
- Supabase Studio started at `http://127.0.0.1:54323`.
- Worker local started at `http://127.0.0.1:8787`.
- Frontend local started at `http://localhost:8788`.
- `npx.cmd supabase db reset` succeeded.
- Migrations applied: `202605110001_attendance.sql`, `20260525043252_local_finance_dummy_schema.sql`.
- Seed applied: `supabase/seed.sql`.

Static/syntax checks:

- `node --check` passed for changed Worker JS files: `worker/index.js`, `http.js`, `contracts.js`, `articles-handler.js`, `order-payment-handler.js`, `orders-core-handler.js`, `hutang-handler.js`, and `purchase-handler.js`.
- Inline script parse check for `frontend/index.html` passed: `OK scripts=22`.
- `npx tsc --noEmit` did not run because `typescript` is not a Worker dependency; `npx` tried the unrelated deprecated `tsc` package.
- Browser runtime screenshot was not captured because browser tool was unavailable and Playwright is not installed locally.

API smoke results:

- `POST /auth/login`: `200`.
- `GET /auth/me`: `200`.
- `GET /orders`: `200`, count `14`.
- `GET /orders/:id/items`: `200`, count `1`.
- `GET /orders/:id/payments`: `200`, count `0`.
- `GET /orders/:id/timeline`: `200`, count `0`.
- `GET /finance/accounts`: `200`, count `3`.
- `GET /pembukuan?from=2026-05-01&to=2026-05-31`: `200`, count `14`.
- `GET /finance/pl?from=2026-05-01&to=2026-05-31`: `200`.
- `GET /finance/pl-orders?from=2026-05-01&to=2026-05-31`: `200`, order count `4`.

Mobile-used endpoint smoke:

- `GET /timeline-orders`: `200`, count `6`.
- `GET /materials`: `200`, count `3`.
- `GET /products`: `200`, count `2`.
- `GET /purchases`: `200`, count `7`.
- `GET /finance/accounts`: `200`, count `3`.
- `GET /pembukuan?limit=30`: `200`, count `26`.

Guard/mutation smoke:

- Payment with `nominal=0` returned `422`: `Nominal pembayaran harus lebih dari 0.`
- Payment create on `ORD-DUMMY-005` returned `201` and included `inflow_id`.
- Payment delete returned `200`; payment count returned to `0`.
- Direct status jump `design_in_progress -> done` returned `422`.
- Editing item on a `done` order returned `422`: `Item tidak bisa diubah, order sudah selesai.`

Remaining gaps before production:

- Create production-specific DB migration; do not apply `supabase/seed.sql` or local dummy schema to production.
- Deploy Worker manually with `wrangler deploy`.
- Smoke test live Worker.
- Run browser/UI regression.
- Run physical mobile regression for endpoints touched by Worker changes.
- Merge/push to `main` only after Worker and DB are ready, because `frontend/` auto deploys to `database-app-csk` from `main`.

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
