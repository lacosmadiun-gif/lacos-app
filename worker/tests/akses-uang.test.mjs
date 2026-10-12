import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { createPostgrestEmulator } from '../../scripts/postgrest-emulator.mjs';

// Izin data penjualan (11 Okt 2026): uang order — nilai, harga item, pembayaran, SPH — dan
// laporan keuangan hanya untuk pemegang izin penjualan/keuangan. Dulu uang hanya
// disembunyikan di layar; respons Worker memuatnya untuk siapa pun yang login.
//
// Tes ini lewat fetch Worker yang ASLI (token, router, handler), dengan Supabase diganti
// emulator PostgREST. Izin tiap peran disalin dari produksi; nama & angka sintetis.
register('../../scripts/ts-resolve-hooks.mjs', import.meta.url);
const { default: worker } = await import('../index.js');

const ENV = { SUPABASE_URL: 'https://sb.test', SUPABASE_KEY: 'kunci-tes', APP_SECRET: 'rahasia-tes' };
const ORIGIN = 'https://app.lacosindonesia.com';
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const O1 = id(1), O2 = id(2), I1 = id(11), I2 = id(12), SPH = id(21), SPK = id(22);

const PERAN = {
  admin: { role: 'Admin', roleCategory: 'admin', permissions: ['all'] },
  cs: { role: 'Customer Service', roleCategory: 'cs', permissions: ['calc', 'crm:campaign_manage', 'crm:inbox_manage', 'crm:pipeline_manage', 'crm:view', 'dashboard', 'database', 'keuangan', 'pelanggan', 'pengadaan', 'penjualan', 'produk', 'supplier', 'timeline', 'timeline_cs_actions', 'absensi:import'] },
  kasir: { role: 'Kasir', roleCategory: 'cs', permissions: ['dashboard', 'penjualan:view', 'penjualan:payments', 'timeline'] },
  keuangan: { role: 'Keuangan', roleCategory: 'cs', permissions: ['dashboard', 'keuangan:view'] },
  designer: { role: 'Designer', roleCategory: 'design', permissions: ['timeline:view', 'timeline:cs_actions', 'timeline:revision_request', 'timeline:design_actions', 'timeline:upload_proof', 'timeline:approve_design', 'timeline:production_actions', 'timeline:spk_manage', 'timeline:production_photo', 'timeline:material_audit', 'timeline:checklist_edit', 'timeline:set_deadline', 'timeline:print_spk', 'timeline:upload_attachment', 'timeline:reopen', 'calc:see_hpp', 'calc:edit_margin'] },
  production: { role: 'Production', roleCategory: 'production', permissions: ['dashboard', 'timeline', 'timeline_production_actions', 'database'] },
  marketing: { role: 'Digital Marketing', roleCategory: 'cs', permissions: ['on', 'marketing:view', 'marketing:see_budget', 'marketing:leads_manage', 'portfolio:view', 'portfolio:manage', 'blog:view', 'blog:manage', 'media:view', 'media:upload'] },
  pengadaan: { role: 'Pengadaan', roleCategory: 'production', permissions: ['dashboard', 'pengadaan', 'supplier'] },
  hrPayroll: { role: 'HR', roleCategory: 'cs', permissions: ['dashboard', 'hr:payroll_process'] },
  // Token lama tanpa `permissions` → resolveDefaultPermissions(role)
  lamaDesign: { role: 'design' },
  lamaCs: { role: 'cs' },
};
const BOLEH_UANG = ['admin', 'cs', 'kasir', 'keuangan', 'lamaCs'];
const TANPA_UANG = ['designer', 'production', 'marketing', 'pengadaan', 'hrPayroll', 'lamaDesign'];

