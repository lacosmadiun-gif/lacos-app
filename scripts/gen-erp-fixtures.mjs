// Synthetic fixture generator for the Lacos ERP Playwright smoke harness.
//
// Builds a small, balanced synthetic ledger (Jun–Oct 2026) plus orders / items /
// payments / products / materials, then runs the REAL worker finance handler
// (worker/modules/finance/handler.ts, via Node type stripping) against an
// in-memory PostgREST emulator. Every finance fixture is therefore the literal
// return value of the worker code paths — shapes and arithmetic are not
// hand-written. /products and /materials mirror worker/index.js handleProducts /
// handleMaterials (raw rows / supplier mapping).
//
// NO network, NO database.
//
//   node --no-warnings scripts/gen-erp-fixtures.mjs
//
// Butuh Node >= 22.6 (type stripping untuk worker/*.ts). Menulis
// frontend/tools/fixtures/erp-finance.json — jalankan ulang kalau bentuk respons
// worker/modules/finance/* atau handler produk/material berubah, lalu jalankan
// frontend/tools/check-erp.mjs. Berhenti dengan error kalau ada jurnal tak seimbang.
import { register } from 'node:module';
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
register('./ts-resolve-hooks.mjs', import.meta.url);

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = `${REPO}/frontend/tools/fixtures`;

const { createFinanceHandler } = await import(`${REPO}/worker/modules/finance/handler.ts`);
const { createPostgrestEmulator } = await import('./postgrest-emulator.mjs');

// ── helpers ──────────────────────────────────────────────────────────────────
const uid = (prefix8, n) => `${prefix8}-0000-4000-8000-${String(n).padStart(12, '0')}`;
const coaId = (kode) => `c0a00000-0000-4000-8000-${kode.replace('-', '').padStart(12, '0')}`;
const ADMIN_USER = '7e700000-0000-4000-8000-000000000001';
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const ts = (date, time) => `${date}T${time}+00:00`;

// ── Chart of accounts (mirrors supabase/migrations seeds) ────────────────────
// [kode, nama, tipe, normal, urutan, is_system, is_header, parentKode, created_at]
const SEED_AT = '2026-06-11T06:08:25.114+00:00';
const COA_DEF = [
  ['1-0000', 'Aset', 'asset', 'debit', 100, true, true, null],
  ['1-1000', 'Aset Lancar', 'asset', 'debit', 110, false, true, '1-0000'],
  ['1-1100', 'Kas & Setara Kas', 'asset', 'debit', 111, true, true, '1-1000'],
  ['1-1101', 'Kas Kecil', 'asset', 'debit', 112, true, false, '1-1100'],
  ['1-1102', 'Bank BCA', 'asset', 'debit', 113, true, false, '1-1100'],
  ['1-1103', 'Bank BRI', 'asset', 'debit', 114, false, false, '1-1100'],
  ['1-1200', 'Piutang Usaha', 'asset', 'debit', 120, true, false, '1-1000'],
  ['1-1300', 'Persediaan Bahan Baku', 'asset', 'debit', 130, true, false, '1-1000'],
  ['1-1400', 'Kredit Pajak PPh 23', 'asset', 'debit', 140, true, false, '1-1000', '2026-06-14T10:00:00.000+00:00'],
  ['1-1500', 'Piutang Kasbon Karyawan', 'asset', 'debit', 150, false, false, '1-1000', '2026-08-25T13:00:00.000+00:00'],
  ['1-1600', 'Dana ke Project', 'asset', 'debit', 160, false, false, '1-1000', '2026-11-05T02:00:00.000+00:00'],
  ['2-0000', 'Liabilitas', 'liability', 'kredit', 200, true, true, null],
  ['2-1000', 'Liabilitas Lancar', 'liability', 'kredit', 210, false, true, '2-0000'],
  ['2-1001', 'Uang Muka Customer', 'liability', 'kredit', 211, true, false, '2-1000'],
  ['2-1002', 'Hutang Usaha', 'liability', 'kredit', 212, true, false, '2-1000'],
  ['2-1003', 'Hutang PPN', 'liability', 'kredit', 213, true, false, '2-1000', '2026-06-14T10:00:00.000+00:00'],
  ['2-1004', 'Hutang Gaji', 'liability', 'kredit', 214, false, false, '2-1000', '2026-08-25T13:00:00.000+00:00'],
  ['2-2000', 'Hutang Jangka Panjang', 'liability', 'kredit', 220, false, true, '2-0000'],
  ['2-2001', 'Hutang Bank Jatim', 'liability', 'kredit', 221, false, false, '2-2000'],
  ['2-2002', 'Hutang Bank BRI', 'liability', 'kredit', 222, false, false, '2-2000'],
  ['2-2003', 'Hutang Leasing', 'liability', 'kredit', 223, false, false, '2-2000'],
  ['2-2004', 'Hutang BPR Jatim', 'liability', 'kredit', 224, false, false, '2-2000'],
  ['2-2005', 'Hutang Lain-lain', 'liability', 'kredit', 225, false, false, '2-2000'],
  ['3-0000', 'Ekuitas', 'equity', 'kredit', 300, true, true, null],
  ['3-1001', 'Modal Pemilik', 'equity', 'kredit', 310, false, false, '3-0000'],
  ['3-2001', 'Prive', 'equity', 'debit', 320, false, false, '3-0000'],
  ['3-3001', 'Laba Ditahan', 'equity', 'kredit', 330, false, false, '3-0000'],
  ['4-0000', 'Pendapatan', 'revenue', 'kredit', 400, true, true, null],
  ['4-1001', 'Pendapatan Retail', 'revenue', 'kredit', 410, true, false, '4-0000'],
  ['4-1002', 'Pendapatan Project', 'revenue', 'kredit', 420, true, false, '4-0000'],
  ['4-1003', 'Penjualan Produk', 'revenue', 'kredit', 430, true, false, '4-0000', '2026-08-25T00:00:00.000+00:00'],
  ['4-1004', 'Penjualan Bahan', 'revenue', 'kredit', 440, true, false, '4-0000', '2026-08-25T00:00:00.000+00:00'],
  ['4-1005', 'Pendapatan Jasa', 'revenue', 'kredit', 450, true, false, '4-0000', '2026-08-25T00:00:00.000+00:00'],
  ['4-9001', 'Pendapatan Lain-lain', 'revenue', 'kredit', 490, false, false, '4-0000'],
  ['5-0000', 'Beban', 'expense', 'debit', 500, true, true, null],
  ['5-1000', 'Beban Pokok Penjualan', 'expense', 'debit', 510, true, true, '5-0000'],
  ['5-1001', 'HPP Penjualan', 'expense', 'debit', 511, true, false, '5-1000'],
  ['5-1002', 'Biaya Material Lacos', 'expense', 'debit', 512, true, false, '5-1000'],
  ['5-2000', 'Beban Operasional', 'expense', 'debit', 520, false, true, '5-0000'],
  ['5-2001', 'Biaya Tenaga Kerja Harian', 'expense', 'debit', 521, false, false, '5-2000'],
  ['5-2002', 'Biaya Tenaga Kerja Lepas', 'expense', 'debit', 522, false, false, '5-2000'],
  ['5-2003', 'Barang Habis Pakai', 'expense', 'debit', 523, false, false, '5-2000'],
  ['5-2004', 'Biaya Jasa Vendor', 'expense', 'debit', 524, false, false, '5-2000'],
  ['5-3000', 'Beban Overhead', 'expense', 'debit', 530, false, true, '5-0000'],
  ['5-3001', 'Konsumsi & Pengobatan', 'expense', 'debit', 531, false, false, '5-3000'],
  ['5-3002', 'Keperluan Kantor', 'expense', 'debit', 532, false, false, '5-3000'],
  ['5-3003', 'Peralatan & Perlengkapan', 'expense', 'debit', 533, false, false, '5-3000'],
  ['5-3004', 'Biaya BBM, Tol & Parkir', 'expense', 'debit', 534, false, false, '5-3000'],
  ['5-3005', 'Biaya Sewa', 'expense', 'debit', 535, false, false, '5-3000'],
  ['5-3006', 'Listrik & PDAM', 'expense', 'debit', 536, false, false, '5-3000'],
  ['5-3007', 'Biaya Internet', 'expense', 'debit', 537, false, false, '5-3000'],
  ['5-3008', 'Pulsa & Telepon', 'expense', 'debit', 538, false, false, '5-3000'],
  ['5-3009', 'Pemakaian ATK', 'expense', 'debit', 539, false, false, '5-3000'],
  ['5-3010', 'Biaya Komisi', 'expense', 'debit', 540, false, false, '5-3000'],
  ['5-3011', 'Biaya Pengiriman', 'expense', 'debit', 541, false, false, '5-3000'],
  ['5-3012', 'Biaya Iuran & Sumbangan', 'expense', 'debit', 542, false, false, '5-3000'],
  // 20261010143052_closing_harian.sql — lawan jurnal selisih kas closing harian
  ['5-3014', 'Selisih Kas', 'expense', 'debit', 544, true, false, '5-3000', '2026-10-10T08:00:00.000+00:00'],
  ['5-4000', 'Beban SDM', 'expense', 'debit', 550, false, true, '5-0000'],
  ['5-4001', 'Biaya Gaji', 'expense', 'debit', 551, false, false, '5-4000'],
  ['5-4002', 'Tunjangan Hari Raya', 'expense', 'debit', 552, false, false, '5-4000'],
  ['5-5000', 'Beban Pemeliharaan', 'expense', 'debit', 560, false, true, '5-0000'],
  ['5-5001', 'Perawatan Inventaris', 'expense', 'debit', 561, false, false, '5-5000'],
  ['5-5002', 'Perawatan Kantor', 'expense', 'debit', 562, false, false, '5-5000'],
  ['5-5003', 'Perawatan Kendaraan', 'expense', 'debit', 563, false, false, '5-5000'],
  ['5-6000', 'Beban Perizinan', 'expense', 'debit', 570, false, true, '5-0000'],
  ['5-6001', 'Biaya Perizinan & Legalitas', 'expense', 'debit', 571, false, false, '5-6000'],
  ['5-7000', 'Beban Keuangan', 'expense', 'debit', 580, false, true, '5-0000'],
  ['5-7001', 'Admin Bank', 'expense', 'debit', 581, false, false, '5-7000'],
  ['5-7002', 'PPN', 'expense', 'debit', 582, false, false, '5-7000'],
  ['5-7003', 'PPh 23/Final', 'expense', 'debit', 583, false, false, '5-7000'],
  // Requested by the harness brief (CLAUDE.md lists it) — NOT seeded by any migration.
  ['5-9001', 'Beban PPh', 'expense', 'debit', 590, false, false, '5-7000', '2026-06-14T10:00:00.000+00:00'],
  ['5-3013', 'Biaya Langganan Software', 'expense', 'debit', 543, false, false, '5-3000', '2026-10-08T14:08:52.000+00:00'],
  // 20261029062940_cicilan_aset_tetap.sql
  ['1-2000', 'Aset Tetap', 'asset', 'debit', 150, false, true, '1-0000', '2026-10-29T06:00:00.000+00:00'],
  ['1-2001', 'Kendaraan', 'asset', 'debit', 151, false, false, '1-2000', '2026-10-29T06:00:00.000+00:00'],
  ['1-2091', 'Akumulasi Penyusutan Kendaraan', 'asset', 'kredit', 159, false, false, '1-2000', '2026-10-29T06:00:00.000+00:00'],
  ['5-7004', 'Beban Bunga Pinjaman', 'expense', 'debit', 584, false, false, '5-7000', '2026-10-29T06:00:00.000+00:00'],
  ['5-8000', 'Beban Penyusutan', 'expense', 'debit', 590, false, true, '5-0000', '2026-10-29T06:00:00.000+00:00'],
  ['5-8001', 'Beban Penyusutan Kendaraan', 'expense', 'debit', 591, false, false, '5-8000', '2026-10-29T06:00:00.000+00:00'],
];

// ── Kas/bank accounts (`accounts` table) ─────────────────────────────────────
const ACC = {
  kas: { id: uid('acc00000', 1), nama: 'Kas Kecil', tipe: 'kas', saldo_awal: 2500000, created_at: '2026-05-11T08:20:11.402+00:00', coa: '1-1101' },
  bca: { id: uid('acc00000', 2), nama: 'Bank BCA', tipe: 'bank', saldo_awal: 38000000, created_at: '2026-05-11T08:21:40.118+00:00', coa: '1-1102' },
  bri: { id: uid('acc00000', 3), nama: 'Bank BRI', tipe: 'bank', saldo_awal: 12000000, created_at: '2026-05-11T08:22:05.937+00:00', coa: '1-1103' },
};
const linkByCoa = Object.fromEntries(Object.values(ACC).map(a => [a.coa, a.id]));

