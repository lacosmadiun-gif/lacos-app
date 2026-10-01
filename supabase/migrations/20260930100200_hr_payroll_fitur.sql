-- Migration: Fitur payroll yang menutup gap audit HR (30 Sep 2026)
--
--   1. employee_profiles.exit_date — karyawan yang sudah keluar tidak ikut
--      payroll dan ledger absensi; karyawan baru tidak dianggap mangkir sebelum
--      join_date. Gaji diproporsikan untuk periode masuk/keluar di tengah jalan.
--   2. payrolls: jejak siapa memfinalisasi/membayar, akun & jurnal pembayaran,
--      dan warning finalisasi yang tersimpan (dulu hanya muncul sekali di toast).
--   3. payroll_items: rincian potongan yang terpisah untuk slip.
--   4. settings: batas total potongan per pembayaran (PP 36/2021 ps. 65 — cek
--      ulang ke Disnaker) dan batas jam lembur per hari kerja (PP 35/2021).
--   5. hr_audit_log — riwayat perubahan gaji, kuota cuti, koreksi absensi,
--      mapping PIN, payroll, dan kasbon.
--   6. employee_loan_repayments — pelunasan kasbon di luar potong gaji.
--   7. Fungsi RPC atomik untuk semua mutasi saldo (kuota cuti, sisa kasbon).
--      Sebelumnya Worker membaca-lalu-menulis lewat beberapa request REST tanpa
--      transaksi, sehingga dobel klik atau request paralel bisa memotong dua kali.

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. MASA KERJA
-- ─────────────────────────────────────────────────────────────────────────────

ALTER TABLE public.employee_profiles
  ADD COLUMN IF NOT EXISTS exit_date   DATE,
  ADD COLUMN IF NOT EXISTS exit_reason TEXT;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employee_profiles_exit_after_join_check') THEN
    ALTER TABLE public.employee_profiles
      ADD CONSTRAINT employee_profiles_exit_after_join_check
      CHECK (exit_date IS NULL OR join_date IS NULL OR exit_date >= join_date) NOT VALID;
  END IF;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. JEJAK PAYROLL
-- ─────────────────────────────────────────────────────────────────────────────

