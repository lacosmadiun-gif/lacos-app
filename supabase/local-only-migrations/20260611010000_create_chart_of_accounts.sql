-- Chart of Accounts untuk double-entry accounting
CREATE TABLE chart_of_accounts (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kode              text NOT NULL UNIQUE,
  nama              text NOT NULL,
  tipe              text NOT NULL CHECK (tipe IN ('asset','liability','equity','revenue','expense')),
  normal_balance    text NOT NULL CHECK (normal_balance IN ('debit','kredit')),
  parent_id         uuid REFERENCES chart_of_accounts(id) ON DELETE RESTRICT,
  linked_account_id uuid REFERENCES accounts(id) ON DELETE SET NULL,
  urutan            int  NOT NULL DEFAULT 0,
  is_system         bool NOT NULL DEFAULT false,
  is_header         bool NOT NULL DEFAULT false,
  created_at        timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE chart_of_accounts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "auth_only" ON chart_of_accounts FOR ALL TO authenticated USING (true);
CREATE POLICY "service_all" ON chart_of_accounts FOR ALL TO service_role USING (true);

CREATE INDEX ON chart_of_accounts (tipe);
CREATE INDEX ON chart_of_accounts (parent_id);

-- ─────────────────────────────────────────────────────────────────────────────
-- SEED: Default COA sesuai struktur Lacos
-- ─────────────────────────────────────────────────────────────────────────────

-- ASSET ───────────────────────────────────────────────────────────────────────
INSERT INTO chart_of_accounts (kode, nama, tipe, normal_balance, urutan, is_system, is_header) VALUES
  ('1-0000', 'Aset',              'asset', 'debit', 100, true,  true),
  ('1-1000', 'Aset Lancar',       'asset', 'debit', 110, false, true),
  ('1-1100', 'Kas & Setara Kas',  'asset', 'debit', 111, true,  true),
  ('1-1101', 'Kas Kecil',         'asset', 'debit', 112, true,  false),
  ('1-1102', 'Bank BCA',          'asset', 'debit', 113, true,  false),
  ('1-1103', 'Bank BRI',          'asset', 'debit', 114, false, false),
  ('1-1200', 'Piutang Usaha',             'asset', 'debit', 120, true,  false),
  ('1-1300', 'Persediaan Bahan Baku',     'asset', 'debit', 130, true,  false),
  ('1-1400', 'Kredit Pajak PPh 23',       'asset', 'debit', 140, true,  false),
  ('1-1500', 'Piutang Kasbon Karyawan',   'asset', 'debit', 150, false, false);

-- Set parent_id untuk ASSET
UPDATE chart_of_accounts SET parent_id = (SELECT id FROM chart_of_accounts WHERE kode = '1-0000') WHERE kode = '1-1000';
UPDATE chart_of_accounts SET parent_id = (SELECT id FROM chart_of_accounts WHERE kode = '1-1000') WHERE kode IN ('1-1100','1-1200','1-1300','1-1400','1-1500');
UPDATE chart_of_accounts SET parent_id = (SELECT id FROM chart_of_accounts WHERE kode = '1-1100') WHERE kode IN ('1-1101','1-1102','1-1103');

-- LIABILITY ───────────────────────────────────────────────────────────────────
INSERT INTO chart_of_accounts (kode, nama, tipe, normal_balance, urutan, is_system, is_header) VALUES
  ('2-0000', 'Liabilitas',          'liability', 'kredit', 200, true,  true),
  ('2-1000', 'Liabilitas Lancar',   'liability', 'kredit', 210, false, true),
  ('2-1001', 'Uang Muka Customer',  'liability', 'kredit', 211, true,  false),
  ('2-1002', 'Hutang Usaha',        'liability', 'kredit', 212, true,  false),
  ('2-2000', 'Hutang Jangka Panjang','liability','kredit', 220, false, true),
  ('2-2001', 'Hutang Bank Jatim',   'liability', 'kredit', 221, false, false),
  ('2-2002', 'Hutang Bank BRI',     'liability', 'kredit', 222, false, false),
  ('2-2003', 'Hutang Leasing',      'liability', 'kredit', 223, false, false),
  ('2-2004', 'Hutang BPR Jatim',    'liability', 'kredit', 224, false, false),
  ('2-2005', 'Hutang Lain-lain',    'liability', 'kredit', 225, false, false);

UPDATE chart_of_accounts SET parent_id = (SELECT id FROM chart_of_accounts WHERE kode = '2-0000') WHERE kode IN ('2-1000','2-2000');
UPDATE chart_of_accounts SET parent_id = (SELECT id FROM chart_of_accounts WHERE kode = '2-1000') WHERE kode IN ('2-1001','2-1002');
UPDATE chart_of_accounts SET parent_id = (SELECT id FROM chart_of_accounts WHERE kode = '2-2000') WHERE kode IN ('2-2001','2-2002','2-2003','2-2004','2-2005');

-- EQUITY ──────────────────────────────────────────────────────────────────────
INSERT INTO chart_of_accounts (kode, nama, tipe, normal_balance, urutan, is_system, is_header) VALUES
  ('3-0000', 'Ekuitas',        'equity', 'kredit', 300, true,  true),
  ('3-1001', 'Modal Pemilik',  'equity', 'kredit', 310, false, false),
  ('3-2001', 'Prive',          'equity', 'debit',  320, false, false),
  ('3-3001', 'Laba Ditahan',   'equity', 'kredit', 330, false, false);

UPDATE chart_of_accounts SET parent_id = (SELECT id FROM chart_of_accounts WHERE kode = '3-0000') WHERE kode IN ('3-1001','3-2001','3-3001');

-- REVENUE ─────────────────────────────────────────────────────────────────────
INSERT INTO chart_of_accounts (kode, nama, tipe, normal_balance, urutan, is_system, is_header) VALUES
  ('4-0000', 'Pendapatan',           'revenue', 'kredit', 400, true,  true),
  ('4-1001', 'Pendapatan Retail',    'revenue', 'kredit', 410, true,  false),
  ('4-1002', 'Pendapatan Project',   'revenue', 'kredit', 420, true,  false),
  ('4-9001', 'Pendapatan Lain-lain', 'revenue', 'kredit', 490, false, false);

UPDATE chart_of_accounts SET parent_id = (SELECT id FROM chart_of_accounts WHERE kode = '4-0000') WHERE kode IN ('4-1001','4-1002','4-9001');

-- EXPENSE ─────────────────────────────────────────────────────────────────────
INSERT INTO chart_of_accounts (kode, nama, tipe, normal_balance, urutan, is_system, is_header) VALUES
  ('5-0000', 'Beban',                       'expense', 'debit', 500, true,  true),
  ('5-1000', 'Beban Pokok Penjualan',        'expense', 'debit', 510, true,  true),
  ('5-1001', 'HPP Penjualan',                'expense', 'debit', 511, true,  false),
  ('5-1002', 'Biaya Material Lacos',         'expense', 'debit', 512, true,  false),
  ('5-2000', 'Beban Operasional',            'expense', 'debit', 520, false, true),
  ('5-2001', 'Biaya Tenaga Kerja Harian',    'expense', 'debit', 521, false, false),
  ('5-2002', 'Biaya Tenaga Kerja Lepas',     'expense', 'debit', 522, false, false),
  ('5-2003', 'Barang Habis Pakai',           'expense', 'debit', 523, false, false),
  ('5-2004', 'Biaya Jasa Vendor',            'expense', 'debit', 524, false, false),
  ('5-3000', 'Beban Overhead',               'expense', 'debit', 530, false, true),
  ('5-3001', 'Konsumsi & Pengobatan',        'expense', 'debit', 531, false, false),
  ('5-3002', 'Keperluan Kantor',             'expense', 'debit', 532, false, false),
  ('5-3003', 'Peralatan & Perlengkapan',     'expense', 'debit', 533, false, false),
  ('5-3004', 'Biaya BBM, Tol & Parkir',      'expense', 'debit', 534, false, false),
  ('5-3005', 'Biaya Sewa',                   'expense', 'debit', 535, false, false),
  ('5-3006', 'Listrik & PDAM',               'expense', 'debit', 536, false, false),
  ('5-3007', 'Biaya Internet',               'expense', 'debit', 537, false, false),
  ('5-3008', 'Pulsa & Telepon',              'expense', 'debit', 538, false, false),
  ('5-3009', 'Pemakaian ATK',                'expense', 'debit', 539, false, false),
  ('5-3010', 'Biaya Komisi',                 'expense', 'debit', 540, false, false),
  ('5-3011', 'Biaya Pengiriman',             'expense', 'debit', 541, false, false),
  ('5-3012', 'Biaya Iuran & Sumbangan',      'expense', 'debit', 542, false, false),
  ('5-4000', 'Beban SDM',                    'expense', 'debit', 550, false, true),
  ('5-4001', 'Biaya Gaji',                   'expense', 'debit', 551, false, false),
  ('5-4002', 'Tunjangan Hari Raya',          'expense', 'debit', 552, false, false),
  ('5-5000', 'Beban Pemeliharaan',           'expense', 'debit', 560, false, true),
  ('5-5001', 'Perawatan Inventaris',         'expense', 'debit', 561, false, false),
  ('5-5002', 'Perawatan Kantor',             'expense', 'debit', 562, false, false),
  ('5-5003', 'Perawatan Kendaraan',          'expense', 'debit', 563, false, false),
  ('5-6000', 'Beban Perizinan',              'expense', 'debit', 570, false, true),
  ('5-6001', 'Biaya Perizinan & Legalitas',  'expense', 'debit', 571, false, false),
  ('5-7000', 'Beban Keuangan',               'expense', 'debit', 580, false, true),
  ('5-7001', 'Admin Bank',                   'expense', 'debit', 581, false, false),
  ('5-7002', 'PPN',                          'expense', 'debit', 582, false, false),
  ('5-7003', 'PPh 23/Final',                 'expense', 'debit', 583, false, false);

UPDATE chart_of_accounts SET parent_id = (SELECT id FROM chart_of_accounts WHERE kode = '5-0000') WHERE kode IN ('5-1000','5-2000','5-3000','5-4000','5-5000','5-6000','5-7000');
UPDATE chart_of_accounts SET parent_id = (SELECT id FROM chart_of_accounts WHERE kode = '5-1000') WHERE kode IN ('5-1001','5-1002');
UPDATE chart_of_accounts SET parent_id = (SELECT id FROM chart_of_accounts WHERE kode = '5-2000') WHERE kode IN ('5-2001','5-2002','5-2003','5-2004');
UPDATE chart_of_accounts SET parent_id = (SELECT id FROM chart_of_accounts WHERE kode = '5-3000') WHERE kode IN ('5-3001','5-3002','5-3003','5-3004','5-3005','5-3006','5-3007','5-3008','5-3009','5-3010','5-3011','5-3012');
UPDATE chart_of_accounts SET parent_id = (SELECT id FROM chart_of_accounts WHERE kode = '5-4000') WHERE kode IN ('5-4001','5-4002');
UPDATE chart_of_accounts SET parent_id = (SELECT id FROM chart_of_accounts WHERE kode = '5-5000') WHERE kode IN ('5-5001','5-5002','5-5003');
UPDATE chart_of_accounts SET parent_id = (SELECT id FROM chart_of_accounts WHERE kode = '5-6000') WHERE kode IN ('5-6001');
UPDATE chart_of_accounts SET parent_id = (SELECT id FROM chart_of_accounts WHERE kode = '5-7000') WHERE kode IN ('5-7001','5-7002','5-7003');
