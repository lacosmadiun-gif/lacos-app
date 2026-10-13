-- Impor riwayat chat WhatsApp (webhook Meta `history`, ≤ 180 hari, dikirim sekali saat nomor
-- kantor disambungkan lewat Dualhook) dan nama kontak HP kantor (`smb_app_state_sync`).
-- Dipanggil Worker (worker/modules/crm/dualhook.js) per potongan; idempoten.
--
-- p_messages: [{phone, wamid, direction, kind, body, status, created_at, payload}]
--   - provider_message_id = 'wa:<wamid>'; dilewati kalau wamid yang sama sudah ada, termasuk
--     yang dulu masuk lewat Kirimi ('kirimi-waba:<wamid>').
-- p_readers: user CRM yang diberi penanda "sudah dibaca" di chat yang DIBUAT impor ini.
--   Tanpa itu, chat lama tampil dengan ratusan pesan belum dibaca.
-- p_names: {phone: nama kontak di HP kantor} → wa_name chat yang belum bernama.
--
-- Chat yang dibuat impor: handled_at = pesan terakhir (tidak "Perlu dibalas", tidak memicu
-- SLA); status 'closed' kalau pesan terakhirnya > 3 hari lalu; last_message_at/updated_at =
-- pesan terakhir (urutan daftar ikut waktu asli). Chat yang sudah ada hanya mendapat pesan
-- tambahan — status, penugasan, dan penanda dibacanya tidak diubah.
--
-- Expand-only: fungsi baru. Worker lama tidak memanggilnya. Tanpa perintah penghapus dan tanpa
-- tabel sementara (CLAUDE.md: apply_migration menggantung pada migrasi yang memuatnya).
-- RETURNS jsonb (CLAUDE.md: fungsi RPC baru yang mengembalikan baris).

CREATE OR REPLACE FUNCTION public.crm_import_wa_history(p_messages jsonb DEFAULT '[]'::jsonb,
  p_readers uuid[] DEFAULT '{}', p_names jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_src jsonb; v_rows integer := 0; v_new integer := 0; v_inserted integer := 0; v_named integer := 0;
BEGIN
  IF jsonb_typeof(coalesce(p_messages, '[]'::jsonb)) <> 'array' OR jsonb_typeof(coalesce(p_names, '{}'::jsonb)) <> 'object' THEN
    RAISE EXCEPTION 'crm_import_wa_history: format masukan tidak valid';
  END IF;

  -- Baris yang lolos validasi, sekali; dipakai ulang lewat jsonb_to_recordset(v_src).
  SELECT coalesce(jsonb_agg(jsonb_build_object('phone', r.phone, 'wamid', r.wamid, 'direction', r.direction,
           'kind', r.kind, 'body', left(r.body, 4096), 'status', r.status, 'created_at', r.created_at,
           'payload', coalesce(r.payload, '{}'::jsonb))), '[]'::jsonb), count(*)
    INTO v_src, v_rows
  FROM jsonb_to_recordset(coalesce(p_messages, '[]'::jsonb)) AS r(phone text, wamid text, direction text, kind text,
       body text, status text, created_at timestamptz, payload jsonb)
  WHERE r.phone ~ '^62[0-9]{8,13}$' AND r.wamid ~ '^wamid\.[A-Za-z0-9+/=_-]{10,200}$'
    AND r.direction IN ('inbound','outbound') AND r.kind IN ('text','media')
    AND r.status IN ('received','sent','delivered','read','failed') AND r.created_at IS NOT NULL;

  -- Chat baru dari riwayat: langsung tertangani; > 3 hari = selesai.
  WITH last_at AS (
    SELECT h.phone, max(h.created_at) AS at
    FROM jsonb_to_recordset(v_src) AS h(phone text, created_at timestamptz)
    GROUP BY h.phone
  ), created AS (
    INSERT INTO public.crm_conversations(phone_norm, status, handled_at, last_message_at, updated_at)
    SELECT l.phone, CASE WHEN l.at < now() - interval '3 days' THEN 'closed' ELSE 'open' END, l.at, l.at, l.at
    FROM last_at l
    ON CONFLICT (phone_norm) DO NOTHING
    RETURNING id, last_message_at
  ), readers AS (
    INSERT INTO public.crm_conversation_reads(conversation_id, user_id, last_read_at)
    SELECT c.id, u.id, c.last_message_at
    FROM created c CROSS JOIN unnest(coalesce(p_readers, '{}')) AS u(id)
    WHERE EXISTS (SELECT 1 FROM public.app_users a WHERE a.id = u.id)
    ON CONFLICT (conversation_id, user_id) DO NOTHING
    RETURNING 1
  )
  SELECT count(*) INTO v_new FROM created;

  WITH ins AS (
    INSERT INTO public.crm_messages(conversation_id, provider_message_id, direction, kind, body, status, provider_payload, created_at)
    SELECT c.id, 'wa:' || h.wamid, h.direction, h.kind, h.body, h.status, h.payload, h.created_at
    FROM jsonb_to_recordset(v_src) AS h(phone text, wamid text, direction text, kind text, body text,
         status text, created_at timestamptz, payload jsonb)
    JOIN public.crm_conversations c ON c.phone_norm = h.phone
    WHERE NOT EXISTS (SELECT 1 FROM public.crm_messages x WHERE x.provider_message_id IN ('wa:' || h.wamid, 'kirimi-waba:' || h.wamid))
    ON CONFLICT (provider_message_id) DO NOTHING
    RETURNING conversation_id, created_at
  ), latest AS (
    SELECT conversation_id, max(created_at) AS at FROM ins GROUP BY conversation_id
  ), touched AS (
    -- Chat lama: hanya maju kalau riwayat lebih baru dari pesan terakhirnya (jarang).
    UPDATE public.crm_conversations c SET last_message_at = l.at
    FROM latest l WHERE c.id = l.conversation_id AND (c.last_message_at IS NULL OR c.last_message_at < l.at)
    RETURNING 1
  )
  SELECT count(*) INTO v_inserted FROM ins;

  WITH named AS (
    UPDATE public.crm_conversations c SET wa_name = left(btrim(n.value), 80)
    FROM jsonb_each_text(coalesce(p_names, '{}'::jsonb)) AS n(key, value)
    WHERE c.phone_norm = n.key AND c.wa_name IS NULL AND length(btrim(n.value)) BETWEEN 1 AND 80
    RETURNING 1
  )
  SELECT count(*) INTO v_named FROM named;

  RETURN jsonb_build_object('rows', v_rows, 'conversations_new', v_new, 'messages_inserted', v_inserted, 'names_set', v_named);
END $$;

REVOKE ALL ON FUNCTION public.crm_import_wa_history(jsonb, uuid[], jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.crm_import_wa_history(jsonb, uuid[], jsonb) TO service_role;

-- Verifikasi: fungsi ada dan tidak bisa dipanggil dari luar Worker.
DO $$
BEGIN
  IF to_regprocedure('public.crm_import_wa_history(jsonb, uuid[], jsonb)') IS NULL THEN
    RAISE EXCEPTION 'crm_import_wa_history tidak terbentuk';
  END IF;
  IF has_function_privilege('anon', 'public.crm_import_wa_history(jsonb, uuid[], jsonb)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.crm_import_wa_history(jsonb, uuid[], jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'crm_import_wa_history bisa dipanggil anon/authenticated';
  END IF;
END $$;
