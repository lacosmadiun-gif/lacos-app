-- Nama profil WhatsApp pengirim (push name) per percakapan, untuk Inbox selama
-- nomornya belum jadi kontak ERP. Diisi Worker dari webhook (pilot Kirimi: field
-- `name`); kontak ERP tetap didahulukan di tampilan.
--
-- Expand-only: kolom baru nullable. Worker yang sedang online tidak menyentuhnya;
-- Worker baru menulisnya best-effort (PATCH gagal sebelum migrasi ini = diabaikan).
-- crm_inbox_list_v2 memakai to_jsonb(c), jadi kolom ini ikut sendiri ke daftar chat.
-- Tidak ada data lama yang diubah, jadi tidak perlu arsip.

-- Tanpa DROP: alat apply_migration menggantung pada migrasi yang memuat DROP (CLAUDE.md).
ALTER TABLE public.crm_conversations ADD COLUMN IF NOT EXISTS wa_name text;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'crm_conversations_wa_name_len') THEN
    ALTER TABLE public.crm_conversations ADD CONSTRAINT crm_conversations_wa_name_len
      CHECK (wa_name IS NULL OR length(wa_name) BETWEEN 1 AND 80);
  END IF;
END $$;

-- Verifikasi: batalkan seluruh migrasi kalau kolomnya tidak terbentuk.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'crm_conversations' AND column_name = 'wa_name') THEN
    RAISE EXCEPTION 'crm_conversations.wa_name tidak terbentuk';
  END IF;
END $$;
