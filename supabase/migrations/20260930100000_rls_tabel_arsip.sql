-- Migration: RLS untuk tabel arsip di schema public
--
-- KENAPA: tabel arsip dibuat dengan `CREATE TABLE ... AS SELECT`, yang TIDAK
-- mewarisi RLS maupun REVOKE dari tabel sumbernya. Dengan default grant Supabase,
-- tabel seperti itu bisa dibaca dan ditulis lewat PostgREST memakai anon key yang
-- memang dikirim ke browser (frontend/modules/core/runtime-config.js).
--
-- Contoh: payroll_arsip_20260825 (total payroll per periode) dan
-- employee_loans_arsip_20260825 (kasbon per akun) dari migrasi
-- 20260825130000_hr_payroll_hardening.sql. Beberapa arsip jurnal/produk lain
-- punya pola yang sama.
--
-- Worker memakai service_role, jadi mengunci tabel arsip tidak mengubah alur
-- aplikasi. Hanya tabel ber-nama *arsip* yang disentuh — tabel lain di luar
-- lingkup migrasi ini.

DO $$
DECLARE
  t record;
BEGIN
  FOR t IN
    SELECT c.relname
    FROM pg_class c
    WHERE c.relnamespace = 'public'::regnamespace
      AND c.relkind = 'r'
      AND c.relname LIKE '%arsip%'
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.relname);
    EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM anon, authenticated', t.relname);
    EXECUTE format('GRANT ALL PRIVILEGES ON TABLE public.%I TO service_role', t.relname);
    EXECUTE format('DROP POLICY IF EXISTS "service_role_all" ON public.%I', t.relname);
    EXECUTE format(
      'CREATE POLICY "service_role_all" ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true)',
      t.relname
    );
    RAISE NOTICE 'RLS dikunci: public.%', t.relname;
  END LOOP;
END $$;

-- Verifikasi: tidak boleh ada tabel arsip yang masih terbuka.
DO $$
DECLARE
  n_terbuka int;
BEGIN
  SELECT count(*) INTO n_terbuka
  FROM pg_class c
  WHERE c.relnamespace = 'public'::regnamespace
    AND c.relkind = 'r'
    AND c.relname LIKE '%arsip%'
    AND NOT c.relrowsecurity;
  IF n_terbuka > 0 THEN
    RAISE EXCEPTION 'Masih ada % tabel arsip tanpa RLS', n_terbuka;
  END IF;
END $$;
