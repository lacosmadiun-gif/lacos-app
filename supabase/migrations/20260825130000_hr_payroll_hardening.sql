-- Migration: HR & Payroll hardening
--
-- Lima hal yang ditutup di sini (bagian DB-nya):
--   1. Periode payroll fleksibel — mingguan + bulanan (sebelumnya UNIQUE(month,year)
--      hanya mengizinkan SATU run per bulan; karyawan bayaran mingguan tidak muat)
--   2. Jurnal payroll — source_type 'payroll' + 'employee_loan', kolom je_id
--   3. COA 1-1500 Piutang Kasbon Karyawan (kasbon = piutang, bukan beban)
--   4. Parameter payroll pindah dari hardcode ke settings (tarif lembur, hari kerja)
--   5. Kolom audit: jam lembur, hari absen, kuota cuti terpotong
--
-- BACKWARD COMPATIBILITY (expand → deploy → contract):
-- Worker yang SEDANG online mengirim {period_month, period_year} tanpa
-- period_start/period_end. Trigger `trg_payrolls_fill_period` mengisi keduanya
-- dari month/year kalau NULL, jadi insert dari kode lama tetap menghasilkan baris
-- valid yang tetap kena unique constraint baru untuk kasus bulanan. DB dibuat
-- toleran terhadap kode lama — bukan sebaliknya.

-- ─────────────────────────────────────────────────────────────────────────────
-- 0. ARSIP — supaya perubahan bisa ditelusuri balik
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.payroll_arsip_20260825 AS
  SELECT * FROM public.payrolls;

CREATE TABLE IF NOT EXISTS public.employee_loans_arsip_20260825 AS
  SELECT * FROM public.employee_loans;

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. PERIODE PAYROLL FLEKSIBEL
-- ─────────────────────────────────────────────────────────────────────────────

ALTER TABLE public.payrolls
  ADD COLUMN IF NOT EXISTS period_start DATE,
  ADD COLUMN IF NOT EXISTS period_end   DATE,
  ADD COLUMN IF NOT EXISTS pay_cycle    TEXT NOT NULL DEFAULT 'monthly',
  ADD COLUMN IF NOT EXISTS paid_at      TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS je_id        UUID REFERENCES public.journal_entries(id) ON DELETE SET NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'payrolls_pay_cycle_check'
  ) THEN
    ALTER TABLE public.payrolls
      ADD CONSTRAINT payrolls_pay_cycle_check CHECK (pay_cycle IN ('monthly', 'weekly'));
  END IF;
END $$;

-- Backfill periode untuk baris lama: satu bulan penuh
UPDATE public.payrolls
SET
  period_start = make_date(period_year, period_month, 1),
  period_end   = (make_date(period_year, period_month, 1) + INTERVAL '1 month - 1 day')::date
WHERE period_start IS NULL OR period_end IS NULL;

-- Trigger toleransi kode lama: isi period_start/period_end dari month/year,
-- dan sebaliknya isi month/year dari period_start untuk kiriman kode baru.
CREATE OR REPLACE FUNCTION public.payrolls_fill_period()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.period_start IS NULL OR NEW.period_end IS NULL THEN
    NEW.period_start := make_date(NEW.period_year, NEW.period_month, 1);
    NEW.period_end   := (make_date(NEW.period_year, NEW.period_month, 1) + INTERVAL '1 month - 1 day')::date;
  ELSE
    -- period_month/period_year selalu diturunkan dari period_start supaya
    -- konsisten untuk run mingguan (mis. 2026-08-22 → month 8, year 2026)
    NEW.period_month := EXTRACT(MONTH FROM NEW.period_start)::int;
    NEW.period_year  := EXTRACT(YEAR  FROM NEW.period_start)::int;
  END IF;

  IF NEW.period_end < NEW.period_start THEN
    RAISE EXCEPTION 'period_end (%) tidak boleh sebelum period_start (%)', NEW.period_end, NEW.period_start;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_payrolls_fill_period ON public.payrolls;
CREATE TRIGGER trg_payrolls_fill_period
  BEFORE INSERT OR UPDATE ON public.payrolls
  FOR EACH ROW EXECUTE FUNCTION public.payrolls_fill_period();

-- UNIQUE lama memblokir payroll mingguan (4-5 run per bulan). Diganti dengan
-- unique per siklus+rentang tanggal.
ALTER TABLE public.payrolls DROP CONSTRAINT IF EXISTS payrolls_period_month_period_year_key;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'payrolls_cycle_period_key'
  ) THEN
    ALTER TABLE public.payrolls
      ADD CONSTRAINT payrolls_cycle_period_key UNIQUE (pay_cycle, period_start, period_end);
  END IF;
