-- Remove redundant indexes introduced by the production compatibility delta.
-- The equivalent Phase 2 indexes remain:
-- - idx_order_stage_deadlines_order on order_stage_deadlines(order_id)
-- - idx_staff_tasks_entity on staff_tasks(entity_type, entity_id)
-- - idx_staff_tasks_status_due on staff_tasks(status, due_at)

drop index if exists public.order_stage_deadlines_order_idx;
drop index if exists public.staff_tasks_entity_idx;
drop index if exists public.staff_tasks_status_idx;
