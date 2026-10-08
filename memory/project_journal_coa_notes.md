# Jurnal & COA — Catatan Implementasi

> Konsolidasi dari 2 memory lama (`project_journal_sot`, `project_coa_doubleentry`,
> keduanya per 2026-06-12) + koreksi dari riset 2026-08-10. Arsitektur besar (journal-
> only, accrual, COA kode penting, auto-journal triggers) sudah didokumentasikan di
> `CLAUDE.md` bagian "Finance Scope" — **baca itu dulu**. File ini isinya detail
> implementasi yang tidak ada di CLAUDE.md.

## Status arsitektur

Full migration ke journal-only selesai sejak commit `2040cf7` (2026-06-12). Tabel
`inflow`/`outflow` deprecated — tidak ada write baru ke sana. Semua laporan (Laba Rugi,
Neraca, Cashflow, Tab Transaksi, Tab Akun) baca dari `journal_entries`/`journal_lines`.

## `createJournalEntry` — gotcha

```js
import { createJournalEntry } from './journal-helper.js';
const jeId = await createJournalEntry(sbFetch, env, {
  tanggal, memo, source_type, source_id,
  lines: [
    { coa_kode: '1-1101', debit: nominal, kredit: 0 },
    { coa_kode: '4-9001', debit: 0, kredit: nominal },
  ],
});
// Return value adalah STRING ID langsung, bukan object — pakai jeId, bukan je.id
```

Terima `coa_kode` (di-resolve otomatis ke `coa_id` lewat batch lookup) atau `coa_id`
langsung. Wajib ≥2 baris, sum debit harus sama sum kredit (toleransi 0.001) atau throw.

## `source_type` values (per 2026-08-10, sudah diverifikasi ke migration terbaru)

`order_payment, purchase, hutang_payment, transfer, manual, order_done, order_ppn,
order_pph, closing, order_vendor_jasa, opening_balance, payroll, employee_loan,
subscription`

(`subscription` ditambahkan 2026-10-08 — pembayaran tagihan langganan; `source_id` =
`subscription_charges.id`. Label "Langganan" didaftarkan di peta label Transaksi, Jurnal,
Buku Besar, dan export Excel.)

(Daftar lama cuma sampai `order_done` — sudah bertambah beberapa kali lewat migration
`DROP CONSTRAINT` + `ADD CONSTRAINT` di `journal_entries.source_type` check. Kalau nambah
`source_type` baru, ikuti pola migration yang sama.)

## COA tipe values

`asset`, `liability`, `equity`, `revenue`, `expense` — kolom `tipe` di
`chart_of_accounts`, dipasangkan dengan `normal_balance` (`debit`/`kredit`).
`is_header=true` = node pengelompokan, tidak bisa diposting jurnal langsung (mis.
`4-0000 Pendapatan`). `is_system=true` = protected dari delete lewat `DELETE
/finance/coa/:id`.

## Kas/bank COA detection

Kas leaf nodes = `chart_of_accounts?kode=like.1-11*&is_header=eq.false`, di-link ke
tabel `accounts` via `linked_account_id`. `POST /finance/coa` dengan kode `1-11xx` dan
`is_header=false` auto-create entry `accounts` + link.

## Revenue COA — koreksi penting (2026-08-10)

`4-1001 Pendapatan Retail` dan `4-1002 Pendapatan Project` ada di COA, tapi **`4-1002`
sudah tidak dipakai lagi untuk order baru** sejak fix di
[`orders-core-handler.js`](../worker/modules/orders-core-handler.js) (commit `aa8eb7f`,
2026-08-10) — lihat `project_manager_transition_finreset.md` untuk detail kenapa. Semua
order yang `done` sekarang diakui sebagai `4-1001`, apapun `order_type`-nya (`direct`
atau `design_prod` sama saja — itu tag alur kerja operasional, bukan segmen pendapatan).
`4-1002` masih ada di COA cuma untuk histori jurnal lama, jangan dihapus.

## Bug yang sudah diperbaiki (jangan diulang)

- **P&L untuk periode yang sudah closed** — closing entry (di-tanggal `period_end`) dulu
  ikut kehitung di sum P&L periode itu sendiri, bikin angka nol/salah. Fix: parameter
  `excludeClosing` di `fetchJournalLineSums` (handler.ts) — dipakai di `pl`,
  `pl-aggregate`, `pl-comparative`, `neraca` (untuk `labaPeriode` saja). TIDAK dipakai di
  `trial-balance` dan `close-period` sendiri (mereka justru butuh closing entry ikut
  kehitung). Fixed 2026-08-10, commit `0e63cf5`.
- **Neraca dobel-hitung laba periode yang sudah closed** — `/finance/neraca` default
  `from` dulu selalu 1 Januari, bukan sejak `close-period` terakhir, jadi laba yang sudah
  masuk `Laba Ditahan` ke-hitung ulang di `labaPeriode`. Fix: default `from` = sehari
  setelah `closed_periods.period_end` terakhir. Fixed 2026-08-10, commit `28d2117`.

## Auto-journal triggers (ringkas — detail lengkap di CLAUDE.md)

| Trigger | Journal entry | File |
|---|---|---|
| POST /pembukuan manual outflow | Dr coa_kode (picker) / Cr Kas | `pembukuan-handler.js` |
| POST /pembukuan manual inflow | Dr Kas / Cr coa_kode (picker, default 4-9001) | `pembukuan-handler.js` |
| Purchase confirm (cash) | Dr 5-1002 / Cr Kas | `purchase-handler.js` |
| Purchase confirm (credit) | Dr 5-1002 / Cr 2-1002 | `purchase-handler.js` |
| Purchase void | reversal journal (swap D/K dari jurnal asli) | `purchase-handler.js` |
| Hutang payment | Dr 2-1002 / Cr Kas | `hutang-handler.js` |
| Order payment (DP) | Dr Kas / Cr 2-1001 | `order-payment-handler.js` |
| Order done (revenue+COGS+pajak) | Dr 2-1001+1-1200 / Cr 4-1001 (selalu, lihat di atas) | `orders-core-handler.js` |
| Account transfer | Dr dest_coa / Cr src_coa | `finance/handler.ts` |
