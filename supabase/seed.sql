insert into auth.users (
  instance_id,
  id,
  aud,
  role,
  email,
  encrypted_password,
  email_confirmed_at,
  created_at,
  updated_at,
  raw_app_meta_data,
  raw_user_meta_data,
  is_super_admin,
  confirmation_token,
  email_change,
  email_change_token_new,
  recovery_token
) values (
  '00000000-0000-0000-0000-000000000000',
  '90000000-0000-0000-0000-000000000001',
  'authenticated',
  'authenticated',
  'admin@local.test',
  crypt('password123', gen_salt('bf')),
  now(),
  now(),
  now(),
  '{"provider":"email","providers":["email"]}'::jsonb,
  '{}'::jsonb,
  false,
  '',
  '',
  '',
  ''
) on conflict (id) do update set
  email = excluded.email,
  encrypted_password = excluded.encrypted_password,
  email_confirmed_at = excluded.email_confirmed_at,
  updated_at = excluded.updated_at;

insert into public.roles (id, nama, permissions, is_system) values
  ('00000000-0000-0000-0000-000000000001', 'admin', '["all"]'::jsonb, true),
  ('00000000-0000-0000-0000-000000000002', 'cs', '["dashboard","penjualan","timeline","timeline_cs_actions","pelanggan","produk","calc","katalog","tasks"]'::jsonb, true)
on conflict (nama) do update set
  permissions = excluded.permissions,
  is_system = excluded.is_system;

insert into public.app_users (id, nama, role, role_id, active) values
  (
    '90000000-0000-0000-0000-000000000001',
    'Admin Local',
    'admin',
    (select id from public.roles where nama = 'admin'),
    true
  )
on conflict (id) do update set
  nama = excluded.nama,
  role = excluded.role,
  role_id = excluded.role_id,
  active = excluded.active;

insert into public.customers (id, nama, telepon) values
  ('10000000-0000-0000-0000-000000000001', 'PT Dummy Maju', '081111111111'),
  ('10000000-0000-0000-0000-000000000002', 'CV Test Signage', '082222222222');

insert into public.suppliers (id, nama, kontak) values
  ('20000000-0000-0000-0000-000000000001', 'Supplier Akrilik Dummy', '083333333333'),
  ('20000000-0000-0000-0000-000000000002', 'Supplier LED Dummy', '084444444444');

insert into public.data_dump (id, tipe, nilai, icon) values
  ('31000000-0000-0000-0000-000000000001', 'jenis', 'Akrilik', null),
  ('31000000-0000-0000-0000-000000000002', 'jenis', 'Elektrikal', null),
  ('31000000-0000-0000-0000-000000000003', 'jenis', 'Aksesoris', null),
  ('31000000-0000-0000-0000-000000000004', 'satuan', 'pcs', null),
  ('31000000-0000-0000-0000-000000000005', 'satuan', 'lembar', null),
  ('31000000-0000-0000-0000-000000000006', 'satuan', 'meter', null),
  ('31000000-0000-0000-0000-000000000007', 'satuan', 'cm²', null),
  ('31000000-0000-0000-0000-000000000008', 'satuan', 'm²', null);

insert into public.settings (id, margin, pembulatan, margin1, margin2, margin3, neon_font_divisors) values
  (1, 20, 1, 30, 40, 50, '{"Sacramento":2,"GreatVibes":2,"Poppins":2}'::jsonb)
on conflict (id) do update set
  margin = excluded.margin,
  pembulatan = excluded.pembulatan,
  margin1 = excluded.margin1,
  margin2 = excluded.margin2,
  margin3 = excluded.margin3,
  neon_font_divisors = excluded.neon_font_divisors;

insert into public.materials (id, nama, supplier, jenis, unit, vol_1, unit_1, vol_2, unit_2, stok_qty, stok_min, harga_beli, harga_jual) values
  ('30000000-0000-0000-0000-000000000001', 'Akrilik Susu 3mm', 'Supplier Akrilik Dummy', 'Akrilik', 'lembar', 10000, 'cm²', null, null, 12, 3, 175000, 175000),
  ('30000000-0000-0000-0000-000000000002', 'LED Strip 12V', 'Supplier LED Dummy', 'Elektrikal', 'meter', 100, 'cm¹', null, null, 80, 10, 18000, 18000),
  ('30000000-0000-0000-0000-000000000003', 'Adaptor 12V 5A', 'Supplier LED Dummy', 'Elektrikal', 'pcs', null, null, null, null, 15, 5, 65000, 65000);

insert into public.templates (id, nama, lebar, tinggi, jumlah_pcs, items) values
  ('32000000-0000-0000-0000-000000000001', 'Template Neonbox Dummy', 100, 60, 1, '[]'::jsonb);

insert into public.products (id, nama, kategori, hpp, harga_jual, items, lebar, tinggi, jumlah_pcs, satuan, pricing_model, shop_enabled, public_enabled) values
  (
    '33000000-0000-0000-0000-000000000001',
    'Neon Box Dummy 100x60',
    'Neonbox',
    1800000,
    3500000,
    '[{"nama":"Akrilik Susu 3mm","qty":6000,"satuan":"cm²","snap_prop":105000,"snap_beli":175000},{"nama":"LED Strip 12V","qty":3,"satuan":"meter","snap_prop":54000,"snap_beli":54000}]'::jsonb,
    100,
    60,
    1,
    'cm²',
    'area',
    true,
    true
  ),
  (
    '33000000-0000-0000-0000-000000000002',
    'Huruf Timbul Dummy',
    'Signage',
    1250000,
    2400000,
    '[]'::jsonb,
    null,
    null,
    1,
    'pcs',
    'pcs',
    true,
    false
  );

insert into public.product_variants (id, product_id, nama, harga_per_m2, urutan) values
  ('34000000-0000-0000-0000-000000000001', '33000000-0000-0000-0000-000000000001', 'Indoor', 0, 1),
  ('34000000-0000-0000-0000-000000000002', '33000000-0000-0000-0000-000000000001', 'Outdoor', 250000, 2);

insert into public.finishing_options (id, product_id, nama, harga_per_m2, price_flat, urutan, group_name, is_none_option) values
  ('35000000-0000-0000-0000-000000000001', '33000000-0000-0000-0000-000000000001', 'Tanpa Finishing', 0, 0, 1, 'Finishing', true),
  ('35000000-0000-0000-0000-000000000002', '33000000-0000-0000-0000-000000000001', 'Vinyl Print', 150000, 0, 2, 'Finishing', false);

insert into public.accounts (id, nama, tipe, saldo_awal, created_at) values
  ('40000000-0000-0000-0000-000000000001', 'Kas Kecil Dummy', 'kas', 2500000, '2026-05-01T08:00:00+07'),
  ('40000000-0000-0000-0000-000000000002', 'BCA Dummy', 'bank', 15000000, '2026-05-01T08:00:00+07'),
  ('40000000-0000-0000-0000-000000000003', 'E-Wallet Dummy', 'ewallet', 500000, '2026-05-01T08:00:00+07');

insert into public.orders (id, nomor_order, customer_id, customer_nama, customer_telp, order_type, status, deadline, diskon, catatan, created_at, updated_at) values
  ('50000000-0000-0000-0000-000000000001', 'ORD-DUMMY-001', '10000000-0000-0000-0000-000000000001', 'PT Dummy Maju', '081111111111', 'design_prod', 'done', '2026-05-20', 0, 'Order dummy lunas', '2026-05-10T09:00:00+07', '2026-05-18T16:30:00+07'),
  ('50000000-0000-0000-0000-000000000002', 'ORD-DUMMY-002', '10000000-0000-0000-0000-000000000002', 'CV Test Signage', '082222222222', 'design_prod', 'in_production', '2026-05-30', 0, 'Order dummy aktif', '2026-05-22T10:00:00+07', '2026-05-24T14:00:00+07'),
  ('50000000-0000-0000-0000-000000000003', 'ORD-DUMMY-003', null, 'Walk-in Dummy', null, 'direct', 'done', '2026-05-15', 10, 'Direct order dummy diskon', '2026-05-12T11:00:00+07', '2026-05-14T17:15:00+07');

insert into public.orders (id, nomor_order, customer_id, customer_nama, customer_telp, order_type, status, deadline, diskon, catatan, created_at, updated_at) values
  ('50000000-0000-0000-0000-000000000004', 'ORD-DUMMY-004', null, 'Walk-in Neon Box', null, 'direct', 'confirmed', '2026-05-28', 0, 'Direct order produk untuk uji deduksi BOM', '2026-05-24T11:00:00+07', '2026-05-24T11:00:00+07');

insert into public.order_items (order_id, tipe, nama, qty, satuan, harga_satuan, hpp, h, material_id) values
  ('50000000-0000-0000-0000-000000000001', 'produk', 'Neon Box Dummy 100x60', 1, 'pcs', 3500000, 1800000, null, null),
  ('50000000-0000-0000-0000-000000000002', 'produk', 'Huruf Timbul Dummy', 1, 'set', 2400000, 1250000, null, null),
  ('50000000-0000-0000-0000-000000000003', 'material', 'Akrilik Susu 3mm', 2, 'lembar', 450000, 175000, 175000, '30000000-0000-0000-0000-000000000001');

update public.products
set items = '[{"material_id":"30000000-0000-0000-0000-000000000001","nama":"Akrilik Susu 3mm","qty":6000,"satuan":"cm²","snap_prop":105000,"snap_beli":175000},{"material_id":"30000000-0000-0000-0000-000000000002","nama":"LED Strip 12V","qty":3,"satuan":"meter","snap_prop":54000,"snap_beli":54000}]'::jsonb
where id = '33000000-0000-0000-0000-000000000001';

update public.order_items set ref_id = '33000000-0000-0000-0000-000000000001', panjang = 100, lebar = 60, jumlah = 1
where order_id = '50000000-0000-0000-0000-000000000001' and nama = 'Neon Box Dummy 100x60';

update public.order_items set ref_id = '33000000-0000-0000-0000-000000000002', jumlah = 1
where order_id = '50000000-0000-0000-0000-000000000002' and nama = 'Huruf Timbul Dummy';

update public.order_items set ref_id = '30000000-0000-0000-0000-000000000001', jumlah = 2
where order_id = '50000000-0000-0000-0000-000000000003' and nama = 'Akrilik Susu 3mm';

insert into public.order_items (order_id, tipe, nama, ref_id, qty, satuan, panjang, lebar, jumlah, harga_satuan, hpp, h, material_id) values
  ('50000000-0000-0000-0000-000000000004', 'produk', 'Neon Box Dummy 100x60', '33000000-0000-0000-0000-000000000001', 1, 'pcs', 100, 60, 1, 3500000, 1800000, null, null);

