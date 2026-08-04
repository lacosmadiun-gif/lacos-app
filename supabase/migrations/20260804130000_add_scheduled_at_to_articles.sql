-- Jadwal publish artikel: admin bisa set tanggal/jam tayang di masa depan,
-- cron worker (tiap 5 menit) yang auto-publish begitu waktunya tiba.
ALTER TABLE articles ADD COLUMN scheduled_at TIMESTAMPTZ;
