-- HR siap pakai: perbaikan hasil audit 10 Okt 2026 — EXPAND saja.
--
-- 1. settings.payroll_cutoff_day — keputusan pemilik: gaji bulanan dibayar DI MUKA tanggal 25.
--    Periode GAJI = bulan kalender; rentang ABSENSI (potongan, lembur, reward) = tanggal
--    (cutoff+1) bulan lalu s/d tanggal cutoff bulan ini. NULL = tanpa cutoff (absensi = bulan
--    kalender, finalisasi sesudah bulan selesai).
-- 2. payrolls.att_start/att_end — rentang absensi yang dipakai finalisasi; stale_since/
--    stale_reason — ada perubahan (cuti, SPKL, koreksi, log, data karyawan) sesudah finalisasi,
--    bayar ditolak sampai dihitung ulang; snapshot — gaji & setelan saat finalisasi pertama,
--    supaya hitung ulang periode lama tidak memakai gaji/tarif baru.
-- 3. client_ref di employee_loans & employee_loan_repayments — pencairan/pelunasan yang dikirim
--    ulang (respons hilang di HP) tidak tercatat dua kali.
-- 4. attendance_device_users.valid_from — PIN yang dipindah ke karyawan lain: log bertanggal
--    sebelum ini (datang belakangan) tidak ikut ke pemegang baru. NULL = semua tanggal.
-- 5. hr_attendance_first_tap(): peta `users` hanya dari log TANPA employee_id — akun login yang
--    dipindah ke karyawan baru tidak membawa tap pertama karyawan lama.
-- 6. hr_loan_apply_repayment(..., p_client_ref): overload BARU 8 argumen. Pelunasan yang dikirim
--    ulang ditolak di dalam transaksi yang sama (sesudah kunci baris kasbon) dengan kode
--    unique_violation, jadi sisa kasbon tidak terpotong dua kali.
--
-- Worker yang sedang online mengabaikan semuanya (kolom nullable, fungsi bersignature sama;
-- versi 7 argumen tetap ada dan tetap dipakai worker lama — PostgREST memilih overload dari
-- nama argumen yang dikirim, dan p_client_ref sengaja TANPA default supaya tidak ambigu).
-- Tanpa perintah hapus apa pun: alat apply_migration menggantung pada perintah destruktif.

SET LOCAL lock_timeout = '10s';

-- ── 1. Tanggal tutup absensi gaji bulanan ──────────────────────────────────
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS payroll_cutoff_day int;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'settings_payroll_cutoff_day_check') THEN
    ALTER TABLE public.settings ADD CONSTRAINT settings_payroll_cutoff_day_check
      CHECK (payroll_cutoff_day IS NULL OR payroll_cutoff_day BETWEEN 1 AND 28);
  END IF;
END $$;

UPDATE public.settings SET payroll_cutoff_day = 25 WHERE id = 1 AND payroll_cutoff_day IS NULL;

-- ── 2. Rentang absensi, penanda basi, snapshot payroll ─────────────────────
ALTER TABLE public.payrolls
  ADD COLUMN IF NOT EXISTS att_start date,
  ADD COLUMN IF NOT EXISTS att_end date,
  ADD COLUMN IF NOT EXISTS stale_since timestamptz,
  ADD COLUMN IF NOT EXISTS stale_reason text,
  ADD COLUMN IF NOT EXISTS snapshot jsonb;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payrolls_att_range_check') THEN
    ALTER TABLE public.payrolls ADD CONSTRAINT payrolls_att_range_check
      CHECK ((att_start IS NULL AND att_end IS NULL)
          OR (att_start IS NOT NULL AND att_end IS NOT NULL AND att_end >= att_start));
  END IF;
END $$;

-- ── 3. Kasbon & pelunasan idempoten ────────────────────────────────────────
ALTER TABLE public.employee_loans ADD COLUMN IF NOT EXISTS client_ref uuid;
CREATE UNIQUE INDEX IF NOT EXISTS employee_loans_client_ref_key
  ON public.employee_loans(client_ref) WHERE client_ref IS NOT NULL;
ALTER TABLE public.employee_loan_repayments ADD COLUMN IF NOT EXISTS client_ref uuid;
CREATE UNIQUE INDEX IF NOT EXISTS employee_loan_repayments_client_ref_key
  ON public.employee_loan_repayments(client_ref) WHERE client_ref IS NOT NULL;

-- ── 4. Masa berlaku mapping PIN ────────────────────────────────────────────
ALTER TABLE public.attendance_device_users ADD COLUMN IF NOT EXISTS valid_from date;