insert into public.order_payments (order_id, tipe, nominal, tanggal, catatan, created_at) values
  ('50000000-0000-0000-0000-000000000001', 'dp', 1500000, '2026-05-10T10:00:00+07', 'DP dummy', '2026-05-10T10:00:00+07'),
  ('50000000-0000-0000-0000-000000000001', 'pelunasan', 2000000, '2026-05-18T15:00:00+07', 'Pelunasan dummy', '2026-05-18T15:00:00+07'),
  ('50000000-0000-0000-0000-000000000002', 'dp', 1000000, '2026-05-22T11:00:00+07', 'DP order aktif', '2026-05-22T11:00:00+07'),
  ('50000000-0000-0000-0000-000000000003', 'lunas', 810000, '2026-05-14T16:30:00+07', 'Lunas diskon dummy', '2026-05-14T16:30:00+07');

insert into public.inflow (tanggal, nominal, keterangan, account_id, ref_id, created_at) values
  ('2026-05-10T10:00:00+07', 1500000, 'DP - ORD-DUMMY-001', '40000000-0000-0000-0000-000000000002', '50000000-0000-0000-0000-000000000001', '2026-05-10T10:00:00+07'),
  ('2026-05-18T15:00:00+07', 2000000, 'Pelunasan - ORD-DUMMY-001', '40000000-0000-0000-0000-000000000002', '50000000-0000-0000-0000-000000000001', '2026-05-18T15:00:00+07'),
  ('2026-05-22T11:00:00+07', 1000000, 'DP - ORD-DUMMY-002', '40000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000002', '2026-05-22T11:00:00+07'),
  ('2026-05-14T16:30:00+07', 810000, 'Lunas - ORD-DUMMY-003', '40000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000003', '2026-05-14T16:30:00+07'),
  ('2026-05-21T09:00:00+07', 250000, 'Pemasukan manual dummy', null, null, '2026-05-21T09:00:00+07');

insert into public.outflow (id, tanggal, nominal, keterangan, kategori, account_id, ref_id, qty, satuan, harga_per_unit, created_at) values
  ('80000000-0000-0000-0000-000000000003', '2026-05-16T13:00:00+07', 1250000, 'Pembelian Bahan Baku - Supplier Akrilik Dummy', 'pembelian_bahan_baku', '40000000-0000-0000-0000-000000000002', null, 5, 'lembar', 250000, '2026-05-16T13:00:00+07'),
  ('80000000-0000-0000-0000-000000000004', '2026-05-20T12:00:00+07', 500000, 'Bayar Hutang - Supplier LED Dummy', 'bayar_hutang', '40000000-0000-0000-0000-000000000002', '60000000-0000-0000-0000-000000000001', null, null, null, '2026-05-20T12:00:00+07'),
  ('80000000-0000-0000-0000-000000000005', '2026-05-23T18:00:00+07', 175000, 'Operasional manual dummy', null, '40000000-0000-0000-0000-000000000001', null, 1, 'paket', 175000, '2026-05-23T18:00:00+07');

insert into public.account_transfers (from_account_id, to_account_id, nominal, tanggal, keterangan, created_at) values
  ('40000000-0000-0000-0000-000000000002', '40000000-0000-0000-0000-000000000001', 1000000, '2026-05-19', 'Tarik kas operasional dummy', '2026-05-19T09:30:00+07'),
  ('40000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000003', 250000, '2026-05-24', 'Topup e-wallet dummy', '2026-05-24T09:30:00+07');

insert into public.purchases (id, nomor_purchase, supplier_id, tipe, status, total_amount, created_at, updated_at) values
  ('70000000-0000-0000-0000-000000000001', 'PO-DUMMY-001', '20000000-0000-0000-0000-000000000002', 'credit', 'confirmed', 1500000, '2026-05-12T09:00:00+07', '2026-05-12T09:00:00+07');

insert into public.purchase_items (purchase_id, material_id, qty, unit_cost, created_at) values
  ('70000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', 50, 18000, '2026-05-12T09:05:00+07'),
  ('70000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000003', 10, 60000, '2026-05-12T09:05:00+07');

insert into public.material_price_history (material_id, harga_lama, harga_baru, created_at) values
  ('30000000-0000-0000-0000-000000000001', 165000, 175000, '2026-05-01T09:00:00+07');

insert into public.stok_mutasi (material_id, tipe, qty_delta, stok_qty_baru, keterangan, ref_id, created_at) values
  ('30000000-0000-0000-0000-000000000001', 'pembelian', 12, 12, 'Saldo awal dummy', null, '2026-03-01T09:00:00+07'),
  ('30000000-0000-0000-0000-000000000002', 'pembelian', 80, 80, 'Saldo awal dummy', null, '2026-03-01T09:00:00+07'),
  ('30000000-0000-0000-0000-000000000003', 'pembelian', 15, 15, 'Saldo awal dummy', null, '2026-03-01T09:00:00+07');

insert into public.hutang (id, purchase_id, supplier_id, total_amount, paid_amount, status, created_at, updated_at) values
  ('60000000-0000-0000-0000-000000000001', '70000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', 1500000, 500000, 'partial', '2026-05-12T09:00:00+07', '2026-05-20T12:00:00+07');

insert into public.hutang_payments (id, hutang_id, outflow_id, amount, paid_date, catatan, created_at) values
  ('61000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001', '80000000-0000-0000-0000-000000000004', 500000, '2026-05-20', 'Pembayaran dummy pertama', '2026-05-20T12:00:00+07');

-- AUDIT 3 BULAN: data sengaja kecil dan ber-prefix jelas untuk validasi manual.
insert into public.customers (id, nama, telepon) values
  ('10000000-0000-0000-0000-000000000101', 'Audit Customer Retail', '085500000101'),
  ('10000000-0000-0000-0000-000000000102', 'Audit Customer Corporate', '085500000102');

insert into public.orders (id, nomor_order, customer_id, customer_nama, customer_telp, order_type, status, deadline, diskon, catatan, created_at, updated_at) values
  ('a0010001-0000-4000-8000-000000000001', 'INV-AUDIT-2026-03-MAT-001', '10000000-0000-0000-0000-000000000101', 'Audit Customer Retail', '085500000101', 'direct', 'done', '2026-03-10', 0, 'Audit jual material proporsi 30x30', '2026-03-10T09:00:00+07', '2026-03-10T10:00:00+07'),
  ('a0010001-0000-4000-8000-000000000002', 'INV-AUDIT-2026-03-PROD-001', '10000000-0000-0000-0000-000000000102', 'Audit Customer Corporate', '085500000102', 'design_prod', 'done', '2026-03-15', 0, 'Audit jual produk BOM', '2026-03-12T09:00:00+07', '2026-03-15T16:00:00+07'),
  ('a0010001-0000-4000-8000-000000000003', 'INV-AUDIT-2026-03-DP-001', '10000000-0000-0000-0000-000000000102', 'Audit Customer Corporate', '085500000102', 'design_prod', 'confirmed', '2026-03-28', 0, 'Audit DP belum selesai', '2026-03-20T09:00:00+07', '2026-03-20T09:00:00+07'),
  ('a0010002-0000-4000-8000-000000000001', 'INV-AUDIT-2026-04-MAT-001', '10000000-0000-0000-0000-000000000101', 'Audit Customer Retail', '085500000101', 'direct', 'done', '2026-04-10', 0, 'Audit jual material proporsi 40x40', '2026-04-10T09:00:00+07', '2026-04-10T10:00:00+07'),
  ('a0010002-0000-4000-8000-000000000002', 'INV-AUDIT-2026-04-PROD-001', '10000000-0000-0000-0000-000000000102', 'Audit Customer Corporate', '085500000102', 'design_prod', 'done', '2026-04-15', 0, 'Audit jual 2 produk BOM', '2026-04-12T09:00:00+07', '2026-04-15T16:00:00+07'),
  ('a0010002-0000-4000-8000-000000000003', 'INV-AUDIT-2026-04-DP-001', '10000000-0000-0000-0000-000000000102', 'Audit Customer Corporate', '085500000102', 'design_prod', 'confirmed', '2026-04-28', 0, 'Audit DP belum selesai', '2026-04-20T09:00:00+07', '2026-04-20T09:00:00+07'),
  ('a0010003-0000-4000-8000-000000000001', 'INV-AUDIT-2026-05-MAT-001', '10000000-0000-0000-0000-000000000101', 'Audit Customer Retail', '085500000101', 'direct', 'done', '2026-05-10', 0, 'Audit jual material proporsi 50x50', '2026-05-10T09:00:00+07', '2026-05-10T10:00:00+07'),
  ('a0010003-0000-4000-8000-000000000002', 'INV-AUDIT-2026-05-PROD-001', '10000000-0000-0000-0000-000000000102', 'Audit Customer Corporate', '085500000102', 'design_prod', 'done', '2026-05-15', 0, 'Audit jual produk BOM', '2026-05-12T09:00:00+07', '2026-05-15T16:00:00+07'),
  ('a0010003-0000-4000-8000-000000000003', 'INV-AUDIT-2026-05-DP-001', '10000000-0000-0000-0000-000000000102', 'Audit Customer Corporate', '085500000102', 'design_prod', 'confirmed', '2026-05-28', 0, 'Audit DP belum selesai', '2026-05-20T09:00:00+07', '2026-05-20T09:00:00+07');

insert into public.order_items (order_id, tipe, nama, ref_id, qty, satuan, panjang, lebar, jumlah, harga_satuan, hpp, h, material_id) values
  ('a0010001-0000-4000-8000-000000000001', 'material', 'Akrilik Susu 3mm', null, 900, 'cm²', 30, 30, 1, 38, 27, null, null),
  ('a0010001-0000-4000-8000-000000000002', 'produk', 'Neon Box Dummy 100x60', '33000000-0000-0000-0000-000000000001', 1, 'pcs', 100, 60, 1, 3500000, 1800000, null, null),
  ('a0010001-0000-4000-8000-000000000003', 'produk', 'Neon Box Dummy 100x60', '33000000-0000-0000-0000-000000000001', 1, 'pcs', 100, 60, 1, 3500000, 1800000, null, null),
  ('a0010002-0000-4000-8000-000000000001', 'material', 'Akrilik Susu 3mm', null, 1600, 'cm²', 40, 40, 1, 38, 27, null, null),
  ('a0010002-0000-4000-8000-000000000002', 'produk', 'Neon Box Dummy 100x60', '33000000-0000-0000-0000-000000000001', 2, 'pcs', 100, 60, 2, 3500000, 1800000, null, null),
  ('a0010002-0000-4000-8000-000000000003', 'produk', 'Neon Box Dummy 100x60', '33000000-0000-0000-0000-000000000001', 1, 'pcs', 100, 60, 1, 3500000, 1800000, null, null),
  ('a0010003-0000-4000-8000-000000000001', 'material', 'Akrilik Susu 3mm', null, 2500, 'cm²', 50, 50, 1, 38, 27, null, null),
  ('a0010003-0000-4000-8000-000000000002', 'produk', 'Neon Box Dummy 100x60', '33000000-0000-0000-0000-000000000001', 1, 'pcs', 100, 60, 1, 3500000, 1800000, null, null),
  ('a0010003-0000-4000-8000-000000000003', 'produk', 'Neon Box Dummy 100x60', '33000000-0000-0000-0000-000000000001', 1, 'pcs', 100, 60, 1, 3500000, 1800000, null, null);

