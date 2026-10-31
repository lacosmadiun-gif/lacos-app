-- Aturan kasbon (keputusan pemilik 31 Okt 2026). Karyawan mingguan kasbon tiap minggu, dicicil lalu
-- kasbon lagi — sisanya menumpuk. Sekarang:
--   1. Kasbon dipotong LUNAS di gajian berikutnya (bawaan). Kalau karyawan keberatan, potongan per
--      gajian bisa diisi nominal yang disepakati.
--   2. Plafon kasbon = payroll_kasbon_plafon_pct (bawaan 50) % gaji satu periode bayar (mingguan:
--      gaji seminggu, bulanan: gaji sebulan). Sama dengan batas potongan per gajian
--      (payroll_max_deduction_pct), jadi kasbon setinggi plafon lunas di gajian berikutnya.
--   3. Kasbon baru ditolak selama masih ada kasbon yang belum lunas (Worker; Admin boleh melewati
--      dengan alasan).
--
--   employee_loans.potongan_per_gajian  Rupiah per payroll (per minggu untuk karyawan mingguan,
--     per bulan untuk bulanan). NULL = dibaca dari monthly_deduction seperti dulu: cicilan =
--     total kasbon → lunas di gajian berikutnya; cicilan < total → cicilan BULANAN (mingguan
--     dipotong proporsional per hari kerja).
--   settings.payroll_kasbon_plafon_pct  1–100.
--
-- Expand saja: kolom nullable / berdefault. Worker yang sedang online tidak membaca keduanya:
-- kasbon baru dari form lama tetap tersimpan (potongan_per_gajian NULL = perilaku lama).

ALTER TABLE public.employee_loans
  ADD COLUMN IF NOT EXISTS potongan_per_gajian NUMERIC(15,2);

ALTER TABLE public.settings
  ADD COLUMN IF NOT EXISTS payroll_kasbon_plafon_pct INTEGER NOT NULL DEFAULT 50;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employee_loans_potongan_per_gajian_check') THEN
    ALTER TABLE public.employee_loans ADD CONSTRAINT employee_loans_potongan_per_gajian_check
      CHECK (potongan_per_gajian IS NULL OR (potongan_per_gajian > 0 AND potongan_per_gajian <= total_amount));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'settings_payroll_kasbon_plafon_pct_check') THEN
    ALTER TABLE public.settings ADD CONSTRAINT settings_payroll_kasbon_plafon_pct_check
      CHECK (payroll_kasbon_plafon_pct BETWEEN 1 AND 100);
  END IF;
END $$;

COMMENT ON COLUMN public.employee_loans.potongan_per_gajian IS
  'Potongan per payroll (mingguan: per minggu). NULL = monthly_deduction (= total kasbon: lunas di gajian berikutnya).';
COMMENT ON COLUMN public.settings.payroll_kasbon_plafon_pct IS
  'Plafon kasbon: % gaji satu periode bayar (pokok + tunjangan tetap; harian = tarif × hari kerja).';

-- Verifikasi: kolom & CHECK ada — kalau tidak, seluruh migrasi batal.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'employee_loans' AND column_name = 'potongan_per_gajian') THEN
    RAISE EXCEPTION 'Kolom employee_loans.potongan_per_gajian tidak terbentuk';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'settings' AND column_name = 'payroll_kasbon_plafon_pct') THEN
    RAISE EXCEPTION 'Kolom settings.payroll_kasbon_plafon_pct tidak terbentuk';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employee_loans_potongan_per_gajian_check')
     OR NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'settings_payroll_kasbon_plafon_pct_check') THEN
    RAISE EXCEPTION 'CHECK kasbon belum terbentuk';
  END IF;
END $$;
