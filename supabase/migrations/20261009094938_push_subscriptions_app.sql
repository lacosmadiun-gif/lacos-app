-- Langganan push dicatat per aplikasi: 'erp' (app.lacosindonesia.com) | 'crm' (crm.lacosindonesia.com).
--
-- ERP dan CRM memakai tabel push_subscriptions yang sama, dan pengirim push mengirim ke
-- SEMUA langganan milik user. User yang mengaktifkan notifikasi di ERP dan CRM (terpasang
-- berdua di HP, atau dua tab browser) menerima tiap push dua kali. Dengan kolom ini worker
-- memilih langganan aplikasi yang sesuai dan hanya jatuh ke aplikasi lain kalau user tidak
-- punya langganan di aplikasi itu (worker/modules/web-push.js → choosePushTargets).
--
-- EXPAND saja: kolom nullable. Worker & klien lama tidak mengirim/membaca kolom ini;
-- baris lama (NULL) terisi sendiri saat klien baru mengirim ulang langganannya tiap boot.

SET LOCAL lock_timeout = '10s';

ALTER TABLE public.push_subscriptions ADD COLUMN IF NOT EXISTS app text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'push_subscriptions_app_check') THEN
    ALTER TABLE public.push_subscriptions
      ADD CONSTRAINT push_subscriptions_app_check CHECK (app IS NULL OR app IN ('erp', 'crm'));
  END IF;
END $$;

-- Verifikasi
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'push_subscriptions' AND column_name = 'app') THEN
    RAISE EXCEPTION 'kolom push_subscriptions.app tidak terbentuk';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'push_subscriptions_app_check') THEN
    RAISE EXCEPTION 'constraint push_subscriptions_app_check tidak terbentuk';
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
