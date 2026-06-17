-- Grant akses semua tabel public ke role yang dibutuhkan PostgREST.
-- Di Supabase cloud ini otomatis via dashboard, tapi di local Docker perlu eksplisit.
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role, authenticated;
GRANT USAGE ON SCHEMA public TO service_role, authenticated, anon;
