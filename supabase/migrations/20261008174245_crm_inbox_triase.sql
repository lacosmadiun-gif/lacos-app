-- Inbox CRM Fase 1: triase, SLA, pembagian chat otomatis.
-- Rencana: docs/CRM_INBOX_PLAN.md.
--
-- Expand-only. Kalau kode yang sekarang online menabrak aturan ini, apa yang
-- terjadi? Tidak ada: Worker online belum mengenal kolom, tabel, maupun fungsi
-- baru. Daftar chat tetap lewat crm_inbox_list (v1), PATCH percakapan hanya
-- menulis kolom lama, dan tidak ada NOT NULL tanpa default, UNIQUE, atau CHECK
-- baru di tabel yang ditulisnya.
--   settings.crm_policy NOT NULL DEFAULT '{}': PUT /settings ERP lama mengirim
--   objek settings hasil GET, jadi paling jauh menulis ulang nilai yang baru
--   dibacanya. Worker baru membuang kunci itu dari PUT /settings; kebijakan CRM
--   hanya lewat PATCH /crm/settings.
-- Tidak ada data lama yang diubah (kolom baru nullable; crm_conversations kosong
-- per 2026-10-08), jadi tidak perlu arsip.
--
-- State turunan, tidak disimpan sebagai boolean:
--   menunggu dibalas   = ada pesan masuk sesudah greatest(pesan keluar terakhir, handled_at)
--   menunggu pelanggan = waiting_customer_at > pesan masuk terakhir
--   ditunda            = snoozed_until > now() dan belum ada pesan masuk sejak snoozed_at
-- Pesan masuk otomatis "membangunkan" chat tanpa ada yang perlu menulis.

ALTER TABLE public.crm_conversations
  ADD COLUMN IF NOT EXISTS handled_at timestamptz,
  ADD COLUMN IF NOT EXISTS waiting_customer_at timestamptz,
  ADD COLUMN IF NOT EXISTS snoozed_until timestamptz,
  ADD COLUMN IF NOT EXISTS snoozed_at timestamptz,
  ADD COLUMN IF NOT EXISTS assigned_at timestamptz;

-- Detail chat membaca catatan per percakapan urut waktu; selama ini tanpa index.
CREATE INDEX IF NOT EXISTS crm_notes_conversation_idx ON public.crm_notes(conversation_id, created_at DESC);

-- Kebijakan Inbox: jam kerja, target SLA, pembagian otomatis. Nilai kosong =
-- bawaan di worker/modules/crm/sla.js. sla_since: SLA dan notifikasi hanya
-- menghitung pesan sesudah fitur ini aktif (riwayat yang diimpor tidak ikut).
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS crm_policy jsonb NOT NULL DEFAULT '{}'::jsonb;
UPDATE public.settings SET crm_policy = crm_policy || jsonb_build_object('sla_since', now())
 WHERE NOT (crm_policy ? 'sla_since');

