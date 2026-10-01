-- Migration: Tenaga borongan (upah per pekerjaan)
--
-- Pekerja borongan dibayar dari VOLUME pekerjaan × tarif, bukan gaji pokok
-- bulanan. Alurnya memakai payroll yang sudah ada (slip, jurnal beban, bayar,
-- potong kasbon), dengan tambahan:
--
--   employee_profiles.pay_basis   'salary' (gaji pokok, default) | 'piece' (borongan)
--                                 Pekerja 'piece' tidak dikenai potongan/reward
--                                 kehadiran dan tidak butuh gaji pokok.
--   hr_piece_rates                katalog tarif standar (nama pekerjaan, satuan, tarif)
--   hr_piece_works                catatan pekerjaan: siapa, kapan, order, volume, tarif.
--                                 Yang disetujui masuk payroll sebagai
--                                 payroll_items.spk_incentives.
--
-- hr_piece_works.payroll_id menandai payroll yang SUDAH memasukkan pekerjaan
-- itu. Finalisasi memasukkan semua pekerjaan disetujui yang belum terbayar
-- s/d akhir periode — termasuk susulan dari periode lalu — sehingga tidak ada
-- pekerjaan yang terlewat atau dibayar dua kali. hr_payroll_restore_deductions
-- melepas tandanya saat payroll difinalisasi ulang atau dihapus.
--
-- Tanpa pajak (keputusan pemilik usaha, 1 Okt 2026).

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. DASAR UPAH KARYAWAN
-- ─────────────────────────────────────────────────────────────────────────────

ALTER TABLE public.employee_profiles
  ADD COLUMN IF NOT EXISTS pay_basis TEXT NOT NULL DEFAULT 'salary';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employee_profiles_pay_basis_check') THEN
    ALTER TABLE public.employee_profiles
      ADD CONSTRAINT employee_profiles_pay_basis_check CHECK (pay_basis IN ('salary', 'piece'));
  END IF;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. KATALOG TARIF
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.hr_piece_rates (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nama       TEXT NOT NULL CHECK (length(btrim(nama)) > 0),
  satuan     TEXT NOT NULL CHECK (length(btrim(satuan)) > 0),
  tarif      NUMERIC(15,2) NOT NULL CHECK (tarif >= 0),
  catatan    TEXT,
  active     BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_piece_rates_active ON public.hr_piece_rates(active, nama);

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. CATATAN PEKERJAAN BORONGAN
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.hr_piece_works (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id    UUID NOT NULL REFERENCES public.employee_profiles(id) ON DELETE RESTRICT,
  user_id        UUID REFERENCES public.app_users(id) ON DELETE SET NULL,
  work_date      DATE NOT NULL,
  order_id       UUID REFERENCES public.orders(id) ON DELETE SET NULL,
  rate_id        UUID REFERENCES public.hr_piece_rates(id) ON DELETE SET NULL,
  pekerjaan      TEXT NOT NULL CHECK (length(btrim(pekerjaan)) > 0),
  satuan         TEXT NOT NULL CHECK (length(btrim(satuan)) > 0),
  qty            NUMERIC(12,2) NOT NULL CHECK (qty > 0),
  tarif          NUMERIC(15,2) NOT NULL CHECK (tarif >= 0),
  total          NUMERIC(15,2) NOT NULL CHECK (total >= 0),
  status         TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  notes          TEXT,
  rejection_note TEXT,
  payroll_id     UUID REFERENCES public.payrolls(id) ON DELETE SET NULL,
  created_by     UUID REFERENCES public.app_users(id) ON DELETE SET NULL,
  approved_by    UUID REFERENCES public.app_users(id) ON DELETE SET NULL,
  approved_at    TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Yang sudah masuk payroll pasti berstatus disetujui.
  CONSTRAINT hr_piece_works_payroll_approved_check CHECK (payroll_id IS NULL OR status = 'approved')
);

CREATE INDEX IF NOT EXISTS idx_piece_works_employee_date ON public.hr_piece_works(employee_id, work_date);
CREATE INDEX IF NOT EXISTS idx_piece_works_status_date   ON public.hr_piece_works(status, work_date);
CREATE INDEX IF NOT EXISTS idx_piece_works_payroll       ON public.hr_piece_works(payroll_id);
CREATE INDEX IF NOT EXISTS idx_piece_works_order         ON public.hr_piece_works(order_id);

-- RLS: pola HR — hanya service_role (Worker).
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['hr_piece_rates', 'hr_piece_works'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM anon, authenticated', t);
    EXECUTE format('GRANT ALL PRIVILEGES ON TABLE public.%I TO service_role', t);
    EXECUTE format('DROP POLICY IF EXISTS "service_role_all" ON public.%I', t);
    EXECUTE format('CREATE POLICY "service_role_all" ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true)', t);
  END LOOP;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. PEMULIHAN PAYROLL IKUT MELEPAS PEKERJAAN BORONGAN
-- ─────────────────────────────────────────────────────────────────────────────
-- Sama dengan versi 20260930100200, ditambah pelepasan hr_piece_works. Satu
-- transaksi: finalisasi ulang / hapus payroll tidak bisa memulihkan kasbon &
-- kuota tetapi lupa melepas pekerjaan borongan (atau sebaliknya).
-- CREATE OR REPLACE mempertahankan GRANT/REVOKE yang sudah ada.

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
  v_works  INTEGER := 0;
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

  UPDATE hr_piece_works SET payroll_id = NULL, updated_at = now() WHERE payroll_id = p_payroll_id;
  GET DIAGNOSTICS v_works = ROW_COUNT;

  RETURN jsonb_build_object('loans', v_loans, 'quotas', v_quotas, 'piece_works', v_works);
END;
$$;

-- 4b. Tandai pekerjaan borongan sebagai masuk payroll — atomik & bersyarat.
-- Hanya pekerjaan yang masih 'approved' dan belum dimiliki payroll lain yang
-- ditandai. Worker membandingkan jumlah yang kembali dengan rencananya; kalau
-- berbeda (ada yang dicabut/diambil payroll lain di tengah proses), finalisasi
-- dibatalkan dan dipulihkan.
CREATE OR REPLACE FUNCTION public.hr_payroll_claim_piece_works(
  p_payroll_id UUID,
  p_work_ids   UUID[]
) RETURNS INTEGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_n INTEGER;
BEGIN
  PERFORM 1 FROM payrolls WHERE id = p_payroll_id FOR UPDATE;
  UPDATE hr_piece_works
  SET payroll_id = p_payroll_id, updated_at = now()
  WHERE id = ANY(p_work_ids)
    AND status = 'approved'
    AND (payroll_id IS NULL OR payroll_id = p_payroll_id);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$$;

REVOKE ALL ON FUNCTION public.hr_payroll_claim_piece_works(uuid, uuid[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.hr_payroll_claim_piece_works(uuid, uuid[]) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hr_payroll_claim_piece_works(uuid, uuid[]) TO service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. VERIFIKASI
-- ─────────────────────────────────────────────────────────────────────────────

DO $$
BEGIN
  IF has_function_privilege('anon', 'public.hr_payroll_claim_piece_works(uuid, uuid[])', 'EXECUTE')
     OR has_function_privilege('anon', 'public.hr_payroll_restore_deductions(uuid, uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'anon masih bisa menjalankan RPC payroll';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_class
    WHERE relnamespace = 'public'::regnamespace
      AND relname IN ('hr_piece_rates', 'hr_piece_works')
      AND NOT relrowsecurity
  ) THEN
    RAISE EXCEPTION 'Tabel borongan belum ber-RLS';
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
