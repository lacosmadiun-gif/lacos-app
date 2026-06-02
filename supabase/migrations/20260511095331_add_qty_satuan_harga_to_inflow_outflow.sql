
ALTER TABLE outflow
  ADD COLUMN IF NOT EXISTS qty numeric,
  ADD COLUMN IF NOT EXISTS satuan text,
  ADD COLUMN IF NOT EXISTS harga_per_unit numeric;

ALTER TABLE inflow
  ADD COLUMN IF NOT EXISTS qty numeric,
  ADD COLUMN IF NOT EXISTS satuan text,
  ADD COLUMN IF NOT EXISTS harga_per_unit numeric;
;
