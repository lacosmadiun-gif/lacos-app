# Finance Architecture — Technical Reference

**Last Updated:** 2026-06-14  
**Status:** Phase 1-4 Complete (Accrual Accounting + Investor-Ready)

---

## System Overview

### Design Principle
- **Journal is source of truth** — `journal_entries` + `journal_lines` adalah single authoritative record untuk financial state
- **Auto-journal on transaction** — purchase, order done, payment, transfer → automatic journal entry creation via `createJournalEntry()`
- **Fire-and-forget safe** — all journal calls wrapped in `ctx.waitUntil()` to survive Cloudflare Workers process termination
- **Perpetual inventory** — material cost tracked in journal (asset account), matched to revenue via COGS

### Key Principles
1. **Accrual-basis revenue** — recognize saat order done, regardless payment status (piutang usaha muncul di neraca)
2. **Perpetual inventory** — purchase → asset (1-1300), order done → COGS (5-1001)
3. **Immutable transactions** — cannot delete closed periods; can only reopen + reverse
4. **Transparency via warnings** — all non-standard costs (zero-hpp, changed costs) emit warnings to user
5. **Audit trail** — all journal entries linked to source (order, purchase, payment, transfer)

---

## Core Functions

### `createJournalEntry(sbFetch, env, {tanggal, memo, source_type, source_id, lines})`

**Location:** `worker/modules/journal-helper.js`

**Purpose:** Insert balanced double-entry journal record with automatic COA lookup and numbering.

**Parameters:**
- `tanggal` (ISO date): transaction date
- `memo` (string): description
- `source_type` (enum): `'order_payment'`, `'order_done'`, `'order_ppn'`, `'order_pph'`, `'purchase'`, `'hutang_payment'`, `'transfer'`, `'manual'`, `'closing'`
- `source_id` (string): reference to source table (order_id, purchase_id, payment_id, etc.)
- `lines` (array): `{coa_kode?, coa_id?, debit, kredit, keterangan?}`

**Returns:** Promise<string> — journal_entry id (NOT object)

**Guarantees:**
- ✅ Auto-resolve coa_kode → coa_id (or use coa_id directly)
- ✅ Auto-generate nomor JE-YYYYMM-NNN (non-atomic, low-collision risk for typical volumes)
- ✅ Validate debit = kredit (throws error if unbalanced)
- ✅ Return entry.id only (immutable after creation)

**Usage Pattern:**
```javascript
const jeId = await createJournalEntry(sbFetch, env, {
  tanggal: '2026-06-14',
  memo: 'DP Order INV-20260614-001',
  source_type: 'order_payment',
  source_id: payment_id,
  lines: [
    { coa_kode: '1-1101', debit: 400000, kredit: 0 },
    { coa_kode: '2-1001', debit: 0, kredit: 400000 },
  ],
});
// jeId = "uuid-string"
```

---

## Transaction Flows

### Order Payment → Journal Entry

**Location:** `worker/modules/order-payment-handler.js`

**Flow:**
1. POST /orders/{id}/payments with `{nominal, tipe: 'dp'|'pelunasan'|'lunas', account_id?}`
2. Save order_payment row
3. **All tipe** → `Dr Kas / Cr 2-1001 Uang Muka` (accrual: deferral first, recognize later)
4. Wrap in `ctx.waitUntil(createJournalEntry(...))`

**Rationale:** Separates cash receipt (payment) from revenue recognition (order done). Enables tracking piutang usaha for partial payments.

### Order Done → Multiple Journal Entries

**Location:** `worker/modules/orders-core-handler.js:467-545`

**Flow (saat status → done):**

1. **Revenue Recognition**
   - `Dr 2-1001 (payments received) + Dr 1-1200 Piutang Usaha (unpaid balance) / Cr 4-1001 atau 4-1002`
   - Full DPP recognized, regardless payment status
   - Memo: `AKUNTANSI Pendapatan: order-{nomor_order}`

2. **COGS (Perpetual Inventory)**
   - Fetch all order_items with tipe='material'
   - For each: fetch live material.harga_beli (re-snapshot, not stored hpp)
   - If hpp=0 or material harga_beli not found: use fallback + warning
   - Calculate: `hppTotal = Σ(convertQtyToBase(qty, satuan, material) × live_harga_beli)`
   - `Dr 5-1001 HPP / Cr 1-1300 Persediaan`
   - Memo: `HPP Penjualan: order-{nomor_order}`

3. **Tax Entries** (if order.ppn > 0 or order.pph > 0)
   - PPN: `Dr 2-1001 atau 4-1001 / Cr 2-1003 PPN Keluaran` (nominal = order.ppn)
   - PPh: `Dr 5-9001 Beban PPh / Cr 1-1400 PPh Dibayar Dimuka` (nominal = order.pph)

4. **Inventory Deduction** (stock mutasi)
   - For each material in order: `materials.stok_qty -= convertQtyToBase(...)`
   - Create `stok_mutasi` row: `{tipe: 'penjualan', qty_delta: -qtyBase, ref_id: order_id}`