insert into public.order_payments (order_id, tipe, nominal, tanggal, catatan, created_at) values
  ('a0010001-0000-4000-8000-000000000001', 'lunas', 34200, '2026-03-10T10:05:00+07', 'Audit lunas material proporsi', '2026-03-10T10:05:00+07'),
  ('a0010001-0000-4000-8000-000000000002', 'lunas', 3500000, '2026-03-15T16:10:00+07', 'Audit lunas produk BOM', '2026-03-15T16:10:00+07'),
  ('a0010001-0000-4000-8000-000000000003', 'dp', 500000, '2026-03-20T09:30:00+07', 'Audit DP belum selesai', '2026-03-20T09:30:00+07'),
  ('a0010002-0000-4000-8000-000000000001', 'lunas', 60800, '2026-04-10T10:05:00+07', 'Audit lunas material proporsi', '2026-04-10T10:05:00+07'),
  ('a0010002-0000-4000-8000-000000000002', 'lunas', 7000000, '2026-04-15T16:10:00+07', 'Audit lunas produk BOM', '2026-04-15T16:10:00+07'),
  ('a0010002-0000-4000-8000-000000000003', 'dp', 750000, '2026-04-20T09:30:00+07', 'Audit DP belum selesai', '2026-04-20T09:30:00+07'),
  ('a0010003-0000-4000-8000-000000000001', 'lunas', 95000, '2026-05-10T10:05:00+07', 'Audit lunas material proporsi', '2026-05-10T10:05:00+07'),
  ('a0010003-0000-4000-8000-000000000002', 'lunas', 3500000, '2026-05-15T16:10:00+07', 'Audit lunas produk BOM', '2026-05-15T16:10:00+07'),
  ('a0010003-0000-4000-8000-000000000003', 'dp', 1000000, '2026-05-20T09:30:00+07', 'Audit DP belum selesai', '2026-05-20T09:30:00+07');

insert into public.inflow (tanggal, nominal, keterangan, account_id, ref_id, created_at) values
  ('2026-03-10T10:05:00+07', 34200, 'Lunas - INV-AUDIT-2026-03-MAT-001', '40000000-0000-0000-0000-000000000001', 'a0010001-0000-4000-8000-000000000001', '2026-03-10T10:05:00+07'),
  ('2026-03-15T16:10:00+07', 3500000, 'Lunas - INV-AUDIT-2026-03-PROD-001', '40000000-0000-0000-0000-000000000002', 'a0010001-0000-4000-8000-000000000002', '2026-03-15T16:10:00+07'),
  ('2026-03-20T09:30:00+07', 500000, 'DP - INV-AUDIT-2026-03-DP-001', '40000000-0000-0000-0000-000000000002', 'a0010001-0000-4000-8000-000000000003', '2026-03-20T09:30:00+07'),
  ('2026-04-10T10:05:00+07', 60800, 'Lunas - INV-AUDIT-2026-04-MAT-001', '40000000-0000-0000-0000-000000000001', 'a0010002-0000-4000-8000-000000000001', '2026-04-10T10:05:00+07'),
  ('2026-04-15T16:10:00+07', 7000000, 'Lunas - INV-AUDIT-2026-04-PROD-001', '40000000-0000-0000-0000-000000000002', 'a0010002-0000-4000-8000-000000000002', '2026-04-15T16:10:00+07'),
  ('2026-04-20T09:30:00+07', 750000, 'DP - INV-AUDIT-2026-04-DP-001', '40000000-0000-0000-0000-000000000002', 'a0010002-0000-4000-8000-000000000003', '2026-04-20T09:30:00+07'),
  ('2026-05-10T10:05:00+07', 95000, 'Lunas - INV-AUDIT-2026-05-MAT-001', '40000000-0000-0000-0000-000000000001', 'a0010003-0000-4000-8000-000000000001', '2026-05-10T10:05:00+07'),
  ('2026-05-15T16:10:00+07', 3500000, 'Lunas - INV-AUDIT-2026-05-PROD-001', '40000000-0000-0000-0000-000000000002', 'a0010003-0000-4000-8000-000000000002', '2026-05-15T16:10:00+07'),
  ('2026-05-20T09:30:00+07', 1000000, 'DP - INV-AUDIT-2026-05-DP-001', '40000000-0000-0000-0000-000000000002', 'a0010003-0000-4000-8000-000000000003', '2026-05-20T09:30:00+07');

insert into public.purchases (id, nomor_purchase, supplier_id, tipe, status, total_amount, catatan, created_at, updated_at) values
  ('b0010001-0000-4000-8000-000000000001', 'PO-AUDIT-2026-03-CASH-001', '20000000-0000-0000-0000-000000000001', 'cash', 'closed', 700000, 'Audit PO cash Akrilik', '2026-03-05T09:00:00+07', '2026-03-05T10:00:00+07'),
  ('b0010001-0000-4000-8000-000000000002', 'PO-AUDIT-2026-03-CREDIT-001', '20000000-0000-0000-0000-000000000002', 'credit', 'confirmed', 540000, 'Audit PO credit LED', '2026-03-06T09:00:00+07', '2026-03-06T10:00:00+07'),
  ('b0010002-0000-4000-8000-000000000001', 'PO-AUDIT-2026-04-CASH-001', '20000000-0000-0000-0000-000000000001', 'cash', 'closed', 875000, 'Audit PO cash Akrilik', '2026-04-05T09:00:00+07', '2026-04-05T10:00:00+07'),
  ('b0010002-0000-4000-8000-000000000002', 'PO-AUDIT-2026-04-CREDIT-001', '20000000-0000-0000-0000-000000000002', 'credit', 'confirmed', 720000, 'Audit PO credit LED', '2026-04-06T09:00:00+07', '2026-04-06T10:00:00+07'),
  ('b0010003-0000-4000-8000-000000000001', 'PO-AUDIT-2026-05-CASH-001', '20000000-0000-0000-0000-000000000001', 'cash', 'closed', 525000, 'Audit PO cash Akrilik', '2026-05-05T09:00:00+07', '2026-05-05T10:00:00+07'),
  ('b0010003-0000-4000-8000-000000000002', 'PO-AUDIT-2026-05-CREDIT-001', '20000000-0000-0000-0000-000000000002', 'credit', 'closed', 520000, 'Audit PO credit Adaptor lunas', '2026-05-06T09:00:00+07', '2026-05-06T10:00:00+07');

insert into public.purchase_items (purchase_id, material_id, qty, unit_cost, created_at) values
  ('b0010001-0000-4000-8000-000000000001', '30000000-0000-0000-0000-000000000001', 4, 175000, '2026-03-05T09:05:00+07'),
  ('b0010001-0000-4000-8000-000000000002', '30000000-0000-0000-0000-000000000002', 30, 18000, '2026-03-06T09:05:00+07'),
  ('b0010002-0000-4000-8000-000000000001', '30000000-0000-0000-0000-000000000001', 5, 175000, '2026-04-05T09:05:00+07'),
  ('b0010002-0000-4000-8000-000000000002', '30000000-0000-0000-0000-000000000002', 40, 18000, '2026-04-06T09:05:00+07'),
  ('b0010003-0000-4000-8000-000000000001', '30000000-0000-0000-0000-000000000001', 3, 175000, '2026-05-05T09:05:00+07'),
  ('b0010003-0000-4000-8000-000000000002', '30000000-0000-0000-0000-000000000003', 8, 65000, '2026-05-06T09:05:00+07');

insert into public.goods_receipts (id, purchase_id, status, received_date, catatan, created_at, updated_at) values
  ('e0010001-0000-4000-8000-000000000001', 'b0010001-0000-4000-8000-000000000001', 'confirmed', '2026-03-05', 'Audit GR cash', '2026-03-05T10:00:00+07', '2026-03-05T10:00:00+07'),
  ('e0010001-0000-4000-8000-000000000002', 'b0010001-0000-4000-8000-000000000002', 'confirmed', '2026-03-06', 'Audit GR credit', '2026-03-06T10:00:00+07', '2026-03-06T10:00:00+07'),
  ('e0010002-0000-4000-8000-000000000001', 'b0010002-0000-4000-8000-000000000001', 'confirmed', '2026-04-05', 'Audit GR cash', '2026-04-05T10:00:00+07', '2026-04-05T10:00:00+07'),
  ('e0010002-0000-4000-8000-000000000002', 'b0010002-0000-4000-8000-000000000002', 'confirmed', '2026-04-06', 'Audit GR credit', '2026-04-06T10:00:00+07', '2026-04-06T10:00:00+07'),
  ('e0010003-0000-4000-8000-000000000001', 'b0010003-0000-4000-8000-000000000001', 'confirmed', '2026-05-05', 'Audit GR cash', '2026-05-05T10:00:00+07', '2026-05-05T10:00:00+07'),
  ('e0010003-0000-4000-8000-000000000002', 'b0010003-0000-4000-8000-000000000002', 'confirmed', '2026-05-06', 'Audit GR credit', '2026-05-06T10:00:00+07', '2026-05-06T10:00:00+07');

insert into public.goods_receipt_items (goods_receipt_id, material_id, qty_received, created_at) values
  ('e0010001-0000-4000-8000-000000000001', '30000000-0000-0000-0000-000000000001', 4, '2026-03-05T10:00:00+07'),
  ('e0010001-0000-4000-8000-000000000002', '30000000-0000-0000-0000-000000000002', 30, '2026-03-06T10:00:00+07'),
  ('e0010002-0000-4000-8000-000000000001', '30000000-0000-0000-0000-000000000001', 5, '2026-04-05T10:00:00+07'),
  ('e0010002-0000-4000-8000-000000000002', '30000000-0000-0000-0000-000000000002', 40, '2026-04-06T10:00:00+07'),
  ('e0010003-0000-4000-8000-000000000001', '30000000-0000-0000-0000-000000000001', 3, '2026-05-05T10:00:00+07'),
  ('e0010003-0000-4000-8000-000000000002', '30000000-0000-0000-0000-000000000003', 8, '2026-05-06T10:00:00+07');

