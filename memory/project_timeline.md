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

## Finalisasi satu langkah & penanda order (2026-10-11)

- Kolom Finalisasi: `production_done` tampil "Siap Diserahkan"; tombol cepat **Selesaikan** membuka sheet
  `#mo-finalisasi` (orders-finalisasi.js) — pilih diambil/dipasang → satu PUT `{done, cara_serah}`, atau
  jadwalkan pemasangan. `ORDER_NEXT_MAP` cs/cs_direct/admin untuk semua status Finalisasi =
  `{ label: 'Selesaikan', next: 'done', finalisasi: true }`; peta produksi tidak berubah
  (`installation_scheduled → installation_done`).
- Penanda kartu: Telat (aturan tunggal `AppWorkflow.isOrderOverdue`) dan "Diam N hari" (`status_sejak`
  dari `/timeline-orders`, ≥ 14 hari). Chip kepala `#tl-penanda` = jumlah + filter (juga Kalender).
- `nextAction(o, {roleCategory, userRole})` di order-workflow.js — satu-satunya logika `cs_direct`
  (kartu, seret kartu, modal). `_tlQuickAction` tidak lagi menimpa `_oj` (order di modal).

## Produksi dua tim: Cetak & Cutting → Rakit & Finishing (2026-10-22)

Keputusan pemilik: operator mesin (cetak/cutting) dan tim fabrikasi (rakit) orang yang berbeda;
cutting cukup "antre → selesai"; aturan wajib foto dokumentasi dihapus.

- Kolom: Antrian | Desain | **Cetak & Cutting** (`cutting`: `ready_for_production`) | **Rakit &
  Finishing** (kunci lama `produksi`: `ready_for_assembly`, `in_production`) | Finalisasi. Kunci
  `produksi` dipertahankan supaya pilihan tab HP & urutan kartu di localStorage tetap berlaku.
- Status baru `ready_for_assembly` ("Siap Dirakit"): sesudah cutting selesai, ATAU langsung dari
  desain (order tanpa cutting). `ready_for_production` = "Antri Cetak/Cutting". Pekerjaan yang cuma
  cutting/gravir/stiker: `ready_for_production → production_done` ("Selesai, tanpa Rakit").
  `ready_for_production → in_production` tetap sah untuk klien lama.
- `ORDER_NEXT_MAP` punya `alt` (pilihan kedua) → tombol kecil `.kcard-qbtn--alt` di kartu, `#mo-ord-act2`
  di modal, dan sah sebagai tujuan seret kartu. Peta baru `cutting`; `production` tetap bisa menandai
  cutting selesai (akun produksi yang ada tidak macet sebelum operator dipindah ke peran baru).
- Peran: `roles.kind = 'cutting'` ("Cetak & Cutting", migrasi `20261022061719`, dijalankan pemilik di
  SQL Editor). Notifikasi `ready_for_production` → cutting, cadangan production kalau belum ada akun
  cutting aktif (`ORDER_NOTIF_TRIGGERS.cadangan`); `ready_for_assembly` → production.
- Aturan HP "satu kolom" di `_core.css` ditulis PER KUNCI kolom — kolom baru wajib ditambah barisnya
  (tanpa itu tab kolom itu menampilkan semua kolom; check-erp kini memeriksa kolom yang tampil).
- Desktop: kolom 220–304px (`flex: 1 1 220px`) supaya lima kolom muat di 1366/1440; judul satu baris,
  keterangan kolom disembunyikan di kolom < 280px (`@container`, satu-satunya container query app).
- Data yang mendasari (Agt–Okt 2026): 109/280 "Mulai/Selesai Produksi" berselang < 2 menit; 267/279
  "Mulai Produksi" dari satu akun "Operator"; cutting saja median 1,3 jam vs rakit 25 jam; 55/285 order
  file desainnya diganti sesudah dikirim ke produksi (belum ada notifikasi — usulan lanjutan); hanya
  18/279 order punya foto dari akun produksi (aturan "wajib foto" menghitung file desain).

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

## Tampilan HP (2026-10-11)

- HP: tab kolom `#tl-col-tabs` + `#kanban-board[data-kolom-hp]` → satu kolom selebar layar (gulir
  halaman, bukan scroller 4 kolom 86vw). Bawaan per `roleCategory`; pilihan di localStorage
  `lacos_tl_kolom_hp:<userId>`. Kolom diberi `data-kolom` di skeleton & render pertama.
- Kalender: posisi garis hari ini/penanda bulan/akhir pekan = `calc(var(--tl-cal-label-w) + Npx)`.
- Tombol cepat kartu ≥ 40px di `pointer: coarse`.
