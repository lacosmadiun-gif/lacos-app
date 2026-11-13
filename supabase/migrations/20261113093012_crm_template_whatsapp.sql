-- Template WhatsApp yang disetujui Meta, disinkron dari WABA nomor kantor lewat Runtime API
-- Dualhook (worker/modules/crm/wa-templates.js) dan dikirim dari Inbox untuk chat yang sudah lewat
-- jendela 24 jam.
--
-- EXPAND saja (aman untuk Worker yang sedang online): kolom baru nullable, UNIQUE baru pada
-- provider_template_id yang di produksi masih NULL semua (NULL tidak saling bentrok), CHECK hanya
-- untuk kolom baru. Tanpa DROP/DELETE — bisa diterapkan lewat apply_migration.
--   wa_name            nama template di Meta (huruf kecil/angka/_), dipakai saat mengirim
--   category           utility | marketing | authentication (menentukan siapa boleh dikirimi & tarif)
--   components         struktur Meta (header/body/footer/buttons + contoh variabel), disaring Worker
--   provider_reason    alasan ditolak/dijeda dari Meta
--   provider_synced_at kapan baris ini terakhir dibaca dari WABA
-- Template lokal CRM yang lama (provider_status 'not_submitted') tidak berubah.

ALTER TABLE public.crm_templates
  ADD COLUMN IF NOT EXISTS wa_name text,
  ADD COLUMN IF NOT EXISTS category text,
  ADD COLUMN IF NOT EXISTS components jsonb,
  ADD COLUMN IF NOT EXISTS provider_reason text,
  ADD COLUMN IF NOT EXISTS provider_synced_at timestamptz;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'crm_templates_provider_template_id_key') THEN
    ALTER TABLE public.crm_templates ADD CONSTRAINT crm_templates_provider_template_id_key UNIQUE (provider_template_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'crm_templates_category_check') THEN
    ALTER TABLE public.crm_templates ADD CONSTRAINT crm_templates_category_check
      CHECK (category IS NULL OR category IN ('utility','marketing','authentication'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'crm_templates_wa_name_check') THEN
    ALTER TABLE public.crm_templates ADD CONSTRAINT crm_templates_wa_name_check
      -- Regex Postgres membatasi pengulangan {m,n} ≤ 255, jadi panjangnya dicek terpisah.
      CHECK (wa_name IS NULL OR (wa_name ~ '^[a-z0-9_]+$' AND length(wa_name) <= 512));
  END IF;
END $$;

-- Verifikasi: seluruh migrasi batal kalau ada yang meleset.
DO $$ BEGIN
  IF (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'crm_templates'
      AND column_name IN ('wa_name','category','components','provider_reason','provider_synced_at')) <> 5 THEN
    RAISE EXCEPTION 'crm_templates: kolom template WhatsApp tidak lengkap';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'crm_templates_provider_template_id_key' AND contype = 'u') THEN
    RAISE EXCEPTION 'crm_templates: UNIQUE provider_template_id tidak terpasang';
  END IF;
END $$;