insert into public.hutang (id, purchase_id, supplier_id, total_amount, paid_amount, status, created_at, updated_at) values
  ('c0010001-0000-4000-8000-000000000001', 'b0010001-0000-4000-8000-000000000002', '20000000-0000-0000-0000-000000000002', 540000, 200000, 'partial', '2026-03-06T09:00:00+07', '2026-03-25T11:00:00+07'),
  ('c0010002-0000-4000-8000-000000000001', 'b0010002-0000-4000-8000-000000000002', '20000000-0000-0000-0000-000000000002', 720000, 360000, 'partial', '2026-04-06T09:00:00+07', '2026-04-25T11:00:00+07'),
  ('c0010003-0000-4000-8000-000000000001', 'b0010003-0000-4000-8000-000000000002', '20000000-0000-0000-0000-000000000002', 520000, 520000, 'paid', '2026-05-06T09:00:00+07', '2026-05-25T11:00:00+07');

insert into public.outflow (id, tanggal, nominal, keterangan, kategori, account_id, ref_id, qty, satuan, harga_per_unit, created_at) values
  ('81000001-0000-4000-8000-000000000001', '2026-03-05T10:10:00+07', 700000, 'Pembelian Bahan Baku - PO-AUDIT-2026-03-CASH-001', 'pembelian_bahan_baku', '40000000-0000-0000-0000-000000000002', 'b0010001-0000-4000-8000-000000000001', 4, 'lembar', 175000, '2026-03-05T10:10:00+07'),
  ('81000001-0000-4000-8000-000000000002', '2026-03-25T11:00:00+07', 200000, 'Bayar Hutang - PO-AUDIT-2026-03-CREDIT-001', 'bayar_hutang', '40000000-0000-0000-0000-000000000002', 'c0010001-0000-4000-8000-000000000001', null, null, null, '2026-03-25T11:00:00+07'),
  ('81000001-0000-4000-8000-000000000003', '2026-03-28T13:00:00+07', 120000, 'EXP-AUDIT-2026-03-OPS-001 - Operasional audit', null, '40000000-0000-0000-0000-000000000001', null, 1, 'paket', 120000, '2026-03-28T13:00:00+07'),
  ('81000002-0000-4000-8000-000000000001', '2026-04-05T10:10:00+07', 875000, 'Pembelian Bahan Baku - PO-AUDIT-2026-04-CASH-001', 'pembelian_bahan_baku', '40000000-0000-0000-0000-000000000002', 'b0010002-0000-4000-8000-000000000001', 5, 'lembar', 175000, '2026-04-05T10:10:00+07'),
  ('81000002-0000-4000-8000-000000000002', '2026-04-25T11:00:00+07', 360000, 'Bayar Hutang - PO-AUDIT-2026-04-CREDIT-001', 'bayar_hutang', '40000000-0000-0000-0000-000000000002', 'c0010002-0000-4000-8000-000000000001', null, null, null, '2026-04-25T11:00:00+07'),
  ('81000002-0000-4000-8000-000000000003', '2026-04-28T13:00:00+07', 150000, 'EXP-AUDIT-2026-04-OPS-001 - Operasional audit', null, '40000000-0000-0000-0000-000000000001', null, 1, 'paket', 150000, '2026-04-28T13:00:00+07'),
  ('81000003-0000-4000-8000-000000000001', '2026-05-05T10:10:00+07', 525000, 'Pembelian Bahan Baku - PO-AUDIT-2026-05-CASH-001', 'pembelian_bahan_baku', '40000000-0000-0000-0000-000000000002', 'b0010003-0000-4000-8000-000000000001', 3, 'lembar', 175000, '2026-05-05T10:10:00+07'),
  ('81000003-0000-4000-8000-000000000002', '2026-05-25T11:00:00+07', 520000, 'Bayar Hutang - PO-AUDIT-2026-05-CREDIT-001', 'bayar_hutang', '40000000-0000-0000-0000-000000000002', 'c0010003-0000-4000-8000-000000000001', null, null, null, '2026-05-25T11:00:00+07'),
  ('81000003-0000-4000-8000-000000000003', '2026-05-24T13:00:00+07', 180000, 'EXP-AUDIT-2026-05-OPS-001 - Operasional audit', null, '40000000-0000-0000-0000-000000000001', null, 1, 'paket', 180000, '2026-05-24T13:00:00+07');

insert into public.hutang_payments (id, hutang_id, outflow_id, amount, paid_date, catatan, created_at) values
  ('d0010001-0000-4000-8000-000000000001', 'c0010001-0000-4000-8000-000000000001', '81000001-0000-4000-8000-000000000002', 200000, '2026-03-25', 'Audit bayar sebagian hutang Maret', '2026-03-25T11:00:00+07'),
  ('d0010002-0000-4000-8000-000000000001', 'c0010002-0000-4000-8000-000000000001', '81000002-0000-4000-8000-000000000002', 360000, '2026-04-25', 'Audit bayar sebagian hutang April', '2026-04-25T11:00:00+07'),
  ('d0010003-0000-4000-8000-000000000001', 'c0010003-0000-4000-8000-000000000001', '81000003-0000-4000-8000-000000000002', 520000, '2026-05-25', 'Audit lunas hutang Mei', '2026-05-25T11:00:00+07');

insert into public.account_transfers (from_account_id, to_account_id, nominal, tanggal, keterangan, created_at) values
  ('40000000-0000-0000-0000-000000000002', '40000000-0000-0000-0000-000000000001', 300000, '2026-03-18', 'TRF-AUDIT-2026-03-001 - Bank ke kas', '2026-03-18T09:00:00+07'),
  ('40000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000003', 200000, '2026-04-18', 'TRF-AUDIT-2026-04-001 - Kas ke e-wallet', '2026-04-18T09:00:00+07'),
  ('40000000-0000-0000-0000-000000000002', '40000000-0000-0000-0000-000000000001', 500000, '2026-05-18', 'TRF-AUDIT-2026-05-001 - Bank ke kas', '2026-05-18T09:00:00+07');

insert into public.stok_mutasi (material_id, tipe, qty_delta, stok_qty_baru, keterangan, ref_id, created_at) values
  ('30000000-0000-0000-0000-000000000001', 'pembelian', 4, 16, 'GR PO-AUDIT-2026-03-CASH-001', 'e0010001-0000-4000-8000-000000000001', '2026-03-05T10:00:00+07'),
  ('30000000-0000-0000-0000-000000000002', 'pembelian', 30, 110, 'GR PO-AUDIT-2026-03-CREDIT-001', 'e0010001-0000-4000-8000-000000000002', '2026-03-06T10:00:00+07'),
  ('30000000-0000-0000-0000-000000000001', 'penjualan', -0.09, 15.91, 'Order INV-AUDIT-2026-03-MAT-001', 'a0010001-0000-4000-8000-000000000001', '2026-03-10T10:00:00+07'),
  ('30000000-0000-0000-0000-000000000001', 'penjualan', -0.6, 15.31, 'Order INV-AUDIT-2026-03-PROD-001', 'a0010001-0000-4000-8000-000000000002', '2026-03-15T16:00:00+07'),
  ('30000000-0000-0000-0000-000000000002', 'penjualan', -3, 107, 'Order INV-AUDIT-2026-03-PROD-001', 'a0010001-0000-4000-8000-000000000002', '2026-03-15T16:00:00+07'),
  ('30000000-0000-0000-0000-000000000001', 'pembelian', 5, 20.31, 'GR PO-AUDIT-2026-04-CASH-001', 'e0010002-0000-4000-8000-000000000001', '2026-04-05T10:00:00+07'),
  ('30000000-0000-0000-0000-000000000002', 'pembelian', 40, 147, 'GR PO-AUDIT-2026-04-CREDIT-001', 'e0010002-0000-4000-8000-000000000002', '2026-04-06T10:00:00+07'),
  ('30000000-0000-0000-0000-000000000001', 'penjualan', -0.16, 20.15, 'Order INV-AUDIT-2026-04-MAT-001', 'a0010002-0000-4000-8000-000000000001', '2026-04-10T10:00:00+07'),
  ('30000000-0000-0000-0000-000000000001', 'penjualan', -1.2, 18.95, 'Order INV-AUDIT-2026-04-PROD-001', 'a0010002-0000-4000-8000-000000000002', '2026-04-15T16:00:00+07'),
  ('30000000-0000-0000-0000-000000000002', 'penjualan', -6, 141, 'Order INV-AUDIT-2026-04-PROD-001', 'a0010002-0000-4000-8000-000000000002', '2026-04-15T16:00:00+07'),
  ('30000000-0000-0000-0000-000000000001', 'pembelian', 3, 21.95, 'GR PO-AUDIT-2026-05-CASH-001', 'e0010003-0000-4000-8000-000000000001', '2026-05-05T10:00:00+07'),
  ('30000000-0000-0000-0000-000000000003', 'pembelian', 8, 23, 'GR PO-AUDIT-2026-05-CREDIT-001', 'e0010003-0000-4000-8000-000000000002', '2026-05-06T10:00:00+07'),
  ('30000000-0000-0000-0000-000000000001', 'penjualan', -0.25, 21.7, 'Order INV-AUDIT-2026-05-MAT-001', 'a0010003-0000-4000-8000-000000000001', '2026-05-10T10:00:00+07'),
  ('30000000-0000-0000-0000-000000000001', 'penjualan', -0.6, 21.1, 'Order INV-AUDIT-2026-05-PROD-001', 'a0010003-0000-4000-8000-000000000002', '2026-05-15T16:00:00+07'),
  ('30000000-0000-0000-0000-000000000002', 'penjualan', -3, 138, 'Order INV-AUDIT-2026-05-PROD-001', 'a0010003-0000-4000-8000-000000000002', '2026-05-15T16:00:00+07');

update public.materials set stok_qty = 21.1, updated_at = '2026-05-15T16:00:00+07'
where id = '30000000-0000-0000-0000-000000000001';

update public.materials set stok_qty = 138, updated_at = '2026-05-15T16:00:00+07'
where id = '30000000-0000-0000-0000-000000000002';

update public.materials set stok_qty = 23, updated_at = '2026-05-06T10:00:00+07'
where id = '30000000-0000-0000-0000-000000000003';

