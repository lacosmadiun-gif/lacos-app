CREATE TABLE IF NOT EXISTS stok_mutasi (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  material_id UUID NOT NULL REFERENCES materials(id) ON DELETE CASCADE,
  tipe TEXT NOT NULL CHECK (tipe IN ('opname','penjualan','pembelian','koreksi')),
  qty_delta NUMERIC NOT NULL,
  keterangan TEXT,
  ref_id UUID,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_stok_mutasi_material_id ON stok_mutasi(material_id);
CREATE INDEX IF NOT EXISTS idx_stok_mutasi_created_at ON stok_mutasi(created_at DESC);;
