-- Fix: material_suppliers dibuat tanpa GRANT eksplisit (20260717120000), hanya
-- mengandalkan default privileges skema public. Bypass RLS (service_role) dan
-- table-level GRANT adalah dua mekanisme terpisah di Postgres — service_role
-- tetap butuh privilege eksplisit untuk SELECT/INSERT/UPDATE/DELETE, bypass RLS
-- cuma melewati row-level policy setelah privilege dasarnya terpenuhi.
--
-- Ditemukan lewat local dev: GET /materials 500 "Gagal ambil data" karena query
-- worker meng-embed material_suppliers(...) dan PostgREST menolak dengan 42501
-- "permission denied for table material_suppliers". Idempotent — aman dijalankan
-- ulang di environment mana pun, termasuk kalau production ternyata sudah benar.

GRANT SELECT, INSERT, UPDATE, DELETE ON public.material_suppliers TO service_role;
GRANT SELECT ON public.material_suppliers TO authenticated;

-- Sama persis untuk notifications (20260707140001_create_notifications.sql): RLS
-- policy "notifications_worker_bypass" sudah benar, tapi table-level GRANT-nya
-- tidak pernah dibuat. RLS policy mengatur akses BARIS setelah privilege dasar
-- terpenuhi — bukan pengganti GRANT. Ditemukan dari GET /notifications 500.
GRANT SELECT, INSERT, UPDATE, DELETE ON public.notifications TO service_role;
