# Memory Index

> Memory dipindah ke dalam repo (`memory/`) agar portabel di semua PC. Baca ini PERTAMA setiap sesi baru.

## Repo Hygiene
- [Repo Cleanup Audit](repo_cleanup_audit.md) - peta working tree `lacos-app`, risiko per layer, urutan commit/branch, dan aturan staging agar cleanup tidak mencampur fitur

## Local Dev
- [Local Dev Supabase + Worker](local_dev_supabase.md) — setup Docker Supabase lokal + worker/frontend localhost untuk debug tanpa menyentuh data live (2026-05-25). Lihat juga README.md section "Local Dev" untuk instruksi lengkap per device baru.

## Mobile App (Aktif dikerjakan)
- [Mobile App](project_mobile.md) — **BACA INI DULU** jika menyentuh folder `mobile/`. Quasar v2 + Capacitor v7, semua fitur, gotchas, API endpoints, status implementasi (2026-05-21)

## Webapp Desktop — Fitur Terbaru
- [Dashboard](project_dashboard.md) — SELESAI 2026-06-06: hero KPIs, health row (hutang/piutang/overdue), SVG area chart, period picker, order pipeline
- [Sidebar Navbar](project_sidebar.md) — SELESAI 2026-06-06: grouped nav + flyout (Untitled UI style), arsitektur JS/CSS lengkap, permission integration
- [Phase 2 — Tasks & Deadlines](project_phase2.md) — ⚠️ OUTDATED 2026-06-06: halaman Tugas + Deadline dihapus dari navbar. Diganti checklist inline di order detail (lihat PROJECT_STATE.md sesi 2). `staff_tasks` tabel masih dipakai, sekarang dengan `trello_checklist_id` + `trello_item_id`.
- [Penjualan Redesign](project_penjualan_redesign.md) — DIIMPLEMENTASIKAN LOKAL 2026-06-07: eliminasi N+1, server-side pagination, default tab Aktif, kolom Tipe+Deadline+Pembayaran. Mockup: `design-system/penjualan-mockup.html`. Scope: Worker orders-core-handler.js + frontend index.html.
- [Bahan Baku Redesign](project_bahan_baku_redesign.md) — DIIMPLEMENTASIKAN LOKAL 2026-06-07: summary g2→g4 + card Stok Rendah, pills+search satu baris, hapus kolom Harga Jual, age badge inline ke stok cell. Mockup: `design-system/bahan-baku-mockup.html`. Scope: frontend index.html only.
- [Pengadaan Redesign](project_pengadaan_redesign.md) — DIIMPLEMENTASIKAN LOKAL 2026-06-08: KPI strip 4 kartu, section tabs PO|Hutang, filter bar terpisah, progress bar hutang, alert outstanding, fix HUTANG_STATUS hardcoded hex. Mockup: `design-system/pengadaan-mockup.html`. Scope: frontend index.html only.
- [Keuangan Redesign](project_keuangan_redesign.md) — DIIMPLEMENTASIKAN LOKAL 2026-06-08: 4 KPI chips selalu visible, 3 tab utama (Transaksi|Akun|Laporan), contextual actions di nav, chip period, sub-tabs Laporan. Mockup: `design-system/keuangan-mockup.html`. Scope: frontend index.html only.
- [Produk Redesign](project_produk_redesign.md) — DIIMPLEMENTASIKAN LOKAL 2026-06-08: summary strip 4 KPI, filter kategori chips, margin% + color coding, kode_produk SKU, duplikat product, Export Excel, list view + margin pill. Mockup: `design-system/produk-mockup.html`. DB: `20260608140000_add_kode_produk_kode_material.sql`.

