-- Migration: Integritas data HR, payroll, dan absensi
--
-- Menutup gap audit HR (30 Sep 2026):
--   1. Menghapus profil karyawan / akun login tidak boleh lagi ikut menghapus
--      histori gaji, kasbon, cuti, lembur, dan koreksi absensi (dulu CASCADE).
--   2. Nominal & tanggal yang mustahil (kasbon negatif, cuti terbalik, lembur
--      negatif) ditolak oleh database, bukan hanya oleh kode.
--   3. Kolom status tidak boleh NULL — status NULL membuat pengajuan hilang dari
--      antrean dan dari payroll sekaligus.
--   4. Kasbon bisa dibatalkan (status 'cancelled').
--   5. Role 'cs' kehilangan bypass akses absensi berbasis NAMA role di Worker.
--      Supaya alur import absensi yang selama ini dikerjakan CS tidak putus,
--      aksesnya dijadikan izin eksplisit `absensi:manage_all` — terlihat dan
--      bisa dicabut di User Manager.
--
-- CHECK baru dipasang NOT VALID lalu dicoba VALIDATE: baris lama yang melanggar
-- tidak menggagalkan migrasi, tapi tulisan baru langsung dijaga.

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. FOREIGN KEY: histori tidak ikut terhapus
-- ─────────────────────────────────────────────────────────────────────────────
-- Constraint dicari berdasarkan kolom (bukan nama) supaya tetap benar walaupun
-- nama constraint di produksi berbeda dari default Postgres.

DO $$
DECLARE
  spec text[];
  specs text[] := ARRAY[
    -- tabel, kolom, tabel rujukan, kolom rujukan, aksi ON DELETE
    ARRAY['employee_profiles',                    'user_id',     'app_users',         'id', 'SET NULL'],
    ARRAY['payroll_items',                        'employee_id', 'employee_profiles', 'id', 'RESTRICT'],
    ARRAY['payroll_items',                        'user_id',     'app_users',         'id', 'SET NULL'],
    ARRAY['leave_requests',                       'employee_id', 'employee_profiles', 'id', 'RESTRICT'],
    ARRAY['leave_requests',                       'user_id',     'app_users',         'id', 'SET NULL'],
    ARRAY['leave_requests',                       'approved_by', 'app_users',         'id', 'SET NULL'],
    ARRAY['overtime_requests',                    'employee_id', 'employee_profiles', 'id', 'RESTRICT'],
    ARRAY['overtime_requests',                    'user_id',     'app_users',         'id', 'SET NULL'],
    ARRAY['overtime_requests',                    'approved_by', 'app_users',         'id', 'SET NULL'],
    ARRAY['employee_loans',                       'employee_id', 'employee_profiles', 'id', 'RESTRICT'],
    ARRAY['employee_loans',                       'user_id',     'app_users',         'id', 'SET NULL'],
    ARRAY['employee_loan_deductions',             'loan_id',     'employee_loans',    'id', 'RESTRICT'],
    ARRAY['employee_loan_deductions',             'payroll_id',  'payrolls',          'id', 'RESTRICT'],
    ARRAY['attendance_day_adjustments',           'employee_id', 'employee_profiles', 'id', 'RESTRICT'],
    ARRAY['payroll_attendance_leave_deductions',  'employee_id', 'employee_profiles', 'id', 'RESTRICT'],
    ARRAY['payroll_attendance_leave_deductions',  'payroll_id',  'payrolls',          'id', 'RESTRICT'],
    ARRAY['payrolls',                             'created_by',  'app_users',         'id', 'SET NULL']
  ];
  v_con text;
  v_has_col boolean;
BEGIN
  FOREACH spec SLICE 1 IN ARRAY specs LOOP
    IF to_regclass(format('public.%I', spec[1])) IS NULL THEN
      RAISE NOTICE 'Lewati %.%: tabel tidak ada', spec[1], spec[2];
      CONTINUE;
    END IF;

    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = spec[1] AND column_name = spec[2]
    ) INTO v_has_col;
    IF NOT v_has_col THEN
      RAISE NOTICE 'Lewati %.%: kolom tidak ada', spec[1], spec[2];
      CONTINUE;
    END IF;

    FOR v_con IN
      SELECT c.conname
      FROM pg_constraint c
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
      WHERE c.conrelid = format('public.%I', spec[1])::regclass
        AND c.contype = 'f'
        AND array_length(c.conkey, 1) = 1
        AND a.attname = spec[2]
    LOOP
      EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I', spec[1], v_con);
    END LOOP;

    EXECUTE format(
      'ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES public.%I(%I) ON DELETE %s',
      spec[1], spec[1] || '_' || spec[2] || '_fkey', spec[2], spec[3], spec[4], spec[5]
    );
  END LOOP;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. STATUS TIDAK BOLEH NULL