-- Phase 3: link inflow_id ke order_payments (match by order_id + nominal)
update public.order_payments op
set inflow_id = (
  select i.id from public.inflow i
  where i.ref_id = op.order_id
    and i.nominal = op.nominal
  order by i.created_at
  limit 1
)
where op.inflow_id is null;

-- Phase 3: order revisi dummy (revision_count = 1)
insert into public.orders (id, nomor_order, customer_id, customer_nama, customer_telp, order_type, status, deadline, revision_count, catatan, created_at, updated_at) values
  ('50000000-0000-0000-0000-000000000005', 'ORD-DUMMY-005', '10000000-0000-0000-0000-000000000001', 'PT Dummy Maju', '081111111111', 'design_prod', 'design_in_progress', '2026-06-05', 1, 'Order revisi pertama dummy', '2026-05-25T09:00:00+07', '2026-05-25T09:00:00+07');

insert into public.order_items (order_id, tipe, nama, ref_id, qty, satuan, jumlah, harga_satuan, hpp) values
  ('50000000-0000-0000-0000-000000000005', 'produk', 'Huruf Timbul Dummy', '33000000-0000-0000-0000-000000000002', 1, 'pcs', 1, 2400000, 1250000);

-- Phase 3: stage deadlines untuk ORD-DUMMY-002 (in_production — design done, production aktif)
insert into public.order_stage_deadlines (order_id, stage, due_at, warning_at, completed_at, created_by, created_at, updated_at) values
  ('50000000-0000-0000-0000-000000000002', 'design',     '2026-05-24T17:00:00+07', '2026-05-23T17:00:00+07', '2026-05-24T14:00:00+07', '90000000-0000-0000-0000-000000000001', '2026-05-22T10:00:00+07', '2026-05-24T14:00:00+07'),
  ('50000000-0000-0000-0000-000000000002', 'production', '2026-05-29T17:00:00+07', '2026-05-27T17:00:00+07', null,                      '90000000-0000-0000-0000-000000000001', '2026-05-22T10:00:00+07', '2026-05-22T10:00:00+07');

-- Phase 3: staff tasks untuk ORD-DUMMY-002
insert into public.staff_tasks (entity_type, entity_id, title, assigned_role, assigned_user_id, created_by, status, priority, due_at, created_at, updated_at) values
  ('order', '50000000-0000-0000-0000-000000000002', 'Potong dan Pasang Akrilik', 'production', '90000000-0000-0000-0000-000000000001', '90000000-0000-0000-0000-000000000001', 'in_progress', 'high',   '2026-05-27T17:00:00+07', '2026-05-24T14:00:00+07', '2026-05-24T15:00:00+07'),
  ('order', '50000000-0000-0000-0000-000000000002', 'Pasang Wiring LED',         'production', '90000000-0000-0000-0000-000000000001', '90000000-0000-0000-0000-000000000001', 'todo',        'normal', '2026-05-28T17:00:00+07', '2026-05-24T14:00:00+07', '2026-05-24T14:00:00+07');

-- Phase 3: attachment dummy untuk ORD-DUMMY-001 (done)
insert into public.order_attachments (
  order_id,
  trello_card_id,
  trello_attachment_id,
  file_name,
  file_size,
  mime_type,
  trello_url,
  uploaded_by_user_id,
  uploaded_by_name,
  is_deleted,
  filename,
  url,
  created_at
) values
  (
    '50000000-0000-0000-0000-000000000001',
    'dummy-card-001',
    'dummy-attach-001',
    'desain-neonbox-100x60.pdf',
    128000,
    'application/pdf',
    'https://dummy.example.com/files/desain-neonbox-100x60.pdf',
    '90000000-0000-0000-0000-000000000001',
    'Admin Local',
    false,
    'desain-neonbox-100x60.pdf',
    'https://dummy.example.com/files/desain-neonbox-100x60.pdf',
    '2026-05-11T10:00:00+07'
  ),
  (
    '50000000-0000-0000-0000-000000000001',
    'dummy-card-001',
    'dummy-attach-002',
    'foto-produksi-001.jpg',
    256000,
    'image/jpeg',
    'https://dummy.example.com/files/foto-produksi-001.jpg',
    '90000000-0000-0000-0000-000000000001',
    'Admin Local',
    false,
    'foto-produksi-001.jpg',
    'https://dummy.example.com/files/foto-produksi-001.jpg',
    '2026-05-17T14:00:00+07'
  );

-- ══════════════════════════════════════════════════════════════════════════════
-- BULK DEMO DATA — data realistis untuk development & demo
-- Prefix ID: 11xx = customers, 32xx = materials, 52xx = orders, 83xx = finance
-- Hari ini (seed reference): 2026-06-06
-- ══════════════════════════════════════════════════════════════════════════════

-- CUSTOMERS
insert into public.customers (id, nama, telepon) values
  ('11000000-0000-0000-0000-000000000001', 'CV Maju Bersama Sejahtera', '081200000001'),
  ('11000000-0000-0000-0000-000000000002', 'PT Kreatif Mandiri', '081200000002'),
  ('11000000-0000-0000-0000-000000000003', 'Toko Baju Fashion Jakarta', '081200000003'),
  ('11000000-0000-0000-0000-000000000004', 'Bengkel Motor Sejahtera', '081200000004'),
  ('11000000-0000-0000-0000-000000000005', 'Apotek Sehat Prima', '081200000005'),
  ('11000000-0000-0000-0000-000000000006', 'Klinik Gigi Senyum Indah', '081200000006'),
  ('11000000-0000-0000-0000-000000000007', 'UD Sukses Jaya', '081200000007'),
  ('11000000-0000-0000-0000-000000000008', 'Warung Makan Sederhana', '081200000008');

-- MATERIALS TAMBAHAN
insert into public.materials (id, nama, supplier, jenis, unit, stok_qty, stok_min, harga_beli, harga_jual) values
  ('32000000-0000-0000-0000-000000000001', 'Vinyl Oracal 651',   'Supplier Akrilik Dummy', 'Aksesoris', 'm²',    45, 5, 85000, 95000),
  ('32000000-0000-0000-0000-000000000002', 'Cutting Laser CO2',  'Supplier LED Dummy',     'Aksesoris', 'menit',  0, 0,  1500,  2000),
  ('32000000-0000-0000-0000-000000000003', 'Kayu MDF 9mm',       'Supplier Akrilik Dummy', 'Aksesoris', 'lembar', 8, 2, 120000, 140000),
  ('32000000-0000-0000-0000-000000000004', 'Akrilik Cermin 3mm', 'Supplier Akrilik Dummy', 'Akrilik',   'lembar', 6, 2, 220000, 260000);

-- ORDERS — semua status untuk kanban lengkap

-- === ANTRIAN (confirmed) ===
insert into public.orders (id, nomor_order, customer_id, customer_nama, customer_telp, order_type, status, deadline, catatan, created_at, updated_at) values
  ('52000001-0000-0000-0000-000000000001', 'INV-20260601-001', '11000000-0000-0000-0000-000000000001', 'CV Maju Bersama Sejahtera', '081200000001', 'design_prod', 'confirmed', '2026-06-15', 'Neon box fasad toko baru', '2026-06-01T09:00:00+07', '2026-06-01T09:00:00+07'),
  ('52000001-0000-0000-0000-000000000002', 'INV-20260602-001', '11000000-0000-0000-0000-000000000002', 'PT Kreatif Mandiri', '081200000002', 'design_prod', 'confirmed', '2026-06-18', 'Backdrop foto booth acara', '2026-06-02T10:00:00+07', '2026-06-02T10:00:00+07'),
  ('52000001-0000-0000-0000-000000000003', 'INV-20260603-001', '11000000-0000-0000-0000-000000000003', 'Toko Baju Fashion Jakarta', '081200000003', 'file_prod', 'confirmed', '2026-06-20', 'Cetak stiker branding baju', '2026-06-03T11:00:00+07', '2026-06-03T11:00:00+07');

-- === DESAIN — in_progress ===
insert into public.orders (id, nomor_order, customer_id, customer_nama, customer_telp, order_type, status, deadline, catatan, created_at, updated_at) values
  ('52000002-0000-0000-0000-000000000001', 'INV-20260530-001', '11000000-0000-0000-0000-000000000004', 'Bengkel Motor Sejahtera', '081200000004', 'design_prod', 'design_in_progress', '2026-06-10', 'Plang nama bengkel + LED strip', '2026-05-30T09:00:00+07', '2026-06-04T10:00:00+07'),
  ('52000002-0000-0000-0000-000000000002', 'INV-20260529-001', '11000000-0000-0000-0000-000000000005', 'Apotek Sehat Prima', '081200000005', 'design_prod', 'design_in_progress', '2026-06-09', 'Papan nama apotek double face', '2026-05-29T09:00:00+07', '2026-06-03T14:00:00+07'),
  ('52000002-0000-0000-0000-000000000003', 'INV-20260528-001', '11000000-0000-0000-0000-000000000006', 'Klinik Gigi Senyum Indah', '081200000006', 'design_prod', 'design_in_progress', '2026-06-16', 'Huruf timbul stainless fasad klinik', '2026-05-28T09:00:00+07', '2026-06-02T09:00:00+07');

-- === DESAIN — review ===
insert into public.orders (id, nomor_order, customer_id, customer_nama, customer_telp, order_type, status, deadline, catatan, created_at, updated_at) values
  ('52000003-0000-0000-0000-000000000001', 'INV-20260527-001', '11000000-0000-0000-0000-000000000007', 'UD Sukses Jaya', '081200000007', 'design_prod', 'design_review', '2026-06-08', 'LED box plang toko grosir', '2026-05-27T09:00:00+07', '2026-06-05T16:00:00+07'),
  ('52000003-0000-0000-0000-000000000002', 'INV-20260526-001', '11000000-0000-0000-0000-000000000001', 'CV Maju Bersama Sejahtera', '081200000001', 'design_prod', 'design_review', '2026-06-14', 'Roll banner pameran 2 pcs', '2026-05-26T09:00:00+07', '2026-06-05T11:00:00+07');

-- === DESAIN — revision_requested ===
insert into public.orders (id, nomor_order, customer_id, customer_nama, customer_telp, order_type, status, deadline, revision_count, catatan, created_at, updated_at) values
  ('52000004-0000-0000-0000-000000000001', 'INV-20260525-001', '11000000-0000-0000-0000-000000000008', 'Warung Makan Sederhana', '081200000008', 'design_prod', 'revision_requested', '2026-06-11', 1, 'Spanduk menu minta ganti font dan warna', '2026-05-25T09:00:00+07', '2026-06-05T14:00:00+07');

