-- Grant akses tabel COA dan journal ke semua role yang dibutuhkan PostgREST.
-- Di Supabase cloud ini otomatis, tapi di local Docker perlu eksplisit.
GRANT ALL ON public.chart_of_accounts TO service_role, authenticated, anon;
GRANT ALL ON public.journal_entries   TO service_role, authenticated, anon;
GRANT ALL ON public.journal_lines     TO service_role, authenticated, anon;