-- ─────────────────────────────────────────────────────────────────────────────

UPDATE public.leave_requests    SET status = 'pending' WHERE status IS NULL;
UPDATE public.overtime_requests SET status = 'pending' WHERE status IS NULL;
UPDATE public.payrolls          SET status = 'draft'   WHERE status IS NULL;
UPDATE public.employee_loans
SET status = CASE WHEN coalesce(remaining_amount, 0) > 0 THEN 'active' ELSE 'paid_off' END
WHERE status IS NULL;

ALTER TABLE public.leave_requests    ALTER COLUMN status SET DEFAULT 'pending', ALTER COLUMN status SET NOT NULL;
ALTER TABLE public.overtime_requests ALTER COLUMN status SET DEFAULT 'pending', ALTER COLUMN status SET NOT NULL;
ALTER TABLE public.payrolls          ALTER COLUMN status SET DEFAULT 'draft',   ALTER COLUMN status SET NOT NULL;
ALTER TABLE public.employee_loans    ALTER COLUMN status SET DEFAULT 'active',  ALTER COLUMN status SET NOT NULL;

-- Kasbon bisa dibatalkan (salah input). Constraint status lama dicari lewat
-- definisinya, bukan namanya.
DO $$
DECLARE
  v_con text;
BEGIN
  FOR v_con IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.employee_loans'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%status%'
  LOOP
    EXECUTE format('ALTER TABLE public.employee_loans DROP CONSTRAINT %I', v_con);
  END LOOP;
  ALTER TABLE public.employee_loans
    ADD CONSTRAINT employee_loans_status_check CHECK (status IN ('active', 'paid_off', 'cancelled'));
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. CHECK NOMINAL & TANGGAL (NOT VALID → dicoba VALIDATE di bawah)
-- ─────────────────────────────────────────────────────────────────────────────

DO $$
DECLARE
  spec text[];
  specs text[] := ARRAY[
    -- tabel, nama constraint, ekspresi
    ARRAY['employee_profiles', 'employee_profiles_salary_nonneg_check',  'coalesce(basic_salary, 0) >= 0 AND coalesce(allowance, 0) >= 0'],
    ARRAY['employee_profiles', 'employee_profiles_leave_quota_check',    'coalesce(leave_quota, 0) >= 0'],
    ARRAY['leave_requests',    'leave_requests_dates_check',             'end_date >= start_date'],
    ARRAY['leave_requests',    'leave_requests_duration_check',          'duration_days >= 1 AND duration_days <= 366'],
    ARRAY['overtime_requests', 'overtime_requests_duration_check',       'duration_hours > 0 AND duration_hours <= 24'],
    ARRAY['employee_loans',    'employee_loans_amounts_check',           'total_amount > 0 AND monthly_deduction > 0 AND remaining_amount >= 0 AND remaining_amount <= total_amount'],
    ARRAY['employee_loan_deductions', 'employee_loan_deductions_amount_check', 'amount > 0'],
    ARRAY['payroll_items',     'payroll_items_amounts_nonneg_check',     'coalesce(net_salary, 0) >= 0 AND coalesce(basic_salary, 0) >= 0 AND coalesce(allowance, 0) >= 0 AND coalesce(loan_deduction, 0) >= 0 AND coalesce(attendance_deduction, 0) >= 0'],
    ARRAY['payrolls',          'payrolls_total_nonneg_check',            'coalesce(total_amount, 0) >= 0'],
    ARRAY['settings',          'settings_overtime_rate_check',           'overtime_rate_per_hour >= 0']
  ];
BEGIN
  FOREACH spec SLICE 1 IN ARRAY specs LOOP
    IF to_regclass(format('public.%I', spec[1])) IS NULL THEN CONTINUE; END IF;
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = spec[2]) THEN CONTINUE; END IF;
    EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I CHECK (%s) NOT VALID', spec[1], spec[2], spec[3]);
  END LOOP;
END $$;

DO $$
DECLARE
  c record;
