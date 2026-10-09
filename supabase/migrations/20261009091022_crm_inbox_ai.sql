-- Inbox CRM Fase 4: asisten AI (Claude Opus 5.5). Rencana: docs/CRM_INBOX_PLAN.md.
--
-- Expand-only. Kalau kode yang sekarang online menabrak aturan ini, apa yang
-- terjadi? Tidak ada: hanya tabel baru yang belum dikenal Worker online. Tidak ada
-- data yang diubah — tidak perlu arsip.
--
-- crm_ai_runs = satu baris per panggilan ke model (termasuk yang ditolak/gagal).
-- Sekaligus: cache hasil (input_hash), penghitung batas pakai (per user per jam,
-- organisasi per hari), catatan biaya (token + cost_usd), dan audit siapa
-- mengirim chat apa ke Anthropic. Append-only: service_role hanya boleh INSERT
-- dan SELECT, jadi catatan biaya/audit tidak bisa diubah dari Worker.
-- Pengaturan (ai_enabled, ai_daily_limit) ada di settings.crm_policy — jsonb,
-- tanpa migrasi.

CREATE TABLE IF NOT EXISTS public.crm_ai_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.app_users(id),
  conversation_id uuid REFERENCES public.crm_conversations(id) ON DELETE SET NULL,
  task text NOT NULL CHECK (task IN ('ringkas','balas','ekstrak')),
  source text NOT NULL CHECK (source IN ('conversation','paste')),
  input_hash text NOT NULL CHECK (input_hash ~ '^[0-9a-f]{64}$'),
  status text NOT NULL CHECK (status IN ('ok','refusal','max_tokens','invalid','error')),
  result jsonb,
  stop_reason text,
  refusal_category text,
  error text,
  model text NOT NULL,
  served_model text,
  fallback boolean NOT NULL DEFAULT false,
  input_tokens integer NOT NULL DEFAULT 0,
  output_tokens integer NOT NULL DEFAULT 0,
  cache_read_tokens integer NOT NULL DEFAULT 0,
  cache_write_tokens integer NOT NULL DEFAULT 0,
  cost_usd numeric(10,5) NOT NULL DEFAULT 0,
  duration_ms integer,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_ai_runs_user_idx ON public.crm_ai_runs (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS crm_ai_runs_created_idx ON public.crm_ai_runs (created_at);
CREATE INDEX IF NOT EXISTS crm_ai_runs_hash_idx ON public.crm_ai_runs (input_hash);

ALTER TABLE public.crm_ai_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.crm_ai_runs FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.crm_ai_runs TO service_role;
REVOKE UPDATE, DELETE, TRUNCATE ON public.crm_ai_runs FROM service_role;

-- Verifikasi: batalkan seluruh migrasi kalau hasilnya meleset.
DO $$
BEGIN
  IF to_regclass('public.crm_ai_runs') IS NULL THEN
    RAISE EXCEPTION 'crm_ai_runs tidak terbentuk';
  END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.crm_ai_runs'::regclass) THEN
    RAISE EXCEPTION 'RLS crm_ai_runs belum aktif';
  END IF;
  IF NOT has_table_privilege('service_role', 'public.crm_ai_runs', 'INSERT')
     OR NOT has_table_privilege('service_role', 'public.crm_ai_runs', 'SELECT') THEN
    RAISE EXCEPTION 'service_role harus bisa INSERT dan SELECT crm_ai_runs';
  END IF;
  IF has_table_privilege('service_role', 'public.crm_ai_runs', 'UPDATE')
     OR has_table_privilege('service_role', 'public.crm_ai_runs', 'DELETE')
     OR has_table_privilege('service_role', 'public.crm_ai_runs', 'TRUNCATE') THEN
    RAISE EXCEPTION 'crm_ai_runs harus append-only untuk service_role';
  END IF;
  IF has_table_privilege('anon', 'public.crm_ai_runs', 'SELECT')
     OR has_table_privilege('authenticated', 'public.crm_ai_runs', 'SELECT') THEN
    RAISE EXCEPTION 'crm_ai_runs masih terbaca anon/authenticated';
  END IF;
END $$;
