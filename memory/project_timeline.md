# Modul Timeline — Audit & Implementasi (2026-05-20)

## Arsitektur

- **Page HTML**: `id="page-timeline"` — minimalis: tabs + list container
- **Data**: `TIMELINE_ORDERS` array, diisi `loadTimelineOrders()` dari `GET /timeline-orders`
- **Key functions**: `loadTimelineOrders()`, `rTimeline()`, `tlQuickAction()`, `refreshTimelineNowGuarded()`
- **Role tabs**: `TL_TABS` object — cs / design / production masing-masing dapat set tab berbeda
- **Modal**: shared `mo-ord`, dibuka via `openOrdFromTimeline(id)` → mode snapshot

## Koneksi ke Penjualan

| Titik | Cara |
|---|---|
| Data | `TIMELINE_ORDERS` & `ORDERS` array terpisah, endpoint berbeda |
| Modal | Shared `mo-ord`, dibedakan via `_ordModalSource` flag |
| Status update | Sync ke dua array sekaligus |
| Quick action | `tlQuickAction()` advance status tanpa buka modal |
| Role key | `cs_direct` untuk direct orders (skip design/production tabs) |

## Brief Desain dan Brief Revisi

- `orders.catatan` adalah brief desain awal. CS mengisinya saat order masih draft/negotiation; setelah konfirmasi brief ini menjadi read-only untuk role berikutnya.
- Saat status `design_review`, tombol **Minta Revisi** membuka dialog brief revisi. Brief wajib diisi sebelum status berubah ke `revision_requested`.
- Brief revisi disimpan sebagai `order_timeline.catatan` pada transisi `design_review → revision_requested`, sehingga setiap putaran revisi memiliki histori sendiri dan tidak menimpa brief awal.
- Endpoint `/timeline-orders` mengirim `latest_revision_brief`; kartu dan modal menonjolkannya selama tahap `revision_requested`, pengerjaan revisi, dan review berikutnya.

## Catatan Label 2026-06-08

- Tahap akhir Kanban ditampilkan sebagai `Finalisasi`, bukan `Serah Terima` / `Serah Pasang`.
- Key internal tetap `serah` dan status internal tetap `handover_pending`, `picked_up`, `installation_scheduled`, `installation_done`.
- Stage rail order detail memakai label `Finalisasi` untuk stage `delivery`; nama stage DB tidak diubah.

## Gap Yang Sudah Difix ✅

| ID | Prioritas | Deskripsi | Status |
|---|---|---|---|
| TL1 | MEDIUM | Kartu terlalu minimalis — tambah order_type badge, catatan preview, deadline display | ✅ DONE |
| TL2 | MEDIUM | Sorting by deadline (terdekat ke atas), fallback updated_at | ✅ DONE |
| TL3 | LOW | Design role lihat tab in_production & production_done (confusing) — removed | ✅ DONE |

## Gap Yang Belum Dikerjakan

| ID | Prioritas | Deskripsi |
|---|---|---|
| TL4 | LOW | `tlQuickAction` untuk `done` masih N+1 (fetch items+payments) — defer sampai ada aggregate endpoint |

## Batasan Yang Tidak Boleh Diubah

- **`ORDER_STATUS_META` & `ORDER_NEXT_MAP`** di `order-workflow.js` — shared dengan Penjualan
- **`openOrdFromTimeline(id)`** — dipanggil dari kartu timeline, signature tidak boleh berubah
- **`_ordModalSource` flag** — dipakai modal `mo-ord` untuk bedakan context