const chartOfAccounts = COA_DEF.map(([kode, nama, tipe, normal_balance, urutan, is_system, is_header, parent, created_at]) => ({
  id: coaId(kode),
  kode, nama, tipe, normal_balance,
  parent_id: parent ? coaId(parent) : null,
  linked_account_id: linkByCoa[kode] || null,
  urutan, is_system, is_header,
  created_at: created_at || SEED_AT,
}));
const coaByKode = new Map(chartOfAccounts.map(c => [c.kode, c]));

// ── Suppliers & materials ────────────────────────────────────────────────────
const SUP = {
  akrilik: { id: uid('5e500000', 1), nama: 'CV Sinar Akrilik Surabaya' },
  plastik: { id: uid('5e500000', 2), nama: 'UD Plastik Makmur' },
  logam: { id: uid('5e500000', 3), nama: 'UD Logam Jaya Madiun' },
  listrik: { id: uid('5e500000', 4), nama: 'Toko Listrik Terang' },
  grafika: { id: uid('5e500000', 5), nama: 'PT Media Grafika Nusantara' },
};

// DB column order of `materials` (baseline + later ALTERs), then the worker mapping.
function matRow(n, o) {
  return {
    id: uid('a1a00000', n),
    nama: o.nama,
    supplier: null, // deprecated column — overwritten by worker mapping below
    jenis: o.jenis,
    harga_beli: o.harga_beli,
    unit: o.unit,
    vol_1: o.vol_1 ?? null, unit_1: o.unit_1 ?? null,
    vol_2: o.vol_2 ?? null, unit_2: o.unit_2 ?? null,
    created_at: o.created_at,
    stok_qty: o.stok_qty, stok_min: o.stok_min,
    harga_jual: o.harga_jual ?? null, harga_jual_1: o.harga_jual_1 ?? null, harga_jual_2: o.harga_jual_2 ?? null,
    updated_at: o.updated_at,
    kode_material: o.kode_material,
    avg_cost: o.avg_cost ?? null,
    warna: o.warna ?? null,
    _suppliers: o.suppliers || [],
  };
}
const MAT = {
  akrSusu: matRow(1, { nama: 'Akrilik Susu 3mm', jenis: 'Akrilik', harga_beli: 485000, unit: 'lbr', vol_1: 29768, unit_1: 'cm²', created_at: '2026-05-04T03:12:44.000+00:00', updated_at: '2026-10-03T04:10:12.000+00:00', stok_qty: 21, stok_min: 5, harga_jual: 650000, harga_jual_1: 35, kode_material: 'AKR-SUS-3', avg_cost: 478500, warna: 'Putih Solid', suppliers: [[SUP.akrilik, 478500, true], [SUP.plastik, 492000, false]] }),
  akrHitam: matRow(2, { nama: 'Akrilik Hitam 3mm', jenis: 'Akrilik', harga_beli: 495000, unit: 'lbr', vol_1: 29768, unit_1: 'cm²', created_at: '2026-05-04T03:14:02.000+00:00', updated_at: '2026-09-12T02:41:55.000+00:00', stok_qty: 4, stok_min: 3, harga_jual: 665000, harga_jual_1: 36, kode_material: 'AKR-HTM-3', avg_cost: 495000, warna: 'Hitam', suppliers: [[SUP.akrilik, 495000, true]] }),
  akrBening: matRow(3, { nama: 'Akrilik Bening 5mm', jenis: 'Akrilik', harga_beli: 780000, unit: 'lbr', vol_1: 29768, unit_1: 'cm²', created_at: '2026-05-04T03:15:30.000+00:00', updated_at: '2026-10-23T06:02:18.000+00:00', stok_qty: 5, stok_min: 2, harga_jual: 1050000, harga_jual_1: 55, kode_material: 'AKR-BNG-5', avg_cost: 765000, suppliers: [[SUP.akrilik, 765000, true], [SUP.plastik, 790000, false]] }),
  acp: matRow(4, { nama: 'ACP Seven 4mm Silver', jenis: 'ACP', harga_beli: 410000, unit: 'lbr', vol_1: 29768, unit_1: 'cm²', created_at: '2026-05-04T03:20:11.000+00:00', updated_at: '2026-10-19T05:30:40.000+00:00', stok_qty: 11, stok_min: 4, harga_jual: 560000, kode_material: 'ACP-SVN-4', avg_cost: 405000, suppliers: [[SUP.grafika, 405000, true]] }),
  hollow: matRow(5, { nama: 'Hollow Galvanis 2x4', jenis: 'Besi', harga_beli: 78000, unit: 'btg', vol_1: 600, unit_1: 'cm¹', vol_2: 6, unit_2: 'mtr¹', created_at: '2026-05-04T03:25:47.000+00:00', updated_at: '2026-10-07T07:15:03.000+00:00', stok_qty: 58, stok_min: 10, harga_jual: 105000, kode_material: 'BSI-HLW-24', avg_cost: 76500, suppliers: [[SUP.logam, 76500, true]] }),
  ledModul: matRow(6, { nama: 'LED Modul 3 Mata Putih', jenis: 'LED', harga_beli: 70000, unit: 'pak', vol_1: 20, unit_1: 'pcs', created_at: '2026-05-04T03:31:09.000+00:00', updated_at: '2026-10-12T03:48:27.000+00:00', stok_qty: 23, stok_min: 5, harga_jual: 95000, harga_jual_1: 5000, kode_material: 'LED-MDL-3', avg_cost: 68000, suppliers: [[SUP.listrik, 68000, true]] }),
  ledStrip: matRow(7, { nama: 'LED Strip 5050 Putih', jenis: 'LED', harga_beli: 95000, unit: 'roll', vol_1: 500, unit_1: 'cm¹', vol_2: 5, unit_2: 'mtr¹', created_at: '2026-05-04T03:33:51.000+00:00', updated_at: '2026-08-02T04:20:00.000+00:00', stok_qty: 6, stok_min: 2, harga_jual: 135000, harga_jual_2: 30000, kode_material: 'LED-STR-5050', avg_cost: 95000, suppliers: [[SUP.listrik, 95000, true]] }),
  neonFlex: matRow(8, { nama: 'Neon Flex 12V Putih', jenis: 'LED', harga_beli: 1250000, unit: 'roll', vol_1: 5000, unit_1: 'cm¹', vol_2: 50, unit_2: 'mtr¹', created_at: '2026-05-18T07:02:33.000+00:00', updated_at: '2026-10-23T06:02:18.000+00:00', stok_qty: 3, stok_min: 1, harga_jual: 1650000, harga_jual_2: 45000, kode_material: 'LED-NFX-12', avg_cost: 1225000, suppliers: [[SUP.listrik, 1225000, true], [SUP.akrilik, 1260000, false]] }),
  psu: matRow(9, { nama: 'Power Supply 12V 10A', jenis: 'Elektrikal', harga_beli: 85000, unit: 'pcs', created_at: '2026-05-04T03:36:18.000+00:00', updated_at: '2026-10-12T03:48:27.000+00:00', stok_qty: 14, stok_min: 5, harga_jual: 125000, kode_material: 'ELK-PSU-10A', avg_cost: 82000, suppliers: [[SUP.listrik, 82000, true]] }),
  stiker: matRow(10, { nama: 'Stiker Vinyl Oracal 651 Putih', jenis: 'Stiker', harga_beli: 1450000, unit: 'roll', vol_1: 630000, unit_1: 'cm²', created_at: '2026-05-04T03:40:02.000+00:00', updated_at: '2026-10-19T05:30:40.000+00:00', stok_qty: 3, stok_min: 1, harga_jual: 1900000, harga_jual_1: 4, kode_material: 'STK-ORC-651', avg_cost: 1450000, suppliers: [[SUP.grafika, 1450000, true]] }),
  flexi: matRow(11, { nama: 'Flexi Frontlite 340gr 3.2m', jenis: 'Banner', harga_beli: 1100000, unit: 'roll', vol_1: 1600000, unit_1: 'cm²', created_at: '2026-05-04T03:42:57.000+00:00', updated_at: '2026-09-15T02:12:09.000+00:00', stok_qty: 2, stok_min: 1, harga_jual: 1400000, harga_jual_1: 2.5, kode_material: 'BNR-FLX-340', avg_cost: 1085000, suppliers: [[SUP.grafika, 1085000, true]] }),
  jasaPasang: matRow(12, { nama: 'Jasa Pasang Lokal', jenis: 'jasa', harga_beli: 150000, unit: 'job', created_at: '2026-05-20T09:11:45.000+00:00', updated_at: '2026-05-20T09:11:45.000+00:00', stok_qty: 0, stok_min: 0, harga_jual: 350000, kode_material: 'JSA-PSG', avg_cost: null, suppliers: [] }),
  magnet: matRow(13, { nama: 'Magnet Nametag', jenis: 'Aksesoris', harga_beli: 150000, unit: 'pak', vol_1: 100, unit_1: 'pcs', created_at: '2026-06-02T04:05:10.000+00:00', updated_at: '2026-09-28T03:33:21.000+00:00', stok_qty: 4, stok_min: 2, harga_jual: 220000, harga_jual_1: 2500, kode_material: 'AKS-MGN-NT', avg_cost: 150000, suppliers: [[SUP.plastik, 150000, true]] }),
};
const materialsDb = Object.values(MAT).map(({ _suppliers, ...m }) => m);
const materialById = new Map(Object.values(MAT).map(m => [m.id, m]));

// Same mapping as worker/index.js handleMaterials GET (lines ~995-1018).
const materialsResponse = Object.values(MAT)
  .slice()
  .sort((a, b) => a.created_at.localeCompare(b.created_at))
  .map(({ _suppliers, ...rest }) => {
    const ms = _suppliers.map(([s, harga, isDef]) => ({ supplier_id: s.id, harga, is_default: isDef, suppliers: { nama: s.nama } }));
    const def = ms.find(x => x.is_default) || ms[0] || null;
    return {
      ...rest,
      supplier: def?.suppliers?.nama ?? null,
      supplier_harga: def?.harga ?? null,
      suppliers: ms.map(x => ({ supplier_id: x.supplier_id, supplier_nama: x.suppliers?.nama ?? null, harga: x.harga, is_default: !!x.is_default })),
    };
  });

// ── Calculator BOM rows (port of frontend calculator.js calcRowCosts) ─────────
const SATUAN_AREA = ['cm²'];
const SATUAN_LENGTH = ['cm¹', 'mtr¹'];
function calcRowCosts(r, mat) {
  const blank = { prop: 0, beli: 0, qtyBeliSat: '' };
  if (!mat || !r.qty || !r.satuan) return blank;
  if (mat.jenis === 'jasa') return blank;
  const hj = mat.harga_beli || 0;
  if (!hj) return blank;
  const qty = parseFloat(r.qty) || 0;
  const u = mat.unit;
  let prop = 0, beli = 0, qtyBeli = 0, qtyBeliSat = '';
  if (r.satuan === u) {
    prop = qty * hj; beli = prop; qtyBeli = qty; qtyBeliSat = qty + ' ' + u;
  } else if (SATUAN_AREA.includes(r.satuan)) {
    const vol = mat.unit_1 === r.satuan ? mat.vol_1 : mat.unit_2 === r.satuan ? mat.vol_2 : null;
    if (vol && vol > 0) { prop = round2((qty / vol) * hj); qtyBeli = Math.ceil(qty / vol); beli = qtyBeli * hj; qtyBeliSat = qtyBeli + ' ' + u; }
    else { prop = qty * hj; beli = prop; qtyBeli = qty; qtyBeliSat = qty + ' ' + u; }
  } else if (SATUAN_LENGTH.includes(r.satuan)) {
    const qtyCm = r.satuan === 'mtr¹' ? qty * 100 : qty;
    let volBtgCm = 0;
    if (mat.unit_2 === 'cm¹' && mat.vol_2) volBtgCm = mat.vol_2;
    else if (mat.unit_1 === 'cm¹' && mat.vol_1) volBtgCm = mat.vol_1;
    else if (mat.unit_1 === 'mtr¹' && mat.vol_1) volBtgCm = mat.vol_1 * 100;
    else if (mat.unit_2 === 'mtr¹' && mat.vol_2) volBtgCm = mat.vol_2 * 100;
    if (volBtgCm > 0) { prop = round2((qtyCm / volBtgCm) * hj); qtyBeli = Math.ceil(qtyCm / volBtgCm); beli = qtyBeli * hj; }
    else { prop = qty * hj; beli = prop; qtyBeli = qty; }
    qtyBeliSat = qtyBeli + ' ' + u;
  } else {
    const hargaPcs = mat.unit_1 === r.satuan && mat.vol_1 ? round2(hj / mat.vol_1)
      : mat.unit_2 === r.satuan && mat.vol_2 ? round2(hj / mat.vol_2) : hj;
    prop = qty * hargaPcs; beli = prop; qtyBeli = qty; qtyBeliSat = '—';
  }
  return { prop, beli, qtyBeliSat };
}
// Saved BOM row shape = calculator.js _buildUmumSavePayload: {...row, grup, snap_*}
// where row = {nama, satuan, qty (string from <input>), mat_id}.
function bom(rows) {
  let total = 0;
  const items = rows.map(([mat, satuan, qty, grup = '']) => {
    const c = calcRowCosts({ qty, satuan }, mat);
    total += c.prop || 0;
    return { nama: mat.nama, satuan, qty, mat_id: mat.id, grup, snap_prop: c.prop || 0, snap_beli: c.beli || 0, snap_qty_beli: c.qtyBeliSat || '—' };
  });
  return { items, hpp: round2(total) };
}

