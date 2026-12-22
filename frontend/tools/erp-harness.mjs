// Kerangka bersama uji UI ERP: ERP utuh di browser dengan SELURUH
// https://api.lacosindonesia.com/** dicegat fixture — tidak ada request ke API
// produksi, tidak ada data nyata yang berubah. Dipakai oleh:
//   check-erp.mjs        uji asap (skenario + PASS/FAIL)
//   erp-style-dump.mjs   perekam computed style untuk bukti nol-selisih
//
// frontend/ disajikan dari disk lewat ctx.route di https://erp.test (tanpa server
// lokal). Di host selain localhost, WORKER_URL = api.lacosindonesia.com
// (modules/core/runtime-config.js), jadi semua panggilan API pasti lewat mock di
// bawah. *.supabase.co (realtime timeline) di-abort. Pustaka CDN (cdnjs, jsdelivr)
// dibiarkan lewat — hanya file statis. Host lain = error.
//
// Jam browser dikunci ke 2026-10-08 10:00 WIB (page.clock.setFixedTime) supaya
// filter "bulan ini" dan tenggat order tidak bergeser tergantung hari CI jalan.
//
// Fixture keuangan & produk di fixtures/erp-finance.json — sintetis, bentuknya
// mengikuti builder Worker (worker/modules/finance/engine.ts) dan konsumennya.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PW || 'playwright');
// Aturan status order DARI Worker (satu sumber) — PUT /orders/:id di mock divalidasi persis sama.
import {
  aksiStatus, caraSerahBawaan, caraSerahSah, FINALISASI_STATUSES, ORDER_TABS, TIMELINE_ACTIVE_STATUSES, VALID_TRANSITIONS,
} from '../../worker/modules/workflow.js';
// Uang order per pengguna — penyensor yang SAMA dengan Worker (router-compose.js).
import { bolehLihatUangOrder, petakan, saringItem, saringOrder } from '../../worker/modules/order-money.js';
import { liburNasional, TAHUN_LIBUR_NASIONAL } from '../../worker/modules/libur-nasional.js';
// Aturan kasbon (plafon & wajib lunas) — modul yang SAMA dengan Worker.
import { cekKasbonBaru } from '../../worker/modules/kasbon-aturan.js';
import { mapPayrollSettings } from '../../worker/modules/payroll-helper.js';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const ORIGIN = 'https://erp.test';
const API = 'https://api.lacosindonesia.com';
export const NOW = new Date('2026-10-08T03:00:00Z');
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'application/javascript', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.ttf': 'font/ttf' };
export const PAGES = ['dash', 'beranda', 'penjualan', 'timeline', 'pengadaan', 'tools', 'keuangan', 'closing', 'pelanggan', 'database', 'supplier', 'produk', 'calc', 'katalog', 'leads', 'absensi', 'hr', 'settings', 'user-manager', 'template'];
export const FINANCE = JSON.parse(fs.readFileSync(path.join(HERE, 'fixtures', 'erp-finance.json'), 'utf8'));
// Respons gagal yang memang bagian skenario. Error console lain = gagal.
const ALLOWED_ERRORS = [
  // sesi awal sebelum login: /auth/me & /auth/refresh 401
  /status of 401 .*\/auth\/(me|refresh)$/,
  // realtime timeline (supabase-js) sengaja diputus harness — produksi tidak disentuh
  /^WebSocket connection to 'wss:\/\/[a-z0-9]+\.supabase\.co\/realtime\//,
  // skenario bell: /notifications sengaja dibuat gagal (harus tanpa toast)
  /status of 500 .*\/notifications$/,
  // skenario Closing Harian: POST pertama sengaja dijawab 409 (saldo berubah sejak dibuka)
  /status of 409 .*\/closing-harian$/,
  // skenario absen selfie: kiriman dari luar Wi-Fi kantor sengaja dijawab 403 (pesan tampil di modal)
  /status of 403 .*\/attendance\/selfie$/,
];
const ALLOWED_HOSTS = /^(erp\.test|api\.lacosindonesia\.com|cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net|fonts\.(googleapis|gstatic)\.com)$/;

export const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const day = d => `2026-10-${String(d).padStart(2, '0')}`;

