# HR, Absensi & Payroll

Ditulis ulang setelah audit gap 30 Sep 2026 (branch `fix/hr-audit-gaps`). Kode
utama: `worker/modules/{hr-common,hr-handler,payroll-handler,payroll-compute,payroll-helper,attendance-handler,attendance-policy}.js`,
`frontend/modules/pages/{hr,attendance}.js`.

## Model izin (eksak)

- HR, payroll, dan absensi TIDAK memakai `hasPermission` Worker. Pengecekan ada di
  `hrCaps` / `attendanceCaps` (`hr-common.js`), dan cerminnya di frontend (`hrCaps` di hr.js, `attCaps` di attendance.js).
- Aturan: `all` = admin; kunci persis = boleh; kunci modul polos (`hr`, `absensi`) = akses penuh warisan.
  Izin induk TIDAK memberi izin anak. `CHILD_IMPLIES_PARENT` untuk `hr:*` / `absensi:*` hanya memetakan ke modul polos (supaya menu tampil).
- Kunci: `absensi:view` (absensi diri), `absensi:manage_all`, `absensi:edit_clock` (⇒ manage),
  `hr:view`, `hr:employee_manage` (⇒ view, satu-satunya yang melihat KTP/alamat/rekening/gaji),
  `hr:payroll_view`, `hr:payroll_process` (⇒ payroll_view), `hr:leave_manage`, `hr:overtime_manage`, `hr:loan_manage`,
  `hr:piece_manage` (borongan).
- Nama role BUKAN izin. Bypass `user.role === 'cs'` dihapus; migrasi `20260930100100` memberi role `cs` izin `absensi:manage_all` secara eksplisit.
- Menu HR terbuka untuk semua user login (`self_service`). Tanpa izin HR, user hanya melihat profil, slip, cuti, SPKL, dan kasbon miliknya.
- Pengelola dengan izin selain `employee_manage` melihat direktori nama tanpa data sensitif.

## Pemisahan tugas

Non-admin tidak bisa: memutuskan cuti/SPKL sendiri, mengoreksi absensi sendiri, memindahkan mapping PIN ke/dari profil sendiri,
mengubah gaji/rekening/kuota/status/masa kerja/akun profil sendiri, atau mencairkan/mengubah/melunasi/membatalkan kasbon sendiri.
Bootstrap profil dari nama mesin butuh `hr:employee_manage`; tanpa itu hanya mapping ke profil yang sudah ada.
Perubahan yang menggerakkan uang/kuota tercatat di `hr_audit_log` (tab Riwayat di form karyawan).

## Alur data absensi

- `attendance_logs` = data mentah; koreksi HR ada di `attendance_day_adjustments` (log tidak diedit).
- Hari dikelompokkan per tanggal WIB. String waktu tanpa zona dari mesin/agent dibaca WIB.
- Tap ≤ 5 menit digabung. Masuk+pulang butuh jarak ≥ 60 menit. Satu tap hanya dianggap tap masuk bila ≤ 4 jam setelah batas telat; tap sore = tap pulang (tidak dihitung telat).
- Status turunan: `untracked` (profil belum dimapping ke PIN — bukan mangkir), `upcoming` (hari ini/ke depan), `unpaid` (cuti di luar tanggungan).
- Masa kerja memakai `join_date` … `exit_date`; hari di luar masa kerja bukan mangkir.
- Mapping PIN: tanpa tanggal hanya log yang belum dimapping yang ikut; dengan `backfill_from` log sejak tanggal itu dipindah (untuk koreksi PIN yang dipakai ulang).

## Ingestion

- ADMS (`/iclock/*`): SN baru otomatis terdaftar `pending` dan ditolak 403 sampai disetujui di tab Device; `blocked` selalu 403. Antrean pending maks 20.
- Agent (`/attendance/agent/*`): wajib secret Worker `ATTENDANCE_AGENT_TOKEN` (≥ 16 karakter); tanpa itu 503. Tidak ada lagi secret default di repo.
- Agent ada di `scripts/attendance-agent.{js,py}`, interval 30 detik, env `AGENT_SECRET`, sync inkremental via `scripts/.attendance-agent-state.json` (gitignored).
- Gagal membaca mapping PIN → batch ditolak (500) supaya dikirim ulang; log tanpa `employee_id` tidak pernah diperbaiki oleh kiriman ulang.

## Payroll

- Parameter di `settings.id = 1` (`payroll-helper.js` `mapPayrollSettings`), diubah lewat `PUT /hr/payroll/settings` (butuh `hr:payroll_process`). `PUT /attendance/policy` memakai gate yang sama.
  Termasuk `payroll_max_deduction_pct` (default 50) dan `overtime_max_hours_per_day` (default 4).