BEGIN
  FOR c IN
    SELECT conrelid::regclass AS tbl, conname
    FROM pg_constraint
    WHERE contype = 'c'
      AND NOT convalidated
      AND conname IN (
        'employee_profiles_salary_nonneg_check', 'employee_profiles_leave_quota_check',
        'leave_requests_dates_check', 'leave_requests_duration_check',
        'overtime_requests_duration_check', 'employee_loans_amounts_check',
        'employee_loan_deductions_amount_check', 'payroll_items_amounts_nonneg_check',
        'payrolls_total_nonneg_check', 'settings_overtime_rate_check'
      )
  LOOP
    BEGIN
      EXECUTE format('ALTER TABLE %s VALIDATE CONSTRAINT %I', c.tbl, c.conname);
    EXCEPTION WHEN check_violation THEN
      -- Data lama melanggar: constraint tetap menjaga tulisan baru. Baris lama
      -- perlu dirapikan manual, lalu VALIDATE ulang.
      RAISE NOTICE 'Constraint % belum valid untuk data lama di %', c.conname, c.tbl;
    END;
  END LOOP;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. NIK KOSONG → NULL
-- ─────────────────────────────────────────────────────────────────────────────
-- nik UNIQUE: string kosong dari form membuat karyawan kedua tanpa NIK gagal
-- disimpan. NULL tidak bentrok dengan UNIQUE.

UPDATE public.employee_profiles SET nik = NULL WHERE nik IS NOT NULL AND btrim(nik) = '';

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. SATU BARIS SLIP PER KARYAWAN PER PAYROLL
-- ─────────────────────────────────────────────────────────────────────────────

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.payroll_items
    WHERE employee_id IS NOT NULL
    GROUP BY payroll_id, employee_id
    HAVING count(*) > 1
  ) THEN
    CREATE UNIQUE INDEX IF NOT EXISTS uq_payroll_items_payroll_employee
      ON public.payroll_items(payroll_id, employee_id)
      WHERE employee_id IS NOT NULL;
  ELSE
    RAISE NOTICE 'payroll_items punya baris ganda per karyawan — unique index dilewati, rapikan manual';
  END IF;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 6. INDEX UNTUK FILTER YANG DIPAKAI WORKER
-- ─────────────────────────────────────────────────────────────────────────────

CREATE INDEX IF NOT EXISTS idx_payroll_items_payroll      ON public.payroll_items(payroll_id);
CREATE INDEX IF NOT EXISTS idx_payroll_items_employee     ON public.payroll_items(employee_id);
CREATE INDEX IF NOT EXISTS idx_employee_loans_emp_status  ON public.employee_loans(employee_id, status);
CREATE INDEX IF NOT EXISTS idx_leave_employee_dates       ON public.leave_requests(employee_id, start_date, end_date);
CREATE INDEX IF NOT EXISTS idx_leave_status_dates         ON public.leave_requests(status, start_date, end_date);
CREATE INDEX IF NOT EXISTS idx_overtime_employee_date     ON public.overtime_requests(employee_id, date);
CREATE INDEX IF NOT EXISTS idx_loan_deductions_payroll    ON public.employee_loan_deductions(payroll_id);

DO $$
BEGIN
  IF to_regclass('public.payroll_attendance_leave_deductions') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_leave_quota_ded_employee
      ON public.payroll_attendance_leave_deductions(employee_id);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_att_sync_runs_created ON public.attendance_sync_runs(created_at DESC);

-- ─────────────────────────────────────────────────────────────────────────────
-- 7. search_path fungsi trigger payroll (lint function_search_path_mutable)
-- ─────────────────────────────────────────────────────────────────────────────

ALTER FUNCTION public.payrolls_fill_period() SET search_path = public;

-- ─────────────────────────────────────────────────────────────────────────────
-- 8. AKSES ABSENSI ROLE 'cs' JADI EKSPLISIT
-- ─────────────────────────────────────────────────────────────────────────────
-- Worker dulu meloloskan `user.role === 'cs'` ke seluruh fitur absensi. Bypass
-- itu dihapus. Role bernama 'cs' diberi izin yang setara secara eksplisit supaya
-- import XLS tetap jalan; akun TANPA role (yang dulu ikut lolos karena fallback
-- nama role 'cs') tidak ikut diberi.

UPDATE public.roles
SET permissions = permissions || '["absensi:manage_all"]'::jsonb
WHERE nama = 'cs'
  AND jsonb_typeof(permissions) = 'array'
  AND NOT (permissions ? 'all' OR permissions ? 'absensi' OR permissions ? 'absensi:manage_all');
