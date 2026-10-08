-- Inbox gaya WhatsApp: penanda "sudah dibaca sampai" per user per percakapan,
-- dan satu fungsi untuk daftar chat (pesan terakhir + jumlah belum dibaca).
--
-- Expand-only: tabel dan fungsi baru. Worker yang sedang online tidak memakainya,
-- dan Worker baru jatuh ke daftar biasa (tanpa badge) kalau migrasi ini belum ada.
-- Tidak ada data lama yang diubah, jadi tidak perlu arsip.

CREATE TABLE IF NOT EXISTS public.crm_conversation_reads (
  conversation_id uuid NOT NULL REFERENCES public.crm_conversations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.app_users(id) ON DELETE CASCADE,
  last_read_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (conversation_id, user_id)
);
ALTER TABLE public.crm_conversation_reads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.crm_conversation_reads FROM anon, authenticated;
GRANT ALL ON public.crm_conversation_reads TO service_role;

-- Belum dibaca = pesan MASUK setelah penanda user ini. Tanpa penanda, semua pesan
-- masuk dihitung (sama seperti WhatsApp untuk chat yang belum pernah dibuka).
CREATE OR REPLACE FUNCTION public.crm_inbox_list(p_user uuid, p_limit integer DEFAULT 200)
RETURNS TABLE(
  id uuid, phone_norm text, customer_id uuid, lead_id uuid, assignee_id uuid, status text,
  labels text[], last_message_at timestamptz, created_at timestamptz, updated_at timestamptz,
  last_body text, last_kind text, last_direction text, last_status text, last_created_at timestamptz,
  unread integer
)
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT c.id, c.phone_norm, c.customer_id, c.lead_id, c.assignee_id, c.status,
         c.labels, c.last_message_at, c.created_at, c.updated_at,
         m.body, m.kind, m.direction, m.status, m.created_at,
         (SELECT count(*)::integer FROM public.crm_messages u
           WHERE u.conversation_id = c.id AND u.direction = 'inbound'
             AND u.created_at > coalesce(r.last_read_at, '-infinity'::timestamptz))
  FROM public.crm_conversations c
  LEFT JOIN LATERAL (
    SELECT x.body, x.kind, x.direction, x.status, x.created_at
    FROM public.crm_messages x
    WHERE x.conversation_id = c.id
    ORDER BY x.created_at DESC
    LIMIT 1
  ) m ON true
  LEFT JOIN public.crm_conversation_reads r ON r.conversation_id = c.id AND r.user_id = p_user
  ORDER BY coalesce(m.created_at, c.last_message_at, c.updated_at) DESC
  LIMIT least(greatest(coalesce(p_limit, 200), 1), 500);
$$;
REVOKE ALL ON FUNCTION public.crm_inbox_list(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.crm_inbox_list(uuid, integer) TO service_role;

-- Verifikasi: batalkan seluruh migrasi kalau hasilnya meleset.
DO $$
BEGIN
  IF to_regclass('public.crm_conversation_reads') IS NULL THEN
    RAISE EXCEPTION 'crm_conversation_reads tidak terbentuk';
  END IF;
  IF NOT (SELECT relrowsecurity FROM pg_catalog.pg_class WHERE oid = 'public.crm_conversation_reads'::regclass) THEN
    RAISE EXCEPTION 'RLS crm_conversation_reads belum aktif';
  END IF;
  IF has_table_privilege('anon', 'public.crm_conversation_reads', 'SELECT')
     OR has_table_privilege('authenticated', 'public.crm_conversation_reads', 'SELECT') THEN
    RAISE EXCEPTION 'crm_conversation_reads masih terbaca anon/authenticated';
  END IF;
  IF to_regprocedure('public.crm_inbox_list(uuid,integer)') IS NULL THEN
    RAISE EXCEPTION 'crm_inbox_list tidak terbentuk';
  END IF;
  IF has_function_privilege('anon', 'public.crm_inbox_list(uuid,integer)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.crm_inbox_list(uuid,integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'crm_inbox_list masih bisa dipanggil anon/authenticated';
  END IF;
END $$;
