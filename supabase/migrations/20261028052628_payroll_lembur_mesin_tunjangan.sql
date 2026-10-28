-- Aturan payroll pemilik 28 Okt 2026 — tiga parameter baru di settings (id = 1).
--
--   overtime_start_time          Lembur dihitung dari tombol Lembur di mesin (kode 4/5) mulai jam
--                                ini, dibulatkan ke jam terdekat. NULL = cara lama: jam SPKL yang
--                                disetujui × overtime_rate_per_hour.
--   payroll_hours_per_day        Pembagi tarif lembur mesin: gaji pokok ÷ (hari kerja bulan itu × jam ini).
--   attendance_punctual_late_cut Potongan reward kehadiran per hari telat (100rb − 25rb per telat).
--                                0 = cara lama: telat sekali, reward hangus.
--
-- Expand saja: kolom nullable/berdefault. Worker yang sedang online membaca settings dengan
-- select=* (payroll-helper getPayrollSettings) dan mengabaikan kolom yang tidak dikenalnya, dan
-- PUT /settings menolak kolom di luar SETTINGS_WRITABLE — penulisnya /hr/payroll/settings.
-- Nilai bawaan = perilaku lama, jadi tidak ada payroll yang berubah sampai HR mengisinya.

ALTER TABLE public.settings
  ADD COLUMN IF NOT EXISTS overtime_start_time          TIME,
  ADD COLUMN IF NOT EXISTS payroll_hours_per_day        NUMERIC(4,1) NOT NULL DEFAULT 8,
  ADD COLUMN IF NOT EXISTS attendance_punctual_late_cut NUMERIC(14,2) NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'settings_payroll_hours_per_day_check') THEN
    ALTER TABLE public.settings ADD CONSTRAINT settings_payroll_hours_per_day_check
      CHECK (payroll_hours_per_day >= 1 AND payroll_hours_per_day <= 24);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'settings_punctual_late_cut_check') THEN
    ALTER TABLE public.settings ADD CONSTRAINT settings_punctual_late_cut_check
      CHECK (attendance_punctual_late_cut >= 0);
  END IF;
END $$;

-- Verifikasi: ketiga kolom ada — kalau tidak, seluruh migrasi batal.
DO $$
BEGIN
  IF (SELECT count(*) FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'settings'
        AND column_name IN ('overtime_start_time', 'payroll_hours_per_day', 'attendance_punctual_late_cut')) <> 3 THEN
    RAISE EXCEPTION 'Kolom aturan payroll 28 Okt tidak lengkap';
  END IF;
END $$;
