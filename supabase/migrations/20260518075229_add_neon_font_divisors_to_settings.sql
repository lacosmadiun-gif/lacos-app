ALTER TABLE settings ADD COLUMN IF NOT EXISTS neon_font_divisors jsonb DEFAULT '{}'::jsonb;;
