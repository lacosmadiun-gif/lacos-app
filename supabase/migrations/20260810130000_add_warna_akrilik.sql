-- Warna sebagai atribut terstruktur pada materials, terpisah dari `nama` (yang
-- tetap deskriptif apa adanya — konsisten dengan konvensi penamaan yang sudah
-- ada, mis. "Astari Kuning"). `warna` dipakai buat dropdown terkontrol di form
-- Tambah/Edit Material, bukan pengganti nama.
ALTER TABLE materials ADD COLUMN warna TEXT;

-- `pakai_warna` di data_dump (tipe='jenis') menentukan apakah field Warna
-- muncul di form untuk jenis material tsb — admin-toggle, bukan hardcode di
-- kode, konsisten dengan pola data_dump yang sudah ada untuk Jenis & Satuan.
ALTER TABLE data_dump ADD COLUMN pakai_warna BOOLEAN NOT NULL DEFAULT false;

-- data_dump.tipe dibatasi CHECK ke ('jenis','satuan') sejak awal — perlebar buat 'warna'.
ALTER TABLE data_dump DROP CONSTRAINT data_dump_tipe_check;
ALTER TABLE data_dump ADD CONSTRAINT data_dump_tipe_check CHECK (tipe = ANY (ARRAY['jenis'::text, 'satuan'::text, 'warna'::text]));

UPDATE data_dump SET pakai_warna = true WHERE tipe = 'jenis' AND nilai = 'Akrilik';

INSERT INTO data_dump (tipe, nilai)
VALUES ('warna', 'Hitam'), ('warna', 'Putih Solid'), ('warna', 'Kuning'),
       ('warna', 'Biru'), ('warna', 'Hijau'), ('warna', 'Orange');

-- 10 material Akrilik yang sekarang generik "...Warna..." (brand+ukuran+tebal,
-- warna dicampur dalam satu row) dipecah jadi 6 row warna spesifik masing2.
-- Row LAMA sengaja TIDAK disentuh/dihapus — stok_qty-nya representasi stok fisik
-- campuran yang belum di-opname, dan masih dipakai calc_configs (Kalkulator).
-- Row BARU mulai stok_qty=0 — jumlah riil per warna menunggu stok opname manual.
INSERT INTO materials (nama, jenis, harga_beli, unit, vol_1, unit_1, vol_2, unit_2, stok_qty, stok_min, harga_jual, harga_jual_1, harga_jual_2, warna)
SELECT
  REPLACE(m.nama, 'Warna', c.warna),
  m.jenis,
  m.harga_beli,
  m.unit,
  m.vol_1, m.unit_1, m.vol_2, m.unit_2,
  0,
  0,
  m.harga_jual, m.harga_jual_1, m.harga_jual_2,
  c.warna
FROM materials m
CROSS JOIN (VALUES ('Hitam'), ('Putih Solid'), ('Kuning'), ('Biru'), ('Hijau'), ('Orange')) AS c(warna)
WHERE m.jenis = 'Akrilik' AND m.nama ILIKE '%Warna%';
