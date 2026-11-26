-- Absen selfie di ERP (pemilik 26 Nov 2026: sensor sidik jari mesin kantor sering tidak merespons).
--
-- Karyawan absen dari HP-nya sendiri: foto selfie + lokasi, dan WAJIB lewat Wi-Fi kantor. Tapnya
-- masuk attendance_logs (agent_device_id 'selfie', device_user_id = id profil, employee_id terisi),
-- jadi aturan telat, tunjangan absensi, lembur, dan payroll membacanya sama dengan tap mesin.
--
--  * attendance_selfies — jejak tiap absen selfie: foto (kunci objek di bucket R2 PRIVAT, dibaca
--    lewat Worker), alamat jaringan, hasil cek Wi-Fi & lokasi, peringatan. Foto dihapus sesudah
--    masa simpan (cron Worker); barisnya tetap.
--  * attendance_office_networks — jaringan internet kantor (IPv4 utuh / prefiks IPv6 /64). Dipelajari
--    otomatis dari PC agent absensi tiap kali melapor (agent_seen_at), atau didaftarkan admin dari HP
--    yang tersambung Wi-Fi kantor (admin_at). Absen selfie hanya diterima dari jaringan ini.
--  * settings.attendance_selfie — aturan: aktif, lokasi kantor, radius, Wi-Fi wajib, lokasi wajib.
--
-- Expand saja: tabel & kolom baru. Worker lama tidak menyentuhnya.

CREATE TABLE IF NOT EXISTS public.attendance_selfies (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id  uuid NOT NULL REFERENCES public.employee_profiles(id) ON DELETE CASCADE,
  app_user_id  uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  log_id       uuid REFERENCES public.attendance_logs(id) ON DELETE SET NULL,
  jenis        text NOT NULL CONSTRAINT attendance_selfies_jenis_check CHECK (jenis IN ('masuk', 'pulang', 'lembur')),
  waktu        timestamptz NOT NULL DEFAULT now(),
  foto_key     text,
  foto_bytes   integer,
  ip           text,
  jaringan     text,
  wifi_ok      boolean NOT NULL DEFAULT false,
  lat          double precision,
  lng          double precision,
  akurasi_m    numeric,
  jarak_m      numeric,
  lokasi_ok    boolean,
  peringatan   text[] NOT NULL DEFAULT '{}',
  client_ref   uuid UNIQUE,
  user_agent   text,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS attendance_selfies_waktu_idx ON public.attendance_selfies (waktu);
CREATE INDEX IF NOT EXISTS attendance_selfies_employee_waktu_idx ON public.attendance_selfies (employee_id, waktu);

COMMENT ON TABLE public.attendance_selfies IS
  'Absen selfie (foto + lokasi + Wi-Fi kantor). Tapnya di attendance_logs (agent_device_id selfie). Foto di bucket R2 privat, dihapus sesudah masa simpan. Akses: Worker.';

ALTER TABLE public.attendance_selfies ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.attendance_selfies FROM anon, authenticated;
GRANT  ALL PRIVILEGES ON TABLE public.attendance_selfies TO service_role;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'attendance_selfies' AND policyname = 'service_role_all') THEN
    CREATE POLICY "service_role_all" ON public.attendance_selfies FOR ALL TO service_role USING (true) WITH CHECK (true);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.attendance_office_networks (
  jaringan       text PRIMARY KEY,
  agent_seen_at  timestamptz,
  admin_at       timestamptz,
  admin_by       uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  catatan        text,
  created_at     timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.attendance_office_networks IS
  'Jaringan internet kantor untuk absen selfie: IPv4 utuh atau prefiks IPv6 /64. agent_seen_at = dilihat dari PC agent absensi (berlaku 3 hari), admin_at = didaftarkan admin (berlaku 30 hari).';

ALTER TABLE public.attendance_office_networks ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.attendance_office_networks FROM anon, authenticated;
GRANT  ALL PRIVILEGES ON TABLE public.attendance_office_networks TO service_role;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'attendance_office_networks' AND policyname = 'service_role_all') THEN
    CREATE POLICY "service_role_all" ON public.attendance_office_networks FOR ALL TO service_role USING (true) WITH CHECK (true);
  END IF;
END $$;

ALTER TABLE public.settings
  ADD COLUMN IF NOT EXISTS attendance_selfie jsonb NOT NULL DEFAULT '{"aktif": false}'::jsonb;

COMMENT ON COLUMN public.settings.attendance_selfie IS
  'Aturan absen selfie: {aktif, lat, lng, radius_m, wifi_wajib, lokasi_wajib}. Diubah lewat PUT /attendance/selfie/config (absensi:manage_all).';

DO $$
BEGIN
  IF to_regclass('public.attendance_selfies') IS NULL OR to_regclass('public.attendance_office_networks') IS NULL THEN
    RAISE EXCEPTION 'Tabel absen selfie tidak terbentuk';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'settings' AND column_name = 'attendance_selfie') THEN
    RAISE EXCEPTION 'Kolom settings.attendance_selfie tidak terbentuk';
  END IF;
  IF EXISTS (SELECT 1 FROM public.settings WHERE coalesce((attendance_selfie ->> 'aktif')::boolean, false)) THEN
    RAISE EXCEPTION 'Absen selfie tidak boleh aktif sebelum diatur HR';
  END IF;
END $$;
