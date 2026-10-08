-- Kunci tabel keuangan dari anon/authenticated (bagian 1 dari 2).
--
-- Policy auth_only/auth_read/authenticated_all di 5 tabel keuangan memberi role
-- `authenticated` akses tanpa syarat. Anon key ada di browser; selama
-- pendaftaran Supabase Auth terbuka, siapa pun bisa dapat token authenticated
-- lalu membaca/mengubah jurnal lewat /rest/v1. next_journal_nomor(date)
-- (SECURITY DEFINER) juga bisa dipanggil anon lewat /rest/v1/rpc.
--
-- Mencabut GRANT tabel sudah menutup celah: tanpa hak tabel, policy tidak
-- memberi akses apa pun. Policy yang kini mati dibersihkan di bagian 2.
--
-- Kode online menabrak aturan ini? Tidak: 7.505/7.505 request PostgREST 24 jam
-- terakhir memakai service_role, yang tetap memegang grant, policy service_all,
-- dan EXECUTE fungsi nomor.
SET LOCAL lock_timeout = '10s';

-- Arsip definisi lama (policy, grant tabel, ACL fungsi)
CREATE TABLE IF NOT EXISTS public.rls_kebijakan_arsip_20261009 (
  jenis text NOT NULL, objek text NOT NULL, nama text, cmd text, roles text,
  qual text, with_check text, acl text, diarsip_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.rls_kebijakan_arsip_20261009 (jenis, objek, nama, cmd, roles, qual, with_check)
SELECT 'policy', tablename, policyname, cmd, roles::text, qual, with_check
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN ('journal_entries', 'journal_lines', 'chart_of_accounts', 'closed_periods',
                    'order_material_actuals', 'journal_nomor_seq', 'notifications');
INSERT INTO public.rls_kebijakan_arsip_20261009 (jenis, objek, acl)
SELECT 'grant_tabel', relname, relacl::text
FROM pg_class
WHERE relnamespace = 'public'::regnamespace
  AND relname IN ('journal_entries', 'journal_lines', 'chart_of_accounts', 'closed_periods',
                  'order_material_actuals', 'journal_nomor_seq');
INSERT INTO public.rls_kebijakan_arsip_20261009 (jenis, objek, acl)
SELECT 'acl_fungsi', oid::regprocedure::text, proacl::text
FROM pg_proc
WHERE pronamespace = 'public'::regnamespace
  AND proname IN ('next_journal_nomor', 'journal_entries_assign_nomor');

ALTER TABLE public.rls_kebijakan_arsip_20261009 ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.rls_kebijakan_arsip_20261009 FROM anon, authenticated;
GRANT ALL PRIVILEGES ON TABLE public.rls_kebijakan_arsip_20261009 TO service_role;
CREATE POLICY "service_role_all" ON public.rls_kebijakan_arsip_20261009
  FOR ALL TO service_role USING (true) WITH CHECK (true);

-- Cabut hak tabel anon/authenticated
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['journal_entries', 'journal_lines', 'chart_of_accounts',
                           'closed_periods', 'order_material_actuals', 'journal_nomor_seq']
  LOOP
    EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM anon, authenticated', t);
    EXECUTE format('GRANT ALL PRIVILEGES ON TABLE public.%I TO service_role', t);
  END LOOP;
END $$;
-- order_material_actuals belum punya policy service_role (yang lain sudah: service_all)
CREATE POLICY "service_all" ON public.order_material_actuals
  FOR ALL TO service_role USING (true) WITH CHECK (true);

-- Fungsi nomor jurnal: hanya service_role; trigger dengan search_path tetap
REVOKE EXECUTE ON FUNCTION public.next_journal_nomor(date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.next_journal_nomor(date) TO service_role;
ALTER FUNCTION public.journal_entries_assign_nomor() SET search_path = public;

-- Policy notifikasi: makna sama, current_setting dievaluasi sekali per query
ALTER POLICY "notifications_worker_bypass" ON public.notifications
  USING ((SELECT current_setting('role', true)) = 'service_role');

-- Verifikasi: batalkan seluruh migrasi kalau meleset
DO $$
DECLARE t text; n int;
BEGIN
  FOREACH t IN ARRAY ARRAY['journal_entries', 'journal_lines', 'chart_of_accounts',
                           'closed_periods', 'order_material_actuals', 'journal_nomor_seq']
  LOOP
    IF has_table_privilege('anon', format('public.%I', t), 'SELECT,INSERT,UPDATE,DELETE')
       OR has_table_privilege('authenticated', format('public.%I', t), 'SELECT,INSERT,UPDATE,DELETE') THEN
      RAISE EXCEPTION 'anon/authenticated masih punya hak di public.%', t;
    END IF;
    IF NOT has_table_privilege('service_role', format('public.%I', t), 'SELECT,INSERT,UPDATE,DELETE') THEN
      RAISE EXCEPTION 'service_role kehilangan hak di public.%', t;
    END IF;
  END LOOP;
  IF has_function_privilege('anon', 'public.next_journal_nomor(date)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.next_journal_nomor(date)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.next_journal_nomor(date)', 'EXECUTE') THEN
    RAISE EXCEPTION 'hak EXECUTE next_journal_nomor meleset';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = 'public.journal_entries_assign_nomor()'::regprocedure
                 AND proconfig @> ARRAY['search_path=public']) THEN
    RAISE EXCEPTION 'search_path journal_entries_assign_nomor belum terkunci';
  END IF;
  SELECT count(*) INTO n FROM public.rls_kebijakan_arsip_20261009 WHERE jenis = 'policy';
  IF n < 10 THEN
    RAISE EXCEPTION 'Arsip policy cuma % baris', n;
  END IF;
END $$;
