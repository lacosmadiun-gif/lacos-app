-- Modal laci Closing Harian (pemilik 29 Okt 2026): uang kembalian tetap yang disisakan di laci,
-- per akun kas — { "<account_id>": rupiah }. Closing menampilkan "bisa disetor" = uang dihitung −
-- modal; tidak ada jurnal otomatis. Diubah Admin lewat PUT /closing-harian/pengaturan.
--
-- Expand saja: kolom berdefault objek kosong. Worker yang sedang online tidak membacanya, dan
-- PUT /settings menolak kolom closing_* (settings-guard.js), jadi penulisnya hanya endpoint itu.

ALTER TABLE public.settings
  ADD COLUMN IF NOT EXISTS closing_modal_laci JSONB NOT NULL DEFAULT '{}'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'settings_closing_modal_laci_check') THEN
    ALTER TABLE public.settings ADD CONSTRAINT settings_closing_modal_laci_check
      CHECK (jsonb_typeof(closing_modal_laci) = 'object');
  END IF;
END $$;

-- Verifikasi: kolom & CHECK ada — kalau tidak, seluruh migrasi batal.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'settings' AND column_name = 'closing_modal_laci') THEN
    RAISE EXCEPTION 'Kolom settings.closing_modal_laci tidak terbentuk';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'settings_closing_modal_laci_check') THEN
    RAISE EXCEPTION 'CHECK settings_closing_modal_laci_check tidak terbentuk';
  END IF;
END $$;
