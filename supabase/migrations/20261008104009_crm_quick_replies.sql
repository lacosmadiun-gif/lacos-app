-- Balasan cepat Inbox (seperti Quick Replies WhatsApp Business): ketik "/pintasan"
-- di composer untuk menyisipkan teks siap pakai. Dipakai bersama oleh seluruh tim.
--
-- Expand-only: satu tabel baru. Worker yang sedang online tidak memakainya, dan
-- Worker baru melaporkan fitur ini "belum tersedia" (bukan error) sampai migrasi
-- ini diterapkan. Tidak ada data lama yang diubah, jadi tidak perlu arsip.

CREATE TABLE IF NOT EXISTS public.crm_quick_replies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shortcut text NOT NULL UNIQUE CHECK (shortcut ~ '^[a-z0-9_-]{1,32}$'),
  body text NOT NULL CHECK (length(trim(body)) BETWEEN 1 AND 4096),
  created_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.crm_quick_replies ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.crm_quick_replies FROM anon, authenticated;
GRANT ALL ON public.crm_quick_replies TO service_role;

-- Verifikasi: batalkan seluruh migrasi kalau hasilnya meleset.
DO $$
BEGIN
  IF to_regclass('public.crm_quick_replies') IS NULL THEN
    RAISE EXCEPTION 'crm_quick_replies tidak terbentuk';
  END IF;
  IF NOT (SELECT relrowsecurity FROM pg_catalog.pg_class WHERE oid = 'public.crm_quick_replies'::regclass) THEN
    RAISE EXCEPTION 'RLS crm_quick_replies belum aktif';
  END IF;
  IF has_table_privilege('anon', 'public.crm_quick_replies', 'SELECT')
     OR has_table_privilege('authenticated', 'public.crm_quick_replies', 'SELECT') THEN
    RAISE EXCEPTION 'crm_quick_replies masih terbaca anon/authenticated';
  END IF;
END $$;