const b64url = (s) => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
async function token(peran) {
  // Sama dengan makeToken di worker/index.js
  const data = b64url(JSON.stringify({ userId: `u-${peran}`, email: `${peran}@contoh.test`, nama: `Pengguna ${peran}`, ...PERAN[peran], type: 'access', exp: Math.floor(Date.now() / 1000) + 3600, jti: crypto.randomUUID() }));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(ENV.APP_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data)));
  return `${data}.${b64url(String.fromCharCode(...sig))}`;
}

function setup() {
  const T = {
    orders: [
      { id: O1, nomor_order: 'INV-20261001-001', customer_nama: 'Toko Contoh', customer_telp: '6281200000001', status: 'design_in_progress', order_type: 'design_prod', deadline: '2026-10-20', catatan: 'logo depan', diskon: 10, diskon_flat: 0, dpp_nominal: 900000, tax_ppn: false, tax_pph: false, hpp_anggaran: 300000, hpp_anggaran_tanggal: '2026-10-05', created_at: '2026-10-01T02:00:00Z', updated_at: '2026-10-02T02:00:00Z', trello_card_id: null },
      { id: O2, nomor_order: 'INV-20261002-001', customer_nama: 'Kantor Contoh', customer_telp: '6281200000002', status: 'confirmed', order_type: 'direct', deadline: null, catatan: null, diskon: 0, diskon_flat: 50000, dpp_nominal: null, tax_ppn: true, tax_pph: false, hpp_anggaran: null, hpp_anggaran_tanggal: null, created_at: '2026-10-02T02:00:00Z', updated_at: '2026-10-02T03:00:00Z', trello_card_id: null },
    ],
    order_items: [
      { id: I1, order_id: O1, tipe: 'produk', nama: 'Neon box', qty: 2, satuan: 'pcs', panjang: null, lebar: null, jumlah: null, harga_satuan: 500000, hpp: 200000, h: 450000, created_at: '2026-10-01T02:01:00Z' },
      { id: I2, order_id: O2, tipe: 'material', nama: 'Stiker', qty: 4, satuan: 'm2', panjang: 2, lebar: 2, jumlah: 1, harga_satuan: 75000, hpp: 30000, h: null, created_at: '2026-10-02T02:01:00Z' },
    ],
    order_payments: [{ id: id(31), order_id: O1, tipe: 'dp', nominal: 400000, account_id: null, created_at: '2026-10-01T03:00:00Z' }],
    order_documents: [
      { id: SPH, order_id: O1, doc_type: 'sph', version: 1, doc_number: 'SPH-INV-20261001-001-V1', title: 'Surat Penawaran Harga', status: 'generated', data: { total: 'Rp 900.000', items: [{ nama: 'Neon box', harga: 'Rp 500.000' }] } },
      { id: SPK, order_id: O1, doc_type: 'spk', version: 1, doc_number: 'SPK-INV-20261001-001-V1', title: 'Surat Perintah Kerja', status: 'generated', data: {
        nomor_order: 'INV-20261001-001', customer_nama: 'Toko Contoh', deadline: '20 Oktober 2026', catatan_produksi: 'warna sesuai proof',
        kebutuhan_material: [{ no: 1, nama: 'Akrilik 3mm', qty: 2, satuan: 'lembar' }],
        items: [{ no: 1, nama: 'Neon box', qty: 2, satuan: 'pcs', spesifikasi: 'Akrilik susu', harga: 'Rp 500.000', harga_satuan: 'Rp 500.000', subtotal: 'Rp 1.000.000' }],
        subtotal: 'Rp 1.000.000', diskon_pct: 10, diskon_nom: 'Rp 100.000', diskon_label: 'Diskon (10%)', dpp: null, ppn_amount: null, pph_amount: null,
        total: 'Rp 900.000', dp: 'Rp 400.000', sisa: 'Rp 500.000', sisa_bayar: 'Rp 500.000', has_dp: true, has_sisa: true, is_lunas: false, status: 'DP',
        terbilang_total: 'sembilan ratus ribu rupiah', payments: [{ tipe: 'dp', nominal: 'Rp 400.000' }], summary_rows: [{ label: 'TOTAL', value: 'Rp 900.000' }],
      } },
    ],
    order_timeline: [], staff_tasks: [], order_attachments: [], order_labels: [], labels: [], notifications: [], app_users: [],
    settings: [{ id: 1, ppn_rate: 11 }],
    accounts: [{ id: 'acc-kas', nama: 'Kas Kecil', tipe: 'kas', saldo_awal: 1000000, created_at: '2026-06-01T00:00:00Z' }],
    chart_of_accounts: [{ id: 'coa-kas', kode: '1-1101', nama: 'Kas Kecil', tipe: 'aset', normal_balance: 'debit', is_header: false, linked_account_id: 'acc-kas' }],
    journal_entries: [], journal_lines: [], closed_periods: [],
    hutang: [{ id: id(41), supplier_id: null, status: 'unpaid', total_amount: 250000, paid_amount: 0, remaining_amount: 250000, created_at: '2026-10-03T00:00:00Z' }],
    account_transfers: [],
  };
  const emu = createPostgrestEmulator({
    tables: T,
    maxRows: 1000,
    relations: {
      orders: { order_payments: { table: 'order_payments', many: true, fk: 'order_id' } },
      journal_entries: { journal_lines: { table: 'journal_lines', many: true, fk: 'journal_entry_id' } },
      journal_lines: { chart_of_accounts: { table: 'chart_of_accounts', many: false, local: 'coa_id' } },
      order_labels: { labels: { table: 'labels', many: false, local: 'label_id' } },
      hutang: { suppliers: { table: 'suppliers', many: false, local: 'supplier_id' } },
    },
  });
  T.suppliers = [];
  return { T, emu };
}

