-- Tahap produksi dipisah dua tim (keputusan pemilik, 2026-10-22): operator mesin
-- (cetak/cutting) lalu tim fabrikasi (rakit/finishing).
--
-- Dulu satu status "Sedang Diproduksi" menampung keduanya. Kartu Timeline tidak bisa
-- bilang apakah cutting sudah beres, dan 109 dari 280 "Mulai/Selesai Produksi"
-- (Agt–Okt 2026) ditekan berselang < 2 menit — status ditekan sesudah kerjanya beres.
--
-- 1. orders.status menerima 'ready_for_assembly' (Siap Dirakit): dicapai sesudah
--    cetak/cutting selesai, atau langsung dari desain untuk order tanpa cutting.
--    ready_for_production tetap ada dan kini berarti "antre cetak/cutting".
-- 2. roles.kind menerima 'cutting' (operator mesin cetak/cutting). 'production' tetap
--    tim produksi/fabrikasi — dan tetap bisa menandai cutting selesai, supaya akun
--    produksi yang ada tidak macet sebelum akun operator dipindah ke peran baru.
-- 3. Peran "Cetak & Cutting" dibuat (kind cutting, izin disalin dari peran Production)
--    kalau belum ada. Akun operator mesin tinggal dipindah ke peran ini di Pengaturan →
--    Pengguna; notifikasi "File Siap Dicetak/Cutting" baru pindah ke sana sesudahnya.
--
-- Backward-compatible dengan Worker yang sedang online: kode lama tidak pernah menulis
-- 'ready_for_assembly' maupun 'cutting'. Jalankan SEBELUM Worker baru online — tanpa
-- ini, tombol "Cetak/Cutting Selesai" ditolak CHECK (klaim status gagal utuh, tanpa
-- efek samping).
--
-- Mengganti CHECK butuh menghapus constraint lama dulu, dan alat migrasi Supabase
-- menggantung pada perintah itu — file ini dijalankan pemilik di SQL Editor
-- (BEGIN … COMMIT + catatan ke supabase_migrations.schema_migrations).

SET LOCAL lock_timeout = '10s';

ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_status_check;
ALTER TABLE public.orders ADD CONSTRAINT orders_status_check CHECK (status IN (
  'draft', 'negotiation', 'confirmed',
  'design_in_progress', 'design_review', 'revision_requested', 'design_approved',
  'ready_for_production', 'ready_for_assembly', 'in_production', 'production_done',
  'handover_pending', 'picked_up', 'installation_scheduled', 'installation_done',
  'done', 'paid', 'cancelled'
));

ALTER TABLE public.roles DROP CONSTRAINT IF EXISTS roles_kind_check;
ALTER TABLE public.roles ADD CONSTRAINT roles_kind_check
  CHECK (kind IN ('admin', 'cs', 'design', 'cutting', 'production'));

INSERT INTO public.roles (nama, kind, permissions, is_system)
SELECT 'Cetak & Cutting', 'cutting',
       COALESCE((SELECT r.permissions FROM public.roles r WHERE r.kind = 'production' ORDER BY r.created_at LIMIT 1),
                '["dashboard", "timeline", "timeline_production_actions"]'::jsonb),
       false
WHERE NOT EXISTS (SELECT 1 FROM public.roles WHERE kind = 'cutting');

-- Verifikasi: batalkan seluruh migrasi kalau meleset
DO $$
DECLARE def_status text; def_kind text;
BEGIN
  SELECT pg_get_constraintdef(oid) INTO def_status FROM pg_constraint
   WHERE conrelid = 'public.orders'::regclass AND conname = 'orders_status_check';
  SELECT pg_get_constraintdef(oid) INTO def_kind FROM pg_constraint
   WHERE conrelid = 'public.roles'::regclass AND conname = 'roles_kind_check';
  IF def_status IS NULL OR def_status NOT LIKE '%ready_for_assembly%' OR def_status NOT LIKE '%in_production%' OR def_status NOT LIKE '%paid%' THEN
    RAISE EXCEPTION 'orders_status_check tidak sesuai: %', def_status;
  END IF;
  IF def_kind IS NULL OR def_kind NOT LIKE '%cutting%' OR def_kind NOT LIKE '%production%' THEN
    RAISE EXCEPTION 'roles_kind_check tidak sesuai: %', def_kind;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.roles WHERE kind = 'cutting') THEN
    RAISE EXCEPTION 'peran Cetak & Cutting tidak terbentuk';
  END IF;
END $$;