END $$;

-- Siklus bayar per karyawan
ALTER TABLE public.employee_profiles
  ADD COLUMN IF NOT EXISTS pay_cycle TEXT NOT NULL DEFAULT 'monthly';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'employee_profiles_pay_cycle_check'
  ) THEN
    ALTER TABLE public.employee_profiles
      ADD CONSTRAINT employee_profiles_pay_cycle_check CHECK (pay_cycle IN ('monthly', 'weekly'));
  END IF;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. KOLOM AUDIT PAYROLL ITEM
-- ─────────────────────────────────────────────────────────────────────────────

ALTER TABLE public.payroll_items
  ADD COLUMN IF NOT EXISTS overtime_hours    NUMERIC(6,1) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS absent_days       INT          DEFAULT 0,
  ADD COLUMN IF NOT EXISTS expected_workdays INT          DEFAULT 0,
  ADD COLUMN IF NOT EXISTS present_days      INT          DEFAULT 0;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. KASBON — jurnal + idempotensi potongan
-- ─────────────────────────────────────────────────────────────────────────────

ALTER TABLE public.employee_loans
  ADD COLUMN IF NOT EXISTS je_id UUID REFERENCES public.journal_entries(id) ON DELETE SET NULL;

-- Jejak potongan kasbon per periode payroll — mencegah double-decrement kalau
-- satu periode di-finalize ulang.
CREATE TABLE IF NOT EXISTS public.employee_loan_deductions (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  loan_id     UUID NOT NULL REFERENCES public.employee_loans(id) ON DELETE CASCADE,
  payroll_id  UUID NOT NULL REFERENCES public.payrolls(id) ON DELETE CASCADE,
  amount      NUMERIC(15,2) NOT NULL,
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (loan_id, payroll_id)
);

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. CUTI — idempotensi pemotongan kuota
-- ─────────────────────────────────────────────────────────────────────────────

ALTER TABLE public.leave_requests
  ADD COLUMN IF NOT EXISTS quota_deducted BOOLEAN NOT NULL DEFAULT false;

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. SETTINGS — parameter payroll keluar dari hardcode
-- ─────────────────────────────────────────────────────────────────────────────

ALTER TABLE public.settings
  ADD COLUMN IF NOT EXISTS overtime_rate_per_hour INTEGER NOT NULL DEFAULT 25000,
  ADD COLUMN IF NOT EXISTS payroll_workdays_per_week INTEGER NOT NULL DEFAULT 6;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'settings_workdays_per_week_check'
  ) THEN
    ALTER TABLE public.settings
      ADD CONSTRAINT settings_workdays_per_week_check
        CHECK (payroll_workdays_per_week BETWEEN 1 AND 7);
  END IF;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 6. COA — Piutang Kasbon Karyawan
-- ─────────────────────────────────────────────────────────────────────────────
-- Kasbon adalah UANG PERUSAHAAN YANG DIPEGANG KARYAWAN = aset (piutang),
-- bukan beban. Beban baru muncul saat gaji diakui. 5-4001 diganti namanya
-- supaya tidak menyiratkan kasbon ikut jadi beban di sana.

INSERT INTO public.chart_of_accounts (kode, nama, tipe, normal_balance, urutan, is_system, is_header)
VALUES ('1-1500', 'Piutang Kasbon Karyawan', 'asset', 'debit', 150, false, false)
ON CONFLICT (kode) DO NOTHING;

UPDATE public.chart_of_accounts
SET parent_id = (SELECT id FROM public.chart_of_accounts WHERE kode = '1-1000')
WHERE kode = '1-1500' AND parent_id IS NULL;

UPDATE public.chart_of_accounts
SET nama = 'Biaya Gaji'
WHERE kode = '5-4001' AND nama = 'Biaya Gaji & Kasbon';

-- Hutang Gaji — memisahkan PENGAKUAN beban (saat finalize) dari PEMBAYARAN
-- (saat transfer/tunai). Tanpa ini, payroll yang sudah dihitung tapi belum
-- dibayar tidak punya tempat berdiri di neraca.
INSERT INTO public.chart_of_accounts (kode, nama, tipe, normal_balance, urutan, is_system, is_header)
VALUES ('2-1004', 'Hutang Gaji', 'liability', 'kredit', 214, false, false)
ON CONFLICT (kode) DO NOTHING;

UPDATE public.chart_of_accounts
SET parent_id = (SELECT id FROM public.chart_of_accounts WHERE kode = '2-1000')
WHERE kode = '2-1004' AND parent_id IS NULL;

-- ─────────────────────────────────────────────────────────────────────────────
-- 7. SOURCE TYPE JURNAL — payroll & kasbon
-- ─────────────────────────────────────────────────────────────────────────────

