-- Kuota cuti tahunan otomatis (keputusan pemilik 28 Okt 2026).
--
-- Kuota cuti = 1 hari per bulan (12 setahun). Aturan ini mulai Oktober 2026 — kuota 2026 diisi
-- manual (3 = Okt–Des). Mulai 2027, tiap Januari cron Worker memanggil
-- hr_leave_quota_annual_reset(tahun):
--   - karyawan aktif (belum keluar sebelum 1 Jan)    → 12; sisa tahun lalu HANGUS
--   - masuk di tengah tahun itu (tanggal masuk ≥ 1 Jan) → sisa bulan sejak bulan masuk (Maret = 10)
--   - masuk tahun depannya                           → tidak disentuh
--   - pekerja harian (daily_rate terisi)             → 0 (no work no pay: cuti tidak dibayar)
-- Sekali per tahun: baris hr_leave_quota_resets(year) diklaim lebih dulu, panggilan berikutnya
-- dilewati. Tiap perubahan dicatat di hr_audit_log (entity leave_quota, action annual_reset).
--
-- Expand saja: tabel & fungsi baru yang belum dipanggil Worker yang sedang online.

CREATE TABLE IF NOT EXISTS public.hr_leave_quota_resets (
  year      INTEGER PRIMARY KEY CHECK (year >= 2027),
  quota     INTEGER NOT NULL CHECK (quota BETWEEN 0 AND 365),
  employees INTEGER NOT NULL DEFAULT 0,
  done_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.hr_leave_quota_resets ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.hr_leave_quota_resets FROM anon, authenticated;
GRANT ALL PRIVILEGES ON TABLE public.hr_leave_quota_resets TO service_role;

CREATE OR REPLACE FUNCTION public.hr_leave_quota_annual_reset(p_year INTEGER, p_quota INTEGER DEFAULT 12)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_start DATE;
  v_end   DATE;
  v_new   INTEGER;
  v_n     INTEGER := 0;
  r       RECORD;
BEGIN
  IF p_year IS NULL OR p_year < 2027 THEN
    RAISE EXCEPTION 'Reset kuota cuti otomatis mulai 2027 (kuota 2026 diisi manual)';
  END IF;
  IF p_quota IS NULL OR p_quota < 0 OR p_quota > 365 THEN
    RAISE EXCEPTION 'Kuota cuti setahun harus 0–365';
  END IF;
  v_start := make_date(p_year, 1, 1);
  v_end   := make_date(p_year, 12, 31);

  INSERT INTO hr_leave_quota_resets (year, quota) VALUES (p_year, p_quota)
  ON CONFLICT (year) DO NOTHING;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('year', p_year, 'skipped', true);
  END IF;

  FOR r IN
    SELECT id, coalesce(leave_quota, 0) AS q, join_date, daily_rate
    FROM employee_profiles
    WHERE exit_date IS NULL OR exit_date >= v_start
    ORDER BY id
    FOR UPDATE
  LOOP
    v_new := CASE
      WHEN r.daily_rate IS NOT NULL THEN 0
      WHEN r.join_date > v_end THEN r.q
      WHEN r.join_date >= v_start THEN floor(p_quota * (13 - extract(month FROM r.join_date)) / 12.0)::int
      ELSE p_quota
    END;
    CONTINUE WHEN v_new = r.q;
    UPDATE employee_profiles SET leave_quota = v_new, updated_at = now() WHERE id = r.id;
    INSERT INTO hr_audit_log (entity, entity_id, employee_id, action, actor_id, before, after, note)
    VALUES (
      'leave_quota', r.id, r.id, 'annual_reset', NULL,
      jsonb_build_object('leave_quota', r.q),
      jsonb_build_object('leave_quota', v_new, 'delta', v_new - r.q),
      format('Kuota cuti %s: %s hari — sisa tahun lalu hangus', p_year, v_new)
    );
    v_n := v_n + 1;
  END LOOP;

  UPDATE hr_leave_quota_resets SET employees = v_n WHERE year = p_year;
  RETURN jsonb_build_object('year', p_year, 'quota', p_quota, 'changed', v_n);
END;
$$;

REVOKE ALL ON FUNCTION public.hr_leave_quota_annual_reset(integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.hr_leave_quota_annual_reset(integer, integer) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hr_leave_quota_annual_reset(integer, integer) TO service_role;

-- Verifikasi: tabel & fungsi ada, anon tidak bisa memanggilnya — kalau tidak, seluruh migrasi batal.
DO $$
BEGIN
  IF to_regclass('public.hr_leave_quota_resets') IS NULL THEN
    RAISE EXCEPTION 'Tabel hr_leave_quota_resets tidak terbentuk';
  END IF;
  IF to_regprocedure('public.hr_leave_quota_annual_reset(integer, integer)') IS NULL THEN
    RAISE EXCEPTION 'Fungsi hr_leave_quota_annual_reset tidak terbentuk';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
     AND has_function_privilege('anon', 'public.hr_leave_quota_annual_reset(integer, integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'anon masih bisa menjalankan reset kuota cuti';
  END IF;
END $$;
