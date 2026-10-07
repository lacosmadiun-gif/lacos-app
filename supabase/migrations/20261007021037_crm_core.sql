-- CRM is Worker-owned. No browser role gets direct table access.
CREATE OR REPLACE FUNCTION public.crm_normalize_phone(raw text)
RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE digits text := regexp_replace(coalesce(raw, ''), '[^0-9]', '', 'g');
BEGIN
  IF left(digits, 1) = '0' THEN digits := '62' || substr(digits, 2); END IF;
  IF left(digits, 2) <> '62' OR length(digits) < 10 OR length(digits) > 15 THEN RETURN NULL; END IF;
  RETURN digits;
END $$;

ALTER TABLE public.leads
  ADD COLUMN marketing_opt_in boolean NOT NULL DEFAULT false,
  ADD COLUMN marketing_opt_in_at timestamptz,
  ADD COLUMN marketing_opt_in_source text;

CREATE TABLE public.crm_marketing_consents (
  phone_norm text PRIMARY KEY CHECK (phone_norm ~ '^62[0-9]{8,13}$'),
  status text NOT NULL CHECK (status IN ('opted_in','opted_out')),
  source text NOT NULL,
  evidence text,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.crm_record_lead_consent()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE phone text;
BEGIN
  IF NEW.marketing_opt_in IS TRUE THEN
    phone := public.crm_normalize_phone(NEW.whatsapp);
    IF phone IS NULL THEN RAISE EXCEPTION 'Nomor WhatsApp tidak valid untuk opt-in'; END IF;
    NEW.marketing_opt_in_at := coalesce(NEW.marketing_opt_in_at, now());
    NEW.marketing_opt_in_source := coalesce(NEW.marketing_opt_in_source, 'landing_order_form_v1_20261007');
    INSERT INTO public.crm_marketing_consents(phone_norm,status,source,evidence,recorded_at,updated_at)
    VALUES (phone,'opted_in',NEW.marketing_opt_in_source,'lead:' || NEW.id::text,NEW.marketing_opt_in_at,now())
    ON CONFLICT (phone_norm) DO UPDATE SET status='opted_in', source=EXCLUDED.source,
      evidence=EXCLUDED.evidence, recorded_at=EXCLUDED.recorded_at, updated_at=now();
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER crm_lead_consent BEFORE INSERT ON public.leads
FOR EACH ROW EXECUTE FUNCTION public.crm_record_lead_consent();

CREATE TABLE public.crm_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone_norm text NOT NULL UNIQUE CHECK (phone_norm ~ '^62[0-9]{8,13}$'),
  customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  lead_id uuid REFERENCES public.leads(id) ON DELETE SET NULL,
  assignee_id uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  labels text[] NOT NULL DEFAULT '{}',
  last_message_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX crm_conversations_assignee_idx ON public.crm_conversations(assignee_id,updated_at DESC);

CREATE TABLE public.crm_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.crm_conversations(id) ON DELETE CASCADE,
  provider_message_id text UNIQUE,
  direction text NOT NULL CHECK (direction IN ('inbound','outbound')),
  kind text NOT NULL DEFAULT 'text' CHECK (kind IN ('text','media','template')),
  body text,
  status text NOT NULL CHECK (status IN ('received','queued','sent','delivered','read','failed')),
  provider_payload jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX crm_messages_conversation_idx ON public.crm_messages(conversation_id,created_at DESC);

CREATE TABLE public.crm_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.crm_conversations(id) ON DELETE CASCADE,
  body text NOT NULL CHECK (length(trim(body)) > 0),
  created_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.crm_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.crm_conversations(id) ON DELETE CASCADE,
  object_key text NOT NULL UNIQUE,
  filename text NOT NULL,
  mime_type text NOT NULL,
  byte_size integer NOT NULL CHECK (byte_size > 0 AND byte_size <= 10485760),
  uploaded_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.crm_opportunities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone_norm text NOT NULL CHECK (phone_norm ~ '^62[0-9]{8,13}$'),
  lead_id uuid REFERENCES public.leads(id) ON DELETE SET NULL,
  customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  title text NOT NULL,
  stage text NOT NULL DEFAULT 'prospect' CHECK (stage IN ('prospect','quote','negotiation','deal','lost')),
  order_id uuid UNIQUE REFERENCES public.orders(id) ON DELETE SET NULL,
  amount_estimate numeric NOT NULL DEFAULT 0 CHECK (amount_estimate >= 0),
  owner_id uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT crm_deal_has_order CHECK (stage <> 'deal' OR order_id IS NOT NULL)
);
CREATE INDEX crm_opportunities_stage_idx ON public.crm_opportunities(stage,updated_at DESC);