5. **Warnings Collected**
   - Zero-hpp items (fallback used)
   - Material cost changed since item-add time
   - Returned in response.warnings → frontend toast

All 4+ journal entries wrap in `ctx.waitUntil()` — guaranteed to complete before Worker response sent.

### Purchase Confirm → Inventory Asset

**Location:** `worker/modules/purchase-handler.js:509-548`

**Flow (saat purchase status → confirmed):**

1. Fetch purchase_items + material info
2. For each item: fetch live material record
3. Calculate total hpp from item qty × unit_cost
4. `Dr 1-1300 Persediaan / Cr Kas (cash) atau Cr 2-1002 Hutang Usaha (credit)`
5. Wrap in `ctx.waitUntil(createJournalEntry(...))`

**Note:** Material cost immediately becomes asset (1-1300), not expense. COGS recognized only saat order done.

### Account Transfer → Kas-to-Kas Transfer

**Location:** `worker/modules/finance/handler.ts`

**Flow (POST /finance/accounts/transfers):**

1. Fetch source + dest account COA
2. `Dr dest_coa / Cr src_coa` (both 1-11xx kas/bank accounts)
3. Wrap in `ctx.waitUntil(createJournalEntry(...))`
4. Memo: `Transfer {src_account_nama} → {dest_account_nama}`

**Note:** Transfer excluded from cashflow gross inflow/outflow (net-only). Transfer DOES affect per-account balances.

---

## Chart of Accounts (COA)

### Asset (1-xxxx)
| Kode | Nama | Linked Account? | Notes |
|------|------|---|---|
| 1-1101 | Kas Kecil | ✅ | Default kas |
| 1-1102+ | Bank (BCA, Mandiri, etc.) | ✅ | Per account |
| 1-1200 | Piutang Usaha | ❌ | Accrual receivable |
| 1-1300 | Persediaan Bahan Baku | ❌ | Material inventory asset |
| 1-1400 | PPh Dibayar Dimuka | ❌ | Tax prepaid |

### Liability (2-xxxx)
| Kode | Nama | Notes |
|------|------|---|
| 2-1001 | Uang Muka Customer | Customer DP |
| 2-1002 | Hutang Usaha | Supplier credit |
| 2-1003 | PPN Keluaran | Output tax (PKP) |

### Equity (3-xxxx)
| Kode | Nama | Notes |
|------|------|---|
| 3-3001 | Laba Ditahan | Carried forward profit (auto-create closing entry) |

### Revenue (4-xxxx)
| Kode | Nama | Trigger |
|------|------|---|
| 4-1001 | Pendapatan Retail | Order type = 'direct' |
| 4-1002 | Pendapatan Project | Order type = 'design_prod' atau 'file_prod' |
| 4-9001 | Pendapatan Lain | Manual inflow default |

### Expense (5-xxxx)
| Kode | Nama | Trigger |
|------|------|---|
| 5-1001 | HPP Penjualan | Order done COGS |
| 5-1002 | Biaya Material | ~~Deprecated~~ (was purchase, now 1-1300) |
| 5-3004 | Beban Operasional | Manual outflow default |
| 5-9001 | Beban PPh | Order done PPh |

---

## HPP Calculation & COGS Accuracy

### The Gap (Pre-fix)
- `order_items.hpp` frozen at item-add time (snapshot from product.hpp or material.harga_beli)
- If material cost changed before order done → stale COGS
- Zero-hpp items silently dropped from COGS journal (but revenue still recorded)
- Journal & P&L report diverged on fallback logic

### The Fix (Phase 4)

#### C1: Zero-HPP Fallback
- BEFORE: `if (hpp <= 0) skip item from COGS` → revenue without cost
- AFTER: `if (hpp <= 0) fallback to material.harga_beli` + warning
- Journal & P&L report both use same fallback

#### C2: Aligned Fallback Logic
- **COGS Journal** (orders-core-handler.js:524-527):
  ```javascript
  if (item.tipe === 'material' && (stored_hpp <= 0)) {
    const mat = fetch material → live harga_beli
    use live_harga_beli
  }
  warnings.push('Item hpp was 0, used live material cost')
  ```
- **P&L Report** (finance/engine.ts:118):
  ```typescript
  hpp = it.hpp || mat.harga_beli || it.h  // same fallback chain
  ```

#### C3: Re-snapshot at Order Done
- BEFORE: use stored `order_items.hpp` (frozen since add time)
- AFTER: 
  ```javascript
  const liveHargaBeli = await fetch(material).harga_beli // current price
  if (liveHargaBeli !== stored_hpp) {
    warnings.push(`Material cost changed: ${stored_hpp} → ${liveHargaBeli}`)
  }
  use liveHargaBeli for COGS journal
  ```

---

## Reporting Architecture

### Report Builders (engine.ts)

#### `buildTrialBalance(from, to, journalLineSums)`
- Group journal_lines by COA
- Sum debit & kredit per COA
- Return: per-COA detail + totals + balanced flag
- Used by: `/finance/trial-balance`

