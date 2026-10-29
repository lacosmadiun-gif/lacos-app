# Modul Penjualan — Audit & Implementasi (2026-05-20)

## Arsitektur

- **File utama**: `frontend/index.html` (monolith)
- **Modules**: `frontend/modules/order-workflow.js` (STATUS_META, NEXT_MAP), `frontend/modules/orders/modal-domain.js` (computeOrderTotals), `frontend/modules/orders/render.js` (renderSummaryRows)
- **Page HTML**: `id="page-penjualan"` — tabs + `#ord-list`
- **Modal HTML**: `id="mo-ord"` — fullscreen, 720px wide
- **Key functions**: `loadOrders()`, `rOrd()`, `openAddOrder()`, `openOrd()`, `renderOrdModal()`, `advOrdStatus()`

## Fitur Yang Sudah Berjalan

- List order: tab filter (Semua/Draft/Dikonfirmasi/Design/Produksi/Selesai/Dibatalkan) + search by nomor/customer
- Buat order baru → auto draft, langsung buka modal
- Modal order: tipe (Produksi/Direct), customer autocomplete dari CUSTOMERS + **tambah pelanggan inline**, catatan, deadline, items (produk atau material), pembayaran, lampiran, riwayat timeline
- Status workflow role-aware + `cs_direct` shortcut untuk direct order (skip design/production)
- Edit item: CS bisa ubah qty **dan harga_satuan**
- Export Excel list order via SheetJS (`exportOrderExcel()`)
- Customer phone input di modal (`saveOrdTelp`)
- Deadline/target selesai input di modal (`saveOrdDeadline`)
- Finance toggle (eye icon): tampilkan HPP + margin per item — via `hasPermission('keuangan')`

## Nota untuk pelanggan retail — PNG + Dot Matrix (2026-10-09)

Order retail: nota dikirim ke pelanggan sebagai **gambar PNG** lewat WhatsApp, lalu
dicetak fisik (**Dot Matrix**) saat pengambilan. Keduanya dari pratinjau Nota (`printNota()`).

- PNG = halaman PDF pratinjau yang SAMA (faktur A4, template aktif maupun
  `_printNotaLegacy`), dirasterisasi pdf.js 3.11.174 (`APP_CDN_LIBS.PDFJS`, UMD) di
  `pdfUrlToPngBlob()` (`pdf-render-engine.js`). Bukan layout kedua — jangan membuat versi
  "khusus gambar" yang bisa berbeda isi dari cetakan.
- Skala 2 (lebar ±1191 px), diturunkan untuk dokumen panjang (batas kanvas Safari iOS);
  kertas kosong di bawah isi halaman terakhir dipangkas.
- Tombol muncul hanya kalau pemanggil mengoper `{ image: { name, text } }` ke
  `generatePdf(…, opts)` / `showPdfPreviewModal(url, filename, opts)` — sekarang hanya nota.
  HP: **Kirim gambar** (Web Share → pilih WhatsApp); gambar disiapkan di latar begitu
  pratinjau terbuka, karena Safari menolak `share()` kalau jeda sejak ketukan terlalu lama
  (`NotAllowedError` → "ketuk sekali lagi", ketukan kedua langsung). Laptop: **Unduh gambar**
  + **Salin gambar** (clipboard, tempel Ctrl+V di WhatsApp Web).
- **Rekening transfer** di Nota (PDF `_printNotaLegacy` & Dot Matrix) = satu konstanta
  `_ORDER_DOC_REKENING` di `order-documents.js`. Sejak 22 Okt 2026: rekening perusahaan
  BCA 1773 115 757 a/n CV. Langgeng Cipto Sejahtera (dulu rekening pribadi). Template
  `invoice` yang kelak dibuat di Template Manager menulis rekeningnya sendiri sebagai label —
  ganti di sana juga; `templates/accurate-faktur-penjualan-lacos.visual-designer.json` sudah
  memakai rekening baru.
- Uji: `frontend/tools/check-erp.mjs` bagian 9 (termasuk teks rekening di PDF & Dot Matrix).

## Pembayaran tunai — uang diterima & kembalian (2026-10-27)

- Form Catat Pembayaran di modal order: akun bertipe `kas` → blok "Uang dari pelanggan"
  (`#pay-tunai`), pilihan cepat Uang pas + maks 3 pecahan di atas tagihan (5rb/10rb/20rb/50rb/100rb),
  kembalian/kurang langsung terhitung. Akun bank → blok tersembunyi, alur lama.
- Nominal yang dikirim = yang dibayarkan ke order; uang diterima & kembalian masuk `catatan`
  pembayaran (Worker sudah menerimanya, tidak dipakai jurnal) dan tampil di Riwayat Bayar
  (`.od-pay-cat`, juga alasan refund).
- Uang diterima < nominal → ditolak (toast). Nominal tunai > sisa tanpa uang diterima → tombol
  "Hitung kembalian" (nominal jadi sisa, angka tadi jadi uang diterima) + konfirmasi saat simpan.
- Belum: kolom terstruktur `uang_diterima/kembalian`, cetak di nota, laci kasir otomatis (ESP32 /
  drawer-kick printer struk) — usulan, belum ada keputusan perangkat.
- Uji: `check-erp.mjs` §11b (1440 & 390 sentuh).

## Modal order dirapikan (2026-10-27)

