alter table public.orders
  drop constraint if exists orders_status_check;

alter table public.orders
  add constraint orders_status_check
  check (status = any (array[
    'draft'::text,
    'negotiation'::text,
    'confirmed'::text,
    'design_in_progress'::text,
    'design_review'::text,
    'revision_requested'::text,
    'design_approved'::text,
    'ready_for_production'::text,
    'in_production'::text,
    'production_done'::text,
    'handover_pending'::text,
    'picked_up'::text,
    'installation_scheduled'::text,
    'installation_done'::text,
    'done'::text,
    'paid'::text,
    'cancelled'::text
  ]));
