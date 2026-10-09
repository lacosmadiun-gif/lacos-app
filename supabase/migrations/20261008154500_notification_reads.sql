-- Status "sudah dibaca" per user untuk notifikasi yang dilihat lebih dari satu orang.
--
-- Sebelumnya `notifications.read` adalah satu flag per baris. Notifikasi order disimpan
-- sebagai broadcast peran (user_id NULL, role_tag = roles.kind), jadi begitu satu orang
-- (biasanya Admin lewat "Tandai dibaca") membacanya, baris itu dianggap dibaca untuk
-- semua orang di peran tersebut.
--
-- Aturan baru (dipakai worker/modules/notifications-handler.js):
--   baris milik saya (user_id = saya)      → kolom notifications.read (tidak berubah; CRM memakainya)
--   baris lain yang terlihat oleh saya     → ada baris (notification_id, saya) di sini
--
-- EXPAND saja: worker yang sedang online tidak menyentuh tabel ini. Tidak ada baris lama yang
-- diubah, jadi tidak perlu arsip — rollback = DROP TABLE public.notification_reads.

SET LOCAL lock_timeout = '10s';

CREATE TABLE IF NOT EXISTS public.notification_reads (
  notification_id uuid NOT NULL REFERENCES public.notifications(id) ON DELETE CASCADE,
  user_id         uuid NOT NULL REFERENCES public.app_users(id) ON DELETE CASCADE,
  read_at         timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (notification_id, user_id)
);
-- PK sudah mengindeks notification_id (dipakai embed GET); hapus massal per user butuh ini.
CREATE INDEX IF NOT EXISTS idx_notification_reads_user ON public.notification_reads (user_id);

ALTER TABLE public.notification_reads ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.notification_reads FROM anon, authenticated;
GRANT ALL PRIVILEGES ON TABLE public.notification_reads TO service_role;
CREATE POLICY "notification_reads_worker_bypass" ON public.notification_reads
  FOR ALL TO service_role USING (true) WITH CHECK (true);

-- Seed: notifikasi broadcast yang lebih tua dari 7 hari dianggap sudah dibaca oleh setiap
-- user aktif yang melihatnya. Selama ini bell Designer/Production/CS kosong (role_tag
-- dicocokkan dengan nama peran, bukan kind), jadi tanpa ini ratusan notifikasi lama akan
-- muncul sebagai belum dibaca begitu perbaikannya online. 7 hari terakhir dibiarkan.
-- Admin juga mewarisi flag lama `read = true` — itu memang hasil bacaan Admin.
CREATE TEMP TABLE _seed_reads AS
SELECT n.id AS notification_id, u.id AS user_id
FROM public.notifications n
JOIN public.app_users u ON u.active IS NOT FALSE
JOIN public.roles r ON r.id = u.role_id
WHERE n.user_id IS NULL
  AND n.role_tag IS NOT NULL
  AND (
    (r.kind = n.role_tag AND n.created_at < now() - interval '7 days')
    OR (
      (r.kind = 'admin' OR r.permissions ? 'all' OR r.permissions ? 'admin')
      AND (n.created_at < now() - interval '7 days' OR n.read IS TRUE)
    )
  );

INSERT INTO public.notification_reads (notification_id, user_id)
SELECT DISTINCT notification_id, user_id FROM _seed_reads
ON CONFLICT DO NOTHING;

-- Verifikasi: batalkan seluruh migrasi kalau meleset
DO $$
DECLARE diharapkan int; ada int; rls boolean;
BEGIN
  SELECT count(*) INTO diharapkan FROM (SELECT DISTINCT notification_id, user_id FROM _seed_reads) s;
  SELECT count(*) INTO ada
  FROM public.notification_reads nr
  JOIN (SELECT DISTINCT notification_id, user_id FROM _seed_reads) s USING (notification_id, user_id);
  IF ada <> diharapkan THEN
    RAISE EXCEPTION 'seed notification_reads meleset: % dari % baris', ada, diharapkan;
  END IF;
  SELECT relrowsecurity INTO rls FROM pg_class WHERE oid = 'public.notification_reads'::regclass;
  IF NOT rls THEN
    RAISE EXCEPTION 'RLS notification_reads tidak aktif';
  END IF;
  IF has_table_privilege('anon', 'public.notification_reads', 'SELECT')
     OR has_table_privilege('authenticated', 'public.notification_reads', 'SELECT') THEN
    RAISE EXCEPTION 'notification_reads terbaca oleh anon/authenticated';
  END IF;
END $$;

DROP TABLE _seed_reads;

NOTIFY pgrst, 'reload schema';