function fixtures() {
  const customers = [
    { id: id(101), nama: 'Toko Kopi Senja', telepon: '6281234567001', email: null, alamat: 'Jl. Pahlawan 12, Madiun', created_at: '2026-07-02T03:00:00Z' },
    { id: id(102), nama: 'CV Maju Jaya', telepon: '6281234567003', email: 'admin@majujaya.test', alamat: 'Jl. Diponegoro 8, Madiun', created_at: '2026-05-11T03:00:00Z' },
    { id: id(103), nama: 'Rumah Makan Pecel Bu Darmi', telepon: '6281234567005', email: null, alamat: null, created_at: '2026-06-20T03:00:00Z' },
    { id: id(104), nama: 'Klinik Sehat Madiun', telepon: null, email: null, alamat: 'Jl. Salak 3, Madiun', created_at: '2026-10-05T03:00:00Z' },
  ];
  const order = (n, nomor, status, cust, type, created, extra = {}) => ({
    id: id(n), nomor_order: nomor, customer_id: cust?.id || null, customer_nama: cust?.nama || '', status, diskon: 0, diskon_flat: 0,
    catatan: null, created_at: created, updated_at: created, order_type: type, revision_count: 0, trello_card_id: null,
    deadline: null, deadline_time: null, customer_telp: cust?.telepon || null, customer_email: cust?.email || null,
    tax_ppn: false, tax_pph: false, dpp_nominal: null, material_audited_at: null, assigned_user_id: null, ...extra,
  });
  const orders = [
    order(901, 'LCS-2610-0042', 'design_in_progress', customers[0], 'design_prod', `${day(2)}T02:15:00Z`, { deadline: day(15) }),
    order(905, 'LCS-2610-0051', 'negotiation', customers[0], 'direct', `${day(6)}T04:00:00Z`),
    order(904, 'LCS-2610-0050', 'draft', customers[3], 'design_prod', `${day(5)}T07:30:00Z`, { deadline: day(7) }),
    order(907, 'LCS-2610-0047', 'in_production', customers[2], 'design_prod', `${day(4)}T01:00:00Z`, { deadline: day(12), tax_ppn: true }),
    order(902, 'LCS-2609-0031', 'done', customers[1], 'direct', '2026-09-03T03:00:00Z'),
    order(903, 'LCS-2607-0012', 'done', customers[2], 'design_prod', '2026-07-10T03:00:00Z'),
    order(906, 'LCS-2608-0020', 'cancelled', customers[1], 'direct', '2026-08-14T03:00:00Z'),
    // Tahap Finalisasi & penanda Timeline (jam uji: 8 Okt 10.00 WIB)
    order(908, 'LCS-2610-0052', 'production_done', customers[1], 'design_prod', `${day(1)}T03:00:00Z`, { deadline: day(7) }), // telat, sisa tagihan
    order(909, 'LCS-2609-0039', 'handover_pending', customers[0], 'direct', '2026-09-15T03:00:00Z'),                      // diam 18 hari
    order(910, 'LCS-2610-0053', 'installation_scheduled', customers[2], 'design_prod', `${day(3)}T03:00:00Z`, { deadline: day(10) }), // lunas
    order(911, 'LCS-2610-0054', 'confirmed', customers[1], 'design_prod', `${day(6)}T03:00:00Z`, { deadline: day(8), deadline_time: '09:00:00' }), // telat per jam
    order(912, 'LCS-2610-0055', 'design_review', customers[2], 'design_prod', `${day(5)}T03:00:00Z`, { deadline: day(8) }), // tenggat hari ini, tanpa jam → belum telat
    // Produksi dua tim (2026-10-22): antrean mesin cetak/cutting, lalu tim fabrikasi
    order(916, 'LCS-2610-0056', 'ready_for_production', customers[0], 'design_prod', `${day(1)}T05:00:00Z`, { deadline: day(14) }), // cuma cutting
    order(917, 'LCS-2610-0057', 'ready_for_assembly', customers[3], 'design_prod', `${day(2)}T05:00:00Z`, { deadline: day(13) }),  // cutting selesai
  ];
  const item = (n, orderId, tipe, nama, qty, harga, satuan, extra = {}) => ({
    id: id(n), order_id: id(orderId), tipe, ref_id: null, nama, qty, harga_satuan: harga, satuan, hpp: Math.round(harga * 0.55),
    panjang: null, lebar: null, jumlah: null, material_id: null, h: null, created_at: '2026-10-02T03:00:00Z', ...extra,
  });
  const items = [
    item(1901, 901, 'produk', 'Neon flex custom "Senja Coffee"', 1, 4500000, 'unit', { panjang: 120, lebar: 40 }),
    item(1902, 901, 'custom', 'Pemasangan area Madiun', 1, 1500000, 'paket'),
    item(1905, 905, 'produk', 'Neon box 2 sisi 60x60', 2, 1350000, 'unit', { panjang: 60, lebar: 60 }),
    item(1904, 904, 'produk', 'Huruf timbul akrilik 3 mm', 12, 250000, 'huruf'),
    item(1906, 904, 'custom', 'Desain & mockup', 1, 300000, 'paket'),
    item(1907, 907, 'produk', 'Signage indoor menu board', 3, 1900000, 'unit'),
    item(1908, 902, 'produk', 'Billboard frame 4x2 m', 1, 8450000, 'unit'),
    item(1909, 903, 'produk', 'Neon box logo', 1, 4000000, 'unit'),
    item(1910, 906, 'produk', 'Stiker kaca', 5, 500000, 'm²'),
    item(1911, 908, 'produk', 'Neon box 1 sisi 80x40', 2, 1250000, 'unit'),
    item(1912, 909, 'produk', 'Stiker logo cutting', 3, 250000, 'unit'),
    item(1913, 910, 'produk', 'Huruf timbul stainless', 1, 3200000, 'paket'),
    item(1914, 911, 'produk', 'Papan nama akrilik', 1, 850000, 'unit'),
    item(1915, 912, 'produk', 'Neon flex "Buka"', 1, 1100000, 'unit'),
    item(1916, 916, 'custom', 'Jasa cutting laser akrilik 3 mm', 2, 175000, 'lembar'),
    item(1917, 917, 'produk', 'Huruf timbul akrilik 5 mm', 8, 275000, 'huruf'),
  ];
  const pay = (n, orderId, tipe, nominal, tanggal) => ({ id: id(n), order_id: id(orderId), tipe, nominal, catatan: null, created_at: tanggal, tanggal, inflow_id: null, nomor_seq: 1 });
  const payments = [pay(2901, 901, 'dp', 3000000, `${day(2)}T03:00:00Z`), pay(2902, 902, 'pelunasan', 8450000, '2026-09-20T03:00:00Z'), pay(2907, 907, 'dp', 2850000, `${day(4)}T03:00:00Z`),
    pay(2908, 908, 'dp', 1000000, `${day(1)}T04:00:00Z`), pay(2909, 909, 'lunas', 750000, '2026-09-15T04:00:00Z'), pay(2910, 910, 'lunas', 3200000, `${day(3)}T04:00:00Z`)];
  // Sejak kapan order di status sekarang — GET /timeline-orders `status_sejak` (timeline-handlers.js)
  const statusSejak = {
    [id(901)]: `${day(3)}T03:00:00Z`, [id(907)]: `${day(5)}T03:00:00Z`, [id(908)]: `${day(7)}T09:00:00Z`,
    [id(909)]: '2026-09-20T03:00:00Z', [id(910)]: `${day(6)}T03:00:00Z`, [id(911)]: `${day(7)}T02:00:00Z`, [id(912)]: `${day(8)}T01:00:00Z`,
    [id(916)]: `${day(7)}T08:00:00Z`, [id(917)]: `${day(7)}T09:30:00Z`,
  };
  const enrich = o => {
    const sub = items.filter(i => i.order_id === o.id).reduce((s, i) => s + i.qty * i.harga_satuan, 0);
    return { ...o, _total: sub * (1 - (o.diskon || 0) / 100), _paid: payments.filter(p => p.order_id === o.id).reduce((s, p) => s + p.nominal, 0) };
  };
  const employees = [
    { id: id(301), user_id: 'u-admin', nama: 'Admin Uji', nik: '3577010101900001', jabatan: 'Owner', status_karyawan: 'permanent', pay_cycle: 'monthly', basic_salary: 6500000, join_date: '2024-01-02', exit_date: null, contract_end_date: null },
    { id: id(302), user_id: 'u-staf', nama: 'Dewi Produksi', nik: '3577010101950002', jabatan: 'Operator CNC', status_karyawan: 'contract', pay_cycle: 'weekly', basic_salary: 3200000, join_date: '2025-03-01', exit_date: null, contract_end_date: '2026-10-30' },
    // Pekerja harian (tarif harian 28 Okt 2026): gaji pokok bulanan 0, tarif di daily_rate
    { id: id(303), user_id: null, nama: 'Rudi Harian', nik: '3577010101970003', jabatan: 'Helper', status_karyawan: 'contract', pay_cycle: 'weekly', basic_salary: 0, daily_rate: 75000, join_date: '2026-01-05', exit_date: null, contract_end_date: null },
  ];
  // Kasbon: diinput 5 Okt 01:30 WIB (= 4 Okt UTC), tanggal jurnal pencairan 3 Okt.
  const loans = [
    { id: id(311), employee_id: id(302), user_id: 'u-staf', total_amount: 1000000, remaining_amount: 750000, monthly_deduction: 250000, status: 'active', notes: 'Kasbon motor', created_at: '2026-10-04T18:30:00Z', journal_entries: { tanggal: '2026-10-03' }, employee_profiles: { id: id(302), nama: 'Dewi Produksi', nik: '3577010101950002', user_id: 'u-staf' } },
  ];
  return { customers, orders: orders.map(enrich), items, payments, employees, loans, statusSejak, timeline: [] };
}

const STATUS_TAB = {
  aktif: s => !['done', 'cancelled'].includes(s), draft: s => s === 'draft', negotiation: s => s === 'negotiation', confirmed: s => s === 'confirmed',
  design: s => ORDER_TABS.design.includes(s),
  produksi: s => ORDER_TABS.produksi.includes(s),
  serah: s => ORDER_TABS.serah.includes(s),
  done: s => s === 'done', cancelled: s => s === 'cancelled', all: () => true,
};

// GET /hr/payroll/manual — bentuk respons Worker (payroll-handler.js). gm-2 sudah ditautkan ke
// profil karyawan (employee_id + employee_profiles); gm-1 data lama hasil migrasi, belum ditautkan.
const GAJI_MANUAL = [
  { id: 'gm-2', tanggal: '2026-10-07', coa_kode: '5-4001', nominal: 900000, kas_kode: '1-1101', keterangan: 'Gaji Karyawan Sintetis B — minggu 1 Okt', sumber: 'kas_keluar', je_id: 'je-gm-2', created_at: '2026-10-07T07:00:00Z', nomor_jurnal: 'JU-202610-0051', employee_id: id(302), employee_profiles: { id: id(302), nama: 'Dewi Produksi' } },
  { id: 'gm-1', tanggal: '2026-10-03', coa_kode: '5-4001', nominal: 1250000, kas_kode: '1-1102', keterangan: 'Gaji Karyawan Sintetis A — minggu 4 Sep', sumber: 'migrasi', je_id: 'je-gm-1', created_at: '2026-10-03T07:00:00Z', nomor_jurnal: 'JU-202610-0042', employee_id: null, employee_profiles: null },
];