ALTER TABLE public.journal_entries DROP CONSTRAINT IF EXISTS journal_entries_source_type_check;
ALTER TABLE public.journal_entries ADD CONSTRAINT journal_entries_source_type_check
  CHECK (source_type IN (
    'order_payment',
    'purchase',
    'hutang_payment',
    'transfer',
    'manual',
    'order_done',
    'order_ppn',
    'order_pph',
    'closing',
    'order_vendor_jasa',
    'opening_balance',
    'payroll',
    'employee_loan'
  ));

-- ─────────────────────────────────────────────────────────────────────────────
-- 8. RLS untuk tabel baru
-- ─────────────────────────────────────────────────────────────────────────────

ALTER TABLE public.employee_loan_deductions ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.employee_loan_deductions FROM anon, authenticated;
GRANT  ALL PRIVILEGES ON TABLE public.employee_loan_deductions TO service_role;
DROP   POLICY IF EXISTS "service_role_all" ON public.employee_loan_deductions;
CREATE POLICY "service_role_all" ON public.employee_loan_deductions
  FOR ALL TO service_role USING (true) WITH CHECK (true);

-- Tabel absensi memakai policy `USING (true)` TANPA `TO service_role`, jadi
-- permisif untuk setiap role — beda dengan tabel HR yang sudah dikunci. Punch
-- log memuat pola kehadiran tiap karyawan; disamakan dengan pola HR.
DO $$
DECLARE
  t text;
  att_tables text[] := ARRAY[
    'attendance_devices',
    'attendance_device_users',
    'attendance_logs',
    'attendance_sync_runs'
  ];
BEGIN
  FOREACH t IN ARRAY att_tables LOOP
    IF to_regclass(format('public.%I', t)) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
      EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM anon, authenticated', t);
      EXECUTE format('GRANT ALL PRIVILEGES ON TABLE public.%I TO service_role', t);
      EXECUTE format('DROP POLICY IF EXISTS "service_only" ON public.%I', t);
      EXECUTE format('DROP POLICY IF EXISTS "service_role_all" ON public.%I', t);
      EXECUTE format('CREATE POLICY "service_role_all" ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true)', t);
    END IF;
  END LOOP;
END $$;

CREATE INDEX IF NOT EXISTS idx_payrolls_period      ON public.payrolls(period_start, period_end);
CREATE INDEX IF NOT EXISTS idx_att_logs_user_time   ON public.attendance_logs(app_user_id, punch_time);
CREATE INDEX IF NOT EXISTS idx_overtime_date_status ON public.overtime_requests(date, status);
CREATE INDEX IF NOT EXISTS idx_leave_user_dates     ON public.leave_requests(user_id, start_date, end_date);

-- ─────────────────────────────────────────────────────────────────────────────
-- 9. VERIFIKASI — batalkan seluruh migrasi kalau hasilnya meleset
-- ─────────────────────────────────────────────────────────────────────────────

DO $$
DECLARE
  n_null_period  int;
  n_coa          int;
  n_arsip        int;
  n_payroll      int;
BEGIN
  SELECT count(*) INTO n_null_period
    FROM public.payrolls WHERE period_start IS NULL OR period_end IS NULL;
  IF n_null_period > 0 THEN
    RAISE EXCEPTION 'Backfill periode gagal: % baris payrolls masih NULL', n_null_period;
  END IF;

  SELECT count(*) INTO n_coa
    FROM public.chart_of_accounts WHERE kode IN ('1-1500', '2-1004', '5-4001');
  IF n_coa <> 3 THEN
    RAISE EXCEPTION 'COA payroll tidak lengkap: ditemukan % dari 3 (1-1500, 2-1004, 5-4001)', n_coa;
  END IF;

  -- Yang dijaga di sini adalah KEHILANGAN baris. Arsip boleh lebih sedikit dari
  -- live (baris baru masuk setelah arsip dibuat), tapi tidak boleh lebih banyak.
  SELECT count(*) INTO n_arsip   FROM public.payroll_arsip_20260825;
  SELECT count(*) INTO n_payroll FROM public.payrolls;
  IF n_arsip > n_payroll THEN
    RAISE EXCEPTION 'Baris payrolls hilang saat migrasi: arsip % vs live %', n_arsip, n_payroll;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payrolls_cycle_period_key') THEN
    RAISE EXCEPTION 'Constraint payrolls_cycle_period_key gagal dibuat';
  END IF;

  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payrolls_period_month_period_year_key') THEN
    RAISE EXCEPTION 'UNIQUE(period_month, period_year) lama masih ada — payroll mingguan akan tetap ditolak';
  END IF;
END $$;
