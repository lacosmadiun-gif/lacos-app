-- "Gravoply Gold" sebenarnya produk merk MC (mis. "MC Acrylic Susu", "MC Mirror
-- Silver"), cuma prefix mereknya kelewat waktu di-input. Samakan konvensi.
UPDATE materials
SET nama = 'MC Gravoply Gold'
WHERE nama = 'Gravoply Gold' AND jenis = 'Akrilik';