// ── Products (DB column order of `products`) ─────────────────────────────────
const svg = (label, bg) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='320' height='240'><rect width='320' height='240' fill='${bg}'/><text x='160' y='128' font-family='sans-serif' font-size='22' text-anchor='middle' fill='#ffffff'>${label}</text></svg>`)}`;

function product(n, o) {
  return {
    id: uid('b2b00000', n),
    nama: o.nama,
    lebar: o.lebar ?? null,
    tinggi: o.tinggi ?? null,
    hpp: o.hpp,
    harga_jual: o.harga_jual,
    jumlah_pcs: 1,
    items: o.items,
    created_at: o.created_at,
    updated_at: o.updated_at,
    satuan: o.satuan,
    public_enabled: o.public_enabled ?? false,
    foto_url: o.foto_url ?? null,
    shop_enabled: o.shop_enabled ?? false,
    pricing_model: o.pricing_model,
    kategori: o.kategori,
    layer_url: null,
    kode_produk: o.kode_produk,
    is_service: o.is_service ?? false,
    service_type: o.service_type ?? null,
    diskon: o.diskon ?? 0,
    foto_urls: o.foto_urls ?? [],
  };
}
const bNeonBox = bom([
  [MAT.akrSusu, 'cm²', '6000', 'Neonbox'],
  [MAT.acp, 'cm²', '6000', 'Neonbox'],
  [MAT.stiker, 'cm²', '6000', 'Neonbox'],
  [MAT.ledModul, 'pcs', '48', 'Neonbox'],
  [MAT.psu, 'pcs', '1', 'Neonbox'],
  [MAT.hollow, 'cm¹', '520', 'Rangka'],
  [MAT.jasaPasang, 'job', '1', ''],
]);
const bNeonFlex = bom([
  [MAT.neonFlex, 'mtr¹', '4.5'],
  [MAT.akrBening, 'cm²', '2400'],
  [MAT.psu, 'pcs', '1'],
  [MAT.jasaPasang, 'job', '1'],
]);
const bPapan = bom([
  [MAT.acp, 'cm²', '7200'],
  [MAT.stiker, 'cm²', '7200'],
  [MAT.hollow, 'cm¹', '360'],
]);
const bDisplay = bom([
  [MAT.akrBening, 'cm²', '700'],
  [MAT.stiker, 'cm²', '630'],
]);
const bNametag = bom([
  [MAT.akrHitam, 'cm²', '14'],
  [MAT.stiker, 'cm²', '14'],
  [MAT.magnet, 'pcs', '1'],
]);
const bBanner = bom([[MAT.flexi, 'cm²', '10000']]);
// Channel-letter builder shape (calculator-channel-letter.js _buildClSavePayload) — no `nama`.
const htItems = [{ tipe: 'calc_channel_letter', text: 'KOPI SENJA', tinggi: 20, qty: 9, jenis: 'Akrilik Backlight', snap_prop: 1190000, snap_beli: 1190000 }];

const PROD = {
  neonBox: product(1, { nama: 'Neon Box Akrilik 100x60 1 Sisi', lebar: 1, tinggi: 0.6, hpp: bNeonBox.hpp, harga_jual: 1850000, items: bNeonBox.items, satuan: 'm²', pricing_model: 'area', kategori: 'Neon Box', kode_produk: 'NB-001', public_enabled: true, shop_enabled: true, foto_url: JSON.stringify([svg('Neon Box 100x60', '#1f2937'), svg('Neon Box (malam)', '#0f172a')]), foto_urls: [], created_at: '2026-05-21T04:12:09.551+00:00', updated_at: '2026-09-30T08:40:12.004+00:00' }),
  huruf: product(2, { nama: 'Huruf Timbul Akrilik Backlight 20cm', hpp: 1190000, harga_jual: 4250000, items: htItems, satuan: 'pcs', pricing_model: 'letter', kategori: 'Huruf Timbul', kode_produk: 'HT-AKR-20', public_enabled: true, shop_enabled: false, foto_url: svg('Huruf Timbul', '#7c2d12'), created_at: '2026-05-23T06:30:44.120+00:00', updated_at: '2026-09-02T03:18:57.771+00:00' }),
  neonFlex: product(3, { nama: 'Neon Flex Custom Tulisan 60x40', lebar: 0.6, tinggi: 0.4, hpp: bNeonFlex.hpp, harga_jual: 1450000, items: bNeonFlex.items, satuan: 'pcs', pricing_model: 'neon', kategori: 'Signage', kode_produk: 'NF-6040', public_enabled: true, shop_enabled: true, foto_url: svg('Neon Flex', '#581c87'), created_at: '2026-05-25T02:47:31.009+00:00', updated_at: '2026-10-02T05:05:15.233+00:00' }),
  papan: product(4, { nama: 'Papan Nama ACP + Stiker 120x60', lebar: 1.2, tinggi: 0.6, hpp: bPapan.hpp, harga_jual: 950000, items: bPapan.items, satuan: 'm²', pricing_model: 'area', kategori: 'Signage', kode_produk: 'PN-ACP-12060', public_enabled: false, shop_enabled: true, foto_url: svg('Papan Nama ACP', '#155e75'), created_at: '2026-06-03T07:55:02.318+00:00', updated_at: '2026-08-14T09:21:40.640+00:00' }),
  display: product(5, { nama: 'Akrilik Display Menu A4', hpp: bDisplay.hpp, harga_jual: 85000, items: bDisplay.items, satuan: 'pcs', pricing_model: 'pcs', kategori: 'Akrilik Custom', kode_produk: 'AKR-DSP-A4', shop_enabled: true, foto_url: null, created_at: '2026-06-10T03:02:27.845+00:00', updated_at: '2026-06-10T03:02:27.845+00:00' }),
  nametag: product(6, { nama: 'Nametag Akrilik Hitam 7x2 cm', hpp: bNametag.hpp, harga_jual: 25000, items: bNametag.items, satuan: 'pcs', pricing_model: 'pcs', kategori: 'Nametag', kode_produk: 'NT-HTM-72', shop_enabled: true, diskon: 10, foto_url: svg('Nametag', '#111827'), created_at: '2026-06-18T04:44:10.002+00:00', updated_at: '2026-09-21T02:10:33.517+00:00' }),
  banner: product(7, { nama: 'Cetak Banner Flexi 340gr', lebar: 1, tinggi: 1, hpp: bBanner.hpp, harga_jual: 25000, items: bBanner.items, satuan: 'm²', pricing_model: 'area', kategori: 'Digital Printing', kode_produk: 'DP-FLX-340', public_enabled: true, shop_enabled: true, foto_url: null, created_at: '2026-06-20T08:13:56.660+00:00', updated_at: '2026-07-11T06:27:48.090+00:00' }),
  desain: product(8, { nama: 'Jasa Desain Logo', hpp: 0, harga_jual: 350000, items: [], satuan: 'job', pricing_model: 'pcs', kategori: 'Jasa', kode_produk: 'JS-DSN-LOGO', is_service: true, service_type: 'in-house', foto_url: null, created_at: '2026-06-14T13:30:00.000+00:00', updated_at: '2026-06-14T13:30:00.000+00:00' }),
  crane: product(9, { nama: 'Jasa Pasang Crane (Vendor)', hpp: 0, harga_jual: 750000, items: [], satuan: 'job', pricing_model: 'pcs', kategori: 'Jasa', kode_produk: 'JS-CRN', is_service: true, service_type: 'vendor', foto_url: null, created_at: '2026-07-02T05:16:21.430+00:00', updated_at: '2026-07-02T05:16:21.430+00:00' }),
};
const productsDb = Object.values(PROD);
const productById = new Map(productsDb.map(p => [p.id, p]));
// worker/index.js handleProducts GET: '/products?order=created_at.desc' raw rows.
const productsResponse = productsDb.slice().sort((a, b) => b.created_at.localeCompare(a.created_at));

// ── Journal builder ──────────────────────────────────────────────────────────
const JE = [];
function post(tanggal, time, memo, source_type, source_id, lines) {
  const d = lines.reduce((s, l) => s + (l.debit || 0), 0);
  const k = lines.reduce((s, l) => s + (l.kredit || 0), 0);
  if (d !== k) throw new Error(`unbalanced ${memo}: ${d} vs ${k}`);
  for (const l of lines) {
    if (!coaByKode.has(l.kode)) throw new Error(`unknown COA ${l.kode}`);
    if (!Number.isInteger(l.debit || 0) || !Number.isInteger(l.kredit || 0)) throw new Error(`non-integer line in ${memo}`);
  }
  JE.push({ tanggal, created_at: ts(tanggal, time), memo, source_type, source_id, lines });
}
const Dr = (kode, v, extra = {}) => ({ kode, debit: v, kredit: 0, ...extra });
const Cr = (kode, v, extra = {}) => ({ kode, debit: 0, kredit: v, ...extra });

// Opening balance (accounts.saldo_awal mirrored as an opening_balance JE).
post('2026-06-01', '01:00:00.000', 'Saldo awal pembukuan', 'opening_balance', null, [
  Dr('1-1101', ACC.kas.saldo_awal), Dr('1-1102', ACC.bca.saldo_awal), Dr('1-1103', ACC.bri.saldo_awal),
  Dr('1-1200', 4750000), Dr('1-1300', 21500000),
  Cr('2-1001', 3200000), Cr('2-1002', 6800000), Cr('3-1001', 50000000), Cr('3-3001', 18750000),
]);