-- === DESAIN — approved ===
insert into public.orders (id, nomor_order, customer_id, customer_nama, customer_telp, order_type, status, deadline, catatan, created_at, updated_at) values
  ('52000005-0000-0000-0000-000000000001', 'INV-20260523-001', '11000000-0000-0000-0000-000000000002', 'PT Kreatif Mandiri', '081200000002', 'design_prod', 'design_approved', '2026-06-12', 'Neon sign huruf script outdoor', '2026-05-23T09:00:00+07', '2026-06-04T15:00:00+07'),
  ('52000005-0000-0000-0000-000000000002', 'INV-20260522-001', '11000000-0000-0000-0000-000000000004', 'Bengkel Motor Sejahtera', '081200000004', 'design_prod', 'design_approved', '2026-06-13', 'Stiker cutting body motor custom', '2026-05-22T09:00:00+07', '2026-06-05T10:00:00+07');

-- === PRODUKSI — design_approved (siap produksi) ===
insert into public.orders (id, nomor_order, customer_id, customer_nama, customer_telp, order_type, status, deadline, catatan, created_at, updated_at) values
  ('52000006-0000-0000-0000-000000000001', 'INV-20260520-001', '11000000-0000-0000-0000-000000000005', 'Apotek Sehat Prima', '081200000005', 'design_prod', 'design_approved', '2026-06-09', 'Neon box apotek 120x60', '2026-05-20T09:00:00+07', '2026-06-04T09:00:00+07'),
  ('52000006-0000-0000-0000-000000000002', 'INV-20260519-001', '11000000-0000-0000-0000-000000000006', 'Klinik Gigi Senyum Indah', '081200000006', 'design_prod', 'design_approved', '2026-06-10', 'Signage pintu akrilik cermin', '2026-05-19T09:00:00+07', '2026-06-03T16:00:00+07');

-- === PRODUKSI — in_production ===
insert into public.orders (id, nomor_order, customer_id, customer_nama, customer_telp, order_type, status, deadline, catatan, created_at, updated_at) values
  ('52000007-0000-0000-0000-000000000001', 'INV-20260518-001', '11000000-0000-0000-0000-000000000001', 'CV Maju Bersama Sejahtera', '081200000001', 'design_prod', 'in_production', '2026-06-06', 'Huruf timbul stainless 304 URGENT', '2026-05-18T09:00:00+07', '2026-06-02T08:00:00+07'),
  ('52000007-0000-0000-0000-000000000002', 'INV-20260517-001', '11000000-0000-0000-0000-000000000007', 'UD Sukses Jaya', '081200000007', 'design_prod', 'in_production', '2026-06-08', 'Billboard mini rangka besi 200x100', '2026-05-17T09:00:00+07', '2026-06-01T09:00:00+07'),
  ('52000007-0000-0000-0000-000000000003', 'INV-20260516-001', '11000000-0000-0000-0000-000000000003', 'Toko Baju Fashion Jakarta', '081200000003', 'design_prod', 'in_production', '2026-06-12', 'Display stand akrilik 3 tier', '2026-05-16T09:00:00+07', '2026-05-31T13:00:00+07');

-- === PRODUKSI — production_done ===
insert into public.orders (id, nomor_order, customer_id, customer_nama, customer_telp, order_type, status, deadline, catatan, created_at, updated_at) values
  ('52000008-0000-0000-0000-000000000001', 'INV-20260514-001', '11000000-0000-0000-0000-000000000008', 'Warung Makan Sederhana', '081200000008', 'design_prod', 'production_done', '2026-06-05', 'Spanduk menu 3x1m banner flexi', '2026-05-14T09:00:00+07', '2026-06-05T17:00:00+07'),
  ('52000008-0000-0000-0000-000000000002', 'INV-20260513-001', '11000000-0000-0000-0000-000000000002', 'PT Kreatif Mandiri', '081200000002', 'design_prod', 'production_done', '2026-06-07', 'Plang nama kompleks perumahan', '2026-05-13T09:00:00+07', '2026-06-04T15:00:00+07');

-- === DONE ===
insert into public.orders (id, nomor_order, customer_id, customer_nama, customer_telp, order_type, status, deadline, catatan, created_at, updated_at) values
  ('52000009-0000-0000-0000-000000000001', 'INV-20260510-001', '11000000-0000-0000-0000-000000000004', 'Bengkel Motor Sejahtera', '081200000004', 'design_prod', 'done', '2026-05-30', 'Neon box 80x40 selesai', '2026-05-10T09:00:00+07', '2026-05-29T16:00:00+07'),
  ('52000009-0000-0000-0000-000000000002', 'INV-20260508-001', '11000000-0000-0000-0000-000000000005', 'Apotek Sehat Prima', '081200000005', 'design_prod', 'done', '2026-05-28', 'Papan petunjuk ruangan 4 pcs', '2026-05-08T09:00:00+07', '2026-05-27T14:00:00+07'),
  ('52000009-0000-0000-0000-000000000003', 'INV-20260505-001', '11000000-0000-0000-0000-000000000006', 'Klinik Gigi Senyum Indah', '081200000006', 'direct', 'done', '2026-05-25', 'Stiker kaca frosted', '2026-05-05T09:00:00+07', '2026-05-24T13:00:00+07'),
  ('52000009-0000-0000-0000-000000000004', 'INV-20260501-001', '11000000-0000-0000-0000-000000000007', 'UD Sukses Jaya', '081200000007', 'design_prod', 'done', '2026-05-20', 'Spanduk grand opening', '2026-05-01T09:00:00+07', '2026-05-19T17:00:00+07');

-- === CANCELLED ===
insert into public.orders (id, nomor_order, customer_id, customer_nama, customer_telp, order_type, status, deadline, catatan, created_at, updated_at) values
  ('52000010-0000-0000-0000-000000000001', 'INV-20260515-001', '11000000-0000-0000-0000-000000000003', 'Toko Baju Fashion Jakarta', '081200000003', 'design_prod', 'cancelled', '2026-06-01', 'Dibatalkan budget dipotong', '2026-05-15T09:00:00+07', '2026-05-20T10:00:00+07');

-- ORDER ITEMS
insert into public.order_items (order_id, tipe, nama, qty, satuan, harga_satuan, hpp) values
  ('52000001-0000-0000-0000-000000000001', 'produk',   'Neon Box 80x40',            1,  'pcs', 2800000, 1400000),
  ('52000001-0000-0000-0000-000000000002', 'produk',   'Backdrop Foto 3x2m',        1,  'pcs', 1500000,  700000),
  ('52000001-0000-0000-0000-000000000003', 'material', 'Cetak Stiker Vinyl',        50, 'pcs',   15000,    8000),
  ('52000002-0000-0000-0000-000000000001', 'produk',   'Plang LED Bengkel',         1,  'pcs', 3200000, 1600000),
  ('52000002-0000-0000-0000-000000000002', 'produk',   'Papan Nama Double Face',    1,  'pcs', 2400000, 1200000),
  ('52000002-0000-0000-0000-000000000003', 'produk',   'Huruf Timbul Stainless',    1,  'set', 5500000, 2800000),
  ('52000003-0000-0000-0000-000000000001', 'produk',   'LED Box Plang Toko',        1,  'pcs', 3800000, 1900000),
  ('52000003-0000-0000-0000-000000000002', 'produk',   'Roll Banner 60x160',        2,  'pcs',  450000,  200000),
  ('52000004-0000-0000-0000-000000000001', 'produk',   'Spanduk Menu 3x1m',         1,  'pcs',  350000,  150000),
  ('52000005-0000-0000-0000-000000000001', 'produk',   'Neon Sign Script Outdoor',  1,  'pcs', 4500000, 2200000),
  ('52000005-0000-0000-0000-000000000002', 'material', 'Stiker Cutting Vinyl',      1,  'm²',   280000,  120000),
  ('52000006-0000-0000-0000-000000000001', 'produk',   'Neon Box Apotek 120x60',    1,  'pcs', 3200000, 1600000),
  ('52000006-0000-0000-0000-000000000002', 'produk',   'Signage Akrilik Cermin',    1,  'pcs', 1800000,  900000),
  ('52000007-0000-0000-0000-000000000001', 'produk',   'Huruf Timbul SS304',        1,  'set', 6500000, 3200000),
  ('52000007-0000-0000-0000-000000000002', 'produk',   'Billboard Mini 200x100',    1,  'pcs', 4200000, 2100000),
  ('52000007-0000-0000-0000-000000000003', 'produk',   'Display Stand Akrilik',     3,  'pcs',  750000,  350000),
  ('52000008-0000-0000-0000-000000000001', 'produk',   'Spanduk Banner Flexi 3x1',  1,  'pcs',  350000,  140000),
  ('52000008-0000-0000-0000-000000000002', 'produk',   'Plang Nama Kompleks',       1,  'pcs', 5200000, 2600000),
  ('52000009-0000-0000-0000-000000000001', 'produk',   'Neon Box 80x40',            1,  'pcs', 2800000, 1400000),
  ('52000009-0000-0000-0000-000000000002', 'produk',   'Papan Petunjuk Ruangan',    4,  'pcs',  650000,  300000),
  ('52000009-0000-0000-0000-000000000003', 'material', 'Stiker Kaca Frosted',       2,  'm²',   180000,   85000),
  ('52000009-0000-0000-0000-000000000004', 'produk',   'Spanduk Grand Opening',     2,  'pcs',  420000,  180000),
  ('52000010-0000-0000-0000-000000000001', 'produk',   'Neon Box 100x50',           1,  'pcs', 3000000, 1500000);