#### `buildGeneralLedger(coa, from, to, opening, lines)`
- Fetch journal_lines filtered by COA + period
- Calculate running balance per line
- Return: opening balance + transaksi + closing balance
- Used by: `/finance/general-ledger`

#### `buildPLAggregateFromJournal(from, to, coas)`
- Sum revenue (4-xxxx) - expense (5-xxxx) per period
- Return: pendapatan, hpp, beban, laba_bersih
- Used by: `/finance/pl-aggregate`

#### `buildPLComparative(period1, period2)`
- Call buildPLAggregateFromJournal for each period
- Calculate absolute + % variance
- Return: side-by-side comparison
- Used by: `/finance/pl-comparative`

#### `buildNeracaFromJournal(as_of)`
- Fetch all journal_lines up-to as_of date
- Group by COA type (aset, liabilitas, ekuitas)
- Calculate balances: sum(debit) - sum(kredit) per COA
- Compute laba_periode = revenue - expense
- Return: formatted balance sheet
- Used by: `/finance/neraca`

#### `buildInventoryReconciliation(as_of, journalBalance, materials, allocation)`
- Compare journal 1-1300 balance vs Σ(material.stok_qty × harga_beli)
- Allocate journal balance to materials via purchase/order proportional split
- Calculate variance & status (ok/warning/critical)
- Return: per-material detail + summary
- Used by: `/finance/inventory-reconciliation`

---

## Database Schema Additions (Phase 1-4)

### Migrations Applied

#### `20260614100000_journal_extend_tax_source_types.sql`
- Extend `journal_entries.source_type` CHECK to include `'order_ppn'`, `'order_pph'`
- Before: `('order_payment','purchase','hutang_payment','transfer','manual','order_done')`
- After: includes `'order_ppn'`, `'order_pph'`, `'closing'`

#### `20260614110000_create_closed_periods.sql`
- New table: `closed_periods { id, period_start, period_end, closed_at, closed_by }`
- GIST overlap exclusion: prevent overlapping closed periods
- RLS: service_role full, authenticated read-only
- Seed COA 3-3001 Laba Ditahan (if not exist)

### No Breaking Schema Changes
- `journal_entries`, `journal_lines`, `materials`, `order_items`, `accounts` — existing schema preserved
- All changes are additive (new columns, new tables, extended constraints)
- Backward compatible with existing data

---

## Deployment & Safety

### Order of Deployment
1. Apply Supabase migrations (via CLI or dashboard)
2. Deploy Worker: `cd worker && wrangler deploy`
3. Push frontend: `git push origin main` (CF Pages auto-deploy)

### Safety Checks Pre-Deployment
- ✅ Dry-run worker compile: `wrangler deploy --dry-run`
- ✅ Test end-to-end: create order → add item → mark done → check journals balanced
- ✅ Verify migrations applied: check `information_schema.tables` for `closed_periods`
- ✅ Check RLS policies applied: verify service_role can read/write, anon cannot

### Rollback Plan
If deployment breaks production:
1. Revert Worker: deploy prior git commit via `git checkout <commit> -- worker/ && wrangler deploy`
2. Revert migrations: ~~cannot easily rollback~~ (design as additive-only)
3. Keep frontend as-is (forward-compatible)
4. Contact user for manual data recovery if needed

---

## Integration Points

### Frontend (webapp)
- Display warnings from `/finance/*` endpoints (order done response.warnings)
- Show trial-balance status badge (balanced: green, mismatched: red)
- Reconciliation dashboard: journal vs operational stock
- Period selector + lock status

### Mobile
- No changes to `/orders/*`, `/finance/*` response format
- Mobile endpoints (`GET /orders/{id}`) unaffected
- Finance reporting not exposed to mobile (yet)

### External Systems
- None currently (Trello sync is separate via order-attachments)

---

## Future Enhancements

### Out of Scope (Phase 5+)
- Period-by-period budget vs actual
- Multi-currency support
- Cost allocation (overhead → orders)
- Financial drill-down by profit center
- Automated tax filing export

### Known Limitations
- No audit log for journal mutations (create-only, no update/delete in production)
- No approval workflow for closing periods
- No user-level access control (all authenticated users see all reports)
- HPP re-snapshot only at order done (not continuous revaluation)

---

## Testing Checklist

- [ ] Single order: DP → done, verify 4+ journals balanced (DP, revenue, COGS, tax)
- [ ] Trial balance: query `/finance/trial-balance`, debit = kredit
- [ ] Inventory reconciliation: `/finance/inventory-reconciliation`, variance < 1%
- [ ] Material cost change: add item (cost 50k) → change material cost (60k) → order done → verify warning + COGS uses 60k
- [ ] Zero-hpp: add item with hpp=0 → order done → verify fallback + warning
- [ ] Period closing: close month → try insert entry in closed month → rejected (422)
- [ ] Reopen period: reopen → retry insert → accepted
- [ ] General ledger: query per-material, running balance correct
- [ ] Comparative: 2-month variance calculated correctly