ALTER TABLE public.payrolls
  ADD COLUMN IF NOT EXISTS finalized_by    UUID REFERENCES public.app_users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS finalized_at    TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS paid_by         UUID REFERENCES public.app_users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS paid_je_id      UUID REFERENCES public.journal_entries(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS paid_account_id UUID REFERENCES public.accounts(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS warnings        JSONB NOT NULL DEFAULT '[]'::jsonb;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. RINCIAN SLIP
-- ─────────────────────────────────────────────────────────────────────────────

ALTER TABLE public.payroll_items
  ADD COLUMN IF NOT EXISTS absence_deduction     NUMERIC(15,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS unpaid_leave_days     INTEGER       NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS prorate_ratio         NUMERIC(8,6)  NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS deduction_cap_waived  NUMERIC(15,2) NOT NULL DEFAULT 0;

ALTER TABLE public.overtime_requests
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. PARAMETER PAYROLL BARU
-- ─────────────────────────────────────────────────────────────────────────────

ALTER TABLE public.settings
  ADD COLUMN IF NOT EXISTS payroll_max_deduction_pct   INTEGER      NOT NULL DEFAULT 50,
  ADD COLUMN IF NOT EXISTS overtime_max_hours_per_day  NUMERIC(4,1) NOT NULL DEFAULT 4;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'settings_max_deduction_pct_check') THEN
    ALTER TABLE public.settings ADD CONSTRAINT settings_max_deduction_pct_check
      CHECK (payroll_max_deduction_pct BETWEEN 0 AND 100);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'settings_overtime_max_hours_check') THEN
    ALTER TABLE public.settings ADD CONSTRAINT settings_overtime_max_hours_check
      CHECK (overtime_max_hours_per_day >= 0 AND overtime_max_hours_per_day <= 24);
  END IF;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. RIWAYAT PERUBAHAN HR
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.hr_audit_log (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity      TEXT NOT NULL,
  entity_id   UUID,
  employee_id UUID REFERENCES public.employee_profiles(id) ON DELETE SET NULL,
  action      TEXT NOT NULL,
  actor_id    UUID REFERENCES public.app_users(id) ON DELETE SET NULL,
  before      JSONB,
  after       JSONB,
  note        TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_hr_audit_entity   ON public.hr_audit_log(entity, entity_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_hr_audit_employee ON public.hr_audit_log(employee_id, created_at DESC);

-- ─────────────────────────────────────────────────────────────────────────────
-- 6. PELUNASAN KASBON DI LUAR POTONG GAJI
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.employee_loan_repayments (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  loan_id    UUID NOT NULL REFERENCES public.employee_loans(id) ON DELETE RESTRICT,
  amount     NUMERIC(15,2) NOT NULL CHECK (amount > 0),
  tanggal    DATE NOT NULL,
  account_id UUID REFERENCES public.accounts(id) ON DELETE SET NULL,
  je_id      UUID REFERENCES public.journal_entries(id) ON DELETE SET NULL,
  note       TEXT,
  created_by UUID REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_loan_repayments_loan ON public.employee_loan_repayments(loan_id);

-- RLS: tabel baru mengikuti pola HR — hanya service_role (Worker).
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['hr_audit_log', 'employee_loan_repayments'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM anon, authenticated', t);
    EXECUTE format('GRANT ALL PRIVILEGES ON TABLE public.%I TO service_role', t);
    EXECUTE format('DROP POLICY IF EXISTS "service_role_all" ON public.%I', t);
    EXECUTE format('CREATE POLICY "service_role_all" ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true)', t);
  END LOOP;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 7. RPC ATOMIK
-- ─────────────────────────────────────────────────────────────────────────────
-- Semua fungsi mengunci baris saldo (FOR UPDATE) lalu menulis saldo + jejaknya
-- dalam satu transaksi. Dipanggil Worker lewat POST /rest/v1/rpc/<nama>.
-- EXECUTE dicabut dari PUBLIC/anon/authenticated: fungsi di schema public
-- otomatis terekspos PostgREST, dan default Postgres memberi EXECUTE ke PUBLIC.

-- 7a. Ubah kuota cuti (approval/pencabutan cuti tahunan, koreksi manual)
CREATE OR REPLACE FUNCTION public.hr_leave_quota_adjust(
  p_employee_id    UUID,
  p_delta          INTEGER,
  p_reason         TEXT,
  p_ref_type       TEXT    DEFAULT NULL,
  p_ref_id         UUID    DEFAULT NULL,
  p_actor          UUID    DEFAULT NULL,
  p_allow_negative BOOLEAN DEFAULT false
) RETURNS INTEGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_old INTEGER;
  v_new INTEGER;
BEGIN
  SELECT coalesce(leave_quota, 0) INTO v_old
  FROM employee_profiles WHERE id = p_employee_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profil karyawan tidak ditemukan';
  END IF;

  v_new := v_old + coalesce(p_delta, 0);
  IF v_new < 0 AND NOT coalesce(p_allow_negative, false) THEN
    RAISE EXCEPTION 'Kuota cuti hanya tersisa % hari', v_old;
  END IF;

  UPDATE employee_profiles SET leave_quota = v_new, updated_at = now() WHERE id = p_employee_id;

  INSERT INTO hr_audit_log (entity, entity_id, employee_id, action, actor_id, before, after)
  VALUES (
    'leave_quota', coalesce(p_ref_id, p_employee_id), p_employee_id, coalesce(p_reason, 'adjust'), p_actor,
    jsonb_build_object('leave_quota', v_old),
    jsonb_build_object('leave_quota', v_new, 'delta', p_delta, 'ref_type', p_ref_type, 'ref_id', p_ref_id)
  );
  RETURN v_new;
END;
$$;

-- 7b. Mangkir memakai kuota saat finalisasi payroll (idempoten per payroll)
CREATE OR REPLACE FUNCTION public.hr_payroll_apply_leave_deduction(
  p_payroll_id  UUID,
  p_employee_id UUID,
  p_days        INTEGER,
  p_actor       UUID DEFAULT NULL
) RETURNS INTEGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_quota    INTEGER;
  v_days     INTEGER;
  v_existing INTEGER;
BEGIN
  IF coalesce(p_days, 0) <= 0 THEN
    RETURN 0;
  END IF;

  SELECT coalesce(leave_quota, 0) INTO v_quota
  FROM employee_profiles WHERE id = p_employee_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 0;
  END IF;

  SELECT days INTO v_existing
  FROM payroll_attendance_leave_deductions
  WHERE payroll_id = p_payroll_id AND employee_id = p_employee_id;
  IF FOUND THEN
    RETURN v_existing;
  END IF;

  v_days := least(p_days, greatest(v_quota, 0));
  IF v_days <= 0 THEN
    RETURN 0;
  END IF;

  INSERT INTO payroll_attendance_leave_deductions (payroll_id, employee_id, days)
  VALUES (p_payroll_id, p_employee_id, v_days);

  UPDATE employee_profiles SET leave_quota = v_quota - v_days, updated_at = now() WHERE id = p_employee_id;

  INSERT INTO hr_audit_log (entity, entity_id, employee_id, action, actor_id, before, after)
  VALUES (
    'leave_quota', p_payroll_id, p_employee_id, 'payroll_absence', p_actor,
    jsonb_build_object('leave_quota', v_quota),
    jsonb_build_object('leave_quota', v_quota - v_days, 'delta', -v_days, 'ref_type', 'payroll', 'ref_id', p_payroll_id)
  );
  RETURN v_days;
END;
$$;

-- 7c. Potong kasbon saat finalisasi payroll (idempoten per payroll)
CREATE OR REPLACE FUNCTION public.hr_payroll_apply_loan_deduction(
  p_payroll_id UUID,
  p_loan_id    UUID,
  p_amount     NUMERIC
) RETURNS NUMERIC
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_remaining NUMERIC;
  v_status    TEXT;
  v_amount    NUMERIC;
  v_existing  NUMERIC;
BEGIN
  IF coalesce(p_amount, 0) <= 0 THEN
    RETURN 0;
  END IF;

  SELECT remaining_amount, status INTO v_remaining, v_status
  FROM employee_loans WHERE id = p_loan_id FOR UPDATE;
  IF NOT FOUND OR v_status <> 'active' THEN
    RETURN 0;
  END IF;

  SELECT amount INTO v_existing
  FROM employee_loan_deductions
  WHERE loan_id = p_loan_id AND payroll_id = p_payroll_id;
  IF FOUND THEN
    RETURN v_existing;
  END IF;

  v_amount := round(least(p_amount, greatest(v_remaining, 0)));
  IF v_amount <= 0 THEN
    RETURN 0;
  END IF;

  INSERT INTO employee_loan_deductions (loan_id, payroll_id, amount)
  VALUES (p_loan_id, p_payroll_id, v_amount);

  UPDATE employee_loans
  SET remaining_amount = v_remaining - v_amount,
      status = CASE WHEN v_remaining - v_amount <= 0 THEN 'paid_off' ELSE 'active' END,
      updated_at = now()
  WHERE id = p_loan_id;

  RETURN v_amount;
END;
$$;

-- 7d. Pulihkan semua potongan satu payroll (finalisasi ulang / pembatalan)
CREATE OR REPLACE FUNCTION public.hr_payroll_restore_deductions(
  p_payroll_id UUID,
  p_actor      UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  r        RECORD;
  v_loans  INTEGER := 0;
  v_quotas INTEGER := 0;
BEGIN
  PERFORM 1 FROM payrolls WHERE id = p_payroll_id FOR UPDATE;

  FOR r IN
    SELECT d.id, d.loan_id, d.amount
    FROM employee_loan_deductions d
    WHERE d.payroll_id = p_payroll_id
    FOR UPDATE
  LOOP
    UPDATE employee_loans
    SET remaining_amount = least(total_amount, remaining_amount + r.amount),
        status = CASE
          WHEN status = 'cancelled' THEN status
          WHEN least(total_amount, remaining_amount + r.amount) > 0 THEN 'active'
          ELSE 'paid_off'
        END,
        updated_at = now()
    WHERE id = r.loan_id;
    DELETE FROM employee_loan_deductions WHERE id = r.id;
    v_loans := v_loans + 1;
  END LOOP;

  FOR r IN
    SELECT d.id, d.employee_id, d.days
    FROM payroll_attendance_leave_deductions d
    WHERE d.payroll_id = p_payroll_id
    FOR UPDATE
  LOOP
    UPDATE employee_profiles
    SET leave_quota = coalesce(leave_quota, 0) + r.days, updated_at = now()
    WHERE id = r.employee_id;

    INSERT INTO hr_audit_log (entity, entity_id, employee_id, action, actor_id, after)
    VALUES (
      'leave_quota', p_payroll_id, r.employee_id, 'payroll_restore', p_actor,
      jsonb_build_object('delta', r.days, 'ref_type', 'payroll', 'ref_id', p_payroll_id)
    );
    DELETE FROM payroll_attendance_leave_deductions WHERE id = r.id;
    v_quotas := v_quotas + 1;
  END LOOP;

  RETURN jsonb_build_object('loans', v_loans, 'quotas', v_quotas);
END;
$$;

-- 7e. Pelunasan kasbon tunai/transfer (jurnal dibuat Worker lebih dulu)
CREATE OR REPLACE FUNCTION public.hr_loan_apply_repayment(
  p_loan_id    UUID,
  p_amount     NUMERIC,
  p_tanggal    DATE,
  p_account_id UUID,
  p_je_id      UUID,
  p_note       TEXT,
  p_actor      UUID
) RETURNS NUMERIC
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_remaining NUMERIC;
  v_status    TEXT;
  v_employee  UUID;
  v_new       NUMERIC;
BEGIN
  SELECT remaining_amount, status, employee_id INTO v_remaining, v_status, v_employee
  FROM employee_loans WHERE id = p_loan_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Kasbon tidak ditemukan';
  END IF;
  IF v_status <> 'active' THEN
    RAISE EXCEPTION 'Kasbon tidak aktif';
  END IF;
  IF coalesce(p_amount, 0) <= 0 OR p_amount > v_remaining THEN
    RAISE EXCEPTION 'Nominal pelunasan harus 1 sampai %', v_remaining;
  END IF;

  INSERT INTO employee_loan_repayments (loan_id, amount, tanggal, account_id, je_id, note, created_by)
  VALUES (p_loan_id, p_amount, p_tanggal, p_account_id, p_je_id, p_note, p_actor);

  v_new := v_remaining - p_amount;
  UPDATE employee_loans
  SET remaining_amount = v_new,
      status = CASE WHEN v_new <= 0 THEN 'paid_off' ELSE 'active' END,
      updated_at = now()
  WHERE id = p_loan_id;

  INSERT INTO hr_audit_log (entity, entity_id, employee_id, action, actor_id, before, after)
  VALUES (
    'loan', p_loan_id, v_employee, 'repayment', p_actor,
    jsonb_build_object('remaining_amount', v_remaining),
    jsonb_build_object('remaining_amount', v_new, 'amount', p_amount, 'je_id', p_je_id)
  );
  RETURN v_new;
END;
$$;

DO $$
DECLARE
  f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.hr_leave_quota_adjust(uuid, integer, text, text, uuid, uuid, boolean)',
    'public.hr_payroll_apply_leave_deduction(uuid, uuid, integer, uuid)',
    'public.hr_payroll_apply_loan_deduction(uuid, uuid, numeric)',
    'public.hr_payroll_restore_deductions(uuid, uuid)',
    'public.hr_loan_apply_repayment(uuid, numeric, date, uuid, uuid, text, uuid)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 8. VERIFIKASI
-- ─────────────────────────────────────────────────────────────────────────────

DO $$
DECLARE
  n_fn int;
BEGIN
  SELECT count(*) INTO n_fn
  FROM pg_proc p
  WHERE p.pronamespace = 'public'::regnamespace
    AND p.proname IN (
      'hr_leave_quota_adjust', 'hr_payroll_apply_leave_deduction',
      'hr_payroll_apply_loan_deduction', 'hr_payroll_restore_deductions',
      'hr_loan_apply_repayment'
    );
  IF n_fn <> 5 THEN
    RAISE EXCEPTION 'Fungsi RPC HR tidak lengkap: % dari 5', n_fn;
  END IF;

  IF has_function_privilege('anon', 'public.hr_payroll_restore_deductions(uuid, uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'anon masih bisa menjalankan RPC HR';
  END IF;
END $$;

-- PostgREST perlu memuat ulang skema supaya kolom, tabel, dan RPC baru terlihat.
NOTIFY pgrst, 'reload schema';