// Payroll (payroll-handler.js): periode gaji bulanan 26 bulan lalu s/d 25 (pemilik 31 Okt 2026).
// Payroll September sudah final, lalu ada cuti yang disetujui sesudahnya → basi (bayar ditolak
// sampai dihitung ulang). Nama & angka sintetis.
const PAYROLL_SETTINGS = {
  overtime_rate_per_hour: 25000, payroll_workdays_per_week: 6, payroll_max_deduction_pct: 50,
  overtime_max_hours_per_day: 4, payroll_cutoff_day: 25, can_edit: true,
  // Aturan pemilik 28 Okt 2026: lembur dari tombol mesin sesudah 17.00, tunjangan −25rb/telat
  overtime_start_time: '17:00', payroll_hours_per_day: 8, attendance_punctual_late_cut: 25000,
};
const PAYROLLS = [{
  id: 'pr-sep', pay_cycle: 'monthly', period_start: '2026-08-26', period_end: '2026-09-25',
  att_start: '2026-08-26', att_end: '2026-09-25', status: 'finalized', total_amount: 3000000,
  je_id: 'je-pr-sep', paid_je_id: null, paid_at: null, warnings: [],
  stale_since: '2026-10-02T03:00:00Z', stale_reason: 'Cuti disetujui sesudah finalisasi',
  payroll_items: [{
    id: 'pi-1', payroll_id: 'pr-sep', employee_id: 'emp-sintetis', nama: 'Karyawan Sintetis A', basic_salary: 3000000,
    allowance: 0, net_salary: 3000000, expected_workdays: 26, present_days: 26, notes: null,
  }],
}, {
  // Bayar sebagian (pemilik 26 Nov 2026): payroll mingguan final, belum dibayar, tiga slip
  id: 'pr-w40', pay_cycle: 'weekly', period_start: '2026-09-27', period_end: '2026-10-03',
  att_start: '2026-09-27', att_end: '2026-10-03', status: 'finalized', total_amount: 1950000,
  je_id: 'je-pr-w40', paid_je_id: null, paid_at: null, warnings: [], stale_since: null, mulai_dibayar_at: null,
  payroll_items: [
    ['pi-w1', 'emp-w1', 'Karyawan Sintetis C', 600000],
    ['pi-w2', 'emp-w2', 'Karyawan Sintetis B', 750000],
    ['pi-w3', 'emp-w3', 'Karyawan Sintetis D', 600000],
  ].map(([iid, eid, nama, net]) => ({
    id: iid, payroll_id: 'pr-w40', employee_id: eid, nama, basic_salary: net, allowance: 0, net_salary: net,
    expected_workdays: 6, present_days: 6, notes: null, paid_at: null, paid_je_id: null,
    // Riwayat kirim slip ke WA (embed payroll_slip_sends): slip Sintetis B sudah dibaca
    payroll_slip_sends: iid === 'pi-w2' ? [{ status: 'read', created_at: '2026-10-04T05:00:00Z', updated_at: '2026-10-04T06:10:00Z' }] : [],
  })),
}];

// GET /pembukuan — bentuk respons pembukuan-handler.js; akun dari fixture /finance/accounts.
function mutasiKas() {
  const akun = (FINANCE['/finance/accounts'] || []).map(a => a.id);
  const row = (n, tanggal, tipe, nominal, keterangan, acc, extra = {}) => ({
    id: `pb-${n}`, tanggal, created_at: `${tanggal}T0${n}:00:00Z`, keterangan, tipe, nominal,
    account_id: akun[acc] || null, ref_id: null, source_type: 'manual', kategori: null, ...extra,
  });
  return [
    row(4, '2026-10-06', 'inflow', 900000, 'Pelunasan LCS-2609-0031', 1, { source_type: 'order_payment' }),
    row(3, '2026-10-05', 'outflow', 1350000, 'Bayar listrik & PDAM', 0),
    row(2, '2026-10-03', 'outflow', 750000, 'Beli akrilik 3 mm', 1, { source_type: 'purchase', kategori: 'pembelian_bahan_baku' }),
    row(1, '2026-10-02', 'inflow', 2500000, 'DP order Senja Coffee', 0, { source_type: 'order_payment' }),
  ];
}

export const USERS = {
  admin: { userId: 'u-admin', email: 'admin@lacos.test', nama: 'Admin Uji', role: 'admin', permissions: ['all'] },
  // Staf produksi tanpa izin HR: halaman HR jadi portal karyawan
  staf: { userId: 'u-staf', email: 'dewi@lacos.test', nama: 'Dewi Produksi', role: 'production', permissions: ['dashboard', 'timeline', 'self_service'] },
  // Bagian gaji: boleh lihat payroll, tidak boleh kelola data karyawan
  gaji: { userId: 'u-gaji', email: 'gaji@lacos.test', nama: 'Rina Keuangan', role: 'cs', permissions: ['dashboard', 'keuangan', 'self_service', 'hr:payroll_view'] },
  // Kasir: boleh input pembayaran, tidak boleh refund (izin eksak penjualan:refund)
  kasir: { userId: 'u-kasir', email: 'kasir@lacos.test', nama: 'Kiki Kasir', role: 'cs', permissions: ['dashboard', 'penjualan:view', 'penjualan:payments'] },
  // Bentuk produksi: role = nama peran (bebas), roleCategory = kind; tanpa izin penjualan
  desain: { userId: 'u-desain', email: 'desi@lacos.test', nama: 'Desi Desain', role: 'Designer', roleCategory: 'design', permissions: ['timeline:view', 'timeline:design_actions', 'timeline:upload_proof'] },
  // CS: semua klik Finalisasi di produksi dilakukan CS (Agt–Okt 2026)
  cs: { userId: 'u-cs', email: 'citra@lacos.test', nama: 'Citra CS', role: 'Customer Service', roleCategory: 'cs', permissions: ['dashboard', 'penjualan', 'timeline'] },
  // Izin persis peran produksi per 11 Okt 2026 (nama sintetis) — uji izin data penjualan.
  // Digital Marketing: roles.kind NULL di produksi → roleCategory null → Dashboard "ops".
  desainer: { userId: 'u-desainer', email: 'dara@lacos.test', nama: 'Dara Desainer', role: 'Designer', roleCategory: 'design', permissions: ['timeline:view', 'timeline:cs_actions', 'timeline:revision_request', 'timeline:design_actions', 'timeline:upload_proof', 'timeline:approve_design', 'timeline:production_actions', 'timeline:spk_manage', 'timeline:production_photo', 'timeline:material_audit', 'timeline:checklist_edit', 'timeline:set_deadline', 'timeline:print_spk', 'timeline:upload_attachment', 'timeline:reopen', 'calc:see_hpp', 'calc:edit_margin'] },
  produksi: { userId: 'u-produksi', email: 'pandu@lacos.test', nama: 'Pandu Produksi', role: 'Production', roleCategory: 'production', permissions: ['dashboard', 'timeline', 'timeline_production_actions', 'database'] },
  // Operator mesin cetak/cutting — peran "Cetak & Cutting" dari migrasi 20261022061719 (izin disalin dari Production)
  cutting: { userId: 'u-cutting', email: 'cahyo@lacos.test', nama: 'Cahyo Cutting', role: 'Cetak & Cutting', roleCategory: 'cutting', permissions: ['dashboard', 'timeline', 'timeline_production_actions', 'database'] },
  marketing: { userId: 'u-marketing', email: 'mira@lacos.test', nama: 'Mira Marketing', role: 'Digital Marketing', roleCategory: null, permissions: ['on', 'marketing:view', 'marketing:see_budget', 'marketing:leads_manage', 'portfolio:view', 'portfolio:manage', 'blog:view', 'blog:manage', 'media:view', 'media:upload'] },
};

// Kamera & izin palsu Chromium: absen selfie (getUserMedia) bisa diuji tanpa perangkat.
export const launch = () => chromium.launch({
  ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}),
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
});

