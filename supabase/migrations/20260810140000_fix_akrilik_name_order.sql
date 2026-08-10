-- Sejumlah material Akrilik (brand "MC Acrylic") punya nama dengan urutan
-- "tebal | ukuran" (mis. "2mm | 4 x 8"), kebalik dari konvensi mayoritas
-- "ukuran | tebal" yang dipakai brand lain (AM, MAG). Rapikan biar konsisten —
-- ini murni ganti string tampilan `nama`, tidak menyentuh id/relasi apa pun.
UPDATE materials
SET nama = regexp_replace(nama, '^(.*?)(\d+(?:[.,]\d+)?\s*mm)\s*\|\s*(\d+\s*x\s*\d+)\s*$', '\1\3 | \2')
WHERE jenis = 'Akrilik'
  AND nama ~ '\d+(?:[.,]\d+)?\s*mm\s*\|\s*\d+\s*x\s*\d+\s*$';

-- Satu row lolos regex di atas karena pakai "MM" kapital ("2MM" bukan "2mm").
UPDATE materials
SET nama = 'MC Acrylic Susu 90 x 180 | 2MM'
WHERE id = 'fe24f76f-1082-4594-a481-e783d66c5600';
