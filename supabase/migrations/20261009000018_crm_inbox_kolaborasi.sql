-- Inbox CRM Fase 2: kolaborasi tim (mention di catatan, label massal).
-- Rencana: docs/CRM_INBOX_PLAN.md.
--
-- Expand-only. Kalau kode yang sekarang online menabrak aturan ini, apa yang
-- terjadi? Tidak ada: Worker Fase 1 menyisipkan crm_notes tanpa kolom mentions,
-- dan kolom baru NOT NULL DEFAULT '{}' mengisinya sendiri. Fungsi label massal
-- belum dipanggil siapa pun. Tidak ada UNIQUE atau CHECK baru di tabel yang
-- ditulis Worker online, dan tidak ada data lama yang diubah — tidak perlu arsip.

-- Siapa yang disebut (@nama) di catatan internal. Id dipilih di UI dan divalidasi
-- Worker (pengguna aktif ber-crm:view), tidak di-parse dari teks.
ALTER TABLE public.crm_notes ADD COLUMN IF NOT EXISTS mentions uuid[] NOT NULL DEFAULT '{}';

-- Label untuk banyak chat sekaligus, satu UPDATE berbasis himpunan (bukan loop
-- per baris di Worker, yang kena batas subrequest). Hasil per chat: label lama +
-- p_add, tanpa duplikat, tanpa p_remove, maksimal 12 (sama dengan PATCH satu chat).
-- Urutan label lama dipertahankan; label baru di belakang.
CREATE OR REPLACE FUNCTION public.crm_conversation_labels(p_ids uuid[], p_add text[], p_remove text[])
RETURNS integer
LANGUAGE sql SET search_path = '' AS $$
  WITH changed AS (
    UPDATE public.crm_conversations c
       SET labels = coalesce((
             SELECT array_agg(l ORDER BY first_pos)
               FROM (
                 SELECT l, min(pos) AS first_pos
                   FROM unnest(c.labels || coalesce(p_add, '{}'::text[])) WITH ORDINALITY AS u(l, pos)
                  WHERE l <> '' AND NOT (l = ANY(coalesce(p_remove, '{}'::text[])))
                  GROUP BY l
                  ORDER BY min(pos)
                  LIMIT 12
               ) kept
           ), '{}'::text[]),
           updated_at = now()
     WHERE c.id = ANY(coalesce(p_ids, '{}'::uuid[]))
    RETURNING 1
  )
  SELECT count(*)::integer FROM changed;
$$;
REVOKE ALL ON FUNCTION public.crm_conversation_labels(uuid[], text[], text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.crm_conversation_labels(uuid[], text[], text[]) TO service_role;

-- Verifikasi: batalkan seluruh migrasi kalau hasilnya meleset.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'crm_notes' AND column_name = 'mentions'
                    AND is_nullable = 'NO') THEN
    RAISE EXCEPTION 'crm_notes.mentions belum ada atau masih nullable';
  END IF;
  IF to_regprocedure('public.crm_conversation_labels(uuid[],text[],text[])') IS NULL THEN
    RAISE EXCEPTION 'crm_conversation_labels tidak terbentuk';
  END IF;
  IF has_function_privilege('anon', 'public.crm_conversation_labels(uuid[],text[],text[])', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.crm_conversation_labels(uuid[],text[],text[])', 'EXECUTE') THEN
    RAISE EXCEPTION 'crm_conversation_labels masih bisa dipanggil anon/authenticated';
  END IF;
  IF public.crm_conversation_labels('{}'::uuid[], '{}'::text[], '{}'::text[]) <> 0 THEN
    RAISE EXCEPTION 'crm_conversation_labels mengubah baris tanpa id';
  END IF;
END $$;
