# HR, Absensi & Payroll

## Alur Data

- `attendance_logs` adalah data mentah dan tidak diedit oleh koreksi HR.
- PIN ZKTeco dimapping ke `employee_profiles.id`; `app_user_id` hanya pelengkap bila profil memiliki akun login.
- Saat mapping disimpan, log historis untuk pasangan device + PIN ikut di-backfill.
- Tombol **Buat & Mapping Otomatis** membuat profil minimal dari nama mesin untuk PIN yang belum terhubung; NIK, gaji, status kerja, dan kuota harus dilengkapi/ditinjau di modul HR.
- `attendance_day_adjustments` menimpa hasil turunan untuk satu karyawan/tanggal tanpa mengubah log mentah.
- `attendance_calendar` menandai libur perusahaan atau hari kerja tambahan.

## Kebijakan

Parameter berada di baris `settings.id = 1`:

- jam masuk dan toleransi;
- nominal potongan per menit telat;
- apakah mangkir memakai kuota cuti lebih dahulu;
- reward bulanan tanpa telat/absen dan minimum hari hadir;
- jumlah hari kerja per minggu.

Nominal potongan dan reward default `0`, jadi migrasi tidak langsung mengubah gaji produksi. Hari kerja default mengikuti setting payroll lama. UI pengaturan ada di halaman Absensi melalui tombol **Kebijakan**.

## Payroll

- Payroll mengelompokkan log berdasarkan hari WIB, bukan tanggal UTC.
- Hanya profil yang sudah dimapping atau memiliki koreksi HR yang menerima potongan/reward otomatis. Profil yang belum dimapping menghasilkan warning dan dilewati.
- Mangkir memakai kuota yang tersedia; sisa hari menjadi potongan proporsional gaji. Telat dihitung terpisah per menit.
- Reward hanya berlaku pada payroll bulanan dan mensyaratkan tidak ada telat maupun mangkir dalam periode serta minimum hari hadir terpenuhi.
- Finalisasi menyimpan snapshot harian pada `payroll_items.attendance_details`.
- Pemakaian kuota otomatis dicatat di `payroll_attendance_leave_deductions`; finalisasi ulang memulihkan potongan lama sebelum menghitung ulang.

## Import XLS ZKTeco

Parser membaca seluruh kolom hari yang tercantum dalam rentang laporan, termasuk rentang lintas bulan. Jangan kembali memakai jumlah kolom tetap. File standar yang diaudit pada September 2026 berisi 26 kolom hari dan 129 tap.

Uji regresi:

```powershell
node scripts/test-attendance-policy.mjs
node scripts/migration-gate.js
cd worker
npx wrangler@4.87.0 deploy --dry-run
```
