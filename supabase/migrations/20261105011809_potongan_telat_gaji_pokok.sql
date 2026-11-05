-- Dasar potongan telat (keputusan pemilik 5 Nov 2026): potongan telat = porsi gaji pokok untuk menit
-- yang hilang, bukan tarif tetap per menit (dulu Rp300/menit — pekerja harian Rp85.000 yang telat
-- 240 menit kehilangan Rp72.000, padahal porsi upahnya untuk 4 jam itu Rp42.500).
--
--   settings.attendance_late_deduction_basis
--     'per_menit'  = menit telat × attendance_late_deduction_per_minute (perilaku lama, bawaan kolom)
--     'gaji_pokok' = menit telat × gaji pokok per menit: bulanan = gaji pokok ÷ (hari kerja bulan
--                    tanggal itu × payroll_hours_per_day × 60), harian = tarif ÷ (jam kerja × 60).
--                    Pembaginya sama dengan tarif lembur mesin. Tunjangan absensi tetap berkurang
--                    attendance_punctual_late_cut per hari telat.
--
-- Expand saja: kolom berdefault perilaku lama. Worker yang sedang online tidak membacanya.

ALTER TABLE public.settings
  ADD COLUMN IF NOT EXISTS attendance_late_deduction_basis TEXT NOT NULL DEFAULT 'per_menit';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'settings_late_deduction_basis_check') THEN
    ALTER TABLE public.settings ADD CONSTRAINT settings_late_deduction_basis_check
      CHECK (attendance_late_deduction_basis IN ('per_menit', 'gaji_pokok'));
  END IF;
END $$;

COMMENT ON COLUMN public.settings.attendance_late_deduction_basis IS
  'per_menit = menit telat × attendance_late_deduction_per_minute; gaji_pokok = menit telat × gaji pokok per menit (bulanan ÷ hari kerja bulan itu ÷ jam kerja ÷ 60, harian = tarif ÷ jam kerja ÷ 60).';
