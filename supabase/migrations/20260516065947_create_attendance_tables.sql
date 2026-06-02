
-- Tabel device ZKTeco yang terdaftar
CREATE TABLE IF NOT EXISTS attendance_devices (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_device_id   text NOT NULL UNIQUE,
  name              text NOT NULL DEFAULT 'ZKTeco Device',
  connection_type   text NOT NULL DEFAULT 'lan' CHECK (connection_type IN ('lan','wlan')),
  ip                text NOT NULL,
  port              int  NOT NULL DEFAULT 4370,
  status            text NOT NULL DEFAULT 'online',
  last_seen_at      timestamptz,
  last_sync_at      timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);

-- User di mesin ZKTeco (bisa di-mapping ke app_users)
CREATE TABLE IF NOT EXISTS attendance_device_users (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id       uuid REFERENCES attendance_devices(id) ON DELETE CASCADE,
  agent_device_id text NOT NULL,
  device_user_id  text NOT NULL,
  uid             text,
  name            text,
  card_no         text,
  role            text,
  app_user_id     uuid REFERENCES app_users(id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (agent_device_id, device_user_id)
);

-- Raw punch log dari mesin
CREATE TABLE IF NOT EXISTS attendance_logs (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id       uuid REFERENCES attendance_devices(id) ON DELETE SET NULL,
  agent_device_id text NOT NULL,
  device_user_id  text NOT NULL,
  app_user_id     uuid REFERENCES app_users(id) ON DELETE SET NULL,
  punch_time      timestamptz NOT NULL,
  punch           text,
  status          text,
  verify_type     text,
  raw             jsonb,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (agent_device_id, device_user_id, punch_time, punch, status)
);

-- Riwayat sync per device
CREATE TABLE IF NOT EXISTS attendance_sync_runs (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id        uuid REFERENCES attendance_devices(id) ON DELETE SET NULL,
  agent_device_id  text NOT NULL,
  started_at       timestamptz,
  finished_at      timestamptz,
  log_count        int DEFAULT 0,
  inserted_count   int DEFAULT 0,
  duplicate_count  int DEFAULT 0,
  status           text DEFAULT 'success',
  created_at       timestamptz NOT NULL DEFAULT now()
);

-- Index untuk query performa
CREATE INDEX IF NOT EXISTS idx_att_logs_punch_time ON attendance_logs(punch_time);
CREATE INDEX IF NOT EXISTS idx_att_logs_device_user ON attendance_logs(agent_device_id, device_user_id);
CREATE INDEX IF NOT EXISTS idx_att_logs_app_user ON attendance_logs(app_user_id);
CREATE INDEX IF NOT EXISTS idx_att_device_users_agent ON attendance_device_users(agent_device_id);

-- RLS
ALTER TABLE attendance_devices      ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance_device_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance_logs         ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance_sync_runs    ENABLE ROW LEVEL SECURITY;

-- Policy: akses via service_role saja (Worker pakai service key, bukan user JWT)
CREATE POLICY "service_only" ON attendance_devices      FOR ALL USING (true);
CREATE POLICY "service_only" ON attendance_device_users FOR ALL USING (true);
CREATE POLICY "service_only" ON attendance_logs         FOR ALL USING (true);
CREATE POLICY "service_only" ON attendance_sync_runs    FOR ALL USING (true);
;
