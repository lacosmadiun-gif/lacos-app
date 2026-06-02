# Smoke Test - 2026-06-02

Branch: `repo/cleanup-state-audit`  
Commit under test: `627e966 fix: refine webapp order and cms UI flows`  
Scope: local advanced webapp stack before any merge/push to `main`.

## Local Stack

Started:

- Supabase local: `http://127.0.0.1:54321`
- Supabase Studio: `http://127.0.0.1:54323`
- Worker local: `http://127.0.0.1:8787`
- Frontend local: `http://localhost:8788`

Database:

- Ran `npx.cmd supabase start`.
- Ran `npx.cmd supabase db reset`.
- Migrations applied:
  - `202605110001_attendance.sql`
  - `20260525043252_local_finance_dummy_schema.sql`
- Seed applied: `supabase/seed.sql`.

Worker:

- Started with Wrangler local dev on port `8787`.
- Wrangler loaded `.dev.vars`.
- Worker log showed ready on `http://127.0.0.1:8787`.

Frontend:

- Started Python static server on port `8788`.
- `GET http://localhost:8788/` returned `200`.

## Verification Results

### Static/Syntax Checks

- `node --check worker/index.js`: OK
- `node --check worker/modules/http.js`: OK
- `node --check worker/modules/contracts.js`: OK
- `node --check worker/modules/articles-handler.js`: OK
- `node --check worker/modules/order-payment-handler.js`: OK
- `node --check worker/modules/orders-core-handler.js`: OK
- `node --check worker/modules/hutang-handler.js`: OK
- `node --check worker/modules/purchase-handler.js`: OK
- Inline script parse check for `frontend/index.html`: `OK scripts=22`

Not completed:

- `npx tsc --noEmit` did not run because the worker package does not include `typescript`; `npx` tried the unrelated deprecated `tsc` package.
- Browser plugin did not expose a usable browser control tool in this session.
- Playwright is not installed locally (`PLAYWRIGHT=0`), so no runtime DOM screenshot was captured.

### Auth And Core API

Login:

- `POST /auth/login` with local dummy admin returned `200`.
- `GET /auth/me` returned `200`.

Core data:

- `GET /orders`: `200`, count `14`.
- First observed order: `ORD-DUMMY-005`.
- `GET /orders/:id/items`: `200`, count `1`.
- `GET /orders/:id/payments`: `200`, count `0`.
- `GET /orders/:id/timeline`: `200`, count `0`.

Finance:

- `GET /finance/accounts`: `200`, count `3`.
- `GET /pembukuan?from=2026-05-01&to=2026-05-31`: `200`, count `14`.
- `GET /finance/pl?from=2026-05-01&to=2026-05-31`: `200`.
- `GET /finance/pl-orders?from=2026-05-01&to=2026-05-31`: `200`, order count `4`.

Mobile-used endpoints:

- `GET /timeline-orders`: `200`, count `6`.
- `GET /materials`: `200`, count `3`.
- `GET /products`: `200`, count `2`.
- `GET /purchases`: `200`, count `7`.
- `GET /finance/accounts`: `200`, count `3`.
- `GET /pembukuan?limit=30`: `200`, count `26`.

### Guard/Mutation Checks

Payment guard:

- `POST /orders/:id/payments` with `nominal=0` returned `422`.
- Message: `Nominal pembayaran harus lebih dari 0.`

Payment create/delete:

- `POST /orders/:id/payments` on `ORD-DUMMY-005` with nominal `10000` returned `201`.
- Response included `inflow_id`.
- `GET /orders/:id/payments` after create returned count `1`.
- `DELETE /orders/:id/payments?id=<payment_id>` returned `200`.
- `GET /orders/:id/payments` after delete returned count `0`.

Status guard:

- `PUT /orders/:id` from `design_in_progress` directly to `done` returned `422`.
- Message: `Transisi status tidak valid: design_in_progress -> done`.

Final order item guard:

- `PUT /orders/:done_id/items/:item_id` returned `422`.
- Message: `Item tidak bisa diubah, order sudah selesai.`

## Mobile Impact

Worker changes touch endpoints that mobile uses:

- `/orders`
- `/orders/:id`
- `/orders/:id/items`
- `/orders/:id/payments`
- `/timeline-orders`
- `/materials`
- `/products`
- `/finance/accounts`
- `/pembukuan`
- `/purchases`

Local API smoke for these paths passed, but physical mobile/UI regression is still required before production promotion.

## Remaining Before Merge To Main

Do not merge this branch directly to `main` yet if the target is production.

Required next steps:

1. Create a production-specific DB migration. Do not apply `supabase/seed.sql` or the local dummy schema directly to production.
2. Deploy Worker manually with `wrangler deploy`.
3. Smoke test live Worker.
4. Run browser/mobile UI regression for the advanced webapp.
5. Merge/push to `main` only after Worker and DB are ready, because `frontend/` auto deploys to `database-app-csk` from `main`.

## Local Processes Left Running

At the end of this smoke test:

- Worker local server was still reachable on port `8787`.
- Frontend local server was still reachable on port `8788`.
- Supabase local stack was still running.

