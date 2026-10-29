-- Tarif harian karyawan (keputusan pemilik 28 Okt 2026: pekerja harian dibayar pas tarif × hari
-- kerja — dulu satu-satunya cara adalah gaji BULANAN yang dibagi hari kerja bulan itu, sehingga
-- tarif hariannya bergeser tiap bulan: 25 hari kerja di November vs 27 di Oktober).
--
--   daily_rate  Rupiah per hari kerja. NULL = gaji bulanan (basic_salary).
--
-- basic_salary tetap SELALU angka bulanan. Profil bertarif harian menyimpan basic_salary = 0 —
-- CHECK di bawah menolak keduanya terisi, supaya tidak ada profil yang maknanya harus ditebak.
--
-- Expand saja: kolom nullable. Worker yang sedang online tidak membaca/menulis kolom ini; profil
-- bertarif harian tampak "gaji 0" baginya dan dilewati payroll (tidak ada payroll yang salah).
-- Satu-satunya tabrakan: form HR lama mengisi gaji pokok > 0 pada profil bertarif harian →
-- ditolak CHECK (pesan "Gagal update profil karyawan"), data tidak berubah.

ALTER TABLE public.employee_profiles
  ADD COLUMN IF NOT EXISTS daily_rate NUMERIC(14,2);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employee_profiles_daily_rate_check') THEN
    ALTER TABLE public.employee_profiles ADD CONSTRAINT employee_profiles_daily_rate_check
      CHECK (daily_rate IS NULL OR (daily_rate > 0 AND COALESCE(basic_salary, 0) = 0));
  END IF;
END $$;

COMMENT ON COLUMN public.employee_profiles.daily_rate IS
  'Tarif per hari kerja (pekerja harian). NULL = gaji bulanan di basic_salary. Terisi → basic_salary = 0.';

-- Verifikasi: kolom & CHECK ada — kalau tidak, seluruh migrasi batal.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'employee_profiles' AND column_name = 'daily_rate') THEN
    RAISE EXCEPTION 'Kolom employee_profiles.daily_rate tidak terbentuk';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employee_profiles_daily_rate_check') THEN
    RAISE EXCEPTION 'CHECK employee_profiles_daily_rate_check tidak terbentuk';
  END IF;
END $$;
