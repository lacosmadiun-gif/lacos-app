CREATE TABLE IF NOT EXISTS public.order_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  doc_type text NOT NULL,
  version integer NOT NULL,
  doc_number text NOT NULL,
  title text,
  status text NOT NULL DEFAULT 'generated'
    CHECK (status IN ('generated', 'sent', 'void')),
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by_user_id uuid,
  created_by_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  voided_at timestamptz,
  UNIQUE (order_id, doc_type, version)
);

CREATE INDEX IF NOT EXISTS order_documents_order_type_idx
  ON public.order_documents(order_id, doc_type, version DESC);

ALTER TABLE public.order_documents ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.order_documents FROM anon, authenticated;
GRANT ALL PRIVILEGES ON TABLE public.order_documents TO service_role;

DROP POLICY IF EXISTS "service_role_all" ON public.order_documents;
CREATE POLICY "service_role_all"
  ON public.order_documents
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);;
