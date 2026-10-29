# Project Backlog — Lacos WebApp & Landing

> Item di sini adalah fitur planned yang belum urgent. Tidak perlu dikerjakan sekarang.
> Last reviewed: 2026-06-08, setelah webapp desktop dianggap feature-complete untuk fase sekarang.

---

## Webapp Desktop — Selesai dari Backlog Lama

Item audit lama yang sudah tidak menjadi gap:
- **PO7**: Export Excel PO / Hutang Dagang sudah tersedia via view aktif Pengadaan.
- **PROD1**: Export Excel daftar produk sudah tersedia.
- **PROD2**: Duplicate produk sudah tersedia.
- **PROD3**: `shop_enabled` indicator di product card sudah tersedia.
- **PROD4**: Filter by kategori di produk grid sudah tersedia.
- **Calculator Cost Model**: Jasa luar, jumlah pcs, HPP bahan/jasa/total, Simpan Produk, dan Buat Order dari Calculator sudah diimplementasikan lokal.

---

## Webapp Desktop — Remaining Gaps

Belum dikerjakan dari sesi audit:
- **P8 RESOLVED**: `order_type` DB mismatch sudah dikonfirmasi — DB constraint punya 4 nilai (`design_prod/file_prod/retail/direct`), tapi **UI modal hanya expose 2**: `design_prod` (Produksi) dan `direct`. `file_prod`/`retail` ada di DB tapi tidak diekspos di frontend. Keputusan: biarkan begitu, cukup dokumentasi.
- **K6 DONE 2026-10-10**: Excel buku besar (akun ini / semua akun) + Mutasi Kas sesuai filter. Lihat `project_keuangan.md`.
- **K7**: `deleteAkun` pakai `confirmAction()` bukan `showConfirm()`
- **K8 DONE 2026-10-10**: Komparasi laba rugi per akun (vs bulan lalu / tahun lalu) + Excel.
- **TL4**: `tlQuickAction` untuk `done` masih N+1 — defer sampai ada aggregate endpoint
- **Tax Antisipasi**: NPWP/PKP customer & supplier, `tax_withholding`, tab Pajak order detail, dan tab Pajak Keuangan masih planned. Lihat `memory/project_tax_antisipasi.md`.
- **User Manager RBAC**: refresh permission dari DB, route permission map, delegation rules. Lihat `memory/project_user_manager_permission_plan.md`.
- **Mobile app native (Quasar/Capacitor)**: di-scrap 2026-07-23, folder `mobile/` sudah dihapus dari repo. Kalau ada kebutuhan akses mobile ke depan, arahnya ke "Mobile-Friendly Webapp" (responsive layout `frontend/`) — lihat section di bawah, bukan app native terpisah lagi.

---

## Release / Promotion Notes

- Perubahan Calculator terbaru membutuhkan migration `20260608163000_allow_jasa_vendor_order_items.sql` sebelum frontend/Worker yang membuat `jasa_vendor` dipromote.
- Urutan aman untuk perubahan yang menyentuh Calculator order flow: DB migration → Worker deploy → frontend Pages deploy.
- Worker masih manual deploy via Wrangler; Pages frontend auto deploy dari push `main`.
- Device saat ini tidak punya `npm`/`npx`/`supabase`/`wrangler`; lakukan migration dan Worker deploy dari device lain yang sudah punya CLI/auth.

---

## ZKTeco Absensi Integration — Sudah berjalan (catatan rencana awal)

> Status terkini ada di `project_hr_attendance_payroll.md`. Bagian ini catatan desain awal; yang berbeda dari implementasi sudah dikoreksi.

Arsitektur: **ZKTeco LAN/WLAN → Local Agent (Python) atau ADMS push → Cloudflare Worker → Supabase → Webapp laporan**

Key decisions:
- Agent: `frontend/agent/attendance-agent.py` saja (pemasang Windows `pasang-agent-absensi.ps1`, 29 Okt 2026) (agent Node dihentikan 10 Okt 2026), auto-sync di menit :20 & :50 tiap jam (30 detik / 5 menit membuat mesin "Bekerja" terus, 29 Okt 2026), wajib `AGENT_SECRET`
- Worker endpoints: `POST /attendance/agent/sync`, `GET /attendance/logs`, `GET /attendance/report/daily|monthly`, `GET/PUT /attendance/mapping`
- Auth agent pakai header `Authorization: Bearer <ATTENDANCE_AGENT_TOKEN>` (bukan cookie)
- Tabel Supabase: `attendance_devices`, `attendance_device_users`, `attendance_logs`, `attendance_sync_runs`
- Modul webapp `Absensi` diatur izin `absensi:*` (bukan nama role), tab: Absensi Saya, Harian, Bulanan, Log, Mapping, Device
- Laporan: punch pertama = jam masuk, punch terakhir = jam pulang. Default jam masuk `09:00`
- Deduplicate di Worker via unique key `device_id + device_user_id + timestamp`

---

## Landing Page — Low Priority / Planning

### Brief PDF → Surat Penawaran Formal
Polish brief download jadi dokumen resmi untuk segmen B2B/instansi:
- Inject nama customer + instansi dari lead modal ke PDF
- Tambah kolom "Diajukan kepada", nomor referensi, footer "Berlaku 14 hari"
- Prioritaskan kalau ada permintaan dari segmen instansi/korporat

### WA Notifikasi Order
- Kirim WA otomatis ke customer saat status order berubah (confirmed, done)
- Via Fonnte / WA Business API
- Worker sudah aware status change di timeline handler
- Deferred: perlu setup WA Business account

### Mobile-Friendly Webapp
- Sidebar → bottom navbar, tabel → card layout, modal → full-screen
- Breakpoint: mobile <768px, tablet 768–1024px
- Project besar, single-file 17.000+ baris — bertahap per komponen

### Security Hardening
- File upload: validasi MIME type + size limit di Worker
- Article content: sanitize HTML/Markdown sebelum disimpan
- Rate limiting pada `/public/leads` dan `/public/estimate`

---

## Isometric Configurator — Layer SVG Asset Spec
- Artboard **flat** (tidak perlu pre-skew isometrik) — kode handle transform
- Aspect ratio idealnya ≈ rasio w:h produk paling umum (neonbox: 2:1)
- Upload via webapp Media Library → set di finishing option "Layer SVG"
- Sudah implemented: affine shear transform `matrix(1, tan30, 0, 1, ox, Dv_y)` di dalam SVG `<image>`