CREATE TABLE public.crm_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  language text NOT NULL DEFAULT 'id',
  body text NOT NULL,
  provider_template_id text,
  provider_status text NOT NULL DEFAULT 'not_submitted',
  created_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.crm_campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  template_id uuid NOT NULL REFERENCES public.crm_templates(id),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','pending_approval','approved','scheduled','sending','completed','cancelled','blocked')),
  audience_filter jsonb NOT NULL DEFAULT '{}'::jsonb,
  scheduled_at timestamptz,
  audience_count integer NOT NULL DEFAULT 0 CHECK (audience_count >= 0),
  estimated_cost numeric,
  created_by uuid NOT NULL REFERENCES public.app_users(id),
  approved_by uuid REFERENCES public.app_users(id),
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT crm_campaign_no_self_approval CHECK (approved_by IS NULL OR approved_by <> created_by)
);
CREATE INDEX crm_campaign_schedule_idx ON public.crm_campaigns(status,scheduled_at);

CREATE TABLE public.crm_campaign_recipients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES public.crm_campaigns(id) ON DELETE CASCADE,
  phone_norm text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','queued','sent','delivered','read','failed','skipped')),
  provider_message_id text,
  error text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(campaign_id,phone_norm)
);

CREATE TABLE public.crm_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX crm_audit_entity_idx ON public.crm_audit(entity_type,entity_id,created_at DESC);

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['crm_marketing_consents','crm_conversations','crm_messages','crm_notes',
    'crm_attachments','crm_opportunities','crm_templates','crm_campaigns','crm_campaign_recipients','crm_audit']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated',t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role',t);
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.crm_normalize_phone(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.crm_record_lead_consent() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.crm_audit_id_seq FROM anon, authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.crm_audit_id_seq TO service_role;

-- Exact CRM permissions; the CS role gets inbox/pipeline but never campaign approval.
UPDATE public.roles SET permissions = (
  SELECT jsonb_agg(DISTINCT value) FROM jsonb_array_elements_text(coalesce(permissions,'[]'::jsonb) ||
    '["crm:view","crm:inbox_manage","crm:pipeline_manage","crm:campaign_manage"]'::jsonb) AS value
) WHERE kind = 'cs' OR lower(nama) = 'cs';

-- One transaction: never leave a deal without its ERP draft order.
CREATE OR REPLACE FUNCTION public.crm_convert_opportunity(p_id uuid, p_actor uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE opp public.crm_opportunities%ROWTYPE;
DECLARE c_id uuid; c_name text; c_count integer; new_order uuid; seq integer; prefix text;
BEGIN
  SELECT * INTO opp FROM public.crm_opportunities WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Peluang tidak ditemukan'; END IF;
  IF opp.order_id IS NOT NULL THEN RETURN opp.order_id; END IF;
  IF opp.stage = 'lost' THEN RAISE EXCEPTION 'Peluang gagal tidak dapat dijadikan order'; END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('crm_contact_' || opp.phone_norm));
  c_id := opp.customer_id;
  IF c_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.customers WHERE id = c_id AND public.crm_normalize_phone(telepon) = opp.phone_norm
  ) THEN RAISE EXCEPTION 'Nomor pelanggan berubah; periksa tautan kontak'; END IF;
  IF c_id IS NULL THEN
    SELECT count(*), (array_agg(id))[1] INTO c_count, c_id FROM public.customers
    WHERE public.crm_normalize_phone(telepon) = opp.phone_norm;
    IF c_count > 1 THEN RAISE EXCEPTION 'Nomor cocok ke beberapa pelanggan; tautkan pelanggan secara manual'; END IF;
  END IF;
  IF c_id IS NULL AND opp.lead_id IS NOT NULL THEN
    INSERT INTO public.customers(nama,telepon)
    SELECT nama,whatsapp FROM public.leads WHERE id = opp.lead_id RETURNING id INTO c_id;
  END IF;
  IF c_id IS NULL THEN RAISE EXCEPTION 'Pelanggan atau lead diperlukan'; END IF;
  SELECT nama INTO c_name FROM public.customers WHERE id = c_id;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('crm_order_number_' || to_char(now(),'YYYYMMDD')));
  prefix := 'INV-' || to_char(now(),'YYYYMMDD') || '-';
  SELECT coalesce(max((substr(nomor_order,length(prefix)+1))::integer),0) + 1 INTO seq
  FROM public.orders WHERE nomor_order ~ ('^' || prefix || '[0-9]+$');
  INSERT INTO public.orders(nomor_order,customer_id,customer_nama,status,order_type,catatan)
  VALUES (prefix || lpad(seq::text,3,'0'),c_id,c_name,'draft','design_prod',opp.title)
  RETURNING id INTO new_order;
  UPDATE public.crm_opportunities SET order_id=new_order,customer_id=c_id,stage='deal',updated_at=now() WHERE id=p_id;
  IF opp.lead_id IS NOT NULL THEN UPDATE public.leads SET status='converted',updated_at=now() WHERE id=opp.lead_id; END IF;
  INSERT INTO public.crm_audit(actor_id,action,entity_type,entity_id,details)
  VALUES (p_actor,'convert_to_order','opportunity',p_id,pg_catalog.jsonb_build_object('order_id',new_order));
  RETURN new_order;
END $$;
REVOKE ALL ON FUNCTION public.crm_convert_opportunity(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.crm_convert_opportunity(uuid,uuid) TO service_role;