function serve(route) {
  const u = decodeURIComponent(new URL(route.request().url()).pathname);
  let f = path.join(ROOT, u);
  if (!f.startsWith(ROOT + path.sep) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(ROOT, 'index.html');
  return route.fulfill({ status: 200, body: fs.readFileSync(f), headers: { 'content-type': TYPES[path.extname(f)] || 'text/plain' } });
}

// `notifs` = { rows, fail } milik skenario (bisa diubah di tengah uji); tanpa itu bell kosong.
// `selfie` = keadaan absen selfie milik skenario (bentuk respons worker/modules/absen-selfie.js):
// { aktif, wifi, taps[], list[], aturan, jaringan[], kiriman[] } — bisa diubah di tengah uji;
// tanpa itu rute selfie jatuh ke GET → [] (kartu tidak tampil), seperti sebelum fitur ini.
// `closing` = { konflik, keadaan, jam } milik skenario Closing Harian: konflik = jumlah POST
// pertama yang dijawab 409 (saldo berubah sejak dibuka); keadaan hari ini 'belum' | 'sudah' |
// 'berubah' (POST berhasil → 'sudah'); jam = jam pengingat.
function mockApi(ctx, { user, loggedIn = true, log, bodies, notifs, closing = {}, selfie = null }) {
  const db = fixtures();
  // Modul seperti hasPermission Worker (index.js): 'all', modulnya, atau kunci modul:*.
  const punya = (u, m) => { const p = u?.permissions || []; return p.includes('all') || p.includes(m) || p.some(k => k.startsWith(`${m}:`)); };
  const uang = bolehLihatUangOrder(user, punya);
  const sensorOrder = body => (uang ? body : petakan(body, saringOrder));
  closing.konflik ??= 0;
  closing.keadaan ??= 'belum';
  closing.jam ??= FINANCE['/closing-harian/pengaturan']?.jam_pengingat || '16:30';
  closing.modal ??= { ...(FINANCE['/closing-harian/pengaturan']?.modal_laci || {}) };
  const gajiManual = structuredClone(GAJI_MANUAL);
  const payrolls = structuredClone(PAYROLLS);
  // Kalender Libur (attendance-handler.js): satu hari kerja tambahan yang sudah ada
  const kalender = [{ calendar_date: '2026-12-24', day_type: 'workday', name: 'Masuk stok opname' }];
  let session = loggedIn;
  return ctx.route(`${API}/**`, async route => {
    const req = route.request(), u = new URL(req.url()), p = u.pathname, m = req.method(), q = u.searchParams;
    const cors = { 'access-control-allow-origin': ORIGIN, 'access-control-allow-credentials': 'true' };
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...cors, 'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE', 'access-control-allow-headers': 'Content-Type,Authorization,X-Requested-With' } });
    // GET /pembukuan dicatat dengan query-nya (uji: Mutasi Kas meminta limit=all)
    log.push(`${m} ${p}${p === '/pembukuan' && m === 'GET' ? u.search : ''}`);
    if (m !== 'GET' && req.postData()) { try { bodies.push({ m, p, body: JSON.parse(req.postData()) }); } catch { } }
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
    if (p === '/auth/me') return session ? json(user) : json({ error: 'Unauthorized' }, 401);
    if (p === '/auth/refresh') return json({ error: 'Unauthorized' }, 401);
    if (p === '/auth/login') { session = true; return json({ ...user, id: user.userId }); }
    if (!session) return json({ error: 'Unauthorized' }, 401);
    // ── gerbang baca seperti Worker: finance/handler.ts (izinBaca, aksesAkun) & router-compose.js ──
    if (m === 'GET' && p.startsWith('/finance/') && p !== '/finance/settings/ppn' && !punya(user, 'keuangan')) {
      if (p !== '/finance/accounts') return json({ error: 'Butuh izin keuangan untuk membaca laporan keuangan' }, 403);
      const nama = punya(user, 'penjualan') || punya(user, 'pengadaan') || ['hr', 'hr:payroll_process', 'hr:loan_manage'].some(k => user.permissions.includes(k));
      return json(nama ? (FINANCE['/finance/accounts'] || []).map(({ id: aid, nama: n, tipe }) => ({ id: aid, nama: n, tipe })) : []);
    }
    if (m === 'GET' && p === '/pembukuan' && !punya(user, 'keuangan')) return json({ error: 'Butuh izin keuangan untuk membaca mutasi kas' }, 403);
    if (m === 'GET' && /^\/hutang(\/|$)/.test(p) && !punya(user, 'keuangan') && !punya(user, 'pengadaan')) return json({ error: 'Butuh izin keuangan atau pengadaan untuk membaca hutang' }, 403);
    // ── order ── (uang disensor untuk pengguna tanpa izin penjualan/keuangan)
    if (p === '/orders' && m === 'GET') {
      if (![...q.keys()].length) return json(sensorOrder(db.orders));
      const base = db.orders.filter(o =>
        (!q.get('tipe') || o.order_type === q.get('tipe'))
        && (!q.get('from') || o.created_at.slice(0, 10) >= q.get('from'))
        && (!q.get('to') || o.created_at.slice(0, 10) <= q.get('to'))
        && (!q.get('search') || `${o.nomor_order} ${o.customer_nama}`.toLowerCase().includes(q.get('search').toLowerCase())));
      const rows = base.filter(o => (STATUS_TAB[q.get('tab') || 'aktif'] || STATUS_TAB.aktif)(o.status));
      const counts = q.get('counts') === '0' ? null : Object.fromEntries(Object.entries(STATUS_TAB).map(([t, f]) => [t, base.filter(o => f(o.status)).length]));
      return json(sensorOrder({ data: rows, total: rows.length, page: 1, limit: Number(q.get('limit')) || 25, counts }));
    }
    // Order baru (+ Buat Order): nomor seperti generateOrderNumber Worker; lambat seperti HP.
    if (p === '/orders' && m === 'POST') {
      await new Promise(r => setTimeout(r, 300));
      let b = {}; try { b = JSON.parse(req.postData() || '{}'); } catch { }
      const n = db.orders.filter(o => o.nomor_order.startsWith('INV-20261008-')).length + 1;
      const row = {
        diskon_flat: 0, revision_count: 0, trello_card_id: null, deadline_time: null, customer_telp: null, customer_email: null,
        tax_ppn: false, tax_pph: false, dpp_nominal: null, material_audited_at: null, assigned_user_id: null, ...b,
        id: id(980 + n), nomor_order: `INV-20261008-${String(n).padStart(3, '0')}`, created_at: NOW.toISOString(), updated_at: NOW.toISOString(),
      };
      db.orders.unshift({ ...row, _total: 0, _paid: 0 });
      return json(sensorOrder(row), 201);
    }
    // Papan Timeline: order aktif + status_sejak, tanpa angka keuangan (timeline-handlers.js)
    if (p === '/timeline-orders' && m === 'GET') {
      return json(sensorOrder(db.orders.filter(o => TIMELINE_ACTIVE_STATUSES.includes(o.status))
        .map(({ _total, _paid, ...o }) => ({ ...o, task_count: 0, task_done_count: 0, attachment_count: 0, labels: [], status_sejak: db.statusSejak[o.id] || o.created_at }))));
    }
    const om = p.match(/^\/orders\/([^/]+)(?:\/([a-z-]+))?$/);
    if (om && m === 'GET') {
      const [, oid, sub] = om;
      if (!sub) return json(sensorOrder(db.orders.find(o => o.id === oid) || null), db.orders.some(o => o.id === oid) ? 200 : 404);
      if (sub === 'items') return json(db.items.filter(i => i.order_id === oid).map(i => (uang ? i : saringItem(i))));
      if (sub === 'payments') return json(uang ? db.payments.filter(x => x.order_id === oid) : []);
      if (sub === 'timeline') return json(db.timeline.filter(t => t.order_id === oid));
      return json([]);
    }
    // Pembayaran & refund: lambat seperti HP supaya uji klik ganda benar-benar menekan
    // tombol saat request pertama masih berjalan. Refund disimpan negatif seperti Worker.
    const pm = p.match(/^\/orders\/([^/]+)\/payments$/);
    if (pm && m === 'POST') {
      await new Promise(r => setTimeout(r, 500));
      let b = {}; try { b = JSON.parse(req.postData() || '{}'); } catch { }
      const row = { id: `pay-baru-${db.payments.length + 1}`, order_id: pm[1], tipe: b.tipe, nominal: b.tipe === 'refund' ? -Math.abs(Number(b.nominal)) : Number(b.nominal), catatan: b.catatan || null, created_at: '2026-10-08T05:00:00Z', tanggal: '2026-10-08T05:00:00Z', nomor_seq: null };
      db.payments.push(row);
      return json(row, 201);
    }
    if (pm && m === 'DELETE') {
      db.payments = db.payments.filter(x => x.id !== q.get('id'));
      return json({ ok: true });
    }
    if (p === '/finance/closed-periods' && m === 'GET') return json([{ id: 'cp-agt', period_start: '2026-08-01', period_end: '2026-08-31', je_id: null }]);
    // Ganti status order: dibuat lambat seperti koneksi HP yang tersendat, supaya uji klik ganda
    // benar-benar menekan tombol saat request pertama masih berjalan.
    // Transisi divalidasi dengan aturan Worker (workflow.js): edge sah, cara serah wajib saat
    // diselesaikan dari "Siap Diserahkan", cara_serah & catatan_timeline tidak ikut tersimpan.
    if (m === 'PUT' && /^\/orders\/[^/]+$/.test(p)) {
      await new Promise(r => setTimeout(r, 600));
      const o = db.orders.find(x => x.id === p.split('/')[2]);
      if (!o) return json({ error: 'Order tidak ditemukan' }, 404);
      let body = {}; try { body = JSON.parse(req.postData() || '{}'); } catch { }
      const { cara_serah: caraKirim = null, catatan_timeline: catatan = null, ...patch } = body;
      const dari = o.status, ke = patch.status;
      let cara = null;
      if (ke && ke !== dari) {
        const directDone = dari === 'confirmed' && ke === 'done' && o.order_type === 'direct';
        if (!(VALID_TRANSITIONS[dari] || []).includes(ke) && !directDone) return json({ error: `Transisi status tidak valid: ${dari} → ${ke}` }, 422);
        if (caraKirim && !caraSerahSah(caraKirim)) return json({ error: 'Cara serah tidak dikenal — pilih diambil atau dipasang' }, 422);
        if (ke === 'done' && FINALISASI_STATUSES.includes(dari)) {
          cara = caraKirim || caraSerahBawaan(dari);
          if (!cara) return json({ error: 'Pilih cara serah: diambil pelanggan atau dipasang' }, 422);
        }
        db.timeline.push({ id: `tl-${db.timeline.length + 1}`, order_id: o.id, user_nama: user.nama, action: aksiStatus(dari, ke, cara), status_from: dari, status_to: ke, catatan: catatan || null, created_at: NOW.toISOString() });
        db.statusSejak[o.id] = NOW.toISOString();
      }
      Object.assign(o, patch, { updated_at: NOW.toISOString() });
      return json(sensorOrder({ ...o, warnings: [] }));
    }
    // Kerugian material dari Kas Keluar (stok-mutasi-handler.js): stok berkurang, mutasi tercatat
    if (p === '/stok-mutasi' && m === 'POST') {
      let b = {}; try { b = JSON.parse(req.postData() || '{}'); } catch { }
      if (!['opname', 'koreksi', 'pembelian', 'kerugian'].includes(b.tipe || 'opname')) return json({ error: 'Tipe mutasi stok tidak dikenal' }, 422);
      const mat = (FINANCE['/materials'] || []).find(x => x.id === b.material_id);
      const baru = (Number(mat?.stok_qty) || 0) + Number(b.qty_delta);
      if (baru < 0) return json({ error: `Stok ${mat?.nama || 'material'} tidak cukup` }, 422);
      return json({ id: `mut-${bodies.length}`, material_id: b.material_id, tipe: b.tipe === 'kerugian' ? 'koreksi' : b.tipe, qty_delta: b.qty_delta, stok_qty_baru: baru }, 201);
    }
    if (p === '/customers') return json(db.customers);
    // ── notifikasi (bell) ──
    if (p === '/notifications' && m === 'GET') return notifs?.fail ? json({ error: 'Gagal ambil notifikasi' }, 500) : json(notifs ? notifs.rows : []);
    if (p === '/notifications/read-all' && m === 'POST') {
      const n = (notifs?.rows || []).filter(r => !r.read).length;
      (notifs?.rows || []).forEach(r => { r.read = true; });
      return json({ ok: true, marked: n });
    }
    const nr = p.match(/^\/notifications\/([^/]+)\/read$/);
    if (nr && m === 'POST') {
      const row = (notifs?.rows || []).find(r => r.id === nr[1]);
      if (row) row.read = true;
      return row ? json({ id: row.id, read: true }) : json({ error: 'Notifikasi tidak ditemukan' }, 404);
    }
    // ── HR ──
    if (p === '/hr/employees') return json(user.permissions.includes('all') || user.permissions.includes('hr:view') ? db.employees : db.employees.filter(e => e.user_id === user.userId));
    if (p === '/hr/loans' && m === 'GET') return json(user.permissions.includes('all') || user.permissions.includes('hr:loan_manage') ? db.loans : db.loans.filter(l => l.user_id === user.userId));
    // Status aturan kasbon untuk form pencairan (hr-handler GET /hr/loans/plafon)
    if (p === '/hr/loans/plafon' && m === 'GET') {
      if (!['all', 'hr:loan_manage'].some(k => user.permissions.includes(k))) return json({ error: 'Forbidden — butuh izin hr:loan_manage' }, 403);
      const emp = db.employees.find(e => e.id === q.get('employee_id'));
      if (!emp) return json({ error: 'Karyawan tidak ditemukan' }, 404);
      const settings = mapPayrollSettings(PAYROLL_SETTINGS);
      const a = cekKasbonBaru({ emp, settings, amount: null, aktif: db.loans.filter(l => l.employee_id === emp.id && l.status === 'active') });
      return json({
        employee_id: emp.id, siklus: a.siklus, pct: a.pct, plafon: a.plafon, sisa_aktif: a.sisa_aktif, kasbon_aktif: a.kasbon_aktif,
        pelanggaran: a.pelanggaran, batas_potong_pct: settings.maxDeductionPct, bisa_lewati: user.permissions.includes('all'),
      });
    }
    // Akun lawan tagihan ganti rugi (hr-handler GET /hr/loans/akun-ganti-rugi)
    if (p === '/hr/loans/akun-ganti-rugi' && m === 'GET') {
      if (!['all', 'hr:loan_manage'].some(k => user.permissions.includes(k))) return json({ error: 'Forbidden — butuh izin hr:loan_manage' }, 403);
      return json([{ kode: '4-9001', nama: 'Pendapatan Lain-lain' }, { kode: '5-1002', nama: 'Biaya Material Lacos' }, { kode: '5-2004', nama: 'Biaya Jasa Vendor' }]);
    }
    if (p === '/hr/loans' && m === 'POST') {
      let b = {}; try { b = JSON.parse(req.postData() || '{}'); } catch { }
      const emp = db.employees.find(e => e.id === b.employee_id);
      // Tagihan ganti rugi: tanpa akun kas & tanpa aturan kasbon (hr-handler)
      if (b.jenis === 'ganti_rugi') {
        if (!emp) return json({ error: 'Pilih karyawan yang ditagih' }, 400);
        if (!b.coa_kode) return json({ error: 'Pilih akun biaya yang dikurangi tagihan ini' }, 400);
        if (String(b.notes || '').length < 5) return json({ error: 'Tulis alasan tagihan ganti rugi (minimal 5 huruf)' }, 422);
        const gr = { id: `loan-${db.loans.length + 1}`, jenis: 'ganti_rugi', employee_id: emp.id, user_id: emp.user_id, total_amount: b.total_amount, remaining_amount: b.total_amount, monthly_deduction: b.potongan === 'cicil' ? b.potongan_per_gajian : b.total_amount, potongan_per_gajian: b.potongan === 'cicil' ? b.potongan_per_gajian : null, status: 'active', notes: b.notes, created_at: new Date().toISOString(), journal_entries: { tanggal: b.tanggal }, employee_profiles: { id: emp.id, nama: emp.nama, nik: emp.nik, user_id: emp.user_id } };
        db.loans.unshift(gr);
        return json({ ...gr, warnings: [] }, 201);
      }
      const a = emp && cekKasbonBaru({ emp, settings: mapPayrollSettings(PAYROLL_SETTINGS), amount: Number(b.total_amount) || 0, aktif: db.loans.filter(l => l.employee_id === emp.id && l.status === 'active') });
      if (!a) return json({ error: 'Pilih karyawan penerima kasbon' }, 400);
      if (a.pelanggaran.length && !(b.lewati_aturan === true && user.permissions.includes('all'))) return json({ error: a.pelanggaran.map(x => x.pesan).join('. ') }, 422);
      const row = { id: `loan-${db.loans.length + 1}`, employee_id: emp.id, user_id: emp.user_id, total_amount: b.total_amount, remaining_amount: b.total_amount, monthly_deduction: b.potongan === 'cicil' ? b.potongan_per_gajian : b.total_amount, potongan_per_gajian: b.potongan === 'cicil' ? b.potongan_per_gajian : null, status: 'active', notes: b.notes || null, created_at: new Date().toISOString(), journal_entries: { tanggal: b.tanggal }, employee_profiles: { id: emp.id, nama: emp.nama, nik: emp.nik, user_id: emp.user_id } };
      db.loans.unshift(row);
      return json({ ...row, warnings: a.pelanggaran.length ? [`Aturan kasbon dilewati Admin: ${b.alasan_lewati}`] : [] }, 201);
    }
    // Rincian gaji manual (izin payroll) — nama & nominal sintetis
    if (p === '/hr/payroll/manual' && m === 'GET') {
      const boleh = ['all', 'hr', 'hr:payroll_view', 'hr:payroll_process'].some(k => user.permissions.includes(k));
      return boleh ? json(gajiManual) : json({ error: 'Forbidden — butuh izin hr:payroll_view' }, 403);
    }
    // Tautkan / pecah / lepas satu baris (payroll-handler.js): Σ = nominal asal, tanda sama.
    const gml = p.match(/^\/hr\/payroll\/manual\/([^/]+)$/);
    if (gml && m === 'PUT') {
      if (!['all', 'hr', 'hr:payroll_process'].some(k => user.permissions.includes(k))) return json({ error: 'Forbidden — butuh izin hr:payroll_process' }, 403);
      const asal = gajiManual.find(r => r.id === gml[1]);
      if (!asal) return json({ error: 'Rincian tidak ditemukan' }, 404);
      let b = {}; try { b = JSON.parse(req.postData() || '{}'); } catch { }
      const rincian = Array.isArray(b.rincian) ? b.rincian : [];
      const tanda = Math.sign(asal.nominal) || 1;
      if (!rincian.length || rincian.reduce((s, r) => s + Number(r.nominal), 0) !== Math.abs(asal.nominal)) return json({ error: 'Jumlah per karyawan harus sama dengan nominal' }, 422);
      const profil = eid => { const e = db.employees.find(x => x.id === eid); return e ? { id: e.id, nama: e.nama } : null; };
      const baris = rincian.map((r, i) => ({ ...asal, id: i ? `${asal.id}-${i}` : asal.id, nominal: tanda * Number(r.nominal), employee_id: r.employee_id || null, employee_profiles: r.employee_id ? profil(r.employee_id) : null }));
      gajiManual.splice(gajiManual.indexOf(asal), 1, ...baris);
      return json({ rows: baris });
    }
    // ── Absen selfie (absen-selfie.js) — hanya kalau skenario membawa `selfie` ──
    if (selfie && p.startsWith('/attendance/selfie')) {
      const emp = db.employees.find(e => e.user_id === user.userId) || null;
      const pengelola = ['all', 'absensi:manage_all', 'absensi:edit_clock'].some(k => user.permissions.includes(k));
      if (p === '/attendance/selfie/me' && m === 'GET') {
        return json({
          aktif: selfie.aktif, aturan: { wifi_wajib: true, lokasi_wajib: false, radius_m: 150, lokasi_diatur: true },
          karyawan: emp ? { id: emp.id, nama: emp.nama } : null,
          masalah: emp ? null : 'Akun kamu belum terhubung ke profil karyawan. Hubungi HR.',
          tanggal: '2026-10-08', wifi_kantor: selfie.wifi, jaringan_dikenal: true, hari_ini: selfie.taps || [],
        });
      }
      if (p === '/attendance/selfie' && m === 'POST') {
        const raw = req.postDataBuffer() || Buffer.alloc(0);
        const isi = raw.toString('latin1');
        const field = n => (isi.match(new RegExp(`name="${n}"\r\n\r\n([^\r]*)`)) || [])[1] ?? null;
        const fotoAt = isi.indexOf('name="foto"');
        const mulai = fotoAt >= 0 ? isi.indexOf('\r\n\r\n', fotoAt) + 4 : -1;
        const kiriman = {
          jenis: field('jenis'), client_ref: field('client_ref'), lat: field('lat'), lng: field('lng'), akurasi: field('akurasi'),
          jpeg: mulai > 3 && raw[mulai] === 0xff && raw[mulai + 1] === 0xd8 && raw[mulai + 2] === 0xff,
        };
        (selfie.kiriman ||= []).push(kiriman);
        if (!selfie.wifi) return json({ error: 'Absen harus lewat Wi-Fi kantor — sambungkan HP ke Wi-Fi kantor (matikan data seluler) lalu coba lagi' }, 403);
        const row = { id: id(700 + selfie.kiriman.length), jenis: kiriman.jenis, waktu: NOW.toISOString(), wifi_ok: true, lokasi_ok: true, jarak_m: 12, peringatan: [], ada_foto: true };
        (selfie.taps ||= []).push(row);
        return json({ selfie: row, duplicate: false, peringatan: [], warnings: [] });
      }
      if (!pengelola) return json({ error: 'Forbidden — butuh izin absensi:manage_all' }, 403);
      if (p === '/attendance/selfie/list' && m === 'GET') return json({ date: q.get('date'), rows: selfie.list || [] });
      if (/^\/attendance\/selfie\/[^/]+\/foto$/.test(p) && m === 'GET') {
        // PNG 1×1 — foto asli dibaca lewat Worker dari bucket privat
        return route.fulfill({ status: 200, contentType: 'image/png', headers: cors, body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64') });
      }
      if (p === '/attendance/selfie/config' && m === 'GET') {
        return json({ aturan: selfie.aturan, retensi_hari: 60, jaringan_ini: '203.0.113.7', jaringan: selfie.jaringan || [] });
      }
      if (p === '/attendance/selfie/config' && m === 'PUT') {
        let b = {}; try { b = JSON.parse(req.postData() || '{}'); } catch { }
        selfie.aturan = { ...selfie.aturan, ...b };
        return json({ aturan: selfie.aturan });
      }
      if (p === '/attendance/selfie/networks' && m === 'POST') {
        (selfie.jaringan ||= []).push({ jaringan: '203.0.113.7', agent_seen_at: null, admin_at: NOW.toISOString(), catatan: null, berlaku: true });
        return json({ jaringan: '203.0.113.7' });
      }
    }
    if (p === '/hr/payroll/settings' && m === 'GET') return json(PAYROLL_SETTINGS);
    if (p === '/hr/payroll/calculate' && m === 'POST') { const b = JSON.parse(req.postData() || '{}'); return json({ ...b, att_start: b.period_start, att_end: b.period_end, warnings: ['Peringatan sintetis'], total_amount: 4950000, items: [{ employee_id: 's1', nama: 'Karyawan Sintetis A', basic_salary: 3000000, allowance: 0, overtime_hours: 2, overtime_pay: 50000, attendance_reward: 100000, absence_deduction: 0, late_minutes: 5, late_deduction: 0, loan_deduction: 200000, net_salary: 2950000, present_days: 24, expected_workdays: 24, notes: 'Catatan uji' }, { employee_id: 's2', nama: 'Karyawan Sintetis B', basic_salary: 2000000, allowance: 0, net_salary: 2000000, present_days: 24, expected_workdays: 24 }] }); }
    if (p === '/hr/payroll' && m === 'GET') return json(payrolls);
    // Bayar (payroll-handler.js): item_ids = slip terpilih; payroll yang mulai dibayar → sisa slip.
    // Status 'paid' baru saat semua slip terbayar; sebelumnya mulai_dibayar_at mengunci.
    const prPay = p.match(/^\/hr\/payroll\/([^/]+)\/pay$/);
    if (prPay && m === 'POST') {
      const pr = payrolls.find(x => x.id === prPay[1]);
      if (!pr) return json({ error: 'Payroll tidak ditemukan' }, 404);
      if (pr.stale_since) return json({ error: 'Ada perubahan sesudah finalisasi — hitung ulang dulu' }, 409);
      let b = {}; try { b = JSON.parse(req.postData() || '{}'); } catch { }
      const paidAt = `${b.tanggal}T05:00:00.000Z`;
      const belum = pr.payroll_items.filter(i => !i.paid_at);
      const pilih = b.item_ids === undefined ? belum : belum.filter(i => b.item_ids.includes(i.id));
      if (b.item_ids !== undefined && pilih.length !== b.item_ids.length) return json({ error: 'Sebagian karyawan terpilih sudah dibayar' }, 409);
      pilih.forEach(i => { i.paid_at = paidAt; i.paid_je_id = `je-pay-${i.id}`; });
      const sisa = pr.payroll_items.filter(i => !i.paid_at).length;
      pr.mulai_dibayar_at = sisa ? (pr.mulai_dibayar_at || paidAt) : (pr.mulai_dibayar_at || null);
      if (!sisa) Object.assign(pr, { status: 'paid', paid_at: paidAt });
      return json({ payroll: pr, paid_items: pilih.map(i => i.id), nominal: pilih.reduce((t, i) => t + i.net_salary, 0), sisa_slip: sisa, lunas: !sisa, warnings: [] });
    }
    // Kirim slip ke WhatsApp (slip-wa.js): Sintetis C belum dikirim, B sudah dibaca, D tanpa nomor.
    const prWa = p.match(/^\/hr\/payroll\/([^/]+)\/slip-wa$/);
    if (prWa) {
      const pr = payrolls.find(x => x.id === prWa[1]);
      if (!pr) return json({ error: 'Payroll tidak ditemukan' }, 404);
      const nomor = { 'emp-w1': '6281111111111', 'emp-w2': '6281222222222' };
      if (m === 'GET') {
        return json({ ready: true, reason: null, template: 'slip_gaji', language: 'id', items: pr.payroll_items.map(i => {
          const last = (i.payroll_slip_sends || []).slice(-1)[0] || null;
          return { item_id: i.id, employee_id: i.employee_id, nama: i.nama, net_salary: i.net_salary, whatsapp: nomor[i.employee_id] || null,
            last: last ? { status: last.status, at: last.updated_at || last.created_at, error: null, phone: nomor[i.employee_id] } : null };
        }) });
      }
      if (m === 'POST') {
        let b = {}; try { b = JSON.parse(req.postData() || '{}'); } catch { }
        const results = (b.item_ids || []).map(iid => {
          const it = pr.payroll_items.find(i => i.id === iid);
          if (!nomor[it.employee_id]) return { item_id: iid, nama: it.nama, status: 'no_number', error: 'Nomor WhatsApp belum diisi di profil HR' };
          (it.payroll_slip_sends ||= []).push({ status: 'sent', created_at: NOW.toISOString(), updated_at: NOW.toISOString() });
          return { item_id: iid, nama: it.nama, status: 'sent', error: null };
        });
        return json({ results, terkirim: results.filter(r => r.status === 'sent').length, gagal: 0, dilewati: results.filter(r => r.status !== 'sent').length });
      }
    }
    if (p.startsWith('/hr/')) return json([]);
    // ── Kalender Libur: daftar SKB dari modul Worker yang sama; massal = upsert, yang sama dilewati ──
    const kelolaAbsensi = ['all', 'absensi:manage_all', 'absensi:edit_clock'].some(k => user.permissions.includes(k));
    if (p === '/attendance/calendar' && m === 'GET') {
      return json(kalender.filter(r => r.calendar_date >= (q.get('from') || '') && r.calendar_date <= (q.get('to') || '9999')).sort((a, b) => a.calendar_date.localeCompare(b.calendar_date)));
    }
    if (p === '/attendance/calendar' && m === 'DELETE') {
      const i = kalender.findIndex(r => r.calendar_date === q.get('date'));
      if (i >= 0) kalender.splice(i, 1);
      return json({ deleted: true, warnings: [] });
    }
    if (p === '/attendance/calendar/nasional' && m === 'GET') {
      if (!kelolaAbsensi) return json({ error: 'Forbidden — butuh izin absensi:manage_all' }, 403);
      const tahun = Number(q.get('year'));
      const data = liburNasional(tahun);
      if (!data) return json({ tahun, tersedia: false, tahun_tersedia: TAHUN_LIBUR_NASIONAL, sumber: null, hari: [] });
      const ada = new Map(kalender.map(r => [r.calendar_date, r]));
      return json({ ...data, tersedia: true, tahun_tersedia: TAHUN_LIBUR_NASIONAL, hari: data.hari.map(h => ({ ...h, kalender: ada.has(h.tanggal) ? { day_type: ada.get(h.tanggal).day_type, name: ada.get(h.tanggal).name } : null })) });
    }
    if (p === '/attendance/calendar/bulk' && m === 'PUT') {
      if (!kelolaAbsensi) return json({ error: 'Forbidden — butuh izin absensi:manage_all' }, 403);
      let b = {}; try { b = JSON.parse(req.postData() || '{}'); } catch { }
      const days = Array.isArray(b.days) ? b.days : [];
      if (!days.length || days.length > 62) return json({ error: 'Jumlah tanggal tidak valid' }, 400);
      const saved = [];
      for (const d of days) {
        const lama = kalender.find(r => r.calendar_date === d.calendar_date);
        const baru = { calendar_date: d.calendar_date, day_type: d.day_type, name: d.name || null };
        if (lama && lama.day_type === baru.day_type && lama.name === baru.name) continue;
        if (lama) Object.assign(lama, baru); else kalender.push(baru);
        saved.push(baru);
      }
      return json({ saved, skipped: days.length - saved.length, warnings: [] });
    }
    // Kebijakan absensi (attendance-handler.js rute policy): payrollSettingsResponse + can_edit
    if (p === '/attendance/policy' && m === 'GET') {
      return json({
        ...PAYROLL_SETTINGS, attendance_start_time: '08:15', attendance_end_time: null, attendance_grace_minutes: 0,
        attendance_late_deduction_per_minute: 300, attendance_late_deduction_basis: 'gaji_pokok',
        attendance_punctual_reward: 100000, attendance_punctual_min_days: 1, attendance_absence_consumes_leave: true,
        can_edit: ['all', 'hr:payroll_process'].some(k => user.permissions.includes(k)),
      });
    }
    if (p === '/attendance/report/daily' && m === 'GET') {
      const t = q.get('date');
      const libur = kalender.find(r => r.calendar_date === t && r.day_type === 'holiday');
      // 7 Okt: satu tap masuk telat (Belum Lengkap, telat 31 menit) + satu tap tepat waktu
      const baris = (nama, status, jam, telat) => ({ employee_id: `emp-${nama}`, date: t, employee_name: nama, device_user_id: '7', status,
        check_in: `${t}T${jam}:00+07:00`, check_out: null, late_minutes: telat, early_leave_minutes: 0, overtime_hours: 0, total_minutes: 0, tracked: true, source: 'machine' });
      const rows = t === '2026-10-07' ? [baris('Telat Satu Tap', 'incomplete', '08:46', 31), baris('Tepat Satu Tap', 'incomplete', '08:05', 0)] : [];
      return json({ date: t, workday: !libur, libur: libur ? { nama: libur.name, kalender: true } : null, rows });
    }
    // Kas Keluar/Masuk: akun gaji → memo generik + rincian_hr, seperti Worker (gaji-manual.js)
    if (p === '/pembukuan' && m === 'POST') {
      let b = {}; try { b = JSON.parse(req.postData() || '{}'); } catch { }
      const gaji = ['5-4001', '1-1500', '2-1004'].includes(b.coa_kode);
      // Penerima wajib: daftar karyawan (Σ = nominal) atau tanda "belum punya profil" + keterangan
      if (gaji && !(Array.isArray(b.karyawan) && b.karyawan.length) && !(b.tanpa_profil === true && b.keterangan)) {
        return json({ error: 'Pilih karyawan penerima gaji ini, atau centang "Penerima belum punya profil karyawan"' }, 422);
      }
      if (gaji && b.karyawan?.length && b.karyawan.reduce((s, k) => s + Number(k.nominal), 0) !== Number(b.nominal)) {
        return json({ error: 'Jumlah per karyawan harus sama dengan nominal' }, 422);
      }
      return json({ id: `je-kas-${bodies.length}`, tanggal: b.tanggal, keterangan: gaji ? 'Gaji karyawan — rincian di HR' : b.keterangan, tipe: b.tipe, nominal: b.nominal, account_id: b.account_id || null, ref_id: null, source_type: 'manual', kategori: null, ...(gaji ? { rincian_hr: true } : {}) }, 201);
    }
    // ── Closing Harian — fixture dari handler asli (scripts/gen-erp-fixtures.mjs), hari ini 8 Okt ──
    if (p.startsWith('/closing-harian') && !['all', 'keuangan', 'keuangan:closing_harian'].some(k => user.permissions.includes(k))) {
      return json({ error: 'Butuh izin Closing harian (Manajemen User → peran → Keuangan)' }, 403);
    }
    if (p === '/closing-harian' && m === 'GET') {
      const t = q.get('tanggal') || '2026-10-08';
      const f = t !== '2026-10-08' ? FINANCE[`/closing-harian?tanggal=${t}`]
        : closing.keadaan === 'sudah' ? FINANCE['POST /closing-harian']
          : closing.keadaan === 'berubah' ? FINANCE['/closing-harian?tanggal=2026-10-08#berubah']
            : FINANCE['/closing-harian?tanggal=2026-10-08'];
      return f ? json(f) : json({ error: `fixture closing ${t} belum ada` }, 404);
    }
    // Lambat seperti HP supaya uji klik ganda menekan tombol saat request pertama berjalan
    if (p === '/closing-harian' && m === 'POST') {
      await new Promise(r => setTimeout(r, 500));
      if (closing.konflik > 0) {
        closing.konflik--;
        return json({ error: 'Saldo Kas Kecil berubah sejak halaman dibuka — angka terbaru dimuat ulang, periksa lalu simpan lagi' }, 409);
      }
      closing.keadaan = 'sudah';
      return json(FINANCE['POST /closing-harian'], 201);
    }
    if (p === '/closing-harian/riwayat' && m === 'GET') return json(FINANCE[closing.keadaan === 'belum' ? '/closing-harian/riwayat' : '/closing-harian/riwayat#sesudah']);
    if (p === '/closing-harian/pengaturan' && m === 'GET') return json({ ...FINANCE['/closing-harian/pengaturan'], jam_pengingat: closing.jam, modal_laci: closing.modal });
    if (p === '/closing-harian/pengaturan' && m === 'PUT') {
      if (!user.permissions.includes('all')) return json({ error: 'Hanya Admin yang bisa mengubah pengaturan closing' }, 403);
      let b = {}; try { b = JSON.parse(req.postData() || '{}'); } catch { }
      if (b.jam_pengingat !== undefined) {
        if (!/^\d{2}:\d{2}$/.test(b.jam_pengingat || '') || b.jam_pengingat < '06:00' || b.jam_pengingat >= '21:00') return json({ error: 'Jam pengingat harus antara 06.00 dan 21.00 (format JJ:MM)' }, 422);
        closing.jam = b.jam_pengingat;
      }
      // Modal laci per akun kas (closing-harian-handler.js): 0 menghapus
      for (const [id, v] of Object.entries(b.modal_laci || {})) {
        if (!Number.isInteger(v) || v < 0) return json({ error: 'Modal laci harus rupiah bulat 0–Rp100.000.000' }, 422);
        if (v > 0) closing.modal[id] = v; else delete closing.modal[id];
      }
      return json({ jam_pengingat: closing.jam, bawaan: '16:30', modal_laci: closing.modal });
    }
    // ── keuangan & produk (fixture sintetis) ──
    // Buku besar & komparasi: fixture per query (scripts/gen-erp-fixtures.mjs)
    if (p === '/finance/general-ledger' && m === 'GET') {
      const key = q.get('all') === '1' ? '/finance/general-ledger?all=1' : `/finance/general-ledger?coa_id=${q.get('coa_id')}`;
      return FINANCE[key] ? json(FINANCE[key]) : json({ error: 'COA tidak ditemukan' }, 404);
    }
    if (p === '/finance/pl-comparative' && m === 'GET') {
      const key = `/finance/pl-comparative?period1=${q.get('period1')}&period2=${q.get('period2')}`;
      return FINANCE[key] ? json(FINANCE[key]) : json({ error: `fixture ${key} belum ada` }, 404);
    }
    // Mutasi Kas (GET /pembukuan) — sintetis; ekspor Excel memakai baris yang lolos filter layar
    if (p === '/pembukuan' && m === 'GET') return json(mutasiKas());
    if (p === '/finance/cashflow' && q.get('granularity') === 'day' && FINANCE['/finance/cashflow?granularity=day']) return json(FINANCE['/finance/cashflow?granularity=day']);
    if (/^\/finance\/order\/[^/]+\/journal-trail$/.test(p) && FINANCE['/finance/order/:id/journal-trail']) return json(FINANCE['/finance/order/:id/journal-trail']);
    if (FINANCE[p] !== undefined && m === 'GET') return json(FINANCE[p]);
    if (p === '/settings') return json([]);
    if (m === 'GET') return json([]);
    return json({});
  });
}

