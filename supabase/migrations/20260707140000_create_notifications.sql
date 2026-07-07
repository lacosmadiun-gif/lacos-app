-- frontier: notifications owned by Worker, audible via protected API only
CREATE TABLE IF NOT EXISTS notifications (
  id            UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id       UUID REFERENCES app_users(id) ON DELETE CASCADE,
  role_tag      TEXT,                         -- mirror role snapshot for fallback routing
  title         TEXT NOT NULL,
  body          TEXT NOT NULL,
  type          TEXT NOT NULL DEFAULT 'order',
  ref_id        TEXT,
  read          BOOLEAN DEFAULT FALSE,
  created_at    TIMESTAMPTZ DEFAULT NOW()
);

-- index: per-user latest
CREATE INDEX IF NOT EXISTS idx_notifications_user_created
  ON notifications (user_id, created_at DESC);
-- index: per-user unread badge
CREATE INDEX IF NOT EXISTS idx_notifications_user_unread
  ON notifications (user_id)
  WHERE read = FALSE AND role_tag IS NULL;
-- index: role-scoped broadcast scan (optional fallback)
CREATE INDEX IF NOT EXISTS idx_notifications_role_created
  ON notifications (role_tag, created_at DESC)
  WHERE role_tag IS NOT NULL;

ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;

-- Mask operations through Worker only. This table is not exposed to browser Supabase direct access.
CREATE POLICY "notifications_worker_bypass"
  ON notifications
  USING (current_setting('role', true) = 'service_role');
