-- Link unduhan pendek untuk pelanggan: https://api.lacosindonesia.com/f/<kode 10 karakter>.
-- Dipakai CRM untuk file yang tidak diterima WhatsApp resmi (CorelDraw, AI, ZIP, WebP…):
-- pelanggan menerima pesan teks berisi link ini, berlaku 7 hari (expires_at).
-- Kode acak base62 (62^10 ≈ 8·10^17) dibuat Worker (worker/modules/crm/file-links.js).
--
-- Expand-only: tabel baru, Worker lama tidak menyentuhnya. Hanya service_role (Worker).

CREATE TABLE IF NOT EXISTS public.crm_file_links (
  code text PRIMARY KEY CHECK (code ~ '^[A-Za-z0-9]{10}$'),
  attachment_id uuid NOT NULL REFERENCES public.crm_attachments(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_file_links_attachment_idx ON public.crm_file_links(attachment_id);

ALTER TABLE public.crm_file_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.crm_file_links FROM anon, authenticated;
GRANT SELECT, INSERT ON public.crm_file_links TO service_role;

-- Verifikasi: tabel ada, RLS aktif, anon/authenticated tidak bisa membaca.
DO $$
BEGIN
  IF to_regclass('public.crm_file_links') IS NULL THEN
    RAISE EXCEPTION 'crm_file_links tidak terbentuk';
  END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.crm_file_links'::regclass) THEN
    RAISE EXCEPTION 'RLS crm_file_links belum aktif';
  END IF;
  IF has_table_privilege('anon', 'public.crm_file_links', 'SELECT')
     OR has_table_privilege('authenticated', 'public.crm_file_links', 'SELECT') THEN
    RAISE EXCEPTION 'crm_file_links bisa dibaca anon/authenticated';
  END IF;
END $$;
