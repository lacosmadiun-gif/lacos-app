
INSERT INTO roles (nama, permissions, is_system) VALUES
(
  'admin',
  '["all"]',
  true
),
(
  'cs',
  '["dashboard","penjualan","timeline","timeline_cs_actions","pelanggan","produk","calc","katalog"]',
  true
),
(
  'design',
  '["dashboard","timeline","timeline_design_actions","produk","calc"]',
  true
),
(
  'production',
  '["dashboard","timeline","timeline_production_actions","pengadaan","database","supplier"]',
  true
);
;
