-- Rapikan riwayat order & notifikasi yang tercatat 2–3× oleh request status kembar.
--
-- Agu–Sep 2026: tap ganda pada tombol status mengirim 2–3 PUT yang tiba bersamaan, dan
-- tiap request menulis riwayat + notifikasinya sendiri (penyebab ditutup 2026-10-09:
-- klaim status atomik di orders-core-handler.js, tombol terkunci di frontend). Mutasi stok
-- dobelnya sudah dibersihkan di 20261009020000_hapus_mutasi_stok_dobel.
--
-- Kembar = salinan yang muncul < 2 detik setelah salinan sebelumnya dengan isi yang sama.
-- Salinan PERTAMA tiap rantai dipertahankan. "Revisi Diminta" yang berulang dengan jeda
-- menit–hari adalah revisi sungguhan dan tidak tersentuh.
--
-- Arsip dulu, lalu hapus memakai arsip sebagai daftar — jumlah terhapus = terarsip, dan
-- menjalankan ulang tidak menghapus apa pun. Tanpa DROP (lihat CLAUDE.md).

SET LOCAL lock_timeout = '10s';

CREATE TABLE IF NOT EXISTS public.order_timeline_kembar_arsip_20261009 (
  LIKE public.order_timeline INCLUDING DEFAULTS,
  diarsip_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.notifications_kembar_arsip_20261009 (
  LIKE public.notifications INCLUDING DEFAULTS,
  dipertahankan_id uuid,
  diarsip_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.notification_reads_kembar_arsip_20261009 (
  LIKE public.notification_reads INCLUDING DEFAULTS,
  diarsip_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.order_timeline_kembar_arsip_20261009 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications_kembar_arsip_20261009 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_reads_kembar_arsip_20261009 ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.order_timeline_kembar_arsip_20261009,
  public.notifications_kembar_arsip_20261009, public.notification_reads_kembar_arsip_20261009
  FROM anon, authenticated;
GRANT ALL PRIVILEGES ON TABLE public.order_timeline_kembar_arsip_20261009,
  public.notifications_kembar_arsip_20261009, public.notification_reads_kembar_arsip_20261009
  TO service_role;

-- ── 1. Riwayat status ──
INSERT INTO public.order_timeline_kembar_arsip_20261009
SELECT t.*, now()
FROM public.order_timeline t
JOIN (
  SELECT id, created_at - lag(created_at) OVER (
           PARTITION BY order_id, status_from, status_to, action, user_id ORDER BY created_at, id) AS jeda
  FROM public.order_timeline
  WHERE status_from IS DISTINCT FROM status_to
) k ON k.id = t.id
WHERE k.jeda < interval '2 seconds'
  AND NOT EXISTS (SELECT 1 FROM public.order_timeline_kembar_arsip_20261009 a WHERE a.id = t.id);

DELETE FROM public.order_timeline t
USING public.order_timeline_kembar_arsip_20261009 a
WHERE t.id = a.id;

-- ── 2. Notifikasi order ──
-- Tiap kembar dipetakan ke baris yang dipertahankan: yang paling awal dalam 2 detik
-- sebelumnya dengan isi sama (rantai 3 salinan → keduanya ke salinan pertama).
INSERT INTO public.notifications_kembar_arsip_20261009
SELECT n.*, (
    SELECT p.id FROM public.notifications p
    WHERE p.type = n.type
      AND p.role_tag IS NOT DISTINCT FROM n.role_tag
      AND p.user_id IS NOT DISTINCT FROM n.user_id
      AND p.ref_id IS NOT DISTINCT FROM n.ref_id
      AND p.title = n.title AND p.body = n.body
      AND p.created_at >= n.created_at - interval '2 seconds'
      AND (p.created_at, p.id) < (n.created_at, n.id)
    ORDER BY p.created_at, p.id LIMIT 1
  ), now()
FROM public.notifications n
JOIN (
  SELECT id, created_at - lag(created_at) OVER (
           PARTITION BY role_tag, user_id, type, ref_id, title, body ORDER BY created_at, id) AS jeda
  FROM public.notifications
  WHERE type = 'order'
) k ON k.id = n.id
WHERE k.jeda < interval '2 seconds'
  AND NOT EXISTS (SELECT 1 FROM public.notifications_kembar_arsip_20261009 a WHERE a.id = n.id);

-- Bacaan di baris kembar: arsipkan, lalu pindahkan ke baris yang dipertahankan supaya
-- status "sudah dibaca" tiap user tidak hilang.
INSERT INTO public.notification_reads_kembar_arsip_20261009
SELECT r.*, now()
FROM public.notification_reads r
JOIN public.notifications_kembar_arsip_20261009 a ON a.id = r.notification_id
WHERE NOT EXISTS (
  SELECT 1 FROM public.notification_reads_kembar_arsip_20261009 x
  WHERE x.notification_id = r.notification_id AND x.user_id = r.user_id);

INSERT INTO public.notification_reads (notification_id, user_id, read_at)
SELECT a.dipertahankan_id, r.user_id, r.read_at
FROM public.notification_reads_kembar_arsip_20261009 r
JOIN public.notifications_kembar_arsip_20261009 a ON a.id = r.notification_id
JOIN public.notifications keep ON keep.id = a.dipertahankan_id
ON CONFLICT (notification_id, user_id) DO NOTHING;

-- Bacaan lama di baris kembar ikut terhapus (ON DELETE CASCADE).
DELETE FROM public.notifications n
USING public.notifications_kembar_arsip_20261009 a
WHERE n.id = a.id;

-- ── Verifikasi: batalkan seluruh migrasi kalau meleset ──
DO $$
DECLARE arsip_tl int; arsip_nt int; arsip_rd int; sisa_tl int; sisa_nt int; bacaan_hilang int; tanpa_induk int;
BEGIN
  SELECT count(*) INTO arsip_tl FROM public.order_timeline_kembar_arsip_20261009;
  SELECT count(*) INTO arsip_nt FROM public.notifications_kembar_arsip_20261009;
  SELECT count(*) INTO arsip_rd FROM public.notification_reads_kembar_arsip_20261009;
  SELECT count(*) INTO sisa_tl FROM (
    SELECT created_at - lag(created_at) OVER (
             PARTITION BY order_id, status_from, status_to, action, user_id ORDER BY created_at, id) AS jeda
    FROM public.order_timeline WHERE status_from IS DISTINCT FROM status_to) x
  WHERE jeda < interval '2 seconds';
  SELECT count(*) INTO sisa_nt FROM (
    SELECT created_at - lag(created_at) OVER (
             PARTITION BY role_tag, user_id, type, ref_id, title, body ORDER BY created_at, id) AS jeda
    FROM public.notifications WHERE type = 'order') x
  WHERE jeda < interval '2 seconds';
  SELECT count(*) INTO tanpa_induk FROM public.notifications_kembar_arsip_20261009
  WHERE dipertahankan_id IS NULL
     OR NOT EXISTS (SELECT 1 FROM public.notifications k WHERE k.id = dipertahankan_id);
  SELECT count(*) INTO bacaan_hilang
  FROM public.notification_reads_kembar_arsip_20261009 r
  JOIN public.notifications_kembar_arsip_20261009 a ON a.id = r.notification_id
  WHERE NOT EXISTS (SELECT 1 FROM public.notification_reads k
                    WHERE k.notification_id = a.dipertahankan_id AND k.user_id = r.user_id);

  IF arsip_tl <> 8 THEN RAISE EXCEPTION 'riwayat kembar: % terarsip, diharapkan 8', arsip_tl; END IF;
  IF arsip_nt <> 6 THEN RAISE EXCEPTION 'notifikasi kembar: % terarsip, diharapkan 6', arsip_nt; END IF;
  IF arsip_rd <> 24 THEN RAISE EXCEPTION 'bacaan notifikasi kembar: % terarsip, diharapkan 24', arsip_rd; END IF;
  IF sisa_tl <> 0 THEN RAISE EXCEPTION 'masih ada % riwayat kembar', sisa_tl; END IF;
  IF sisa_nt <> 0 THEN RAISE EXCEPTION 'masih ada % notifikasi kembar', sisa_nt; END IF;
  IF tanpa_induk <> 0 THEN RAISE EXCEPTION '% notifikasi kembar tanpa baris yang dipertahankan', tanpa_induk; END IF;
  IF bacaan_hilang <> 0 THEN RAISE EXCEPTION '% status dibaca tidak terbawa ke baris yang dipertahankan', bacaan_hilang; END IF;
  IF has_table_privilege('anon', 'public.order_timeline_kembar_arsip_20261009', 'SELECT')
     OR has_table_privilege('anon', 'public.notifications_kembar_arsip_20261009', 'SELECT')
     OR has_table_privilege('anon', 'public.notification_reads_kembar_arsip_20261009', 'SELECT') THEN
    RAISE EXCEPTION 'arsip terbaca oleh anon';
  END IF;
END $$;
