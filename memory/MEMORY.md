# Memory Index

> Memory dipindah ke dalam repo (`memory/`) agar portabel di semua PC. Baca ini PERTAMA setiap sesi baru.

> ## ⛔ Batas isi memory — baca sebelum menulis file baru di sini
>
> Repo ini berada di akun GitHub **perusahaan** (`lacosmadiun-gif`) dan akan diserahkan
> ke perusahaan. Apa pun di folder ini **harus dianggap bisa dibaca owner dan siapa pun
> yang memegang repo**, sekarang atau nanti. Riwayat git juga permanen — menghapus
> tulisan di kemudian hari **tidak** menghapusnya dari histori commit.
>
> **JANGAN pernah menulis di sini:**
> - Penilaian kinerja individu, atau apa pun yang menyebut nama karyawan dengan kelebihan/kekurangannya
> - Gaji, NIK, alamat, data pribadi siapa pun
> - Strategi atau angka negosiasi
> - Rencana karier/pribadi (milik siapa pun)
> - Tuduhan atas pekerjaan orang lain — tulis temuannya sebagai fakta dan keputusan
>   analitis, bukan sebagai kesimpulan tentang niat orang
>
> **Yang boleh:** arsitektur, keputusan teknis, temuan sistem, angka agregat perusahaan,
> peta peran (tanpa nama), rencana kerja. Materi sensitif → simpan di luar repo.

## Operasional
- [Backup database harian](../docs/BACKUP.md) — Supabase Free tanpa backup otomatis → GitHub Actions 02.00 WIB: dump, uji pulih, 7z, Google Drive; pemulihan darurat ke project baru (28 Okt 2026)

## Local Dev
- [Local Dev Supabase + Worker](local_dev_supabase.md) — setup Docker Supabase lokal + worker/frontend localhost untuk debug tanpa menyentuh data live
- [Local Dummy Seed Expected](local_dummy_expected.md) — angka patokan audit seed 3 bulan untuk regression lokal; verifikasi ulang pasca accrual engine

## Webapp Desktop — Modul Utama
- [CRM Lacos](project_crm.md) — Inbox bersama, Pipeline, penawaran = draft order ERP, pengingat & notifikasi, nilai pelanggan, Campaign opt-in/approval, izin CRM di User Manager, dan batas provider WhatsApp
- [CMS Konten](project_cms.md) — cms.lacosindonesia.com: portofolio/artikel/media/hero/logo dipisah dari ERP, auth same-site, gerbang izin marketing di klien + Worker (L12), urutan rilis
- [Transisi Manager & Reset Keuangan](project_manager_transition_finreset.md) — cutover 25 Agustus 2026, temuan trial balance, 2 bug jurnal/neraca yang sudah difix
- [SDM & Kontrak Kerja](project_sdm_kontrak_kerja.md) — peta jabatan 7 orang, gap kepatuhan Disnaker/BPJS, status SOP, temuan corong SPH & rework dari ERP
- [HR, Absensi & Payroll](project_hr_attendance_payroll.md) — model izin eksak + self-service, pemisahan tugas, ADMS pending approval & secret agent, finalisasi payroll atomik dengan jurnal wajib, batas potongan, urutan deploy audit 30 Sep 2026; gaji bulanan dibayar tgl 25 + payroll basi + agent Python saja (audit 10 Okt 2026)
- [Jurnal & COA — Catatan Implementasi](project_journal_coa_notes.md) — gotcha createJournalEntry, source_type values, COA revenue Retail-only
- [Modul Penjualan](project_penjualan.md) — fitur, batasan snapshot harga_satuan, fungsi lintas-modul, tampilan HP (sheet filter, modal), izin data penjualan: uang order & laporan keuangan disensor di Worker (11 Okt 2026)
- [Modul Timeline](project_timeline.md) — arsitektur, koneksi ke Penjualan, Finalisasi satu langkah + penanda Telat/Diam, tab kolom HP, produksi dua tim Cetak & Cutting → Rakit (Okt 2026)
- [Modul Bahan Baku](project_bahan_baku.md) — struktur array M, batasan stok_mutasi, BB10 pending (stok belum atomic), potong stok sekali per order + kerugian material (Okt 2026)
- [Modul Pengadaan](project_pengadaan.md) — rules lifecycle void PO/GR, rollback behavior
- [Modul Keuangan](project_keuangan.md) — audit 9 Okt 2026 (paging >1000 jurnal, izin tulis, refund, koreksi saldo Agt), gaji manual → HR + penerima per karyawan (10 Okt), Closing Harian + Selisih Kas 5-3014 (10 Okt), cicilan pickup + aset tetap & penyusutan (29 Okt), gap frontend lama, batasan ref_id/routing
- [Modul Produk](project_produk.md) — batasan hpp auto-calc, struktur PRODUCT_VARIANTS/FINISHING_OPTIONS
- [Calculator Baru — Channel Letter/Neonbox/Box](project_calculator_baru.md) — tab baru di Calculator, calc_price_configs, font-metrics HPP, follow-up admin link material/resep

## Webapp Desktop — Arsitektur & Keputusan Desain
- [Frontend Architecture](project_frontend_architecture.md) — modular JS, boot rules, batasan keras loader (wajib baca sebelum ubah module-manifest)
- [Dashboard](project_dashboard.md) — peta widget→data source, fungsi render
- [Sidebar Navbar](project_sidebar.md) — arsitektur flyout portal, permission integration
- [Order Cost Model](project_order_cost_model.md) — 3 model bisnis Lacos, keputusan skip financial reporting diferensiasi
- [Rencana HPP Periodik](../docs/HPP_PERIODIK_PLAN.md) — RANCANGAN (belum dikerjakan): biaya bahan dari opname bulanan, HPP resep jadi anggaran; memuat bug B1 (lookup BOM `mat_id` → jasa masuk HPP) dan B2 (`order_material_audit` hilang dari constraint)
- [PDF Visual Designer](project_pdf_designer.md) — cara tambah variabel, custom fonts, batasan produksi; perlu refresh untuk nota/SPH/SPK terbaru
- [User Manager Permission Plan](project_user_manager_permission_plan.md) — desain RBAC target (pending implementasi)

## Webapp Desktop — Modul Pajak
- [Tax Antisipasi](project_tax_antisipasi.md) — MVP data capture PPh 23 siap dikerjakan (migration SQL sudah ditulis)
- [Taxation Module Full](project_tax_module.md) — desain full modul pajak dari FigJam; defer sampai ada orang pajak

## Webapp Desktop — Backlog
- [Project Backlog](project_backlog.md) — fitur planned webapp & landing (K7, TL4, ZKTeco, WA notif, security hardening)

## Landing Page
- [Landing v2](landing_v2_redesign.md) — desain baru 2026-10: site.css/site.js, partials + apply-partials, atribut animasi, perilaku lead/GA/noindex/CMS yang wajib tetap
- [Landing Multipage Rebuild](landing_multipage_rebuild.md) — (versi LAMA, sebelum v2) peta fungsi main.js yang di-override + konstanta NEON_FONTS/API
- [Landing SEO Indexing](landing_seo_indexing.md) — GSC fixes, queue Request Indexing pending, histori fix SEO
- [Jadwal otomatis & agent penjaga](otomasi_jadwal.md) — artikel harian 09.00, laporan SEO Sabtu, agent cloud penjaga (10.30 harian, Sabtu 13.00); log bersama di issue #89 — baca sebelum mengubah otomasi SEO
- [Landing Content Prompt](landing_content_prompt.md) — pointer ke CONTENT_PROMPT.md + aturan etika nama klien
