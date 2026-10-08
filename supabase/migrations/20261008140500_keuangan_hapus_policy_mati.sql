-- Kunci tabel keuangan dari anon/authenticated (bagian 2 dari 2): buang policy mati.
--
-- Bagian 1 (20261008135845_keuangan_tutup_akses) mencabut seluruh hak tabel
-- anon/authenticated di tabel keuangan. Lima policy di bawah memberi akses ke
-- `authenticated` di tabel yang hak-nya sudah dicabut, jadi tidak memberi apa
-- pun lagi — tapi kalau suatu hari ada yang memberi GRANT lagi, policy ini
-- langsung hidup kembali dengan `USING (true)`. Dibuang supaya tidak jadi jebakan.
--
-- Definisi lamanya sudah diarsipkan bagian 1 di rls_kebijakan_arsip_20261009;
-- blok pertama memastikan arsipnya ada sebelum apa pun dihapus.
--
-- `notifications_worker_bypass` BUKAN policy mati (diperbaiki di bagian 1) dan
-- tidak disentuh.
--
-- Kode online menabrak aturan ini? Tidak: seluruh akses tabel ini lewat Worker
-- dengan service_role, yang memakai policy service_all — tidak disentuh.
SET LOCAL lock_timeout = '10s';

DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM public.rls_kebijakan_arsip_20261009
  WHERE jenis = 'policy' AND (objek, nama) IN (
    ('chart_of_accounts', 'auth_only'),
    ('closed_periods', 'auth_read'),
    ('journal_entries', 'auth_only'),
    ('journal_lines', 'auth_only'),
    ('order_material_actuals', 'authenticated_all'));
  IF n <> 5 THEN
    RAISE EXCEPTION 'Arsip policy tidak lengkap (% dari 5) — jangan hapus tanpa arsip', n;
  END IF;
END $$;

DROP POLICY IF EXISTS "auth_only" ON public.chart_of_accounts;
DROP POLICY IF EXISTS "auth_read" ON public.closed_periods;
DROP POLICY IF EXISTS "auth_only" ON public.journal_entries;
DROP POLICY IF EXISTS "auth_only" ON public.journal_lines;
DROP POLICY IF EXISTS "authenticated_all" ON public.order_material_actuals;

-- Verifikasi: tidak ada policy non-service_role tersisa di tabel ini, dan
-- service_role masih punya policy-nya.
DO $$
DECLARE t text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_policies
             WHERE schemaname = 'public'
               AND tablename IN ('chart_of_accounts', 'closed_periods', 'journal_entries',
                                 'journal_lines', 'order_material_actuals')
               AND roles <> '{service_role}'::name[]) THEN
    RAISE EXCEPTION 'Masih ada policy non-service_role di tabel keuangan';
  END IF;
  FOREACH t IN ARRAY ARRAY['chart_of_accounts', 'closed_periods', 'journal_entries',
                           'journal_lines', 'order_material_actuals']
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_policies
                   WHERE schemaname = 'public' AND tablename = t AND roles = '{service_role}'::name[]) THEN
      RAISE EXCEPTION 'service_role kehilangan policy di public.%', t;
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_policies
                 WHERE schemaname = 'public' AND tablename = 'notifications'
                   AND policyname = 'notifications_worker_bypass') THEN
    RAISE EXCEPTION 'notifications_worker_bypass ikut hilang';
  END IF;
END $$;