// ── Jun–Sep monthly roll-ups (only feed neraca / account balances) ───────────
const MONTHS = [
  { ym: '2026-06', last: '30', rev: [['4-1001', 22500000], ['4-1002', 40800000]], cogs: 15400000, payBca: 45600000, payKas: 8700000, payBri: 9500000, purCash: 12100000, purCredit: 5200000, hutangPay: 6800000, payroll: [24600000, 0], prevPayroll: 0, kasDeposit: 7000000, briToBca: 7000000, prive: 10000000, bbm: 1050000, konsumsi: 410000, listrik: 1290000 },
  { ym: '2026-07', last: '31', rev: [['4-1001', 23900000], ['4-1002', 45700000]], cogs: 17150000, payBca: 46200000, payKas: 9600000, payBri: 9800000, purCash: 13600000, purCredit: 6100000, hutangPay: 5200000, payroll: [24900000, 500000], prevPayroll: 24600000, kasDeposit: 8000000, briToBca: 8000000, prive: 10000000, bbm: 1120000, konsumsi: 365000, listrik: 1315000, kasbon: 1000000, oldPiutang: 2500000 },
  { ym: '2026-08', last: '31', rev: [['4-1001', 15200000], ['4-1002', 29600000], ['4-1003', 24400000, 'Neon Box'], ['4-1003', 3100000, 'Signage'], ['4-1004', 1650000], ['4-1005', 2750000]], cogs: 18350000, payBca: 52300000, payKas: 9900000, payBri: 15300000, purCash: 14200000, purCredit: 6900000, hutangPay: 6100000, payroll: [25200000, 600000], prevPayroll: 24400000, kasDeposit: 8500000, briToBca: 13000000, prive: 10000000, bbm: 1180000, konsumsi: 395000, listrik: 1340000, kasbon: 1200000 },
  { ym: '2026-09', last: '30', rev: [['4-1003', 36800000, 'Neon Box'], ['4-1003', 18600000, 'Huruf Timbul'], ['4-1003', 6900000, 'Signage'], ['4-1004', 3450000], ['4-1005', 4400000]], cogs: 17600000, payBca: 50400000, payKas: 9400000, payBri: 11100000, purCash: 13050000, purCredit: 6500000, hutangPay: 6900000, payroll: [25200000, 600000], prevPayroll: 24600000, kasDeposit: 8200000, briToBca: 9000000, prive: 10000000, bbm: 1095000, konsumsi: 420000, listrik: 1330000 },
];
for (const m of MONTHS) {
  const d = (day) => `${m.ym}-${day}`;
  const label = new Date(`${m.ym}-01T00:00:00Z`).toLocaleDateString('id-ID', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  if (m.prevPayroll) {
    const [y, mo] = m.ym.split('-').map(Number);
    const prev = new Date(Date.UTC(y, mo - 2, 1));
    const ps = prev.toISOString().slice(0, 10);
    const pe = new Date(Date.UTC(y, mo - 1, 0)).toISOString().slice(0, 10);
    post(d('01'), '02:05:00.000', `Pembayaran gaji ${ps} s/d ${pe}`, 'payroll', uid('ab100000', mo - 1), [Dr('2-1004', m.prevPayroll), Cr('1-1102', m.prevPayroll)]);
  }
  post(d('01'), '02:30:00.000', `Sewa ruko ${label}`, 'manual', null, [Dr('5-3005', 4000000), Cr('1-1102', 4000000)]);
  post(d('05'), '03:10:00.000', `Listrik & PDAM ${label}`, 'manual', null, [Dr('5-3006', m.listrik), Cr('1-1102', m.listrik)]);
  post(d('05'), '03:12:00.000', `Tagihan internet kantor ${label}`, 'manual', null, [Dr('5-3007', 450000), Cr('1-1102', 450000)]);
  if (m.oldPiutang) post(d('09'), '04:00:00.000', 'Pelunasan - LCS-2605-0017', 'order_payment', uid('9a900000', 801), [Dr('1-1102', m.oldPiutang, { keterangan: 'Pelunasan - LCS-2605-0017' }), Cr('1-1200', m.oldPiutang, { keterangan: 'Pelunasan - LCS-2605-0017' })]);
  if (m.kasbon) post(d('10'), '05:00:00.000', 'Pencairan kasbon Rudi Hartono', 'employee_loan', uid('ab200000', Number(m.ym.slice(5))), [Dr('1-1500', m.kasbon), Cr('1-1101', m.kasbon)]);
  post(d('15'), '08:00:00.000', `Rekap pembayaran order ${label}`, 'order_payment', null, [
    Dr('1-1102', m.payBca), Dr('1-1101', m.payKas), Dr('1-1103', m.payBri),
    Cr('2-1001', m.payBca + m.payKas + m.payBri),
  ]);
  const revTotal = m.rev.reduce((s, r) => s + r[1], 0);
  post(d('20'), '08:00:00.000', `Rekap pengakuan pendapatan ${label}`, 'order_done', null, [
    Dr('2-1001', revTotal),
    ...m.rev.map(([kode, v, kat]) => Cr(kode, v, kat ? { kategori: kat, keterangan: kat } : {})),
  ]);
  post(d('20'), '08:01:00.000', `Rekap HPP penjualan ${label}`, 'order_done', null, [Dr('5-1001', m.cogs), Cr('1-1300', m.cogs)]);
  post(d('12'), '04:00:00.000', `Pembelian Bahan Baku – rekap ${label}`, 'purchase', null, [Dr('1-1300', m.purCash), Cr('1-1102', m.purCash)]);
  post(d('13'), '04:00:00.000', `Pembelian Kredit (Bahan Baku) – rekap ${label}`, 'purchase', null, [Dr('1-1300', m.purCredit), Cr('2-1002', m.purCredit)]);
  post(d('22'), '04:00:00.000', `Bayar Hutang – rekap ${label}`, 'hutang_payment', null, [Dr('2-1002', m.hutangPay), Cr('1-1102', m.hutangPay)]);
  post(d('18'), '06:00:00.000', `BBM operasional ${label}`, 'manual', null, [Dr('5-3004', m.bbm), Cr('1-1101', m.bbm)]);
  post(d('27'), '08:30:00.000', `Upah tukang lepas ${label}`, 'manual', null, [Dr('5-2002', 1400000), Cr('1-1102', 1400000)]);
  post(d('18'), '06:05:00.000', `Konsumsi produksi ${label}`, 'manual', null, [Dr('5-3001', m.konsumsi), Cr('1-1101', m.konsumsi)]);
  post(d('25'), '07:00:00.000', 'Setor tunai ke BCA', 'transfer', uid('ab300000', Number(m.ym.slice(5))), [Dr('1-1102', m.kasDeposit, { keterangan: 'Masuk dari Kas Kecil' }), Cr('1-1101', m.kasDeposit, { keterangan: 'Keluar ke Bank BCA' })]);
  post(d('25'), '07:05:00.000', 'Pindah dana BRI ke BCA', 'transfer', uid('ab300000', 10 + Number(m.ym.slice(5))), [Dr('1-1102', m.briToBca, { keterangan: 'Masuk dari Bank BRI' }), Cr('1-1103', m.briToBca, { keterangan: 'Keluar ke Bank BCA' })]);
  post(d('28'), '09:00:00.000', `Prive pemilik ${label}`, 'manual', null, [Dr('3-2001', m.prive), Cr('1-1102', m.prive)]);
  const [gross, potong] = m.payroll;
  const lines = [Dr('5-4001', gross)];
  if (potong) lines.push(Cr('1-1500', potong));
  lines.push(Cr('2-1004', gross - potong));
  post(d(m.last), '10:00:00.000', `Payroll bulanan ${m.ym}-01 s/d ${d(m.last)}`, 'payroll', uid('ab100000', Number(m.ym.slice(5))), lines);
}

// ── Orders, items, payments ──────────────────────────────────────────────────
const ORD = [];
const ITEMS = [];
const PAYS = [];
let itemSeq = 0, paySeq = 0;
function order(n, o) {
  const id = uid('00000000', n);
  const row = {
    id, nomor_order: o.nomor, customer_nama: o.customer, customer_telp: o.telp,
    status: o.status || 'done', order_type: o.type || 'design_prod',
    tax_ppn: !!o.ppn, tax_pph: !!o.pph, diskon: 0, diskon_flat: 0,
    created_at: o.created_at, updated_at: o.done ? ts(o.done.date, o.done.time) : o.created_at,
  };
  ORD.push(row);
  for (const [ref, qty, harga, extra = {}] of o.items || []) {
    const isMat = materialById.has(ref.id);
    ITEMS.push({
      id: uid('0a100000', ++itemSeq), order_id: id,
      tipe: isMat ? 'material' : 'produk', ref_id: ref.id, material_id: null,
      nama: ref.nama, qty, satuan: extra.satuan || ref.satuan || ref.unit,
      harga_satuan: harga,
      // order_items.hpp snapshot: product master hpp per unit; material → avg_cost per base unit
      hpp: isMat ? (ref.jenis === 'jasa' ? 0 : (ref.avg_cost || ref.harga_beli)) : ref.hpp,
      h: null,
    });
  }
  for (const [tipe, nominal, date, time, acc, nomor_seq] of o.pays || []) {
    PAYS.push({ id: uid('9a900000', ++paySeq), order_id: id, tipe, nomor_seq: nomor_seq ?? null, nominal, tanggal: ts(date, time), account_id: ACC[acc].id, created_at: ts(date, time), _acc: acc, _nomor: o.nomor });
  }
  return row;
}

const P = PROD, M = MAT;
const doneOrders = [
  order(901, { nomor: 'LCS-2610-0042', customer: 'Toko Kopi Senja', telp: '6281234560042', created_at: '2026-10-01T03:20:00.000+00:00',
    items: [[P.neonBox, 1, 1850000], [P.huruf, 1, 4250000], [M.jasaPasang, 1, 350000]],
    pays: [['dp', 3225000, '2026-10-05', '03:15:22.000', 'bca', 1], ['pelunasan', 3225000, '2026-10-21', '07:42:10.000', 'bca']],
    done: { date: '2026-10-22', time: '08:05:31.512' } }),
  order(902, { nomor: 'LCS-2609-0031', customer: 'CV Maju Jaya', telp: '6281355550031', created_at: '2026-09-22T02:11:00.000+00:00',
    items: [[P.papan, 3, 950000], [P.banner, 12, 25000]],
    pays: [['dp', 1500000, '2026-09-24', '04:02:51.000', 'kas', 1], ['pelunasan', 1650000, '2026-10-08', '06:30:05.000', 'bca']],
    done: { date: '2026-10-09', time: '03:44:12.090' } }),
  order(903, { nomor: 'LCS-2607-0012', customer: 'Klinik Sehat Madiun', telp: '6281333120012', ppn: true, pph: true, created_at: '2026-07-15T02:35:00.000+00:00',
    items: [[P.neonBox, 6, 1850000], [P.neonFlex, 2, 1450000], [P.desain, 1, 350000]],
    pays: [['dp', 5000000, '2026-07-18', '03:20:00.000', 'bca', 1], ['pelunasan', 10785000, '2026-10-14', '07:05:44.000', 'bca']],
    done: { date: '2026-10-15', time: '04:12:09.338' } }),
  order(904, { nomor: 'LCS-2610-0045', customer: 'Warung Bakso Pak Kumis', telp: '6285604450045', type: 'direct', created_at: '2026-10-03T02:00:00.000+00:00',
    items: [[P.banner, 6, 25000], [P.neonFlex, 1, 1450000]],
    pays: [['lunas', 1600000, '2026-10-03', '02:31:40.000', 'kas']],
    done: { date: '2026-10-03', time: '09:15:02.811' } }),
  order(905, { nomor: 'LCS-2610-0047', customer: 'Hotel Merdeka Madiun', telp: '6281335470047', created_at: '2026-10-01T06:40:00.000+00:00',
    items: [[P.huruf, 2, 4250000], [P.crane, 1, 750000]],
    pays: [['dp', 4000000, '2026-10-02', '04:18:00.000', 'bca', 1], ['pelunasan', 5250000, '2026-10-27', '08:02:16.000', 'bri']],
    done: { date: '2026-10-28', time: '02:57:44.120' } }),
  order(906, { nomor: 'LCS-2610-0051', customer: 'SMA Negeri 2 Madiun', telp: '6281359510051', type: 'direct', created_at: '2026-10-09T03:00:00.000+00:00',
    items: [[P.nametag, 60, 22500], [P.display, 10, 85000]],
    pays: [['lunas', 2200000, '2026-10-10', '02:48:30.000', 'bri']],
    done: { date: '2026-10-16', time: '07:30:18.640' } }),
  order(907, { nomor: 'LCS-2610-0053', customer: 'Apotek Waras Sejahtera', telp: '6285735530053', created_at: '2026-10-11T04:00:00.000+00:00',
    items: [[P.neonBox, 1, 1850000], [P.papan, 1, 950000], [M.jasaPasang, 1, 350000]],
    pays: [['dp', 1500000, '2026-10-12', '03:33:12.000', 'kas', 1], ['pelunasan', 1650000, '2026-10-24', '04:10:00.000', 'kas']],
    done: { date: '2026-10-24', time: '06:21:55.203' } }),
  order(908, { nomor: 'LCS-2610-0056', customer: 'Toko Bangunan Sinar Abadi', telp: '6281230560056', created_at: '2026-10-12T05:15:00.000+00:00',
    items: [[P.papan, 4, 950000], [P.huruf, 1, 4250000]],
    pays: [['dp', 4000000, '2026-10-13', '06:44:09.000', 'bca', 1]],
    done: { date: '2026-10-29', time: '08:36:27.915' } }),
  order(909, { nomor: 'LCS-2609-0038', customer: 'Bimbel Cerdas Ceria', telp: '6281556380038', created_at: '2026-09-25T02:50:00.000+00:00',
    items: [[P.neonBox, 2, 1850000], [P.banner, 20, 25000], [M.akrSusu, 1, 650000]],
    pays: [['dp', 2000000, '2026-09-26', '03:05:00.000', 'bca', 1], ['pelunasan', 2850000, '2026-10-06', '05:12:41.000', 'bca']],
    done: { date: '2026-10-07', time: '04:48:03.377' } }),
  order(910, { nomor: 'LCS-2610-0058', customer: 'Kedai Teh Nusantara', telp: '6282145580058', type: 'direct', created_at: '2026-10-14T07:00:00.000+00:00',
    items: [[P.neonFlex, 2, 1450000], [P.desain, 1, 350000]],
    pays: [['lunas', 3250000, '2026-10-17', '03:26:37.000', 'bca']],
    done: { date: '2026-10-20', time: '05:59:10.448' } }),
  order(911, { nomor: 'LCS-2610-0061', customer: 'Bengkel Motor Jaya Abadi', telp: '6285233610061', created_at: '2026-10-14T08:20:00.000+00:00',
    items: [[P.papan, 2, 950000], [P.neonBox, 2, 1850000], [M.jasaPasang, 1, 350000]],
    pays: [['dp', 3000000, '2026-10-15', '02:40:00.000', 'kas', 1], ['pelunasan', 2950000, '2026-10-30', '06:15:22.000', 'bca']],
    done: { date: '2026-10-30', time: '09:02:47.606' } }),
  order(912, { nomor: 'LCS-2608-0024', customer: 'Perumahan Griya Asri', telp: '6281335240024', created_at: '2026-08-18T03:30:00.000+00:00',
    items: [[P.huruf, 2, 4250000], [P.neonBox, 3, 1850000]],
    pays: [['dp', 7000000, '2026-08-20', '04:25:00.000', 'bca', 1], ['pelunasan', 7050000, '2026-10-26', '03:58:19.000', 'bca']],
    done: { date: '2026-10-27', time: '07:13:36.284' } }),
];
// In-progress orders: October DPs only (not in pl-orders).
order(913, { nomor: 'LCS-2610-0063', customer: 'Resto Padang Sederhana Madiun', telp: '6281335630063', status: 'in_production', created_at: '2026-10-22T04:00:00.000+00:00',
  pays: [['dp', 3500000, '2026-10-23', '05:20:00.000', 'bca', 1]] });
order(914, { nomor: 'LCS-2610-0066', customer: 'Distro Arek Madiun', telp: '6285790660066', status: 'design_in_progress', created_at: '2026-10-27T06:00:00.000+00:00',
  pays: [['dp', 1200000, '2026-10-28', '07:41:00.000', 'kas', 1]] });
order(915, { nomor: 'LCS-2610-0068', customer: 'PT Sumber Rejeki Logistik', telp: '6281233680068', status: 'confirmed', created_at: '2026-10-29T02:30:00.000+00:00',
  pays: [['dp', 5000000, '2026-10-30', '03:10:00.000', 'bri', 1]] });

// Payment journals (journal-repost.js postOrderPaymentJournal): before done → 2-1001.
const doneAt = new Map(ORD.map(o => [o.id, o.status === 'done' ? o.updated_at : null]));
for (const p of PAYS) {
  const tipeLabel = p.tipe === 'dp' && p.nomor_seq ? `DP #${p.nomor_seq}` : p.tipe.charAt(0).toUpperCase() + p.tipe.slice(1);
  const memo = `${tipeLabel} - ${p._nomor}`;
  const d = doneAt.get(p.order_id);
  const lawan = d && d < p.tanggal ? '1-1200' : '2-1001';
  const date = p.tanggal.slice(0, 10);
  post(date, p.tanggal.slice(11, 23), memo, 'order_payment', p.id, [Dr(ACC[p._acc].coa, p.nominal, { keterangan: memo }), Cr(lawan, p.nominal, { keterangan: memo })]);
}

// Order-done journals — mirrors orders-core-handler.js (~lines 600–940).
const isJasaUnit = (u) => ['jasa', 'job', 'ls', 'mnt'].includes(String(u || '').replace(/Â/g, '').trim().toLowerCase());
const isJasaMat = (m) => String(m?.jenis || '').trim().toLowerCase() === 'jasa' || isJasaUnit(m?.unit);
const PPN_RATE = 0.12;
for (const o of doneOrders) {
  const its = ITEMS.filter(i => i.order_id === o.id);
  const pays = PAYS.filter(p => p.order_id === o.id && p.tanggal <= o.updated_at);
  const dpp = its.reduce((s, i) => s + i.qty * i.harga_satuan, 0);
  const sumPaid = pays.reduce((s, p) => s + p.nominal, 0);
  let matHpp = 0, vendor = 0;
  const per = new Map();
  for (const it of its) {
    if (it.tipe === 'material') {
      const mat = materialById.get(it.ref_id);
      const jasa = isJasaMat(mat) || isJasaUnit(it.satuan);
      const key = `${jasa ? '4-1005' : '4-1004'}\u0000`;
      per.set(key, (per.get(key) || 0) + it.qty * it.harga_satuan);
      if (jasa) continue;
      matHpp += it.qty * ((mat.avg_cost || mat.harga_beli) || it.hpp);
      continue;
    }
    const prod = productById.get(it.ref_id);
    const key = `4-1003\u0000${prod.kategori || 'Belum Dikategorikan'}`;
    per.set(key, (per.get(key) || 0) + it.qty * it.harga_satuan);
    if (prod.is_service && prod.service_type === 'in-house') continue;
    if (prod.is_service && prod.service_type === 'vendor') { vendor += it.qty * it.harga_satuan; continue; }
    // Bucket D: BOM rows carry `mat_id` (calculator) — worker reads material_id/ref_id only,
    // so BOM lookup misses and it falls back to qty * order_items.hpp.
    matHpp += it.qty * it.hpp;
  }
  const split = [...per.entries()].map(([k, v]) => { const [coa, kat] = k.split('\u0000'); return { coa, kat: kat || null, v }; }).sort((a, b) => b.v - a.v);
  const date = o.updated_at.slice(0, 10);
  const t = o.updated_at.slice(11, 23);
  const uangMuka = Math.min(sumPaid, dpp), piutang = dpp - uangMuka;
  const revLines = [];
  if (uangMuka > 0) revLines.push(Dr('2-1001', uangMuka));
  if (piutang > 0) revLines.push(Dr('1-1200', piutang));
  for (const s of split) revLines.push(Cr(s.coa, Math.round(s.v), s.kat ? { kategori: s.kat, keterangan: s.kat } : {}));
  post(date, t, `Pengakuan Pendapatan — ${o.nomor_order}`, 'order_done', o.id, revLines);
  const hppR = Math.round(matHpp);
  if (hppR > 0) post(date, t.replace(/\.(\d{3})$/, (_, ms) => `.${String(Number(ms) + 1).padStart(3, '0')}`), `HPP Penjualan — ${o.nomor_order}`, 'order_done', o.id, [Dr('5-1001', hppR), Cr('1-1300', hppR)]);
  if (vendor > 0) post(date, t.replace(/\.(\d{3})$/, (_, ms) => `.${String(Number(ms) + 2).padStart(3, '0')}`), `Biaya Jasa Vendor — ${o.nomor_order}`, 'order_vendor_jasa', o.id, [Dr('5-2004', vendor), Cr('2-1002', vendor)]);
  if (o.tax_ppn || o.tax_pph) {
    const lebih = Math.max(0, sumPaid - dpp), terbuka = Math.max(0, dpp - sumPaid);
    if (o.tax_ppn) {
      const ppn = Math.round(dpp * PPN_RATE);
      const um = Math.min(ppn, lebih), pi = ppn - um;
      const l = [];
      if (um > 0) l.push(Dr('2-1001', um));
      if (pi > 0) l.push(Dr('1-1200', pi));
      l.push(Cr('2-1003', ppn));
      post(date, t.replace(/\.(\d{3})$/, (_, ms) => `.${String(Number(ms) + 3).padStart(3, '0')}`), `PPN ${Math.round(PPN_RATE * 100)}% — ${o.nomor_order}`, 'order_ppn', o.id, l);
    }
    if (o.tax_pph) {
      const pph = Math.round(dpp * 0.02);
      const kp = Math.min(pph, terbuka), ku = pph - kp;
      const l = [Dr('1-1400', pph)];
      if (kp > 0) l.push(Cr('1-1200', kp));
      if (ku > 0) l.push(Cr('2-1001', ku));
      post(date, t.replace(/\.(\d{3})$/, (_, ms) => `.${String(Number(ms) + 4).padStart(3, '0')}`), `PPh 23 2% — ${o.nomor_order}`, 'order_pph', o.id, l);
    }
  }
}

// ── Other October activity ───────────────────────────────────────────────────
post('2026-10-01', '02:05:00.000', 'Pembayaran gaji 2026-09-01 s/d 2026-09-30', 'payroll', uid('ab100000', 9), [Dr('2-1004', 24600000), Cr('1-1102', 24600000)]);
post('2026-10-01', '02:30:00.000', 'Sewa ruko Oktober 2026', 'manual', null, [Dr('5-3005', 4000000), Cr('1-1102', 4000000)]);
post('2026-10-03', '04:10:12.000', 'Pembelian Bahan Baku – CV Sinar Akrilik Surabaya', 'purchase', uid('ab400000', 1), [Dr('1-1300', 9570000), Cr('1-1102', 9570000)]);
post('2026-10-04', '01:45:00.000', 'BBM mobil pasang Ponorogo', 'manual', null, [Dr('5-3004', 400000), Cr('1-1101', 400000)]);
post('2026-10-05', '03:10:00.000', 'Listrik & PDAM Oktober 2026', 'manual', null, [Dr('5-3006', 1350000), Cr('1-1102', 1350000)]);
post('2026-10-05', '03:12:00.000', 'Tagihan internet kantor Oktober 2026', 'manual', null, [Dr('5-3007', 450000), Cr('1-1102', 450000)]);
post('2026-10-07', '07:15:03.000', 'Pembelian Kredit (Bahan Baku) – UD Logam Jaya Madiun', 'purchase', uid('ab400000', 2), [Dr('1-1300', 3825000), Cr('2-1002', 3825000)]);
post('2026-10-08', '10:30:00.000', 'Konsumsi lembur produksi', 'manual', null, [Dr('5-3001', 380000), Cr('1-1101', 380000)]);
post('2026-10-09', '05:00:00.000', 'Pencairan kasbon Andi Saputra', 'employee_loan', uid('ab200000', 10), [Dr('1-1500', 1000000), Cr('1-1101', 1000000)]);
post('2026-10-11', '06:20:00.000', 'Ongkir kirim neon box ke Ngawi', 'manual', null, [Dr('5-3011', 275000), Cr('1-1101', 275000)]);
post('2026-10-12', '03:48:27.000', 'Pembelian Bahan Baku – Toko Listrik Terang', 'purchase', uid('ab400000', 3), [Dr('1-1300', 2180000), Cr('1-1102', 2180000)]);
post('2026-10-14', '01:50:00.000', 'BBM & tol pengiriman Madiun–Nganjuk', 'manual', null, [Dr('5-3004', 450000), Cr('1-1101', 450000)]);
post('2026-10-16', '04:05:00.000', 'Pembelian ATK & tinta printer', 'manual', null, [Dr('5-3009', 165000), Cr('1-1101', 165000)]);
post('2026-10-18', '05:40:00.000', 'Servis rutin mobil pick-up', 'manual', null, [Dr('5-5003', 550000), Cr('1-1101', 550000)]);
post('2026-10-19', '05:30:40.000', 'Pembelian Bahan Baku – PT Media Grafika Nusantara', 'purchase', uid('ab400000', 4), [Dr('1-1300', 3475000), Cr('1-1102', 3475000)]);
post('2026-10-19', '07:00:00.000', 'Pelunasan - LCS-2605-0017', 'order_payment', uid('9a900000', 802), [Dr('1-1102', 2250000, { keterangan: 'Pelunasan - LCS-2605-0017' }), Cr('1-1200', 2250000, { keterangan: 'Pelunasan - LCS-2605-0017' })]);
post('2026-10-20', '06:00:00.000', 'Bayar Hutang – UD Logam Jaya Madiun', 'hutang_payment', uid('ab500000', 1), [Dr('2-1002', 6800000), Cr('1-1102', 6800000)]);
post('2026-10-21', '03:00:00.000', 'Pembelian Bahan Penolong & Kimia – Toko Baut Sumber Rejeki', 'purchase', uid('ab400000', 5), [Dr('5-2003', 420000), Cr('1-1101', 420000)]);
post('2026-10-22', '09:30:00.000', 'Penjualan sisa potongan akrilik', 'manual', null, [Dr('1-1101', 175000), Cr('4-9001', 175000)]);
post('2026-10-23', '06:02:18.000', 'Pembelian Kredit (Bahan Baku) – CV Sinar Akrilik Surabaya', 'purchase', uid('ab400000', 6), [Dr('1-1300', 4450000), Cr('2-1002', 4450000)]);
post('2026-10-25', '07:00:00.000', 'Setor tunai ke BCA', 'transfer', uid('ab300000', 31), [Dr('1-1102', 3000000, { keterangan: 'Masuk dari Kas Kecil' }), Cr('1-1101', 3000000, { keterangan: 'Keluar ke Bank BCA' })]);
post('2026-10-26', '02:15:00.000', 'BBM operasional pasang Caruban', 'manual', null, [Dr('5-3004', 350000), Cr('1-1101', 350000)]);
post('2026-10-28', '09:00:00.000', 'Prive pemilik Oktober 2026', 'manual', null, [Dr('3-2001', 10000000), Cr('1-1102', 10000000)]);
post('2026-10-29', '10:15:00.000', 'Upah tukang lepas pasang huruf timbul Hotel Merdeka', 'manual', null, [Dr('5-2002', 1200000), Cr('1-1101', 1200000)]);
post('2026-10-31', '09:30:00.000', 'Biaya admin rekening BCA Oktober', 'manual', null, [Dr('5-7001', 25000), Cr('1-1102', 25000)]);
post('2026-10-31', '09:31:00.000', 'Biaya admin rekening BRI Oktober', 'manual', null, [Dr('5-7001', 15000), Cr('1-1103', 15000)]);
post('2026-10-31', '10:00:00.000', 'Payroll bulanan 2026-10-01 s/d 2026-10-31', 'payroll', uid('ab100000', 10), [Dr('5-4001', 25800000), Cr('1-1500', 750000), Cr('2-1004', 25050000)]);

// ── Materialise journal tables (ids, DB-assigned nomor JE-YYYYMM-NNN) ────────
JE.sort((a, b) => a.created_at.localeCompare(b.created_at));
const seqByMonth = new Map();
const journalEntries = [];
const journalLines = [];
let lineSeq = 0;
JE.forEach((e, i) => {
  const ym = e.tanggal.slice(0, 7).replace('-', '');
  const seq = (seqByMonth.get(ym) || 0) + 1;
  seqByMonth.set(ym, seq);
  const id = uid('e1e00000', i + 1);
  journalEntries.push({
    id, nomor: `JE-${ym}-${String(seq).padStart(3, '0')}`, tanggal: e.tanggal, memo: e.memo,
    source_type: e.source_type, source_id: e.source_id, created_by: ADMIN_USER, created_at: e.created_at,
  });
  for (const l of e.lines) {
    journalLines.push({
      id: uid('f1f00000', ++lineSeq), journal_entry_id: id, coa_id: coaByKode.get(l.kode).id,
      debit: l.debit, kredit: l.kredit, keterangan: l.keterangan ?? null, created_at: e.created_at, kategori: l.kategori ?? null,
    });
  }
});

// ── PostgREST emulator (scripts/postgrest-emulator.mjs) ─────────────────────
// max_rows 1000 seperti Supabase: laporan yang tidak memaging akan kehilangan
// baris begitu data sintetisnya melewati 1000 — sama seperti produksi.
const DB = {
  journal_entries: journalEntries,
  journal_lines: journalLines,
  chart_of_accounts: chartOfAccounts,
  accounts: Object.values(ACC).map(({ coa, ...a }) => a),
  orders: ORD,
  order_items: ITEMS,
  order_payments: PAYS.map(({ _acc, _nomor, ...p }) => p),
  materials: materialsDb,
  products: productsDb,
  closed_periods: [],
  // Metode HPP perpetual (bawaan) — dibaca laporan penjualan & pengeluaran.
  settings: [{ id: 1, hpp_method: 'perpetual', hpp_periodic_since: null }],
  stock_counts: [],
};
const { sbFetch } = createPostgrestEmulator({
  tables: DB,
  readOnly: true,
  maxRows: 1000,
  relations: {
    journal_entries: { journal_lines: { table: 'journal_lines', many: true, fk: 'journal_entry_id' } },
    journal_lines: { chart_of_accounts: { table: 'chart_of_accounts', many: false, local: 'coa_id' } },
  },
});

// ── Run the real worker handler ──────────────────────────────────────────────
const ok = (data) => ({ status: 200, data });
const err = (msg, status) => ({ status, data: { error: msg } });
const handleFinance = createFinanceHandler({ sbFetch, ok, err });
async function get(sub, query = '') {
  const url = `https://api.lacosindonesia.com/finance/${sub}${query ? '?' + query : ''}`;
  const res = await handleFinance(new Request(url), {}, 'https://app.lacosindonesia.com', sub, { userId: ADMIN_USER });
  if (res.status !== 200) throw new Error(`${sub}: ${JSON.stringify(res.data)}`);
  return JSON.parse(JSON.stringify(res.data));
}
const FROM = '2026-10-01', TO = '2026-10-31';
const out = {};
out['/finance/pl'] = await get('pl', `from=${FROM}&to=${TO}`);
out['/finance/pl-orders'] = await get('pl-orders', `from=${FROM}&to=${TO}`);
const trailIds = out['/finance/pl-orders'].orders.map(o => o.orderId);
out['/finance/order/:id/journal-trail'] = await get(`order/${uid('00000000', 901)}/journal-trail`);
for (const id of trailIds) out[`/finance/order/${id}/journal-trail`] = await get(`order/${id}/journal-trail`);
out['/finance/cashflow'] = await get('cashflow', `from=${FROM}&to=${TO}`);
out['/finance/cashflow?granularity=day'] = await get('cashflow', `from=${FROM}&to=${TO}&granularity=day`);
out['/finance/neraca'] = await get('neraca', `to=${TO}&from=2026-01-01`);
out['/finance/sales-expenses'] = await get('sales-expenses', `from=${FROM}&to=${TO}`);
out['/finance/coa'] = await get('coa');
out['/finance/accounts'] = await get('accounts');
// Buku besar (satu akun & semua akun), neraca saldo, komparasi — kunci ber-query dibedakan
// erp-harness.mjs. Uang Muka = akun bersaldo normal Kredit, Prive = ekuitas bersaldo normal Debit
// (uji sisi saldo Dr/Kr di layar).
const GL_AKUN = ['1-1102', '2-1001', '3-2001'];
for (const kode of GL_AKUN) {
  const id = coaByKode.get(kode).id;
  out[`/finance/general-ledger?coa_id=${id}`] = await get('general-ledger', `coa_id=${id}&from=${FROM}&to=${TO}`);
}
out['/finance/general-ledger?all=1'] = await get('general-ledger', `all=1&from=${FROM}&to=${TO}`);
out['/finance/trial-balance'] = await get('trial-balance', `from=${FROM}&to=${TO}`);
out['/finance/pl-comparative?period1=2026-09&period2=2026-10'] = await get('pl-comparative', 'period1=2026-09&period2=2026-10');
out['/finance/pl-comparative?period1=2025-10&period2=2026-10'] = await get('pl-comparative', 'period1=2025-10&period2=2026-10');
out['/products'] = JSON.parse(JSON.stringify(productsResponse));
out['/materials'] = JSON.parse(JSON.stringify(materialsResponse));

// ── Closing Harian (worker/modules/closing-harian-handler.js) ────────────────
// Handler ASLI di atas SALINAN tabel dengan emulator yang bisa menulis: jurnal selisih
// kas dari POST tidak menggeser fixture laporan di atas. Jam dikunci seperti
// check-erp (8 Okt 2026 10.00 WIB). Skenario: 7 Okt di-closing CS jam 16.40 dengan kas
// kurang Rp20.000 (jurnal selisih_kas asli), 8 Okt belum; lalu POST 8 Okt (Admin, kas
// kurang Rp15.000 — angka yang sama dengan skenario check-erp) dan satu Kas Keluar
// sesudahnya (status "berubah"). Tambahan hari 8 Okt (order baru + bayar tunai, PO tunai)
// hanya ada di salinan ini.
const { createClosingHarianHandler } = await import(`${REPO}/worker/modules/closing-harian-handler.js`);
const CS_USER = '7e700000-0000-4000-8000-000000000002';
const wibMs = (tgl, hhmm) => Date.parse(`${tgl}T${hhmm}:00+07:00`);
const clo = { now: wibMs('2026-10-31', '20:00') };
const DBC = JSON.parse(JSON.stringify({
  ...DB,
  order_timeline: [], purchases: [], suppliers: Object.values(SUP), goods_receipts: [],
  closing_harian: [], notifications: [], push_subscriptions: [],
  // Modal laci Kas Kecil Rp300.000 (pemilik 29 Okt 2026) → "bisa disetor" di closing
  settings: [{ ...DB.settings[0], closing_reminder_time: '16:30:00', closing_modal_laci: { [ACC.kas.id]: 300000 } }],
  roles: [{ id: 'r-admin', permissions: ['all'] }, { id: 'r-cs', permissions: ['keuangan', 'penjualan'] }],
  app_users: [
    { id: ADMIN_USER, nama: 'Admin Lacos', active: true, role_id: 'r-admin' },
    { id: CS_USER, nama: 'CS Toko', active: true, role_id: 'r-cs' },
  ],
}));
let nomorClosing = 0;
const cloEmu = createPostgrestEmulator({
  tables: DBC,
  maxRows: 1000,
  relations: {
    journal_entries: { journal_lines: { table: 'journal_lines', many: true, fk: 'journal_entry_id' } },
    app_users: { roles: { table: 'roles', many: false, local: 'role_id' } },
  },
  cascades: { journal_entries: [['journal_lines', 'journal_entry_id']] },
  // Default DB (nomor dari trigger, created_at/closed_at = now()) mengikuti jam simulasi,
  // bukan jam mesin — fixture harus sama persis tiap kali dibangkitkan.
  beforeWrite: ({ method, table, row }) => {
    if (method !== 'POST') return;
    row.created_at = new Date(clo.now).toISOString();
    if (table === 'journal_entries') row.nomor = `JE-202610-9${String(++nomorClosing).padStart(2, '0')}`;
    if (table === 'closing_harian') row.closed_at = row.created_at;
  },
});
let idClosing = 0;
const randomUUIDAsli = crypto.randomUUID;
crypto.randomUUID = () => uid('c1c00000', ++idClosing); // id closing (closing-harian-handler.js)
const handleClosing = createClosingHarianHandler({
  sbFetch: cloEmu.sbFetch,
  ok: (data) => ({ status: 200, data }),
  err: (msg, status) => ({ status, data: { error: msg } }),
  respond: (data, status) => ({ status, data }),
  now: () => clo.now,
  push: async () => ({ sent: 0 }),
});
const CLO_USER = {
  admin: { userId: ADMIN_USER, nama: 'Admin Lacos', permissions: ['all'] },
  cs: { userId: CS_USER, nama: 'CS Toko', permissions: ['keuangan', 'penjualan'] },
};
async function closing(method, sub, { query = '', body, user = CLO_USER.admin, status = method === 'POST' ? 201 : 200 } = {}) {
  const url = `https://api.lacosindonesia.com/closing-harian${sub ? `/${sub}` : ''}${query ? `?${query}` : ''}`;
  const init = body === undefined ? { method } : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
  const res = await handleClosing(new Request(url, init), {}, 'https://app.lacosindonesia.com', sub || null, user, null);
  if (res.status !== status) throw new Error(`closing ${method} ${sub || ''}?${query}: ${res.status} ${JSON.stringify(res.data)}`);
  return JSON.parse(JSON.stringify(res.data));
}
const akunKasDari = (lap) => lap.akun.map((a) => ({ account_id: a.account_id, saldo_sistem: a.saldo_sistem, saldo_fisik: null }));
/** Uang laci per lembar (pecahan terbesar dulu) — jumlahnya wajib persis, seperti dicek Worker. */
async function pecahanDari(nilai) {
  const { PECAHAN_RUPIAH } = await import(`${REPO}/worker/modules/closing-harian-handler.js`);
  const out = {};
  let sisa = nilai;
  for (const { key, nilai: v } of PECAHAN_RUPIAH) {
    const n = Math.floor(sisa / v);
    if (n > 0) { out[key] = n; sisa -= n * v; }
  }
  if (sisa) throw new Error(`Rp${nilai} tidak bisa dipecah ke pecahan Rupiah`);
  return out;
}

// Saldo closing = menu Akun (definisi sama, saldo-kas.js) — dicek SEBELUM data tambahan.
const closingAkhirBulan = await closing('GET', null, { query: 'tanggal=2026-10-31' });

// Tambahan hari 8 Okt (hanya di salinan closing): order direct baru dibayar tunai, PO tunai.
let jeClosingSeq = 0;
function jeClosing(tanggal, created_at, memo, source_type, source_id, lines) {
  const id = uid('e2e00000', ++jeClosingSeq);
  DBC.journal_entries.push({ id, nomor: `JE-202610-8${String(jeClosingSeq).padStart(2, '0')}`, tanggal, memo, source_type, source_id, created_by: CS_USER, created_at });
  lines.forEach((l, i) => DBC.journal_lines.push({ id: `${id}-${i}`, journal_entry_id: id, coa_id: coaByKode.get(l.kode).id, debit: l.debit, kredit: l.kredit, keterangan: l.keterangan ?? null, created_at, kategori: null }));
  return id;
}
const ORD_BARU = uid('00000000', 916);
DBC.orders.push({ id: ORD_BARU, nomor_order: 'LCS-2610-0049', customer_nama: 'Percetakan Sinar Pagi', customer_telp: '6281335490049', status: 'confirmed', order_type: 'direct', tax_ppn: false, tax_pph: false, diskon: 0, diskon_flat: 0, created_at: '2026-10-08T01:20:00.000Z', updated_at: '2026-10-08T01:20:00.000Z' });
DBC.order_items.push(
  { id: uid('0a100000', 901), order_id: ORD_BARU, tipe: 'produk', ref_id: PROD.banner.id, material_id: null, nama: PROD.banner.nama, qty: 8, satuan: 'm²', harga_satuan: 25000, hpp: PROD.banner.hpp, h: null },
  { id: uid('0a100000', 902), order_id: ORD_BARU, tipe: 'produk', ref_id: PROD.nametag.id, material_id: null, nama: PROD.nametag.nama, qty: 10, satuan: 'pcs', harga_satuan: 22500, hpp: PROD.nametag.hpp, h: null },
);
const BAYAR_TUNAI = uid('9a900000', 901);
DBC.order_payments.push({ id: BAYAR_TUNAI, order_id: ORD_BARU, tipe: 'lunas', nomor_seq: null, nominal: 425000, tanggal: '2026-10-08T01:25:00.000Z', account_id: ACC.kas.id, created_at: '2026-10-08T01:25:00.000Z' });
jeClosing('2026-10-08', '2026-10-08T01:25:00.000Z', 'Lunas - LCS-2610-0049', 'order_payment', BAYAR_TUNAI,
  [Dr('1-1101', 425000, { keterangan: 'Lunas - LCS-2610-0049' }), Cr('2-1001', 425000, { keterangan: 'Lunas - LCS-2610-0049' })]);
// Baris PO untuk jurnal pembelian Oktober di atas (rekap Pengadaan membaca nomor/supplier/nilai)
DBC.purchases.push(
  { id: uid('ab400000', 1), nomor_purchase: 'PO-2610-0001', tipe: 'cash', status: 'closed', total_amount: 9570000, supplier_id: SUP.akrilik.id },
  { id: uid('ab400000', 2), nomor_purchase: 'PO-2610-0002', tipe: 'credit', status: 'confirmed', total_amount: 3825000, supplier_id: SUP.logam.id },
  { id: uid('ab400000', 3), nomor_purchase: 'PO-2610-0003', tipe: 'cash', status: 'closed', total_amount: 2180000, supplier_id: SUP.listrik.id },
  { id: uid('ab400000', 4), nomor_purchase: 'PO-2610-0004', tipe: 'cash', status: 'closed', total_amount: 3475000, supplier_id: SUP.grafika.id },
  { id: uid('ab400000', 5), nomor_purchase: 'PO-2610-0005', tipe: 'cash', status: 'closed', total_amount: 420000, supplier_id: null },
  { id: uid('ab400000', 6), nomor_purchase: 'PO-2610-0006', tipe: 'credit', status: 'confirmed', total_amount: 4450000, supplier_id: SUP.akrilik.id },
);
const PO_TUNAI = uid('ab400000', 9);
DBC.purchases.push({ id: PO_TUNAI, nomor_purchase: 'PO-2610-0009', tipe: 'cash', status: 'confirmed', total_amount: 240000, supplier_id: SUP.plastik.id });
jeClosing('2026-10-08', '2026-10-08T02:40:00.000Z', 'Pembelian Bahan Baku – UD Plastik Makmur', 'purchase', PO_TUNAI, [Dr('1-1300', 240000), Cr('1-1101', 240000)]);
// Order 909 selesai 7 Okt (riwayat status → rekap "Order selesai")
DBC.order_timeline.push({ id: uid('7a700000', 1), order_id: uid('00000000', 909), status_from: 'production_done', status_to: 'done', created_at: '2026-10-07T04:48:03.377Z' });

// 7 Okt 16.40 WIB: CS menghitung kas kurang Rp20.000, BCA cocok, BRI tidak dicek
clo.now = wibMs('2026-10-07', '16:40');
const sebelum7 = await closing('GET', null, { query: 'tanggal=2026-10-07', user: CLO_USER.cs });
await closing('POST', null, {
  user: CLO_USER.cs,
  body: {
    tanggal: '2026-10-07', revisi_dasar: 0, catatan: 'Kurang Rp20.000 — belum diketahui, dicek besok pagi',
    akun: await Promise.all(akunKasDari(sebelum7).map(async (a) => {
      const nama = sebelum7.akun.find((x) => x.account_id === a.account_id).nama;
      // Kas 7 Okt dihitung per lembar (rinciannya tampil di closing tersimpan)
      if (nama === 'Kas Kecil') return { ...a, saldo_fisik: a.saldo_sistem - 20000, pecahan: await pecahanDari(a.saldo_sistem - 20000) };
      return { ...a, saldo_fisik: nama === 'Bank BCA' ? a.saldo_sistem : null };
    })),
  },
});

// 8 Okt 10.00 WIB (jam check-erp)
clo.now = wibMs('2026-10-08', '10:00');
out['/closing-harian?tanggal=2026-10-07'] = await closing('GET', null, { query: 'tanggal=2026-10-07' });
out['/closing-harian?tanggal=2026-10-08'] = await closing('GET', null, { query: 'tanggal=2026-10-08' });
out['/closing-harian/riwayat'] = await closing('GET', 'riwayat', { query: 'from=2026-10-01&to=2026-10-31' });
out['/closing-harian/pengaturan'] = await closing('GET', 'pengaturan');
out['/notifications#closing'] = DBC.notifications.map(({ id, user_id, title, body, type, ref_id, read, created_at }) => ({ id, user_id, title, body, type, ref_id, read, created_at }));
const hari8 = out['/closing-harian?tanggal=2026-10-08'];
out['POST /closing-harian'] = await closing('POST', null, {
  body: {
    tanggal: '2026-10-08', revisi_dasar: 0, catatan: 'Uang parkir belum dicatat',
    akun: akunKasDari(hari8).map((a) => ({ ...a, saldo_fisik: a.account_id === ACC.kas.id ? a.saldo_sistem - 15000 : null })),
  },
});
out['/closing-harian/riwayat#sesudah'] = await closing('GET', 'riwayat', { query: 'from=2026-10-01&to=2026-10-31' });
// Kas Keluar sesudah closing → "berubah sesudah closing"
clo.now = wibMs('2026-10-08', '10:10');
jeClosing('2026-10-08', '2026-10-08T03:05:00.000Z', 'Beli air galon', 'manual', null, [Dr('5-3001', 18000), Cr('1-1101', 18000)]);
out['/closing-harian?tanggal=2026-10-08#berubah'] = await closing('GET', null, { query: 'tanggal=2026-10-08' });
crypto.randomUUID = randomUUIDAsli;

// ── Langganan & cicilan (subscriptions-handler.js asli), hari ini 8 Okt 10.00 WIB ──────────
// Angka sintetis — bukan kontrak leasing pemilik. Tagihan dibentuk langsung di tabel: emulator
// tidak menjalankan RPC subscription_generate_due (Worker melewatinya tanpa error).
const { createSubscriptionsHandler } = await import(`${REPO}/worker/modules/subscriptions-handler.js`);
const SUB = { chatgpt: uid('5b500000', 1), pickup: uid('5b500000', 2) };
const DBS = JSON.parse(JSON.stringify({
  journal_entries: [], journal_lines: [], chart_of_accounts: chartOfAccounts,
  accounts: DB.accounts, closed_periods: [],
  subscriptions: [
    { id: SUB.chatgpt, nama: 'ChatGPT Plus', jenis: 'biaya', siklus: 'monthly', tanggal_tagih: 5, next_due: '2026-11-05', nominal: 330000, mata_uang: 'USD', harga_valas: 20, account_id: ACC.bca.id, coa_kode: '5-3013', aktif: true, catatan: null, berakhir: null, hutang_coa_kode: null, pokok_awal: null, created_at: '2026-10-08T07:00:00.000Z', updated_at: '2026-10-08T07:00:00.000Z' },
    { id: SUB.pickup, nama: 'Cicilan pickup', jenis: 'cicilan', siklus: 'monthly', tanggal_tagih: 5, next_due: '2026-11-05', nominal: 5500000, mata_uang: 'IDR', harga_valas: null, account_id: ACC.bca.id, coa_kode: '5-7004', aktif: true, catatan: null, berakhir: '2027-11-05', hutang_coa_kode: '2-2003', pokok_awal: 70000000, created_at: '2026-09-01T07:00:00.000Z', updated_at: '2026-09-01T07:00:00.000Z' },
  ],
  subscription_charges: [
    { id: uid('5c500000', 1), subscription_id: SUB.pickup, jatuh_tempo: '2026-09-05', status: 'pending', nominal: null, pokok: null, bunga: null, tanggal_bayar: null, account_id: null, journal_entry_id: null, catatan: null, dibayar_oleh: null, created_at: '2026-09-05T00:00:00.000Z', updated_at: '2026-09-05T00:00:00.000Z' },
    { id: uid('5c500000', 2), subscription_id: SUB.pickup, jatuh_tempo: '2026-10-05', status: 'pending', nominal: null, pokok: null, bunga: null, tanggal_bayar: null, account_id: null, journal_entry_id: null, catatan: null, dibayar_oleh: null, created_at: '2026-10-05T00:00:00.000Z', updated_at: '2026-10-05T00:00:00.000Z' },
    { id: uid('5c500000', 3), subscription_id: SUB.chatgpt, jatuh_tempo: '2026-10-05', status: 'pending', nominal: null, pokok: null, bunga: null, tanggal_bayar: null, account_id: null, journal_entry_id: null, catatan: null, dibayar_oleh: null, created_at: '2026-10-05T00:00:00.000Z', updated_at: '2026-10-05T00:00:00.000Z' },
  ],
}));
const subEmu = createPostgrestEmulator({
  tables: DBS,
  maxRows: 1000,
  cascades: { journal_entries: [['journal_lines', 'journal_entry_id']] },
  beforeWrite: ({ method, table, row }) => {
    if (method !== 'POST') return;
    row.created_at = new Date(Date.now()).toISOString();
    if (table === 'journal_entries') row.nomor = `JE-202609-7${String(DBS.journal_entries.length + 1).padStart(2, '0')}`;
  },
});
let idSub = 0;
crypto.randomUUID = () => uid('5d500000', ++idSub);
const DateNowAsli = Date.now;
const { handleSubscriptions: handleSubs } = createSubscriptionsHandler({
  sbFetch: subEmu.sbFetch, ok, err,
  respond: (data, status) => ({ status, data }),
  hasPermission: (u, m) => (u?.permissions || []).some((k) => k === 'all' || k === m || k.startsWith(`${m}:`)),
});
async function subs(method, id, sub, body, status = method === 'POST' ? 201 : 200) {
  const init = body === undefined ? { method } : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
  const res = await handleSubs(new Request(`https://api.lacosindonesia.com/subscriptions${id ? `/${id}${sub ? `/${sub}` : ''}` : ''}`, init),
    {}, 'https://app.lacosindonesia.com', id || null, sub || null, CLO_USER.admin);
  if (res.status !== status) throw new Error(`subscriptions ${method} ${id || ''}/${sub || ''}: ${res.status} ${JSON.stringify(res.data)}`);
  return JSON.parse(JSON.stringify(res.data));
}
// Angsuran September dibayar 5 Sep (pecahan otomatis), lalu daftar per 8 Okt
Date.now = () => wibMs('2026-09-05', '09:00');
await subs('POST', SUB.pickup, 'pay', { charge_id: uid('5c500000', 1), nominal: 5500000, tanggal: '2026-09-05', account_id: ACC.bca.id });
Date.now = () => wibMs('2026-10-08', '10:00');
out['/subscriptions'] = await subs('GET');
Date.now = DateNowAsli;
crypto.randomUUID = randomUUIDAsli;

mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(`${OUT_DIR}/erp-finance.json`, JSON.stringify(out, null, 2) + '\n');

// ── Self-checks ──────────────────────────────────────────────────────────────
const pl = out['/finance/pl'];
const chk = (cond, msg) => { if (!cond) { console.error('CHECK FAILED:', msg); process.exitCode = 1; } };
const sum = (a, f) => a.reduce((s, x) => s + f(x), 0);
chk(sum(pl.pendapatanBreakdown, x => x.nilai) === pl.pendapatan, 'pl revenue = sum breakdown');
chk(sum(pl.bebanBreakdown, x => x.nilai) === pl.totalBeban, 'pl beban = sum breakdown');
chk(pl.labaBersih === pl.pendapatan - pl.totalBeban, 'pl laba');
const nr = out['/finance/neraca'];
chk(Math.abs(nr.selisih) < 0.01, `neraca balanced (selisih ${nr.selisih})`);
const cf = out['/finance/cashflow'], cfd = out['/finance/cashflow?granularity=day'];
chk(cf.totalInflow === cfd.totalInflow && cf.totalOutflow === cfd.totalOutflow, 'cashflow month == day totals');
chk(sum(cfd.months, m => m.inflow) === cfd.totalInflow, 'day inflow sum');
const accs = out['/finance/accounts'];
for (const a of accs) {
  const kode = Object.values(ACC).find(x => x.id === a.id).coa;
  const nline = nr.aset.find(x => x.kode === kode);
  chk(nline && nline.saldo === a.saldo, `account ${a.nama} saldo ${a.saldo} == neraca ${nline?.saldo}`);
  chk(a.saldo > 0, `account ${a.nama} positive`);
}
for (const x of nr.aset) chk(x.saldo >= 0, `aset ${x.kode} non-negative (${x.saldo})`);
for (const x of nr.liabilitas) chk(x.saldo >= 0, `liab ${x.kode} non-negative (${x.saldo})`);
const se = out['/finance/sales-expenses'];
chk(se.pendapatan + se.nonpenjualan === pl.pendapatan, 'sales-expenses penjualan + nonpenjualan == pl revenue');
for (const id of trailIds) chk(out[`/finance/order/${id}/journal-trail`].balanced, `trail ${id} balanced`);
const gla = out['/finance/general-ledger?all=1'];
chk(Math.abs(gla.total_debit - gla.total_kredit) < 0.01, 'buku besar semua akun: debit = kredit');
const debitNormal = c => (c.normal_balance ? c.normal_balance === 'debit' : ['asset', 'expense'].includes(c.tipe));
for (const a of gla.accounts) {
  const normalDebit = debitNormal(a.coa);
  const gerak = normalDebit ? a.total_debit - a.total_kredit : a.total_kredit - a.total_debit;
  chk(Math.abs(a.saldo_awal + gerak - a.saldo_akhir) < 0.01, `buku besar ${a.coa.kode}: awal + mutasi = akhir`);
}
for (const kode of GL_AKUN) {
  const satu = out[`/finance/general-ledger?coa_id=${coaByKode.get(kode).id}`];
  const dariSemua = gla.accounts.find(a => a.coa.kode === kode);
  chk(dariSemua && Math.abs(satu.saldo_akhir - dariSemua.saldo_akhir) < 0.01, `buku besar ${kode}: satu akun = semua akun`);
}
const glUm = out[`/finance/general-ledger?coa_id=${coaByKode.get('2-1001').id}`];
chk(glUm.saldo_akhir > 0, 'Uang Muka bersaldo normal (Kredit, positif)');
const glPrive = out[`/finance/general-ledger?coa_id=${coaByKode.get('3-2001').id}`];
chk(glPrive.coa.normal_balance === 'debit' && glPrive.saldo_akhir > 0, 'Prive (ekuitas, normal Debit) bersaldo positif');
// Neraca saldo: saldo_akhir = saldo akhir buku besar; Bank & Uang Muka bermutasi bersih ke sisi
// seberang bulan ini tapi saldo akhirnya normal (skenario peringatan palsu di check-erp).
const tb = out['/finance/trial-balance'];
chk(JSON.stringify(tb.rows.map(r => r.coa_kode)) === JSON.stringify(gla.accounts.map(a => a.coa.kode)),
  'neraca saldo memuat akun yang sama dengan buku besar semua akun (termasuk yang bersaldo tanpa mutasi)');
for (const r of tb.rows) {
  const g = gla.accounts.find(a => a.coa.kode === r.coa_kode);
  chk(g && Math.abs(r.saldo_awal - g.saldo_awal) < 0.01 && Math.abs(r.saldo_akhir - g.saldo_akhir) < 0.01,
    `neraca saldo ${r.coa_kode}: saldo awal/akhir ${r.saldo_awal}/${r.saldo_akhir} = buku besar ${g?.saldo_awal}/${g?.saldo_akhir}`);
}
chk(Math.abs(sum(tb.rows, r => (r.normal_balance === 'debit' ? r.saldo_akhir : -r.saldo_akhir))) < 0.01, 'neraca saldo: saldo akhir berimbang');
const tbRow = kode => tb.rows.find(r => r.coa_kode === kode) || {};
chk(tbRow('1-1102').debit < tbRow('1-1102').kredit && tbRow('1-1102').saldo_akhir > 0, 'neraca saldo: Bank lebih banyak keluar, saldo akhir tetap debit');
chk(tbRow('2-1001').debit > tbRow('2-1001').kredit && tbRow('2-1001').saldo_akhir > 0, 'neraca saldo: Uang Muka bermutasi debit, saldo akhir tetap kredit');
const plc = out['/finance/pl-comparative?period1=2026-09&period2=2026-10'];
chk(Math.abs(sum(plc.rows.filter(x => x.kelompok === 'pendapatan'), x => x.period2) - plc.revenue.period2) < 0.01, 'komparasi: Σ baris pendapatan = total');
chk(Math.abs(plc.revenue.period2 - pl.pendapatan) < 0.01, 'komparasi Okt = laba rugi Okt');
chk(out['/finance/pl-comparative?period1=2025-10&period2=2026-10'].ada_data.period1 === false, 'komparasi: Okt 2025 tanpa data');
// Closing Harian: saldo seharusnya = menu Akun; awal + masuk − keluar = seharusnya; selisih
// kas yang dibukukan membuat saldo aplikasi = uang fisik; hari berikutnya mulai dari situ.
for (const a of accs) {
  const c = closingAkhirBulan.akun.find((x) => x.account_id === a.id);
  chk(c && c.saldo_sistem === a.saldo, `closing ${a.nama}: saldo seharusnya ${c?.saldo_sistem} = menu Akun ${a.saldo}`);
}
const CLO_KEYS = ['/closing-harian?tanggal=2026-10-07', '/closing-harian?tanggal=2026-10-08', 'POST /closing-harian', '/closing-harian?tanggal=2026-10-08#berubah'];
for (const k of CLO_KEYS) {
  for (const a of out[k].akun) chk(a.saldo_awal + a.masuk - a.keluar === a.saldo_sistem, `${k} ${a.nama}: awal + masuk − keluar = seharusnya`);
}
const c7 = out['/closing-harian?tanggal=2026-10-07'], c8 = out['/closing-harian?tanggal=2026-10-08'];
const kasDi = (lap) => lap.akun.find((a) => a.account_id === ACC.kas.id);
const kas7 = c7.closing?.akun.find((a) => a.account_id === ACC.kas.id);
chk(c7.status === 'sudah' && !c7.bisa_closing && kas7?.selisih === -20000 && !!kas7?.je_id, '7 Okt: sudah closing, kas kurang Rp20.000 dibukukan');
chk(kasDi(c7).saldo_sistem === kas7?.saldo_fisik, '7 Okt: saldo kas aplikasi = uang fisik sesudah selisih dibukukan');
chk(c8.status === 'belum' && c8.bisa_closing && kasDi(c8).saldo_awal === kasDi(c7).saldo_sistem, '8 Okt: belum closing, saldo awal kas = akhir 7 Okt');
chk(c7.pengadaan.po_dikonfirmasi.length === 1 && c7.pengadaan.po_dikonfirmasi[0].nomor === 'PO-2610-0002' && c7.pengadaan.po_dikonfirmasi[0].tipe === 'credit'
  && c7.penjualan.order_selesai.jumlah === 1, '7 Okt: PO kredit dikonfirmasi + 1 order selesai');
chk(c8.perlu_dicek.some((x) => x.jenis === 'pembayaran_tunai') && c8.penjualan.order_baru.jumlah === 1 && c8.pengadaan.po_dikonfirmasi.length === 1, '8 Okt: order baru, bayar tunai, PO tunai');
chk(out['POST /closing-harian'].status === 'sudah' && kasDi(out['POST /closing-harian']).saldo_sistem === kasDi(c8).saldo_sistem - 15000, 'POST 8 Okt: kas = fisik (kurang Rp15.000)');
chk(out['/closing-harian?tanggal=2026-10-08#berubah'].status === 'berubah', '8 Okt: Kas Keluar sesudah closing → berubah');
chk(out['/notifications#closing'].length === 1 && out['/notifications#closing'][0].ref_id === '2026-10-07', 'notifikasi selisih 7 Okt ke Admin (bukan CS yang menghitung)');
const coaById = new Map(chartOfAccounts.map((c) => [c.id, c.kode]));
const sbl = out['/subscriptions'];
const pickup = sbl.subscriptions.find((x) => x.id === SUB.pickup);
const sepPaid = sbl.charges.find((c) => c.jatuh_tempo === '2026-09-05');
const okt = sbl.charges.find((c) => c.subscription_id === SUB.pickup && c.jatuh_tempo === '2026-10-05');
chk(sepPaid.status === 'paid' && sepPaid.pokok + sepPaid.bunga === 5500000 && sepPaid.bunga > 0, 'cicilan Sep: dibayar, pokok + bunga = angsuran');
chk(pickup.cicilan.sisa_pokok === 70000000 - sepPaid.pokok && pickup.cicilan.angsuran_tersisa === 14, 'cicilan: sisa pokok turun sebesar pokok Sep, 14 angsuran tersisa (Okt + Nov–Nov)');
chk(okt.saran && okt.saran.pokok + okt.saran.bunga === 5500000 && okt.saran.bunga < sepPaid.bunga, 'cicilan Okt: saran pecahan, bunga turun');
chk(sbl.ringkasan.per_bulan === 330000 && sbl.ringkasan.cicilan_per_bulan === 5500000 && sbl.ringkasan.sisa_hutang === pickup.cicilan.sisa_pokok, 'langganan: ringkasan biaya & cicilan terpisah');
const jeSep = DBS.journal_entries[0];
chk(DBS.journal_lines.filter((l) => l.journal_entry_id === jeSep.id).map((l) => `${coaById.get(l.coa_id)}:${l.debit}/${l.kredit}`).join(' ')
  === `2-2003:${sepPaid.pokok}/0 5-7004:${sepPaid.bunga}/0 1-1102:0/5500000`, 'jurnal cicilan: Dr hutang + Dr bunga / Cr BCA');
const rw = out['/closing-harian/riwayat'].hari, rw2 = out['/closing-harian/riwayat#sesudah'].hari;
chk(rw.find((h) => h.tanggal === '2026-10-07')?.selisih_kas_dibukukan === -20000 && rw.find((h) => h.tanggal === '2026-10-08')?.status === 'tidak'
  && rw2.find((h) => h.tanggal === '2026-10-08')?.status === 'sudah', 'riwayat: 7 Okt −Rp20.000, 8 Okt belum → sudah');

console.log(JSON.stringify({
  pl: { pendapatan: pl.pendapatan, bebanHPP: pl.bebanHPP, bebanLain: pl.bebanLain, labaBersih: pl.labaBersih },
  plOrders: { n: out['/finance/pl-orders'].orders.length, totalPendapatan: out['/finance/pl-orders'].totalPendapatan, totalHpp: out['/finance/pl-orders'].totalHpp, avgMarginPct: out['/finance/pl-orders'].avgMarginPct },
  cashflow: { in: cf.totalInflow, out: cf.totalOutflow, net: cf.totalNet, days: cfd.months.length },
  neraca: { total_aset: nr.total_aset, total_liabilitas: nr.total_liabilitas, total_ekuitas: nr.total_ekuitas, laba_periode: nr.laba_periode, selisih: nr.selisih, aset: nr.aset.map(a => `${a.kode}=${a.saldo}`), liab: nr.liabilitas.map(a => `${a.kode}=${a.saldo}`), ek: nr.ekuitas.map(a => `${a.kode}=${a.saldo}`) },
  salesExpenses: { pendapatan: se.pendapatan, totalBeban: se.totalBeban, labaBersih: se.labaBersih, nonpenjualan: se.nonpenjualan, hppDikecualikan: se.hppDikecualikan, akun: se.akun.length, transaksi: se.transaksi.length },
  accounts: accs.map(a => `${a.nama}=${a.saldo}`),
  coa: out['/finance/coa'].length, products: out['/products'].length, materials: out['/materials'].length,
  bukuBesar: { akun: gla.accounts.length, debit: gla.total_debit, kredit: gla.total_kredit },
  komparasi: plc.rows.map(x => `${x.kelompok}:${x.kode}=${x.period1}/${x.period2}`),
  productHpp: productsDb.map(p => `${p.kode_produk}:${p.hpp}/${p.harga_jual}`),
  journalEntries: journalEntries.length,
  closing: CLO_KEYS.map((k) => `${k}: ${out[k].status} ${out[k].akun.map((a) => `${a.nama}=${a.saldo_sistem}`).join(' ')}`),
}, null, 1));
