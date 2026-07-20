# Web Push Notification — Investigation Log

**Status:** Diagnosed, not yet fixed.
**Reported:** 2026-07-20 — "push notification web ngga jalan"
**Investigated by:** background research pass (Fable), read-only, no code changed.

## Symptom

Web push notifications are not arriving for the user testing them (account role: `admin`).

## Chain traced

Client subscribe (`app-bootstrap.js`) → `POST /push/subscribe` → `push_subscriptions` table → order status change → `orders-core-handler.js` trigger → `worker/modules/web-push.js` send → push service.

Full chain exists end-to-end and is wired. Live check confirmed `push_subscriptions` has 4 rows (roles `design`, `cs`, `admin`) and `GET /push/vapid-public-key` returns 200 with a key on the deployed worker.

## Ranked root causes

1. **(High confidence) Role targeting — likely explains the reported symptom directly.**
   Push only fires from `worker/modules/orders-core-handler.js:786-834`, for 5 order-status transitions, and `NOTIF_TRIGGERS` (lines 787-793) only targets roles `design`, `production`, `cs`. **`admin` is never a target, by design of the current trigger map.** The admin's subscription in the DB was created 2026-07-20 (today), consistent with them being the one who tested and got nothing.

2. **(Medium confidence) Possible VAPID public/private key mismatch — fails 100% silently if true.**
   `VAPID_PUBLIC_KEY` is confirmed set (endpoint returns it). `VAPID_PRIVATE_KEY` is a Worker secret — cannot be inspected from static code. If it's missing, stale, or doesn't pair with the public key, every send fails with 401/403, and per the silent-failure points below, nothing logs it anywhere visible.

3. **(Low confidence, harmless) Stale duplicate subscription** on the admin's device (2 Mozilla endpoints from a re-subscribe). Old one will 410 and auto-clean.

## Silent-failure points found (why this fails without visible errors)

| Location | Issue |
|---|---|
| `worker/modules/web-push.js:144-165` | Non-410 send failures (401/403 VAPID errors, 400 bad encryption) return `{ok:false, status}`, which `sendPushToMany` only checks for `expired` — all other failure statuses are silently discarded. |
| `orders-core-handler.js:832` | The whole notification task is `.catch(e => console.warn)` — only visible via `wrangler tail`, not surfaced anywhere else. |
| `frontend/modules/core/app-bootstrap.js:104` | `initPushSubscription().catch(()=>{})` — subscribe failures swallowed entirely, no `console.warn` even. |
| `frontend/modules/core/app-bootstrap.js:131-133` | Catch → `console.warn` only, invisible to the user. |
| `frontend/modules/core/app-bootstrap.js:113-114` | `if (existing) return;` — skips re-POST. If the server-side row was deleted (410 cleanup) while the browser-side subscription object still exists, that browser is **permanently orphaned** with no repair path (it thinks it's subscribed, server has no record). |

## Bug found (separate from the "not working" symptom, but related)

`worker/index.js:2337-2341` — subscription upsert uses `Prefer: resolution=merge-duplicates` **without** `on_conflict=endpoint`. PostgREST resolves conflicts on primary key only, so re-subscribing an existing `endpoint` value under a different `user_id` triggers a unique-constraint 409 → surfaces as a 500 to the client.

## Could not determine statically (needs live/dashboard access)

- Whether `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` secrets are actually set in the deployed Worker and correctly paired with the public key (`wrangler secret list` doesn't show values, only names — need a live send + `wrangler tail` to see the actual push-service response code).
- Real push-service response codes for recent send attempts.

## Suggested next step to confirm before fixing

Run `wrangler tail` on the worker, then flip a test order to `confirmed` status **using an account with role `design` or `cs`** (not `admin`, since admin isn't a valid target under the current trigger map). That immediately distinguishes:
- No log line at all → trigger/role-map issue (cause 1 applies more broadly than just "admin never gets pushed")
- 401/403 in the log → VAPID key mismatch (cause 2)

## Fix candidates (not yet implemented)

- [ ] Decide whether `admin` should be added to `NOTIF_TRIGGERS`, or whether the test should simply use a `design`/`cs` account.
- [ ] Add logging for non-`expired` failure statuses in `web-push.js` `sendPushToMany` so VAPID/encryption failures aren't silently discarded.
- [ ] Fix `worker/index.js:2337-2341` upsert to include `on_conflict=endpoint` (or handle the 409 explicitly) so re-subscribing an existing endpoint under a new user doesn't 500.
- [ ] Add a repair path for orphaned client-side subscriptions (`app-bootstrap.js:113-114`) — e.g. periodically re-validate the subscription against the server instead of only checking `if (existing) return`.
- [ ] Verify `VAPID_PRIVATE_KEY`/`VAPID_SUBJECT` are set correctly via `wrangler secret list` + a live `wrangler tail` test.
