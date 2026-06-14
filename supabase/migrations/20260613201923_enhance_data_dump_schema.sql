-- Enhance data_dump table with 3 minor schema improvements:
-- 1. urutan (integer, nullable) — sort order for admin UI
-- 2. is_system (boolean, default false) — flag for seed/system entries
-- 3. description (text, nullable) — long-form explanation for admin UX

ALTER TABLE public.data_dump
ADD COLUMN urutan integer,
ADD COLUMN is_system boolean NOT NULL DEFAULT false,
ADD COLUMN description text;

-- Mark existing common jenis/satuan entries as system entries
-- These are the seed values that come pre-installed
UPDATE public.data_dump
SET is_system = true
WHERE tipe IN ('jenis', 'satuan')
  AND nilai IN (
    -- Common jenis/satuan that are typically pre-seeded
    'Neon', 'Vinyl', 'Besi', 'Kayu', 'Plastik', 'Kaca',
    'Kertas', 'Kanvas', 'Batu', 'Marmer',
    'PCS', 'M', 'M2', 'BOX', 'ROLL', 'SET'
  );;
