-- Detail peluang untuk CRM: target closing, sumber, dan alasan gagal.
--
-- Expand-only: tiga kolom NULLABLE tanpa default yang menulis ulang data.
-- Worker yang sedang online memakai select=* dan tidak mengirim kolom ini, jadi
-- tidak terpengaruh. Worker baru mendeteksi kolom ini lewat /crm/health dan baru
-- mewajibkan alasan gagal setelah migrasi ini diterapkan.
-- Tidak ada data lama yang diubah, jadi tidak perlu arsip.

ALTER TABLE public.crm_opportunities
  ADD COLUMN IF NOT EXISTS expected_close_date date,
  ADD COLUMN IF NOT EXISTS source text,
  ADD COLUMN IF NOT EXISTS lost_reason text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint WHERE conname = 'crm_opportunities_source_check') THEN
    ALTER TABLE public.crm_opportunities ADD CONSTRAINT crm_opportunities_source_check
      CHECK (source IS NULL OR source IN ('whatsapp','instagram','facebook','tiktok','google','website','referral','walk_in','repeat','other'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint WHERE conname = 'crm_opportunities_lost_reason_len') THEN
    ALTER TABLE public.crm_opportunities ADD CONSTRAINT crm_opportunities_lost_reason_len
      CHECK (lost_reason IS NULL OR length(lost_reason) <= 500);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS crm_opportunities_close_idx
  ON public.crm_opportunities(expected_close_date)
  WHERE stage IN ('prospect','quote','negotiation');

-- Verifikasi: batalkan seluruh migrasi kalau hasilnya meleset.
DO $$
DECLARE missing text;
BEGIN
  SELECT string_agg(c, ', ') INTO missing
  FROM unnest(ARRAY['expected_close_date','source','lost_reason']) AS c
  WHERE NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'crm_opportunities' AND column_name = c
  );
  IF missing IS NOT NULL THEN
    RAISE EXCEPTION 'Kolom crm_opportunities tidak terbentuk: %', missing;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint WHERE conname = 'crm_opportunities_source_check') THEN
    RAISE EXCEPTION 'Constraint sumber peluang tidak terbentuk';
  END IF;
END $$;
