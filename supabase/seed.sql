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
  ('00000000-0000-0000-0000-000000000002', 'cs', '["dashboard","penjualan","timeline","pelanggan","keuangan","produk","calc","settings"]'::jsonb, true)
on conflict (nama) do update set
  permissions = excluded.permissions,
  is_system = excluded.is_system;

insert into public.app_users (id, email, nama, role, role_id, role_permissions, active) values
  (
    '90000000-0000-0000-0000-000000000001',
    'admin@local.test',
    'Admin Local',
    'admin',
    '00000000-0000-0000-0000-000000000001',
    '["all"]'::jsonb,
    true
  )
on conflict (id) do update set
  email = excluded.email,
  nama = excluded.nama,
  role = excluded.role,
  role_id = excluded.role_id,
  role_permissions = excluded.role_permissions,
  active = excluded.active,
  updated_at = now();

insert into public.customers (id, nama, telp) values
  ('10000000-0000-0000-0000-000000000001', 'PT Dummy Maju', '081111111111'),
  ('10000000-0000-0000-0000-000000000002', 'CV Test Signage', '082222222222');

insert into public.suppliers (id, nama, telp) values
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

insert into public.settings (id, margin, pembulatan, margin_1, margin_2, margin_3, neon_font_divisors) values
  (1, 20, 1, 30, 40, 50, '{"Sacramento":2,"GreatVibes":2,"Poppins":2}'::jsonb)
on conflict (id) do update set
  margin = excluded.margin,
  pembulatan = excluded.pembulatan,
  margin_1 = excluded.margin_1,
  margin_2 = excluded.margin_2,
  margin_3 = excluded.margin_3,
  neon_font_divisors = excluded.neon_font_divisors;

insert into public.materials (id, nama, supplier, jenis, unit, vol_1, unit_1, vol_2, unit_2, stok_qty, stok_min, harga_beli, harga_jual) values
  ('30000000-0000-0000-0000-000000000001', 'Akrilik Susu 3mm', 'Supplier Akrilik Dummy', 'Akrilik', 'lembar', 10000, 'cm²', null, null, 12, 3, 175000, 175000),
  ('30000000-0000-0000-0000-000000000002', 'LED Strip 12V', 'Supplier LED Dummy', 'Elektrikal', 'meter', 100, 'cm¹', null, null, 80, 10, 18000, 18000),
  ('30000000-0000-0000-0000-000000000003', 'Adaptor 12V 5A', 'Supplier LED Dummy', 'Elektrikal', 'pcs', null, null, null, null, 15, 5, 65000, 65000);

insert into public.templates (id, nama, lebar, tinggi, jumlah_pcs, satuan, items) values
  ('32000000-0000-0000-0000-000000000001', 'Template Neonbox Dummy', 100, 60, 1, 'cm²', '[]'::jsonb);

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

insert into public.product_variants (id, product_id, nama, harga_delta, urutan) values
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
  ('50000000-0000-0000-0000-000000000003', 'material', 'Akrilik Susu 3mm', 2, 'lembar', 450000, null, 175000, '30000000-0000-0000-0000-000000000001');

update public.products
set items = '[{"material_id":"30000000-0000-0000-0000-000000000001","nama":"Akrilik Susu 3mm","qty":6000,"satuan":"cmÂ²","snap_prop":105000,"snap_beli":175000},{"material_id":"30000000-0000-0000-0000-000000000002","nama":"LED Strip 12V","qty":3,"satuan":"meter","snap_prop":54000,"snap_beli":54000}]'::jsonb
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
insert into public.customers (id, nama, telp) values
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
  ('a0010001-0000-4000-8000-000000000001', 'material', 'Akrilik Susu 3mm', '30000000-0000-0000-0000-000000000001', 900, 'cmÂ²', 30, 30, 1, 38, 175000, null, null),
  ('a0010001-0000-4000-8000-000000000002', 'produk', 'Neon Box Dummy 100x60', '33000000-0000-0000-0000-000000000001', 1, 'pcs', 100, 60, 1, 3500000, 1800000, null, null),
  ('a0010001-0000-4000-8000-000000000003', 'produk', 'Neon Box Dummy 100x60', '33000000-0000-0000-0000-000000000001', 1, 'pcs', 100, 60, 1, 3500000, 1800000, null, null),
  ('a0010002-0000-4000-8000-000000000001', 'material', 'Akrilik Susu 3mm', '30000000-0000-0000-0000-000000000001', 1600, 'cmÂ²', 40, 40, 1, 38, 175000, null, null),
  ('a0010002-0000-4000-8000-000000000002', 'produk', 'Neon Box Dummy 100x60', '33000000-0000-0000-0000-000000000001', 2, 'pcs', 100, 60, 2, 3500000, 1800000, null, null),
  ('a0010002-0000-4000-8000-000000000003', 'produk', 'Neon Box Dummy 100x60', '33000000-0000-0000-0000-000000000001', 1, 'pcs', 100, 60, 1, 3500000, 1800000, null, null),
  ('a0010003-0000-4000-8000-000000000001', 'material', 'Akrilik Susu 3mm', '30000000-0000-0000-0000-000000000001', 2500, 'cmÂ²', 50, 50, 1, 38, 175000, null, null),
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
  ('b0010001-0000-4000-8000-000000000001', 'PO-AUDIT-2026-03-CASH-001', '20000000-0000-0000-0000-000000000001', 'cash', 'done', 700000, 'Audit PO cash Akrilik', '2026-03-05T09:00:00+07', '2026-03-05T10:00:00+07'),
  ('b0010001-0000-4000-8000-000000000002', 'PO-AUDIT-2026-03-CREDIT-001', '20000000-0000-0000-0000-000000000002', 'credit', 'confirmed', 540000, 'Audit PO credit LED', '2026-03-06T09:00:00+07', '2026-03-06T10:00:00+07'),
  ('b0010002-0000-4000-8000-000000000001', 'PO-AUDIT-2026-04-CASH-001', '20000000-0000-0000-0000-000000000001', 'cash', 'done', 875000, 'Audit PO cash Akrilik', '2026-04-05T09:00:00+07', '2026-04-05T10:00:00+07'),
  ('b0010002-0000-4000-8000-000000000002', 'PO-AUDIT-2026-04-CREDIT-001', '20000000-0000-0000-0000-000000000002', 'credit', 'confirmed', 720000, 'Audit PO credit LED', '2026-04-06T09:00:00+07', '2026-04-06T10:00:00+07'),
  ('b0010003-0000-4000-8000-000000000001', 'PO-AUDIT-2026-05-CASH-001', '20000000-0000-0000-0000-000000000001', 'cash', 'done', 525000, 'Audit PO cash Akrilik', '2026-05-05T09:00:00+07', '2026-05-05T10:00:00+07'),
  ('b0010003-0000-4000-8000-000000000002', 'PO-AUDIT-2026-05-CREDIT-001', '20000000-0000-0000-0000-000000000002', 'credit', 'done', 520000, 'Audit PO credit Adaptor lunas', '2026-05-06T09:00:00+07', '2026-05-06T10:00:00+07');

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