-- ── 5. Tap pertama per akun hanya dari log yang belum bertaut ke profil ─────
CREATE OR REPLACE FUNCTION public.hr_attendance_first_tap()
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'employees', coalesce((
      SELECT jsonb_object_agg(employee_id, first_day)
      FROM (SELECT employee_id, min((punch_time AT TIME ZONE 'Asia/Jakarta')::date)::text AS first_day
            FROM public.attendance_logs
            WHERE employee_id IS NOT NULL
            GROUP BY employee_id) e
    ), '{}'::jsonb),
    'users', coalesce((
      SELECT jsonb_object_agg(app_user_id, first_day)
      FROM (SELECT app_user_id, min((punch_time AT TIME ZONE 'Asia/Jakarta')::date)::text AS first_day
            FROM public.attendance_logs
            WHERE app_user_id IS NOT NULL AND employee_id IS NULL
            GROUP BY app_user_id) u
    ), '{}'::jsonb)
  );
$$;
REVOKE ALL ON FUNCTION public.hr_attendance_first_tap() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.hr_attendance_first_tap() FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hr_attendance_first_tap() TO service_role;

-- ── 6. Pelunasan kasbon idempoten ──────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.hr_loan_apply_repayment(
  p_loan_id    UUID,
  p_amount     NUMERIC,
  p_tanggal    DATE,
  p_account_id UUID,
  p_je_id      UUID,
  p_note       TEXT,
  p_actor      UUID,
  p_client_ref UUID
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
  -- Dicek SESUDAH kunci baris: kiriman ganda yang tiba bersamaan menunggu yang pertama
  -- selesai, lalu ditolak di sini — bukan di cek nominal (sisa sudah berkurang).
  IF p_client_ref IS NOT NULL AND EXISTS (SELECT 1 FROM employee_loan_repayments WHERE client_ref = p_client_ref) THEN
    RAISE EXCEPTION 'Pelunasan ini sudah tercatat' USING ERRCODE = 'unique_violation';
  END IF;
  IF v_status <> 'active' THEN
    RAISE EXCEPTION 'Kasbon tidak aktif';
  END IF;
  IF coalesce(p_amount, 0) <= 0 OR p_amount > v_remaining THEN
    RAISE EXCEPTION 'Nominal pelunasan harus 1 sampai %', v_remaining;
  END IF;

  INSERT INTO employee_loan_repayments (loan_id, amount, tanggal, account_id, je_id, note, created_by, client_ref)
  VALUES (p_loan_id, p_amount, p_tanggal, p_account_id, p_je_id, p_note, p_actor, p_client_ref);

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
END $$;
REVOKE ALL ON FUNCTION public.hr_loan_apply_repayment(uuid, numeric, date, uuid, uuid, text, uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.hr_loan_apply_repayment(uuid, numeric, date, uuid, uuid, text, uuid, uuid) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hr_loan_apply_repayment(uuid, numeric, date, uuid, uuid, text, uuid, uuid) TO service_role;

-- ── Verifikasi ─────────────────────────────────────────────────────────────
DO $$
DECLARE
  kolom text;
BEGIN
  FOREACH kolom IN ARRAY ARRAY[
    'settings.payroll_cutoff_day', 'payrolls.att_start', 'payrolls.att_end', 'payrolls.stale_since',
    'payrolls.stale_reason', 'payrolls.snapshot', 'employee_loans.client_ref',
    'employee_loan_repayments.client_ref', 'attendance_device_users.valid_from'
  ] LOOP
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                   WHERE table_schema = 'public'
                     AND table_name = split_part(kolom, '.', 1)
                     AND column_name = split_part(kolom, '.', 2)) THEN
      RAISE EXCEPTION 'kolom % tidak terbentuk', kolom;
    END IF;
  END LOOP;

  IF EXISTS (SELECT 1 FROM public.settings WHERE id = 1 AND payroll_cutoff_day IS DISTINCT FROM 25)
     AND NOT EXISTS (SELECT 1 FROM public.settings WHERE id = 1 AND payroll_cutoff_day BETWEEN 1 AND 28) THEN
    RAISE EXCEPTION 'settings.payroll_cutoff_day belum terisi';
  END IF;

  IF has_function_privilege('anon', 'public.hr_attendance_first_tap()', 'EXECUTE') THEN
    RAISE EXCEPTION 'hr_attendance_first_tap masih bisa dipanggil anon';
  END IF;

  IF to_regprocedure('public.hr_loan_apply_repayment(uuid, numeric, date, uuid, uuid, text, uuid, uuid)') IS NULL THEN
    RAISE EXCEPTION 'hr_loan_apply_repayment versi client_ref tidak terbentuk';
  END IF;
  IF has_function_privilege('anon', 'public.hr_loan_apply_repayment(uuid, numeric, date, uuid, uuid, text, uuid, uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'hr_loan_apply_repayment (client_ref) masih bisa dipanggil anon';
  END IF;
END $$;
