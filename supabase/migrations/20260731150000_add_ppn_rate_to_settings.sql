-- Add PPN rate setting (11 or 12 percent)
ALTER TABLE settings ADD COLUMN IF NOT EXISTS ppn_rate INTEGER DEFAULT 12;
