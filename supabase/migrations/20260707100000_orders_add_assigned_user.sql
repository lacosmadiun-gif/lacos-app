-- Tambah assigned_user_id ke orders
-- Dipakai untuk notifikasi push per-user: jika ada assignment dan rolenya cocok,
-- hanya user tersebut yang dapat notif. Fallback ke broadcast seluruh role.
ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS assigned_user_id UUID REFERENCES app_users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS orders_assigned_user_id_idx ON orders(assigned_user_id);
