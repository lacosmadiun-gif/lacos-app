// Shared workflow constants for worker routes and filters.
// Keeping this in a standalone module is the first step toward per-domain modules.
export const TIMELINE_ACTIVE_STATUSES = [
  'negotiation',
  'confirmed',
  'design_in_progress',
  'design_review',
  'revision_requested',
  'design_approved',
  'ready_for_production',
  'in_production',
  'production_done',
  'handover_pending',
  'picked_up',
  'installation_scheduled',
  'installation_done',
];