-- Siapa yang ikut pembagian bergilir. Giliran berikutnya = last_assigned_at tertua.
CREATE TABLE IF NOT EXISTS public.crm_assignment (
  user_id uuid PRIMARY KEY REFERENCES public.app_users(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT true,
  last_assigned_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.crm_assignment ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.crm_assignment FROM anon, authenticated;
GRANT ALL ON public.crm_assignment TO service_role;

-- Daftar Inbox v2: semua chat terbuka + p_closed chat selesai terakhir.
-- RETURNS jsonb, bukan TABLE: kolom baru crm_conversations ikut lewat to_jsonb(c),
-- jadi menambah kolom tidak pernah butuh v3 (mengubah RETURNS TABLE = fungsi baru).
CREATE OR REPLACE FUNCTION public.crm_inbox_list_v2(p_user uuid, p_closed integer DEFAULT 100)
RETURNS jsonb
LANGUAGE sql STABLE SET search_path = '' AS $$
  WITH pool AS (
    SELECT c.* FROM public.crm_conversations c WHERE c.status = 'open'
    UNION ALL
    (SELECT c.* FROM public.crm_conversations c WHERE c.status <> 'open'
      ORDER BY coalesce(c.last_message_at, c.updated_at) DESC
      LIMIT least(greatest(coalesce(p_closed, 100), 0), 500))
  ), items AS (
    SELECT to_jsonb(c) || jsonb_build_object(
             'last_body', m.body, 'last_kind', m.kind, 'last_direction', m.direction,
             'last_status', m.status, 'last_created_at', m.created_at,
             'last_inbound_at', io.last_in, 'last_outbound_at', io.last_out,
             'waiting_since', w.since,
             'unread', (SELECT count(*)::integer FROM public.crm_messages u
                         WHERE u.conversation_id = c.id AND u.direction = 'inbound'
                           AND u.created_at > coalesce(r.last_read_at, '-infinity'::timestamptz))
           ) AS item,
           coalesce(m.created_at, c.last_message_at, c.updated_at) AS sort_at
    FROM pool c
    LEFT JOIN LATERAL (
      SELECT x.body, x.kind, x.direction, x.status, x.created_at
      FROM public.crm_messages x WHERE x.conversation_id = c.id
      ORDER BY x.created_at DESC LIMIT 1
    ) m ON true
    LEFT JOIN LATERAL (
      SELECT max(x.created_at) FILTER (WHERE x.direction = 'inbound') AS last_in,
             max(x.created_at) FILTER (WHERE x.direction = 'outbound') AS last_out
      FROM public.crm_messages x WHERE x.conversation_id = c.id
    ) io ON true
    -- Giliran pelanggan: pesan masuk TERTUA yang belum dijawab (pesan keluar)
    -- dan belum ditandai "sudah dibalas di HP" (handled_at).
    LEFT JOIN LATERAL (
      SELECT min(x.created_at) AS since
      FROM public.crm_messages x
      WHERE x.conversation_id = c.id AND x.direction = 'inbound'
        AND x.created_at > greatest(coalesce(io.last_out, '-infinity'::timestamptz),
                                    coalesce(c.handled_at, '-infinity'::timestamptz))
    ) w ON true
    LEFT JOIN public.crm_conversation_reads r ON r.conversation_id = c.id AND r.user_id = p_user
  )
  SELECT coalesce(jsonb_agg(item ORDER BY sort_at DESC), '[]'::jsonb) FROM items;
$$;
REVOKE ALL ON FUNCTION public.crm_inbox_list_v2(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.crm_inbox_list_v2(uuid, integer) TO service_role;

-- Verifikasi: batalkan seluruh migrasi kalau hasilnya meleset.
DO $$
DECLARE missing text;
BEGIN
  SELECT string_agg(col, ', ') INTO missing
    FROM unnest(ARRAY['handled_at','waiting_customer_at','snoozed_until','snoozed_at','assigned_at']) AS col
   WHERE NOT EXISTS (SELECT 1 FROM information_schema.columns
                      WHERE table_schema = 'public' AND table_name = 'crm_conversations' AND column_name = col);
  IF missing IS NOT NULL THEN
    RAISE EXCEPTION 'Kolom crm_conversations belum ada: %', missing;
  END IF;
  IF to_regclass('public.crm_notes_conversation_idx') IS NULL THEN
    RAISE EXCEPTION 'Index crm_notes_conversation_idx tidak terbentuk';
  END IF;
  IF EXISTS (SELECT 1 FROM public.settings WHERE NOT (crm_policy ? 'sla_since')) THEN
    RAISE EXCEPTION 'settings.crm_policy belum berisi sla_since';
  END IF;
  IF NOT (SELECT relrowsecurity FROM pg_catalog.pg_class WHERE oid = 'public.crm_assignment'::regclass) THEN
    RAISE EXCEPTION 'RLS crm_assignment belum aktif';
  END IF;
  IF has_table_privilege('anon', 'public.crm_assignment', 'SELECT')
     OR has_table_privilege('authenticated', 'public.crm_assignment', 'SELECT') THEN
    RAISE EXCEPTION 'crm_assignment masih terbaca anon/authenticated';
  END IF;
  IF to_regprocedure('public.crm_inbox_list_v2(uuid,integer)') IS NULL THEN
    RAISE EXCEPTION 'crm_inbox_list_v2 tidak terbentuk';
  END IF;
  IF has_function_privilege('anon', 'public.crm_inbox_list_v2(uuid,integer)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.crm_inbox_list_v2(uuid,integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'crm_inbox_list_v2 masih bisa dipanggil anon/authenticated';
  END IF;
  IF jsonb_typeof(public.crm_inbox_list_v2(NULL, 0)) <> 'array' THEN
    RAISE EXCEPTION 'crm_inbox_list_v2 tidak mengembalikan array';
  END IF;
END $$;
