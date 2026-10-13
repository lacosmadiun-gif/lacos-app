-- Foto profil WhatsApp pelanggan untuk avatar CRM, diambil Worker lewat Whapi.Cloud
-- (worker/modules/crm/avatars.js). API resmi WABA tidak memberi foto profil pelanggan;
-- Whapi menautkan nomor WhatsApp pribadi pemilik dan hanya membaca foto yang privasinya
-- "Semua orang". Satu baris per nomor: keadaan foto terakhir + kapan terakhir dicek.
-- Berkasnya di R2 privat `crm-avatars/<nomor>` — URL foto WhatsApp kedaluwarsa 1–2 hari.
--
-- status : ok (ada foto, berkas di R2) | none (tanpa foto / tidak terbaca) | error (belum
--          pernah berhasil dicek). Gagal mengecek ulang nomor yang sudah ok/none hanya
--          mengisi `error`, fotonya tetap.
-- version: 16 hex awal sha-256 berkasnya — bagian URL avatar di browser (cache permanen).
-- Kuota harian Whapi dihitung dari baris yang `checked_at`-nya hari ini (WIB).
--
-- Expand-only: tabel baru. Worker yang sedang online tidak menyentuhnya; Worker baru
-- melewati pengambilan dan menjawab peta kosong selama tabel ini belum ada.
-- Tanpa DROP/DELETE (apply_migration menggantung, CLAUDE.md). Tidak ada data lama → tanpa arsip.

CREATE TABLE IF NOT EXISTS public.crm_avatars (
  phone_norm text PRIMARY KEY CHECK (phone_norm ~ '^62[0-9]{8,13}$'),
  status text NOT NULL CHECK (status IN ('ok','none','error')),
  version text CHECK (version IS NULL OR version ~ '^[0-9a-f]{16}$'),
  mime_type text CHECK (mime_type IS NULL OR mime_type IN ('image/jpeg','image/png','image/webp')),
  byte_size integer CHECK (byte_size IS NULL OR byte_size BETWEEN 1 AND 1048576),
  error text CHECK (error IS NULL OR length(error) BETWEEN 1 AND 40),
  checked_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT crm_avatars_ok_has_file CHECK (
    (status = 'ok') = (version IS NOT NULL AND mime_type IS NOT NULL AND byte_size IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS crm_avatars_checked_idx ON public.crm_avatars(checked_at DESC);

ALTER TABLE public.crm_avatars ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.crm_avatars FROM anon, authenticated;
GRANT ALL ON public.crm_avatars TO service_role;

-- Verifikasi: batalkan seluruh migrasi kalau tabel tidak terbentuk atau terbaca dari luar Worker.
DO $$
BEGIN
  IF to_regclass('public.crm_avatars') IS NULL THEN
    RAISE EXCEPTION 'crm_avatars tidak terbentuk';
  END IF;
  IF has_table_privilege('anon','public.crm_avatars','SELECT')
     OR has_table_privilege('authenticated','public.crm_avatars','SELECT') THEN
    RAISE EXCEPTION 'crm_avatars terbaca anon/authenticated';
  END IF;
END $$;
