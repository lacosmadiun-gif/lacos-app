-- HR & absensi: tutup celah sebelum modul dipakai (audit 9 Okt 2026).
--
-- 1. attendance_devices.source ('adms' | 'agent' | 'xls') + last_error. Endpoint ADMS (/iclock/*) tidak
--    berautentikasi dan dulu menerima perangkat APA PUN yang statusnya bukan pending/blocked —
--    termasuk ID agent (ZKT-LOCAL-01 tertulis di repo) dan namespace impor XLS. Siapa pun bisa
--    mengirim tap palsu yang dipetakan ke karyawan lalu masuk payroll. Worker kini hanya menerima
--    ADMS dari perangkat bersumber 'adms'; NULL ditolak (fail-closed).
-- 2. settings.attendance_end_time — jam pulang. NULL = aturan pulang cepat mati. Pulang cepat
--    hanya DITANDAI (menggugurkan reward kehadiran), tidak memotong gaji.
-- 3. hr_attendance_first_tap() — tanggal (WIB) tap pertama per karyawan. Hari sebelum tap
--    pertama tidak lagi dihitung mangkir (dulu cukup "punya mapping PIN").
-- 4. Izin absensi:import untuk role ber-kind 'cs'. Migrasi 20260930100100 memberi
--    absensi:manage_all ke roles.nama = 'cs', padahal nama role di produksi "Customer Service"
--    — tidak ada yang terkena. Keputusan pemilik: CS hanya boleh impor XLS.
--
-- EXPAND saja: kolom nullable, fungsi baru, izin ditambah. Worker yang sedang online mengabaikan
-- semuanya. Sengaja tanpa perintah hapus apa pun: alat apply_migration menggantung pada
-- perintah destruktif (CLAUDE.md), jadi file ini juga tidak memakai temp table.

SET LOCAL lock_timeout = '10s';

-- ── 1. Sumber perangkat ────────────────────────────────────────────────────
ALTER TABLE public.attendance_devices ADD COLUMN IF NOT EXISTS source text;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'attendance_devices_source_check') THEN
    ALTER TABLE public.attendance_devices
      ADD CONSTRAINT attendance_devices_source_check CHECK (source IS NULL OR source IN ('adms', 'agent', 'xls'));
  END IF;
END $$;

UPDATE public.attendance_devices SET source = 'xls'
WHERE source IS NULL AND agent_device_id IN ('zkteco-xls-import', 'xls-import');

-- attendance_sync_runs hanya ditulis jalur agent (berautentikasi secret).
UPDATE public.attendance_devices d SET source = 'agent'
WHERE source IS NULL
  AND EXISTS (SELECT 1 FROM public.attendance_sync_runs r
              WHERE r.device_id = d.id OR r.agent_device_id = d.agent_device_id);

-- Pendaftaran 'pending' hanya dibuat jalur ADMS.
UPDATE public.attendance_devices SET source = 'adms'
WHERE source IS NULL AND status = 'pending';

-- Alasan terakhir agent tidak bisa membaca mesin (NULL = terbaca). Dulu agent mengirim
-- status 'online' + log kosong walau gagal terhubung — 278 sinkron "sukses" tanpa satu tap.
ALTER TABLE public.attendance_devices ADD COLUMN IF NOT EXISTS last_error text;

-- ── 2. Jam pulang ──────────────────────────────────────────────────────────
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS attendance_end_time time;

-- ── 3. Tap pertama per karyawan ────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_att_logs_employee_time ON public.attendance_logs(employee_id, punch_time);

-- jsonb, bukan RETURNS TABLE (CLAUDE.md): bentuk hasil bisa bertambah tanpa mengganti fungsi.
--   { "employees": { "<employee_id>": "YYYY-MM-DD" }, "users": { "<app_user_id>": "YYYY-MM-DD" } }
-- `users` menampung log lama yang hanya punya app_user_id.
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
            WHERE app_user_id IS NOT NULL
            GROUP BY app_user_id) u
    ), '{}'::jsonb)
  );
$$;
REVOKE ALL ON FUNCTION public.hr_attendance_first_tap() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.hr_attendance_first_tap() FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hr_attendance_first_tap() TO service_role;

-- ── 4. Izin absensi:import untuk CS ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.roles_izin_arsip_20261009 (
  LIKE public.roles INCLUDING DEFAULTS,
  diarsip_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.roles_izin_arsip_20261009 ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.roles_izin_arsip_20261009 FROM anon, authenticated;
GRANT ALL PRIVILEGES ON TABLE public.roles_izin_arsip_20261009 TO service_role;

-- Role yang berubah = kind 'cs' yang belum punya all / absensi / absensi:import. Arsip dulu
-- (kondisi sama), baru tambah izinnya. Dijalankan ulang: tidak ada yang cocok lagi.
INSERT INTO public.roles_izin_arsip_20261009
SELECT r.*, now() FROM public.roles r
WHERE r.kind = 'cs'
  AND jsonb_typeof(r.permissions) = 'array'
  AND NOT (r.permissions ? 'all' OR r.permissions ? 'absensi' OR r.permissions ? 'absensi:import')
  AND NOT EXISTS (SELECT 1 FROM public.roles_izin_arsip_20261009 a WHERE a.id = r.id);

UPDATE public.roles r
SET permissions = r.permissions || '["absensi:import"]'::jsonb
WHERE r.kind = 'cs'
  AND jsonb_typeof(r.permissions) = 'array'
  AND NOT (r.permissions ? 'all' OR r.permissions ? 'absensi' OR r.permissions ? 'absensi:import');

-- ── Verifikasi ─────────────────────────────────────────────────────────────
DO $$
DECLARE
  n int;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'attendance_devices' AND column_name = 'source') THEN
    RAISE EXCEPTION 'kolom attendance_devices.source tidak terbentuk';
  END IF;
  SELECT count(*) INTO n FROM public.attendance_devices
  WHERE agent_device_id IN ('zkteco-xls-import', 'xls-import') AND source IS DISTINCT FROM 'xls';
  IF n > 0 THEN RAISE EXCEPTION 'perangkat impor XLS belum bersumber xls: %', n; END IF;
  SELECT count(*) INTO n FROM public.attendance_devices WHERE status = 'pending' AND source IS NULL;
  IF n > 0 THEN RAISE EXCEPTION 'perangkat pending tanpa sumber: %', n; END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'attendance_devices' AND column_name = 'last_error') THEN
    RAISE EXCEPTION 'kolom attendance_devices.last_error tidak terbentuk';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'settings' AND column_name = 'attendance_end_time') THEN
    RAISE EXCEPTION 'kolom settings.attendance_end_time tidak terbentuk';
  END IF;

  IF jsonb_typeof(public.hr_attendance_first_tap() -> 'employees') <> 'object' THEN
    RAISE EXCEPTION 'hr_attendance_first_tap tidak mengembalikan objek employees';
  END IF;
  IF has_function_privilege('anon', 'public.hr_attendance_first_tap()', 'EXECUTE') THEN
    RAISE EXCEPTION 'hr_attendance_first_tap masih bisa dipanggil anon';
  END IF;

  SELECT count(*) INTO n FROM public.roles r
  WHERE r.kind = 'cs' AND jsonb_typeof(r.permissions) = 'array'
    AND NOT (r.permissions ? 'all' OR r.permissions ? 'absensi' OR r.permissions ? 'absensi:import');
  IF n > 0 THEN RAISE EXCEPTION 'role cs tanpa absensi:import: %', n; END IF;
  IF has_table_privilege('anon', 'public.roles_izin_arsip_20261009', 'SELECT') THEN
    RAISE EXCEPTION 'arsip izin role terbaca anon';
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