const asli = globalThis.fetch;
let aktif = null;
globalThis.fetch = async (input, init = {}) => {
  const url = String(input instanceof Request ? input.url : input);
  const rest = `${ENV.SUPABASE_URL}/rest/v1`;
  if (aktif && url.startsWith(rest)) {
    const r = await aktif.emu.sbFetch(ENV, url.slice(rest.length), init);
    const headers = new Headers({ 'Content-Type': 'application/json' });
    const cr = r.headers.get('content-range');
    if (cr) headers.set('content-range', cr);
    return new Response(r.data == null ? null : JSON.stringify(r.data), { status: r.status, headers });
  }
  if (url.startsWith(ENV.SUPABASE_URL)) return new Response('{}', { status: 200 }); // realtime broadcast
  return asli(input, init);
};

async function panggil(peran, method, path, body) {
  const headers = { Origin: ORIGIN, Authorization: `Bearer ${await token(peran)}` };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const pending = [];
  const res = await worker.fetch(new Request(`https://api.test${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), ENV, { waitUntil: (p) => pending.push(p) });
  await Promise.allSettled(pending);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* bukan JSON */ }
  return { status: res.status, body: json, headers: res.headers };
}

const KOLOM_UANG_ORDER = ['_total', '_paid', 'diskon', 'diskon_flat', 'dpp_nominal', 'hpp_anggaran', 'hpp_anggaran_tanggal'];
const adaUang = (o) => KOLOM_UANG_ORDER.filter((k) => k in o);

test('order: kolom uang hilang untuk peran tanpa izin uang, kolom kerja tetap', async () => {
  aktif = setup();
  for (const peran of [...BOLEH_UANG, ...TANPA_UANG]) {
    const boleh = BOLEH_UANG.includes(peran);
    const paged = await panggil(peran, 'GET', '/orders?tab=all&page=1&limit=2000&counts=0&sort=created_at&dir=desc');
    assert.equal(paged.status, 200, peran);
    assert.equal(paged.body.data.length, 2, peran);
    const satu = await panggil(peran, 'GET', `/orders/${O1}`);
    const lama = await panggil(peran, 'GET', '/orders');
    const perStatus = await panggil(peran, 'GET', '/orders?status=design_in_progress');
    const timeline = await panggil(peran, 'GET', '/timeline-orders');
    assert.equal(perStatus.body.length, 1, peran);
    for (const [label, o] of [['paged', paged.body.data.find((x) => x.id === O1)], ['satu', satu.body], ['lama', lama.body.find((x) => x.id === O1)], ['status', perStatus.body[0]], ['timeline', timeline.body.find((x) => x.id === O1)]]) {
      assert.equal(o.nomor_order, 'INV-20261001-001', `${peran} ${label}`);
      assert.equal(o.customer_telp, '6281200000001', `${peran} ${label}: telepon tetap`);
      assert.equal(o.deadline, '2026-10-20', `${peran} ${label}`);
      assert.equal(o.tax_ppn, false, `${peran} ${label}: penanda pajak tetap`);
      if (boleh) assert.ok(o.diskon === 10 && o.hpp_anggaran === 300000, `${peran} ${label}: uang utuh`);
      else assert.deepEqual(adaUang(o), [], `${peran} ${label}: tanpa kolom uang`);
    }
    if (boleh) assert.equal(paged.body.data.find((x) => x.id === O1)._total, 900000, `${peran}: total order`);
    assert.equal(timeline.body.find((x) => x.id === O1).status_sejak !== undefined, true, `${peran}: data Timeline tetap`);
  }
});

test('item: harga & HPP hilang untuk peran tanpa izin uang; nama, qty, ukuran tetap', async () => {
  aktif = setup();
  for (const peran of [...BOLEH_UANG, ...TANPA_UANG]) {
    const r = await panggil(peran, 'GET', `/orders/${O2}/items`);
    assert.equal(r.status, 200, peran);
    const it = r.body[0];
    assert.deepEqual([it.nama, it.qty, it.satuan, it.panjang, it.lebar], ['Stiker', 4, 'm2', 2, 2], peran);
    if (BOLEH_UANG.includes(peran)) assert.equal(it.harga_satuan, 75000, peran);
    else assert.deepEqual(['harga_satuan', 'hpp', 'h'].filter((k) => k in it), [], peran);
  }
});

test('pembayaran: [] tanpa izin uang, utuh untuk penjualan/keuangan', async () => {
  aktif = setup();
  for (const peran of [...BOLEH_UANG, ...TANPA_UANG]) {
    const r = await panggil(peran, 'GET', `/orders/${O1}/payments`);
    assert.equal(r.status, 200, peran);
    assert.equal(r.body.length, BOLEH_UANG.includes(peran) ? 1 : 0, peran);
  }
});

test('dokumen: SPH hilang, SPK tanpa angka uang; spesifikasi, material, catatan produksi tetap', async () => {
  aktif = setup();
  const cs = await panggil('cs', 'GET', `/orders/${O1}/documents`);
  assert.deepEqual(cs.body.map((d) => d.doc_type).sort(), ['sph', 'spk']);
  assert.equal(cs.body.find((d) => d.doc_type === 'spk').data.total, 'Rp 900.000');
  for (const peran of TANPA_UANG) {
    const semua = await panggil(peran, 'GET', `/orders/${O1}/documents`);
    const sph = await panggil(peran, 'GET', `/orders/${O1}/documents?type=sph`);
    assert.equal(semua.status, 200, peran);
    assert.deepEqual(sph.body, [], `${peran}: SPH kosong`);
    assert.deepEqual(semua.body.map((d) => d.doc_type), ['spk'], peran);
    const data = semua.body[0].data;
    for (const k of ['subtotal', 'total', 'dp', 'sisa', 'sisa_bayar', 'status', 'is_lunas', 'terbilang_total', 'payments', 'summary_rows', 'diskon_nom', 'diskon_label'])
      assert.ok(!(k in data), `${peran}: SPK tanpa ${k}`);
    assert.deepEqual(Object.keys(data.items[0]).filter((k) => /harga|subtotal/.test(k)), [], peran);
    assert.equal(data.items[0].spesifikasi, 'Akrilik susu', peran);
    assert.equal(data.kebutuhan_material[0].nama, 'Akrilik 3mm', peran);
    assert.equal(data.catatan_produksi, 'warna sesuai proof', peran);
  }
});

test('dokumen: Produksi boleh membuat SPK tanpa angka uang tersimpan, SPH ditolak', async () => {
  aktif = setup();
  const sph = await panggil('designer', 'POST', `/orders/${O1}/documents`, { doc_type: 'sph', data: { total: 'Rp 0' } });
  assert.equal(sph.status, 403);
  const tanpaJenis = await panggil('production', 'POST', `/orders/${O1}/documents`, { data: { total: 'Rp 0' } });
  assert.equal(tanpaJenis.status, 403, 'jenis kosong = SPH (bawaan handler)');
  const spk = await panggil('production', 'POST', `/orders/${O1}/documents`, {
    doc_type: 'spk', title: 'Surat Perintah Kerja',
    data: { catatan_produksi: 'cek proof', total: 'Rp 0', status: 'Belum Bayar', items: [{ nama: 'Neon box', harga: 'Rp 0', spesifikasi: 'Akrilik susu' }] },
  });
  assert.equal(spk.status, 201);
  assert.ok(!('total' in spk.body.data) && !('harga' in spk.body.data.items[0]));
  const tersimpan = aktif.T.order_documents.find((d) => d.id === spk.body.id).data;
  assert.equal(tersimpan.catatan_produksi, 'cek proof');
  assert.ok(!('total' in tersimpan) && !('status' in tersimpan), 'nol palsu tidak disimpan');
  assert.equal(tersimpan.items[0].spesifikasi, 'Akrilik susu');
  assert.ok(!('harga' in tersimpan.items[0]));
  const csSph = await panggil('cs', 'POST', `/orders/${O1}/documents`, { doc_type: 'sph', data: { total: 'Rp 900.000' } });
  assert.equal(csSph.status, 201, 'CS tetap membuat SPH');
});

test('penjaga tulis: kolom uang dari peran tanpa izin uang diabaikan, sisanya tersimpan', async () => {
  aktif = setup();
  const o = await panggil('designer', 'PUT', `/orders/${O1}`, { catatan: 'logo belakang', diskon: 0, diskon_flat: 0, dpp_nominal: 0 });
  assert.equal(o.status, 200, JSON.stringify(o.body));
  const row = aktif.T.orders.find((x) => x.id === O1);
  assert.equal(row.catatan, 'logo belakang');
  assert.deepEqual([row.diskon, row.diskon_flat, row.dpp_nominal], [10, 0, 900000], 'uang tidak berubah');
  assert.deepEqual(adaUang(o.body), [], 'respons tersensor');

  const it = await panggil('production', 'PUT', `/orders/${O1}/items/${I1}`, { qty: 3, harga_satuan: 0, hpp: 0 });
  assert.equal(it.status, 200, JSON.stringify(it.body));
  const item = aktif.T.order_items.find((x) => x.id === I1);
  assert.deepEqual([item.qty, item.harga_satuan, item.hpp], [3, 500000, 200000]);
  assert.ok(!('harga_satuan' in it.body));

  const cs = await panggil('cs', 'PUT', `/orders/${O1}`, { diskon: 5 });
  assert.equal(cs.status, 200);
  assert.equal(row.diskon, 5, 'CS tetap mengubah diskon');
  assert.equal(cs.body.diskon, 5);
});

test('id bukan UUID & status tak dikenal → 400 untuk semua peran (suntikan select= tertutup)', async () => {
  aktif = setup();
  // Buktikan suntikannya nyata: tanpa validasi, `&select=` di id menyematkan pembayaran.
  const bocor = await aktif.emu.sbFetch(ENV, `/orders?id=eq.${O1}&select=*,order_payments(*)`);
  assert.equal(bocor.data[0].order_payments[0].nominal, 400000);
  for (const peran of ['admin', 'designer']) {
    for (const path of [
      `/orders/${O1}&select=*,order_payments(*)`,
      `/orders/${O1}&select=*,order_payments(*)/items`,
      '/orders/bukan-uuid/timeline',
      `/orders/${O1}/items/bukan-uuid`,
      `/orders/${O1}/documents/bukan-uuid`,
      '/orders?status=done%26select%3D*,order_payments(*)',
    ]) {
      const r = await panggil(peran, 'GET', path);
      assert.equal(r.status, 400, `${peran} ${path}`);
      assert.ok(!JSON.stringify(r.body).includes('400000'), `${peran} ${path}`);
    }
  }
  assert.equal((await panggil('admin', 'GET', '/orders?status=done')).status, 200, 'status sah tetap jalan');
});

test('laporan keuangan & mutasi kas: izin keuangan; tarif PPN terbuka untuk semua', async () => {
  aktif = setup();
  const KEU = ['admin', 'cs', 'keuangan'];
  for (const peran of Object.keys(PERAN)) {
    const boleh = KEU.includes(peran);
    for (const path of ['/finance/pl?from=2026-10-01&to=2026-10-31', '/finance/neraca?to=2026-10-31', '/finance/accounts/transfers', '/finance/general-ledger?all=1&from=2026-10-01&to=2026-10-31', '/pembukuan?from=2026-10-01&to=2026-10-31']) {
      const r = await panggil(peran, 'GET', path);
      if (boleh) assert.notEqual(r.status, 403, `${peran} ${path}`);
      else assert.equal(r.status, 403, `${peran} ${path}`);
    }
    const ppn = await panggil(peran, 'GET', '/finance/settings/ppn');
    assert.equal(ppn.status, 200, `${peran}: tarif PPN`);
  }
});

test('akun kas/bank: saldo hanya untuk keuangan; penjualan, pengadaan, HR cukup nama; lainnya kosong', async () => {
  aktif = setup();
  const harap = { admin: 'saldo', cs: 'saldo', keuangan: 'saldo', kasir: 'nama', lamaCs: 'nama', pengadaan: 'nama', hrPayroll: 'nama', designer: 'kosong', production: 'kosong', marketing: 'kosong', lamaDesign: 'kosong' };
  for (const [peran, jenis] of Object.entries(harap)) {
    const r = await panggil(peran, 'GET', '/finance/accounts');
    assert.equal(r.status, 200, peran);
    if (jenis === 'kosong') { assert.deepEqual(r.body, [], peran); continue; }
    assert.equal(r.body[0].nama, 'Kas Kecil', peran);
    if (jenis === 'saldo') assert.equal(r.body[0].saldo_awal, 1000000, peran);
    else assert.deepEqual(Object.keys(r.body[0]).sort(), ['id', 'nama', 'tipe'], peran);
  }
});

test('hutang supplier: keuangan atau pengadaan', async () => {
  aktif = setup();
  const harap = { admin: 200, cs: 200, keuangan: 200, pengadaan: 200, kasir: 403, designer: 403, production: 403, marketing: 403, lamaDesign: 403 };
  for (const [peran, status] of Object.entries(harap)) {
    assert.equal((await panggil(peran, 'GET', '/hutang')).status, status, peran);
    assert.equal((await panggil(peran, 'GET', `/hutang/${id(41)}`)).status === 403, status === 403, `${peran} detail`);
  }
});

test('respons tersensor tetap membawa header CORS', async () => {
  aktif = setup();
  for (const path of [`/orders/${O1}`, `/orders/${O1}/payments`, `/orders/${O1}/items`, `/orders/${O1}/documents`, '/timeline-orders', '/finance/accounts']) {
    const r = await panggil('designer', 'GET', path);
    assert.equal(r.headers.get('Access-Control-Allow-Origin'), ORIGIN, path);
    assert.match(r.headers.get('Content-Type') || '', /application\/json/, path);
  }
});