-- PAYMENTS
insert into public.order_payments (order_id, tipe, nominal, tanggal, catatan, created_at) values
  ('52000001-0000-0000-0000-000000000001', 'dp',        1400000, '2026-06-01T10:00:00+07', 'DP 50%',    '2026-06-01T10:00:00+07'),
  ('52000001-0000-0000-0000-000000000002', 'dp',         750000, '2026-06-02T11:00:00+07', 'DP 50%',    '2026-06-02T11:00:00+07'),
  ('52000002-0000-0000-0000-000000000001', 'dp',        1600000, '2026-05-30T10:00:00+07', 'DP 50%',    '2026-05-30T10:00:00+07'),
  ('52000002-0000-0000-0000-000000000002', 'dp',        1200000, '2026-05-29T10:00:00+07', 'DP 50%',    '2026-05-29T10:00:00+07'),
  ('52000006-0000-0000-0000-000000000001', 'dp',        1600000, '2026-05-20T10:00:00+07', 'DP 50%',    '2026-05-20T10:00:00+07'),
  ('52000007-0000-0000-0000-000000000001', 'dp',        3000000, '2026-05-18T10:00:00+07', 'DP 50%',    '2026-05-18T10:00:00+07'),
  ('52000007-0000-0000-0000-000000000002', 'dp',        2100000, '2026-05-17T10:00:00+07', 'DP 50%',    '2026-05-17T10:00:00+07'),
  ('52000008-0000-0000-0000-000000000001', 'dp',         175000, '2026-05-14T10:00:00+07', 'DP 50%',    '2026-05-14T10:00:00+07'),
  ('52000008-0000-0000-0000-000000000002', 'dp',        2600000, '2026-05-13T10:00:00+07', 'DP 50%',    '2026-05-13T10:00:00+07'),
  ('52000009-0000-0000-0000-000000000001', 'dp',        1400000, '2026-05-10T10:00:00+07', 'DP 50%',    '2026-05-10T10:00:00+07'),
  ('52000009-0000-0000-0000-000000000001', 'pelunasan', 1400000, '2026-05-29T14:00:00+07', 'Pelunasan', '2026-05-29T14:00:00+07'),
  ('52000009-0000-0000-0000-000000000002', 'lunas',     2600000, '2026-05-27T14:00:00+07', 'Lunas',     '2026-05-27T14:00:00+07'),
  ('52000009-0000-0000-0000-000000000003', 'lunas',      360000, '2026-05-24T14:00:00+07', 'Lunas',     '2026-05-24T14:00:00+07'),
  ('52000009-0000-0000-0000-000000000004', 'dp',         840000, '2026-05-01T10:00:00+07', 'DP 50%',    '2026-05-01T10:00:00+07'),
  ('52000009-0000-0000-0000-000000000004', 'pelunasan',  840000, '2026-05-19T14:00:00+07', 'Pelunasan', '2026-05-19T14:00:00+07');

-- INFLOW Juni 2026 (dashboard bulan ini)
insert into public.inflow (tanggal, nominal, keterangan, account_id, ref_id, created_at) values
  ('2026-06-01T10:00:00+07', 1400000, 'DP - INV-20260601-001', '40000000-0000-0000-0000-000000000002', '52000001-0000-0000-0000-000000000001', '2026-06-01T10:00:00+07'),
  ('2026-06-02T11:00:00+07',  750000, 'DP - INV-20260602-001', '40000000-0000-0000-0000-000000000002', '52000001-0000-0000-0000-000000000002', '2026-06-02T11:00:00+07'),
  ('2026-06-04T09:00:00+07',  850000, 'Pemasukan lain-lain',   '40000000-0000-0000-0000-000000000001', null, '2026-06-04T09:00:00+07'),
  ('2026-06-05T14:00:00+07', 2800000, 'Pelunasan banner walk-in', '40000000-0000-0000-0000-000000000001', null, '2026-06-05T14:00:00+07');

-- OUTFLOW Juni 2026
insert into public.outflow (tanggal, nominal, keterangan, kategori, account_id, created_at) values
  ('2026-06-02T09:00:00+07', 350000, 'Beli lem dan aksesori produksi', 'pembelian_bahan_baku', '40000000-0000-0000-0000-000000000001', '2026-06-02T09:00:00+07'),
  ('2026-06-03T13:00:00+07', 200000, 'Bensin operasional',             null,                   '40000000-0000-0000-0000-000000000001', '2026-06-03T13:00:00+07'),
  ('2026-06-05T10:00:00+07', 450000, 'Beli vinyl Oracal restock',      'pembelian_bahan_baku', '40000000-0000-0000-0000-000000000002', '2026-06-05T10:00:00+07');


-- â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
-- JOURNAL ENTRIES + LINES (data demo double-entry COA)
-- UUID prefix 6e: journal_entries | 6e11: journal_lines
-- COA id via subquery (kode) agar tidak hardcode UUID migration
-- â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

INSERT INTO public.journal_entries (id, nomor, tanggal, memo, source_type, created_at) VALUES
  -- Maret 2026
  ('6e000000-0000-0000-0000-000000000001','JE-202603-001','2026-03-10','Lunas INV-AUDIT-2026-03-MAT-001 (Kas Kecil)','order_payment','2026-03-10T10:05:00+07:00'),
  ('6e000000-0000-0000-0000-000000000002','JE-202603-002','2026-03-15','Lunas INV-AUDIT-2026-03-PROD-001 (Bank BCA)','order_payment','2026-03-15T16:10:00+07:00'),
  ('6e000000-0000-0000-0000-000000000003','JE-202603-003','2026-03-20','DP INV-AUDIT-2026-03-DP-001 (Bank BCA)','order_payment','2026-03-20T09:30:00+07:00'),
  ('6e000000-0000-0000-0000-000000000004','JE-202603-004','2026-03-28','Biaya operasional Maret','manual','2026-03-28T13:00:00+07:00'),
  ('6e000000-0000-0000-0000-000000000005','JE-202603-005','2026-03-31','HPP penjualan selesai Maret','order_done','2026-03-31T17:00:00+07:00'),
  -- April 2026
  ('6e000000-0000-0000-0000-000000000006','JE-202604-001','2026-04-10','Lunas INV-AUDIT-2026-04-MAT-001 (Kas Kecil)','order_payment','2026-04-10T10:05:00+07:00'),
  ('6e000000-0000-0000-0000-000000000007','JE-202604-002','2026-04-15','Lunas INV-AUDIT-2026-04-PROD-001 (Bank BCA)','order_payment','2026-04-15T16:10:00+07:00'),
  ('6e000000-0000-0000-0000-000000000008','JE-202604-003','2026-04-20','DP INV-AUDIT-2026-04-DP-001 (Bank BCA)','order_payment','2026-04-20T09:30:00+07:00'),
  ('6e000000-0000-0000-0000-000000000009','JE-202604-004','2026-04-28','Biaya operasional April','manual','2026-04-28T13:00:00+07:00'),
  ('6e000000-0000-0000-0000-000000000010','JE-202604-005','2026-04-30','HPP penjualan selesai April','order_done','2026-04-30T17:00:00+07:00'),
  -- Mei 2026
  ('6e000000-0000-0000-0000-000000000011','JE-202605-001','2026-05-10','Lunas INV-AUDIT-2026-05-MAT-001 (Kas Kecil)','order_payment','2026-05-10T10:05:00+07:00'),
  ('6e000000-0000-0000-0000-000000000012','JE-202605-002','2026-05-10','DP ORD-DUMMY-001 (Bank BCA)','order_payment','2026-05-10T10:00:00+07:00'),
  ('6e000000-0000-0000-0000-000000000013','JE-202605-003','2026-05-14','Lunas ORD-DUMMY-003 (Kas Kecil)','order_payment','2026-05-14T16:30:00+07:00'),
  ('6e000000-0000-0000-0000-000000000014','JE-202605-004','2026-05-15','Lunas INV-AUDIT-2026-05-PROD-001 (Bank BCA)','order_payment','2026-05-15T16:10:00+07:00'),
  ('6e000000-0000-0000-0000-000000000015','JE-202605-005','2026-05-18','Pelunasan ORD-DUMMY-001 (Bank BCA)','order_payment','2026-05-18T15:00:00+07:00'),
  ('6e000000-0000-0000-0000-000000000016','JE-202605-006','2026-05-20','DP INV-AUDIT-2026-05-DP-001 (Bank BCA)','order_payment','2026-05-20T09:30:00+07:00'),
  ('6e000000-0000-0000-0000-000000000017','JE-202605-007','2026-05-21','Pemasukan lain-lain (Kas Kecil)','manual','2026-05-21T09:00:00+07:00'),
  ('6e000000-0000-0000-0000-000000000018','JE-202605-008','2026-05-22','DP ORD-DUMMY-002 (Kas Kecil)','order_payment','2026-05-22T11:00:00+07:00'),
  ('6e000000-0000-0000-0000-000000000019','JE-202605-009','2026-05-23','Biaya operasional (Kas Kecil)','manual','2026-05-23T18:00:00+07:00'),
  ('6e000000-0000-0000-0000-000000000020','JE-202605-010','2026-05-24','Biaya operasional audit (Kas Kecil)','manual','2026-05-24T13:00:00+07:00'),
  ('6e000000-0000-0000-0000-000000000021','JE-202605-011','2026-05-31','HPP penjualan selesai Mei','order_done','2026-05-31T17:00:00+07:00'),
  -- Juni 2026
  ('6e000000-0000-0000-0000-000000000022','JE-202606-001','2026-06-01','DP INV-20260601-001 (Bank BCA)','order_payment','2026-06-01T10:00:00+07:00'),
  ('6e000000-0000-0000-0000-000000000023','JE-202606-002','2026-06-02','DP INV-20260602-001 (Bank BCA)','order_payment','2026-06-02T11:00:00+07:00'),
  ('6e000000-0000-0000-0000-000000000024','JE-202606-003','2026-06-03','Bensin operasional Juni (Kas Kecil)','manual','2026-06-03T13:00:00+07:00'),
  ('6e000000-0000-0000-0000-000000000025','JE-202606-004','2026-06-04','Pemasukan lain-lain (Kas Kecil)','manual','2026-06-04T09:00:00+07:00'),
  ('6e000000-0000-0000-0000-000000000026','JE-202606-005','2026-06-05','Pelunasan banner walk-in (Kas Kecil)','order_payment','2026-06-05T14:00:00+07:00');