// Satu pintu untuk SEMUA context: file ERP dari disk, Supabase diblok, jam dikunci,
// service worker diblok, error console & request keluar dicatat per skenario.
// `errors` menampung error console & request keluar dari semua context.
// `userAgent` & `init` (fungsi untuk addInitScript) dipakai skenario perangkat: iPhone
// tanpa PushManager, atau izin notifikasi yang sudah diberikan (SW di-stub, karena diblok).
// `touch` = layar sentuh (hasTouch + isMobile): `pointer: coarse` aktif, seperti HP sungguhan —
// aturan input 16px & tombol 40px hanya berlaku di sana.
export async function open(browser, errors, { width = 1440, theme = 'dark', user = USERS.admin, loggedIn = true, label, notifs, closing, selfie, path: startPath = '/', userAgent, init, touch = false } = {}) {
  label = label || `${width}/${theme}${touch ? '/sentuh' : ''}`;
  const ctx = await browser.newContext({ viewport: { width, height: width < 500 ? 844 : 900 }, deviceScaleFactor: 1, serviceWorkers: 'block', locale: 'id-ID', timezoneId: 'Asia/Jakarta', ...(touch ? { hasTouch: true, isMobile: true } : {}), ...(userAgent ? { userAgent } : {}) });
  if (init) await ctx.addInitScript(init);
  await ctx.route(`${ORIGIN}/**`, serve);
  await ctx.route(/supabase\.co/, r => r.abort());
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  await ctx.addInitScript(t => { try { localStorage.setItem('theme', t); } catch { } }, theme);
  const log = [], bodies = [];
  await mockApi(ctx, { user, loggedIn, log, bodies, notifs, closing, selfie });
  const page = await ctx.newPage();
  await page.clock.setFixedTime(NOW);
  page.on('console', msg => { if (msg.type() !== 'error') return; const line = `${msg.text()} ${msg.location().url}`; if (!ALLOWED_ERRORS.some(re => re.test(line))) errors.push(`${label}: ${line.slice(0, 300)}`); });
  page.on('pageerror', e => errors.push(`${label}: ${e.message}`));
  page.on('request', r => { const u = r.url(); if (u.startsWith('data:') || u.startsWith('blob:')) return; const h = new URL(u).host; if (!ALLOWED_HOSTS.test(h) && !/supabase\.co$/.test(h)) errors.push(`${label}: request keluar ke ${u}`); });
  await page.goto(`${ORIGIN}${startPath}`);
  if (loggedIn) await page.waitForSelector('#app-loader.hide', { state: 'attached', timeout: 20000 });
  await page.waitForTimeout(600);
  return { ctx, page, log, bodies };
}
export const go = async (page, name, wait = 900) => { await page.evaluate(n => go(n), name); await page.waitForTimeout(wait); };
export const overflowX = page => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
export const text = (page, sel) => page.locator(sel).first().textContent().then(t => (t || '').replace(/\s+/g, ' ').trim()).catch(() => '');