- Permintaan pemilik: modal Penjualan "kurang rapi", "Progres Pengerjaan" cuma noise. Stepper 3 tahap
  (`#mo-ord-hero`) dibuang di semua mode.
- Prinsip: tidak ada yang tampil dua kali. Status hanya di lencana judul, deadline hanya di kolom kiri,
  angka bayar hanya di blok Pembayaran (`payBlockHtml`, dipakai draft & berjalan).
- Tipe terkunci = label diam (`.od-type-tetap`); checklist kosong read-only disembunyikan;
  "Dibuat 02 Okt 2026"; jarak kartu info → Item 32 → 20px.
- "Area Risiko" (kotak merah) → baris kalem `.od-bahaya` + tombol teks merah; konfirmasi tetap
  (permintaan pemilik, 27 Okt).
- Belum disentuh (bisa berikutnya): kode mati `customerSectionHtml` cabang non-snapshot di
  `renderOrdModal`.
- Uji: `check-erp.mjs` §3 (tiga cek modal rapi).

## Gap Yang Sudah Difix ✅

| ID | Prioritas | Deskripsi | Status |
|---|---|---|---|
| P1 | HIGH | Direct order workflow (cs_direct) | ✅ DONE |
| P2 | HIGH | Edit item harga_satuan | ✅ DONE |
| P3 | MEDIUM | Deadline field (DB + modal input) | ✅ DONE |
| P4 | MEDIUM | Customer phone input di modal | ✅ DONE |
| P5 | MEDIUM | Tab filter Design + Produksi | ✅ DONE |
| P6 | LOW | Export Excel list order | ✅ DONE |
| P7 | LOW | Tambah pelanggan baru dari modal | ✅ DONE |

## Gap Yang Belum Dikerjakan

| ID | Prioritas | Deskripsi |
|---|---|---|
| P8 | DONE | `order_type` DB mismatch utama sudah dirapikan: create order dan tombol Produksi web memakai `design_prod`, Direct tetap `direct`. `file_prod/retail` belum menjadi pilihan UI web. |

## Batasan Yang Tidak Boleh Diubah

- **Signature `generatePdf('invoice', data, filename, fallbackFn, opts)`** — dipakai `printNota()` (`opts.image` = tombol PNG)
- **`ORDER_STATUS_META` & `ORDER_NEXT_MAP`** di `order-workflow.js` — dipakai Timeline juga
- **`openOrdFromPembukuan(id)` & `openOrdFromTimeline(id)`** — dipanggil dari Keuangan & Timeline
- **`_ordModalSource` flag** — `'penjualan' | 'timeline' | 'pembukuan'`
- **`harga_satuan` di order_items** — snapshot saat dibuat, independent dari harga_jual produk saat ini

## Finalisasi & tenggat (2026-10-11)

- Tab `serah` (Finalisasi) memuat `production_done` (dulu di tab Produksi) — sama dengan kolom Timeline.
- Modal order: tombol utama "Selesaikan" membuka sheet Selesaikan (bukan PUT langsung); "Jadwalkan
  Pasang" pindah ke sheet. Total/sisa tagihan modal = `AppWorkflow.hitungTagihan` (dipakai sheet juga).
- Badge OVERDUE/LEWAT memakai `AppWorkflow.isOrderOverdue`; daftar tidak lagi mengganti `_ordOverdueSet`
  (milik Dashboard) dengan isi satu halaman.


## Tampilan HP (2026-10-11)

- Filter (periode/tanggal/tipe/urutan) dibungkus `.ord-filter-set`; di HP node-nya dipindah ke sheet
  `#mo-ord-filter` (`_ordFilterTempatkan`, matchMedia), tombol "Filter (n)". Ringkasan satu strip.
- Modal order HP: `.od-rail-actions` dipaku di dasar (kedua mode), baris item `.od-items--*`/`.od-it-*`,
  tanpa font-size inline di input (zoom iPhone).

## Izin data penjualan (2026-10-11)

- Uang order (nilai, diskon, DPP, HPP anggaran, harga/HPP item, pembayaran, SPH) hanya untuk izin
  `penjualan` atau `keuangan`. Penegaknya Worker: `worker/modules/order-money.js` + pembungkus di
  `router-compose.js` (tabel order hanya bisa dibaca `service_role`, jadi Worker satu-satunya pintu).
- Rute yang dipanggil semua peran DISENSOR (200), bukan 403 — tab lama tidak memunculkan toast.
  Laporan keuangan & Mutasi Kas → 403 tanpa `keuangan`; `/hutang` → `keuangan`/`pengadaan`;
  `/finance/accounts` → saldo hanya `keuangan`, nama akun untuk penjualan/pengadaan/HR bayar.
- Kolom uang di body tulis dari peran tanpa izin uang dibuang (klien tersensor tak bisa menulis nol).
- Id order/item/dokumen wajib UUID & `?status=` wajib nama status — dulu id ber-`&` bisa menyuntik
  `select=*,order_payments(*)` karena dirangkai tanpa escape.
- UI: tanpa izin `penjualan`, `openOrd` selalu mode Timeline baca-saja dari pintu mana pun.
- Peran produksi per 11 Okt: hanya Admin & CS yang melihat uang; Designer, Production, Digital
  Marketing tidak (Marketing tanpa izin dashboard — halaman awalnya Leads; `roles.kind` NULL).
- Belum: izin TULIS order (batal/hapus/status cukup login), `harga_beli` audit material, harga
  `/purchases` & katalog.