INSERT INTO public.journal_lines (id, journal_entry_id, coa_id, debit, kredit) VALUES
  -- JE-202603-001: Lunas MAT-001 34.200
  ('6e110000-0000-0000-0000-000000000001','6e000000-0000-0000-0000-000000000001',(SELECT id FROM chart_of_accounts WHERE kode='1-1101'),34200,0),
  ('6e110000-0000-0000-0000-000000000002','6e000000-0000-0000-0000-000000000001',(SELECT id FROM chart_of_accounts WHERE kode='4-1001'),0,34200),
  -- JE-202603-002: Lunas PROD-001 3.5jt
  ('6e110000-0000-0000-0000-000000000003','6e000000-0000-0000-0000-000000000002',(SELECT id FROM chart_of_accounts WHERE kode='1-1102'),3500000,0),
  ('6e110000-0000-0000-0000-000000000004','6e000000-0000-0000-0000-000000000002',(SELECT id FROM chart_of_accounts WHERE kode='4-1002'),0,3500000),
  -- JE-202603-003: DP DP-001 500rb
  ('6e110000-0000-0000-0000-000000000005','6e000000-0000-0000-0000-000000000003',(SELECT id FROM chart_of_accounts WHERE kode='1-1102'),500000,0),
  ('6e110000-0000-0000-0000-000000000006','6e000000-0000-0000-0000-000000000003',(SELECT id FROM chart_of_accounts WHERE kode='4-1002'),0,500000),
  -- JE-202603-004: Operasional 120rb
  ('6e110000-0000-0000-0000-000000000007','6e000000-0000-0000-0000-000000000004',(SELECT id FROM chart_of_accounts WHERE kode='5-3004'),120000,0),
  ('6e110000-0000-0000-0000-000000000008','6e000000-0000-0000-0000-000000000004',(SELECT id FROM chart_of_accounts WHERE kode='1-1101'),0,120000),
  -- JE-202603-005: HPP Maret 1.824.300
  ('6e110000-0000-0000-0000-000000000009','6e000000-0000-0000-0000-000000000005',(SELECT id FROM chart_of_accounts WHERE kode='5-1001'),1824300,0),
  ('6e110000-0000-0000-0000-000000000010','6e000000-0000-0000-0000-000000000005',(SELECT id FROM chart_of_accounts WHERE kode='1-1102'),0,1824300),
  -- JE-202604-001: Lunas MAT-001 60.800
  ('6e110000-0000-0000-0000-000000000011','6e000000-0000-0000-0000-000000000006',(SELECT id FROM chart_of_accounts WHERE kode='1-1101'),60800,0),
  ('6e110000-0000-0000-0000-000000000012','6e000000-0000-0000-0000-000000000006',(SELECT id FROM chart_of_accounts WHERE kode='4-1001'),0,60800),
  -- JE-202604-002: Lunas PROD-001 7jt
  ('6e110000-0000-0000-0000-000000000013','6e000000-0000-0000-0000-000000000007',(SELECT id FROM chart_of_accounts WHERE kode='1-1102'),7000000,0),
  ('6e110000-0000-0000-0000-000000000014','6e000000-0000-0000-0000-000000000007',(SELECT id FROM chart_of_accounts WHERE kode='4-1002'),0,7000000),
  -- JE-202604-003: DP DP-001 750rb
  ('6e110000-0000-0000-0000-000000000015','6e000000-0000-0000-0000-000000000008',(SELECT id FROM chart_of_accounts WHERE kode='1-1102'),750000,0),
  ('6e110000-0000-0000-0000-000000000016','6e000000-0000-0000-0000-000000000008',(SELECT id FROM chart_of_accounts WHERE kode='4-1002'),0,750000),
  -- JE-202604-004: Operasional 150rb
  ('6e110000-0000-0000-0000-000000000017','6e000000-0000-0000-0000-000000000009',(SELECT id FROM chart_of_accounts WHERE kode='5-3004'),150000,0),
  ('6e110000-0000-0000-0000-000000000018','6e000000-0000-0000-0000-000000000009',(SELECT id FROM chart_of_accounts WHERE kode='1-1101'),0,150000),
  -- JE-202604-005: HPP April 3.643.200
  ('6e110000-0000-0000-0000-000000000019','6e000000-0000-0000-0000-000000000010',(SELECT id FROM chart_of_accounts WHERE kode='5-1001'),3643200,0),
  ('6e110000-0000-0000-0000-000000000020','6e000000-0000-0000-0000-000000000010',(SELECT id FROM chart_of_accounts WHERE kode='1-1102'),0,3643200),
  -- JE-202605-001: Lunas MAT-001 95rb
  ('6e110000-0000-0000-0000-000000000021','6e000000-0000-0000-0000-000000000011',(SELECT id FROM chart_of_accounts WHERE kode='1-1101'),95000,0),
  ('6e110000-0000-0000-0000-000000000022','6e000000-0000-0000-0000-000000000011',(SELECT id FROM chart_of_accounts WHERE kode='4-1001'),0,95000),
  -- JE-202605-002: DP ORD-DUMMY-001 1.5jt
  ('6e110000-0000-0000-0000-000000000023','6e000000-0000-0000-0000-000000000012',(SELECT id FROM chart_of_accounts WHERE kode='1-1102'),1500000,0),
  ('6e110000-0000-0000-0000-000000000024','6e000000-0000-0000-0000-000000000012',(SELECT id FROM chart_of_accounts WHERE kode='4-1002'),0,1500000),
  -- JE-202605-003: Lunas ORD-DUMMY-003 810rb
  ('6e110000-0000-0000-0000-000000000025','6e000000-0000-0000-0000-000000000013',(SELECT id FROM chart_of_accounts WHERE kode='1-1101'),810000,0),
  ('6e110000-0000-0000-0000-000000000026','6e000000-0000-0000-0000-000000000013',(SELECT id FROM chart_of_accounts WHERE kode='4-1001'),0,810000),
  -- JE-202605-004: Lunas PROD-001 3.5jt
  ('6e110000-0000-0000-0000-000000000027','6e000000-0000-0000-0000-000000000014',(SELECT id FROM chart_of_accounts WHERE kode='1-1102'),3500000,0),
  ('6e110000-0000-0000-0000-000000000028','6e000000-0000-0000-0000-000000000014',(SELECT id FROM chart_of_accounts WHERE kode='4-1002'),0,3500000),
  -- JE-202605-005: Pelunasan ORD-DUMMY-001 2jt
  ('6e110000-0000-0000-0000-000000000029','6e000000-0000-0000-0000-000000000015',(SELECT id FROM chart_of_accounts WHERE kode='1-1102'),2000000,0),
  ('6e110000-0000-0000-0000-000000000030','6e000000-0000-0000-0000-000000000015',(SELECT id FROM chart_of_accounts WHERE kode='4-1002'),0,2000000),
  -- JE-202605-006: DP DP-001 1jt
  ('6e110000-0000-0000-0000-000000000031','6e000000-0000-0000-0000-000000000016',(SELECT id FROM chart_of_accounts WHERE kode='1-1102'),1000000,0),
  ('6e110000-0000-0000-0000-000000000032','6e000000-0000-0000-0000-000000000016',(SELECT id FROM chart_of_accounts WHERE kode='4-1002'),0,1000000),
  -- JE-202605-007: Pemasukan lain 250rb
  ('6e110000-0000-0000-0000-000000000033','6e000000-0000-0000-0000-000000000017',(SELECT id FROM chart_of_accounts WHERE kode='1-1101'),250000,0),
  ('6e110000-0000-0000-0000-000000000034','6e000000-0000-0000-0000-000000000017',(SELECT id FROM chart_of_accounts WHERE kode='4-9001'),0,250000),
  -- JE-202605-008: DP ORD-DUMMY-002 1jt
  ('6e110000-0000-0000-0000-000000000035','6e000000-0000-0000-0000-000000000018',(SELECT id FROM chart_of_accounts WHERE kode='1-1101'),1000000,0),
  ('6e110000-0000-0000-0000-000000000036','6e000000-0000-0000-0000-000000000018',(SELECT id FROM chart_of_accounts WHERE kode='4-1001'),0,1000000),
  -- JE-202605-009: Operasional dummy 175rb
  ('6e110000-0000-0000-0000-000000000037','6e000000-0000-0000-0000-000000000019',(SELECT id FROM chart_of_accounts WHERE kode='5-3004'),175000,0),
  ('6e110000-0000-0000-0000-000000000038','6e000000-0000-0000-0000-000000000019',(SELECT id FROM chart_of_accounts WHERE kode='1-1101'),0,175000),
  -- JE-202605-010: Operasional audit 180rb
  ('6e110000-0000-0000-0000-000000000039','6e000000-0000-0000-0000-000000000020',(SELECT id FROM chart_of_accounts WHERE kode='5-3004'),180000,0),
  ('6e110000-0000-0000-0000-000000000040','6e000000-0000-0000-0000-000000000020',(SELECT id FROM chart_of_accounts WHERE kode='1-1101'),0,180000),
  -- JE-202605-011: HPP Mei 4.997.500
  ('6e110000-0000-0000-0000-000000000041','6e000000-0000-0000-0000-000000000021',(SELECT id FROM chart_of_accounts WHERE kode='5-1001'),4997500,0),
  ('6e110000-0000-0000-0000-000000000042','6e000000-0000-0000-0000-000000000021',(SELECT id FROM chart_of_accounts WHERE kode='1-1102'),0,4997500),
  -- JE-202606-001: DP INV-20260601 1.4jt
  ('6e110000-0000-0000-0000-000000000043','6e000000-0000-0000-0000-000000000022',(SELECT id FROM chart_of_accounts WHERE kode='1-1102'),1400000,0),
  ('6e110000-0000-0000-0000-000000000044','6e000000-0000-0000-0000-000000000022',(SELECT id FROM chart_of_accounts WHERE kode='4-1002'),0,1400000),
  -- JE-202606-002: DP INV-20260602 750rb
  ('6e110000-0000-0000-0000-000000000045','6e000000-0000-0000-0000-000000000023',(SELECT id FROM chart_of_accounts WHERE kode='1-1102'),750000,0),
  ('6e110000-0000-0000-0000-000000000046','6e000000-0000-0000-0000-000000000023',(SELECT id FROM chart_of_accounts WHERE kode='4-1002'),0,750000),
  -- JE-202606-003: Bensin 200rb
  ('6e110000-0000-0000-0000-000000000047','6e000000-0000-0000-0000-000000000024',(SELECT id FROM chart_of_accounts WHERE kode='5-3004'),200000,0),
  ('6e110000-0000-0000-0000-000000000048','6e000000-0000-0000-0000-000000000024',(SELECT id FROM chart_of_accounts WHERE kode='1-1101'),0,200000),
  -- JE-202606-004: Pemasukan lain 850rb
  ('6e110000-0000-0000-0000-000000000049','6e000000-0000-0000-0000-000000000025',(SELECT id FROM chart_of_accounts WHERE kode='1-1101'),850000,0),
  ('6e110000-0000-0000-0000-000000000050','6e000000-0000-0000-0000-000000000025',(SELECT id FROM chart_of_accounts WHERE kode='4-9001'),0,850000),
  -- JE-202606-005: Pelunasan banner 2.8jt
  ('6e110000-0000-0000-0000-000000000051','6e000000-0000-0000-0000-000000000026',(SELECT id FROM chart_of_accounts WHERE kode='1-1101'),2800000,0),
  ('6e110000-0000-0000-0000-000000000052','6e000000-0000-0000-0000-000000000026',(SELECT id FROM chart_of_accounts WHERE kode='4-1001'),0,2800000);