## Webapp Desktop — Modul Pajak
- [Tax Antisipasi](project_tax_antisipasi.md) — SIAP DIKERJAKAN 2026-06-08: MVP data capture PPh 23 — NPWP di customer/supplier, tab Pajak di order detail, tab Pajak di Keuangan, tabel tax_withholding. Bukan Coretax/PPN/period lock.
- [Taxation Module Full](project_tax_module.md) — DESAIN SELESAI (FigJam), DEFER: schema 6 tabel baru + 4 tabel kolom tambahan, 19 API routes, workflow Coretax, period lock + audit log. Kerjakan setelah ada orang pajak.

## Webapp Desktop — Arsitektur & Keputusan Desain
- [Order Cost Model](project_order_cost_model.md) — 3 model bisnis Lacos (in-house/hybrid/makelar), keputusan input lewat Calculator bukan order detail, scope implementasi, dan alasan skip financial reporting diferensiasi untuk sekarang (2026-06-08)

## Webapp Desktop — Referensi
- [Deploy Workflow](feedback_deploy_workflow.md) — urutan deploy worker → pages, jangan skip npm install
- [Landing SEO Indexing](landing_seo_indexing.md) — GSC canonical/crawled-not-indexed reports, live fixes, GitHub auto deploy proof, dan direct article route fix
- [Landing Multipage Rebuild](landing_multipage_rebuild.md) — **IN PROGRESS 2026-06-09**: rebuild SPA monolith → multi-page static HTML. `main.css` + `main.js` DONE. `index.html` dan semua halaman lainnya BELUM. Baca ini sebelum lanjut task ini.
- [Project Backlog](project_backlog.md) — fitur planned landing page & webapp (low priority); lihat juga LACOS_IMPLEMENTATION_PROMPT_PACK.md untuk roadmap 8 phase
- [Neon Sign LED Simulator](project_neon_simulator.md) — arsitektur server-side calc, IP protection, SVG annotation gotcha
- [PDF Visual Designer](project_pdf_designer.md) — arsitektur designer LIVE: cara tambah variabel baru, custom fonts, batasan yang tidak boleh diubah
- [User Role System](project_user_roles.md) — role/permission model, _DEFAULT_PERMISSIONS, hasPermission(), audit fixes 2026-05-20
- [User Manager Permission Acceptance Plan](project_user_manager_permission_plan.md) - plan RBAC backend/frontend untuk sesi berikutnya: refresh permission dari DB, route permission map, delegation rules
- [Modul Penjualan](project_penjualan.md) — audit + implementasi 2026-05-20: SEMUA gap HIGH/MEDIUM/LOW selesai
- [Modul Timeline](project_timeline.md) — audit + implementasi 2026-05-20: TL1/TL2/TL3 selesai
- [Modul Bahan Baku](project_bahan_baku.md) — audit + implementasi 2026-05-20: BB1/BB2 selesai
- [Modul Pengadaan](project_pengadaan.md) — audit + implementasi 2026-05-20: SEMUA gap HIGH/MEDIUM/LOW selesai
- [Modul Keuangan](project_keuangan.md) — audit + implementasi 2026-05-20: K1–K5 selesai; K6/K7/K8 pending
- [Modul Produk](project_produk.md) — audit state 2026-05-20: semua gap MEDIUM/LOW belum dikerjakan

## Implementation Roadmap (LACOS_IMPLEMENTATION_PROMPT_PACK.md)
| Phase | Judul | Status |
|---|---|---|
| Phase 1 | Core Order Management | ✅ Selesai (pre-audit) |
| Phase 2 | Task Assignment + Stage Deadline | ✅ Selesai 2026-05-25 |
| Phase 3 | Customer Portal / WhatsApp Integration | ⏳ Belum dimulai |
| Phase 4 | Advanced Reporting & Analytics | ⏳ Belum dimulai |
| Phase 5 | Inventory & Procurement | ⏳ Belum dimulai |
| Phase 6 | HR & Payroll | ⏳ Belum dimulai |
| Phase 7 | Multi-branch Support | ⏳ Belum dimulai |
| Phase 8 | Mobile Native App | ⏳ Belum dimulai |