- Hitung (`POST /hr/payroll/calculate`) tidak menulis apa pun. Finalisasi menghitung ulang di server.
- Finalisasi: status `draft` dipakai sebagai kunci proses (basi setelah 5 menit). Potongan kuota/kasbon hanya lewat RPC atomik:
  `hr_payroll_apply_leave_deduction`, `hr_payroll_apply_loan_deduction`, `hr_payroll_restore_deductions`.
  Jurnal beban (Dr 5-4001 / Cr 1-1500 / Cr 2-1004) WAJIB; gagal = rollback penuh. Finalisasi ulang memulihkan potongan run lama dulu; kegagalan di tengah tidak memutus tautan jurnal lama.
- Bayar: `account_id` wajib (tanpa fallback COA), tanggal antara awal periode dan hari ini; klaim `finalized → paid` bersyarat. Batal bayar menghapus jurnal pembayaran.
- Total potongan dibatasi persen gaji (PP 36/2021); potongan telat diambil dulu, kelebihannya dihapuskan; cicilan kasbon yang tidak muat ditunda.
  Lembur dibatasi per hari kerja (PP 35/2021). Keduanya kerangka hukum — konfirmasi ke Disnaker.
- Mingguan: gaji dan cicilan kasbon bulanan diprorata per hari kerja.
- Cek tutup buku (`findClosedPeriod`) fail-closed: gagal membaca = aksi ditolak.

## Tenaga borongan (migrasi `20261001100000_hr_borongan`)

- `employee_profiles.pay_basis`: `salary` (default) atau `piece`. Pekerja `piece` tidak memakai gaji pokok/tunjangan
  dan tidak kena potongan/reward kehadiran; upahnya = borongan disetujui + lembur. Tanpa pekerjaan di periode itu = tanpa slip.
  Pekerja `salary` boleh punya borongan; nilainya ditambahkan ke gaji.
- `hr_piece_rates` = katalog tarif (nama, satuan, tarif). Tarif DISALIN ke tiap catatan; mengubah katalog tidak mengubah catatan lama.
- `hr_piece_works` = catatan pekerjaan (karyawan, tanggal, order opsional, volume, satuan, tarif, total = round(qty × tarif) dihitung server).
  Status `pending → approved | rejected`; `approved → rejected` = cabut persetujuan.
- Masuk payroll sebagai `payroll_items.spk_incentives` ("Upah Borongan" di slip, rincian per pekerjaan di `notes` dan `attendance_details.piece_works`).
  Finalisasi mengambil SEMUA pekerjaan disetujui yang `payroll_id` kosong dengan `work_date ≤ akhir periode` (termasuk susulan),
  lalu menandainya lewat RPC `hr_payroll_claim_piece_works` (jumlah tidak cocok → 409 + rollback).
  `hr_payroll_restore_deductions` melepas tandanya (finalisasi ulang / hapus payroll).
- Izin `hr:piece_manage`: catat untuk siapa pun, setujui/tolak, kelola katalog. Karyawan tanpa izin bisa melaporkan pekerjaannya sendiri (pending).
  Pengelola tidak bisa menyetujui borongan miliknya sendiri. Yang sudah dibayar tidak bisa diubah/dicabut.
- Pajak (PPh 21 bukan pegawai) sengaja tidak dihitung (keputusan pemilik, 1 Okt 2026). Biaya borongan masuk beban gaji 5-4001, belum ke HPP per order.

## Belum diimplementasikan

BPJS, THR, PPh21, rumus pengali lembur PP 35/2021 (1/173), KPI, shift / setengah hari Sabtu / jadwal per karyawan,
reset & carry-over kuota tahunan, riwayat kontrak PKWT, approval payroll dua orang.

## Uji

```powershell
node scripts/test-attendance-policy.mjs
node scripts/test-payroll-compute.mjs
node scripts/test-hr-permissions.mjs
node scripts/test-hr-handlers.mjs     # handler vs PostgREST palsu: izin, klaim, kompensasi
node scripts/migration-gate.js
cd worker; npx wrangler@4.87.0 deploy --dry-run --outdir $env:TEMP\wb
```

CI: `.github/workflows/hr-tests.yml`, dan langkah tes di job `gate` `worker.yml` (deploy Worker terhenti kalau tes gagal).

## Urutan deploy perubahan ini

1. `npx.cmd supabase migration list --linked` dan `npx.cmd supabase db push --linked --dry-run`, lalu terapkan
   `20260930100000_rls_tabel_arsip`, `20260930100100_hr_integritas_data`, `20260930100200_hr_payroll_fitur`. Jalankan ulang advisor.
2. Set secret Worker `ATTENDANCE_AGENT_TOKEN` dan `AGENT_SECRET` yang sama di mesin agent.
3. Baru merge ke `main` (Worker + Pages auto-deploy). Smoke test HR, Absensi, payroll.
