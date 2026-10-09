-- Inbox CRM Fase 3: cari isi pesan dan catatan internal.
-- Rencana: docs/CRM_INBOX_PLAN.md.
--
-- Expand-only. Kalau kode yang sekarang online menabrak aturan ini, apa yang
-- terjadi? Tidak ada: index ekspresi dan fungsi baru tidak mengubah apa yang
-- ditulis atau dibaca Worker online. Tidak ada data yang diubah — tidak perlu arsip.
--
-- Konfigurasi 'simple' (tanpa stemming bahasa): chat campur Indonesia, Jawa, dan
-- singkatan; stemmer Inggris malah merusak kata. Tanpa pg_trgm — PGlite (uji
-- migrasi) tidak memilikinya, dan pencarian awalan kata sudah cukup untuk chat.

CREATE INDEX IF NOT EXISTS crm_messages_body_fts
  ON public.crm_messages USING gin (to_tsvector('simple', coalesce(body, '')));
CREATE INDEX IF NOT EXISTS crm_notes_body_fts
  ON public.crm_notes USING gin (to_tsvector('simple', coalesce(body, '')));

-- p_terms: token yang sudah dibersihkan Worker (huruf/angka saja). Tetap dikutip
-- di sini (quote_literal) supaya karakter apa pun tidak bisa menyusup ke sintaks
-- tsquery. Tiap token = awalan kata, semua token wajib ada (AND). Tanpa token → [];
-- Worker memakainya sebagai probe fitur (GET /rpc/crm_search?p_limit=1).
-- Cuplikan ditandai karakter kontrol U+0002/U+0003 (bukan HTML): frontend
-- memecahnya jadi text node + <mark>, jadi isi pesan tidak pernah jadi markup.
CREATE OR REPLACE FUNCTION public.crm_search(p_terms text[] DEFAULT '{}', p_limit integer DEFAULT 30)
RETURNS jsonb
LANGUAGE sql STABLE SET search_path = '' AS $$
  WITH q AS (
    SELECT to_tsquery('simple', string_agg(quote_literal(t) || ':*', ' & ')) AS query
      FROM unnest(coalesce(p_terms, '{}'::text[])) AS t
     WHERE length(t) > 0
  ), opts AS (
    SELECT format('StartSel=%s, StopSel=%s, MaxWords=18, MinWords=6, ShortWord=2, MaxFragments=1, FragmentDelimiter=" … "',
                  chr(2), chr(3)) AS o
  ), hits AS (
    (SELECT 'message' AS kind, m.id, m.conversation_id, m.created_at, m.direction, m.body
       FROM public.crm_messages m, q
      WHERE q.query IS NOT NULL
        AND to_tsvector('simple', coalesce(m.body, '')) @@ q.query
      ORDER BY m.created_at DESC
      LIMIT least(greatest(coalesce(p_limit, 30), 1), 100))
    UNION ALL
    (SELECT 'note', n.id, n.conversation_id, n.created_at, NULL, n.body
       FROM public.crm_notes n, q
      WHERE q.query IS NOT NULL
        AND to_tsvector('simple', coalesce(n.body, '')) @@ q.query
      ORDER BY n.created_at DESC
      LIMIT least(greatest(coalesce(p_limit, 30), 1), 100))
  ), top AS (
    SELECT * FROM hits ORDER BY created_at DESC LIMIT least(greatest(coalesce(p_limit, 30), 1), 100)
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'kind', top.kind, 'id', top.id, 'conversation_id', top.conversation_id,
           'phone_norm', c.phone_norm, 'created_at', top.created_at, 'direction', top.direction,
           'snippet', ts_headline('simple', top.body, q.query, opts.o)
         ) ORDER BY top.created_at DESC), '[]'::jsonb)
    FROM top
    JOIN public.crm_conversations c ON c.id = top.conversation_id
    CROSS JOIN q CROSS JOIN opts;
$$;
REVOKE ALL ON FUNCTION public.crm_search(text[], integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.crm_search(text[], integer) TO service_role;

-- Verifikasi: batalkan seluruh migrasi kalau hasilnya meleset.
DO $$
BEGIN
  IF to_regclass('public.crm_messages_body_fts') IS NULL OR to_regclass('public.crm_notes_body_fts') IS NULL THEN
    RAISE EXCEPTION 'Index pencarian teks belum terbentuk';
  END IF;
  IF to_regprocedure('public.crm_search(text[],integer)') IS NULL THEN
    RAISE EXCEPTION 'crm_search tidak terbentuk';
  END IF;
  IF has_function_privilege('anon', 'public.crm_search(text[],integer)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.crm_search(text[],integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'crm_search masih bisa dipanggil anon/authenticated';
  END IF;
  IF public.crm_search('{}'::text[], 5) <> '[]'::jsonb OR public.crm_search(p_limit => 1) <> '[]'::jsonb THEN
    RAISE EXCEPTION 'crm_search tanpa kata kunci harus kosong';
  END IF;
  IF jsonb_typeof(public.crm_search(ARRAY['o''neil & | ! :* <b>'], 5)) <> 'array' THEN
    RAISE EXCEPTION 'crm_search gagal pada kata kunci berkarakter khusus';
  END IF;
END $$;
