import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createOrdersCoreHandler } from '../modules/orders-core-handler.js';
import { todayWib } from '../modules/hr-common.js';
import { VALID_TRANSITIONS } from '../modules/workflow.js';
import { createPostgrestEmulator } from '../../scripts/postgrest-emulator.mjs';

// Finalisasi satu langkah + aturan potong stok (Okt 2026).
//
// Data produksi Agt–Okt 2026: klik Finalisasi (siap diserahkan → diambil → selesai) selalu
// beruntun dalam 2 menit, jadi `production_done → done` kini satu langkah dengan cara serah
// tercatat di riwayat. Order direct dulu dipotong stoknya di production_done DAN lagi di done
// (79 potongan ganda) — sekarang hanya produksi selesai atau penjualan langsung yang memotong.
const ORDER = '0e0e0e0e-0e0e-4e0e-8e0e-0e0e0e0e0e0e';
const MAT = '0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f';
const TIPE_MUTASI = ['opname', 'penjualan', 'pembelian', 'koreksi']; // CHECK stok_mutasi_tipe_check
const COA = ['1-1200', '1-1300', '2-1001', '4-1001', '4-1003', '4-1004', '4-1005', '5-1001'];
const helpers = { ok: (body) => ({ status: 200, body }), err: (message, status) => ({ status, body: { error: message } }), respond: (body, status) => ({ status, body }) };
const tick = () => new Promise(r => setImmediate(r));

// Broadcast realtime memakai fetch global — dicegat, tidak ada jaringan.
const broadcasts = [];
const fetchAsli = globalThis.fetch;
before(() => {
  globalThis.fetch = async (url, init = {}) => {
    broadcasts.push({ url: String(url), body: init.body ? JSON.parse(init.body) : null });
    return new Response('{}', { status: 200 });
  };
});
after(() => { globalThis.fetch = fetchAsli; });

function setup({ status, orderType = 'design_prod', stok = 10, mutasi = [], closed = false, failOn } = {}) {
  const hariIni = todayWib();
  const T = {
    orders: [{
      id: ORDER, status, order_type: orderType, nomor_order: 'INV-20261010-001', customer_nama: 'Toko Contoh',
      customer_id: null, customer_telp: '6281234567890', trello_card_id: 'card-1', diskon: 0, diskon_flat: 0,
      tax_ppn: false, tax_pph: false, assigned_user_id: null, catatan: null,
    }],
    order_items: [{ id: 'i1', order_id: ORDER, tipe: 'material', ref_id: MAT, material_id: null, qty: 4, satuan: 'pcs', harga_satuan: 50000, hpp: 10000, nama: 'Akrilik 3mm' }],
    order_attachments: [{ id: 'a1', order_id: ORDER, is_deleted: false }],
    order_payments: [{ id: 'p1', order_id: ORDER, nominal: 200000 }],
    order_timeline: [],
    materials: [{ id: MAT, nama: 'Akrilik 3mm', jenis: 'bahan', unit: 'pcs', stok_qty: stok, harga_beli: 10000, avg_cost: 0 }],
    products: [],
    stok_mutasi: mutasi.map((m, i) => ({ id: `mut-awal-${i}`, material_id: MAT, ref_id: ORDER, created_at: '2026-10-09T03:00:00Z', ...m })),
    closed_periods: closed ? [{ id: 'cp1', period_start: hariIni.slice(0, 8) + '01', period_end: hariIni }] : [],
    settings: [{ id: 1, hpp_method: 'perpetual', hpp_periodic_since: null, ppn_rate: 12 }],
    chart_of_accounts: COA.map(kode => ({ id: `coa-${kode}`, kode })),
    journal_entries: [],
    journal_lines: [],
    notifications: [],
    push_subscriptions: [],
    app_users: [{ id: 'u-prod', active: true, role_id: 'r-prod' }, { id: 'u-cs', active: true, role_id: 'r-cs' }],
    roles: [{ id: 'r-prod', kind: 'production' }, { id: 'r-cs', kind: 'cs' }],
    customers: [],
  };
  const emu = createPostgrestEmulator({
    tables: T,
    relations: { app_users: { roles: { table: 'roles', many: false, local: 'role_id' } } },
    beforeWrite: ({ table, row }) => {
      if (table === 'stok_mutasi' && !TIPE_MUTASI.includes(row.tipe)) {
        throw { code: '23514', message: 'new row violates check constraint "stok_mutasi_tipe_check"' };
      }
    },
    failOn,
  });
  // Sela antar-request supaya dua PUT yang berjalan bersamaan saling melihat hasil tulisnya.
  const sbFetch = async (env, path, opts) => { await tick(); return emu.sbFetch(env, path, opts); };
  const trello = [];
  const stubs = {
    syncTrelloByOrderStatus: async (_env, _order, st) => { trello.push(st); return {}; },
    trelloRenameCard: async () => ({}), trelloDeleteCard: async () => ({}), ensureTrelloCard: async () => ({}),
  };
  const pending = [];
  const ctx = { waitUntil: (p) => pending.push(p) };
  const handler = createOrdersCoreHandler({ sbFetch, ...helpers, ...stubs });
  const env = { SUPABASE_URL: 'https://sb.test', SUPABASE_KEY: 'kunci-tes' };
  const put = (body) => handler(
    new Request(`https://api.test/orders/${ORDER}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    env, '', ORDER, { userId: 'u-cs', nama: 'CS Toko' }, ctx,
  );
  const tulis = () => emu.calls.filter(c => c.method !== 'GET');
  const tulisStok = () => tulis().filter(c => c.path.startsWith('/materials') || c.path.startsWith('/stok_mutasi'));
  const penjualan = () => T.stok_mutasi.filter(m => m.tipe === 'penjualan' && m.ref_id === ORDER);
  const notif = () => tulis().filter(c => c.path === '/notifications');
  const order = () => T.orders[0];
  const stokSekarang = () => T.materials[0].stok_qty;
  broadcasts.length = 0;
  return { T, emu, put, trello, tulis, tulisStok, penjualan, notif, order, stokSekarang, settle: () => Promise.allSettled(pending) };
}

// Order yang sampai di production_done sudah dipotong stoknya saat produksi selesai.
const SUDAH_DIPOTONG = [{ tipe: 'penjualan', qty_delta: -4, keterangan: 'Order INV-20261010-001' }];

test('transisi: Finalisasi satu langkah ditambahkan, jalur bertahap lama tetap sah', () => {
  assert.deepEqual(VALID_TRANSITIONS.production_done.slice().sort(), ['done', 'handover_pending', 'installation_scheduled']);
  assert.deepEqual(VALID_TRANSITIONS.handover_pending.slice().sort(), ['done', 'installation_scheduled', 'picked_up']);
  assert.deepEqual(VALID_TRANSITIONS.installation_scheduled.slice().sort(), ['done', 'installation_done']);
  assert.deepEqual(VALID_TRANSITIONS.picked_up, ['done']);
  assert.deepEqual(VALID_TRANSITIONS.installation_done, ['done']);
  assert.deepEqual(VALID_TRANSITIONS.done, [], 'done tetap terminal');
  assert.ok(!VALID_TRANSITIONS.in_production.includes('done'), 'produksi tidak bisa melompat ke selesai');
});

test('production_done → done tanpa cara serah → 422, tanpa tulis apa pun', async () => {
  const s = setup({ status: 'production_done', mutasi: SUDAH_DIPOTONG });
  const r = await s.put({ status: 'done' });
  assert.equal(r.status, 422);
  assert.match(r.body.error, /Pilih cara serah/);
  assert.equal(s.tulis().length, 0);
  assert.equal(s.order().status, 'production_done');
});

test('cara serah tak dikenal → 422, tanpa tulis apa pun', async () => {
  for (const cara of ['dikirim', 'constructor', 'toString']) {
    const s = setup({ status: 'production_done', mutasi: SUDAH_DIPOTONG });
    const r = await s.put({ status: 'done', cara_serah: cara });
    assert.equal(r.status, 422, cara);
    assert.match(r.body.error, /Cara serah tidak dikenal/);
    assert.equal(s.tulis().length, 0);
  }
});

test('production_done → done (diambil): satu langkah, riwayat bercara serah, jurnal, tanpa potong stok', async () => {
  const s = setup({ status: 'production_done', mutasi: SUDAH_DIPOTONG, stok: 6 });
  const r = await s.put({ status: 'done', cara_serah: 'diambil' });
  await s.settle();
  assert.equal(r.status, 200);
  assert.equal(s.order().status, 'done');
  assert.deepEqual(r.body.warnings, []);

  assert.equal(s.T.order_timeline.length, 1);
  const tl = s.T.order_timeline[0];
  assert.equal(tl.action, 'Order selesai — diambil pelanggan');
  assert.deepEqual([tl.status_from, tl.status_to], ['production_done', 'done']);

  // cara_serah bukan kolom tabel: tidak boleh ikut PATCH ke PostgREST
  const patchBody = s.tulis().filter(c => c.method === 'PATCH' && c.path.startsWith('/orders'));
  assert.ok(patchBody.length >= 2);
  assert.ok(patchBody.every(c => !('cara_serah' in JSON.parse(c.body))), 'cara_serah dibuang dari body');

  assert.equal(s.tulisStok().length, 0, 'stok sudah dipotong saat produksi selesai');
  assert.equal(s.stokSekarang(), 6);
  assert.equal(s.notif().length, 0, 'selesai tidak mengirim notifikasi');
  assert.deepEqual(s.trello, ['done'], 'kartu Trello diarsipkan lewat sinkron status done');
  assert.equal(broadcasts.length, 1);
  assert.equal(broadcasts[0].body.messages[0].payload.change, 'status');

  const memo = s.T.journal_entries.map(j => j.memo).sort();
  assert.deepEqual(memo, ['HPP Penjualan — INV-20261010-001', 'Pengakuan Pendapatan — INV-20261010-001']);
});

test('handover_pending → done (dipasang) dan jalur lama tanpa cara: tersirat dari status', async () => {
  const kasus = [
    { status: 'handover_pending', body: { cara_serah: 'dipasang' }, aksi: 'Order selesai — dipasang' },
    { status: 'picked_up', body: {}, aksi: 'Order selesai — diambil pelanggan' },
    { status: 'installation_scheduled', body: {}, aksi: 'Order selesai — dipasang' },
    { status: 'installation_done', body: {}, aksi: 'Order selesai — dipasang' },
  ];
  for (const k of kasus) {
    const s = setup({ status: k.status, mutasi: SUDAH_DIPOTONG });
    const r = await s.put({ status: 'done', ...k.body });
    await s.settle();
    assert.equal(r.status, 200, k.status);
    assert.equal(s.T.order_timeline[0]?.action, k.aksi, k.status);
    assert.equal(s.tulisStok().length, 0, k.status);
  }
});

test('production_done → installation_scheduled: satu notifikasi produksi + catatan jadwal', async () => {
  const s = setup({ status: 'production_done', mutasi: SUDAH_DIPOTONG });
  const r = await s.put({ status: 'installation_scheduled', catatan_timeline: 'Pasang Sabtu 10.00' });
  await s.settle();
  assert.equal(r.status, 200);
  assert.equal(s.order().status, 'installation_scheduled');
  const tl = s.T.order_timeline[0];
  assert.equal(tl.action, 'Pemasangan dijadwalkan');
  assert.equal(tl.catatan, 'Pasang Sabtu 10.00');
  assert.equal(s.notif().length, 1);
  assert.equal(s.T.notifications[0].role_tag, 'production');
  assert.equal(s.tulisStok().length, 0);
  assert.equal(s.T.journal_entries.length, 0, 'jurnal baru di done');
});

test('order direct lewat produksi: stok dipotong SEKALI (dulu lagi saat done)', async () => {
  const s = setup({ status: 'in_production', orderType: 'direct' });
  const a = await s.put({ status: 'production_done' });
  await s.settle();
  assert.equal(a.status, 200);
  assert.equal(s.stokSekarang(), 6);
  assert.equal(s.penjualan().length, 1);

  const b = await s.put({ status: 'done', cara_serah: 'diambil' });
  await s.settle();
  assert.equal(b.status, 200);
  assert.equal(s.stokSekarang(), 6, 'tidak dipotong lagi');
  assert.equal(s.penjualan().length, 1);
});

test('order direct jalur bertahap lama picked_up → done: tidak memotong stok', async () => {
  const s = setup({ status: 'picked_up', orderType: 'direct', mutasi: SUDAH_DIPOTONG, stok: 6 });
  const r = await s.put({ status: 'done' });
  await s.settle();
  assert.equal(r.status, 200);
  assert.equal(s.tulisStok().length, 0);
  assert.equal(s.stokSekarang(), 6);
  assert.equal(s.T.order_timeline[0].action, 'Order selesai — diambil pelanggan');
});

test('penjualan langsung confirmed → done: dipotong sekali, juga saat dua PUT bersamaan', async () => {
  const s = setup({ status: 'confirmed', orderType: 'direct' });
  const [a, b] = await Promise.all([s.put({ status: 'done' }), s.put({ status: 'done' })]);
  await s.settle();
  assert.deepEqual([a.status, b.status], [200, 200]);
  assert.equal([a, b].filter(r => r.body.duplicate).length, 1, 'request kembar dijawab idempoten');
  assert.equal(s.stokSekarang(), 6);
  assert.equal(s.penjualan().length, 1);
  assert.equal(s.T.order_timeline.length, 1);
  assert.equal(s.T.order_timeline[0].action, 'Order direct selesai');
  assert.equal(s.T.journal_entries.filter(j => j.memo.startsWith('Pengakuan Pendapatan')).length, 1);
});

test('dua PUT Selesaikan bersamaan dari Finalisasi: satu riwayat, satu jurnal pendapatan', async () => {
  const s = setup({ status: 'production_done', mutasi: SUDAH_DIPOTONG });
  const rs = await Promise.all([s.put({ status: 'done', cara_serah: 'diambil' }), s.put({ status: 'done', cara_serah: 'diambil' })]);
  await s.settle();
  assert.ok(rs.every(r => r.status === 200));
  assert.equal(rs.filter(r => r.body.duplicate).length, 1);
  assert.equal(s.T.order_timeline.length, 1);
  assert.equal(s.T.journal_entries.filter(j => j.memo.startsWith('Pengakuan Pendapatan')).length, 1);
});

test('diulang sesudah PATCH body gagal: stok tidak dipotong dua kali, ada peringatan', async () => {
  let gagalSekali = true;
  const s = setup({
    status: 'in_production',
    failOn: (method, path) => {
      if (gagalSekali && method === 'PATCH' && path === `/orders?id=eq.${ORDER}`) { gagalSekali = false; return true; }
      return false;
    },
  });
  const a = await s.put({ status: 'production_done' });
  assert.equal(a.status, 500);
  assert.equal(s.order().status, 'in_production', 'klaim status dikembalikan');
  assert.equal(s.stokSekarang(), 6, 'potongan pertama sudah terjadi');

  const b = await s.put({ status: 'production_done' });
  await s.settle();
  assert.equal(b.status, 200);
  assert.equal(s.order().status, 'production_done');
  assert.equal(s.stokSekarang(), 6, 'tidak dipotong lagi');
  assert.equal(s.penjualan().length, 1);
  assert.ok(b.body.warnings.some(w => /sudah pernah dipotong/.test(w)));
});

test('penjaga potong stok gagal dibaca → 503 SEBELUM klaim status', async () => {
  const s = setup({
    status: 'in_production',
    failOn: (method, path) => method === 'GET' && path.startsWith(`/stok_mutasi?ref_id=eq.${ORDER}&tipe=eq.penjualan`),
  });
  const r = await s.put({ status: 'production_done' });
  assert.equal(r.status, 503);
  assert.equal(s.tulis().length, 0);
  assert.equal(s.order().status, 'in_production');
});

test('periode tutup buku → 422 tanpa tulis, juga dari Finalisasi', async () => {
  const s = setup({ status: 'production_done', mutasi: SUDAH_DIPOTONG, closed: true });
  const r = await s.put({ status: 'done', cara_serah: 'diambil' });
  assert.equal(r.status, 422);
  assert.match(r.body.error, /sudah ditutup/);
  assert.equal(s.tulis().length, 0);
});

test('transisi tak sah tetap ditolak; jalur bertahap lama tetap jalan', async () => {
  for (const [dari, ke] of [['in_production', 'done'], ['design_review', 'done'], ['production_done', 'picked_up']]) {
    const s = setup({ status: dari });
    const r = await s.put({ status: ke, cara_serah: 'diambil' });
    assert.equal(r.status, 422, `${dari} → ${ke}`);
    assert.match(r.body.error, /Transisi status tidak valid/);
    assert.equal(s.tulis().length, 0);
  }
  const s = setup({ status: 'production_done', mutasi: SUDAH_DIPOTONG });
  assert.equal((await s.put({ status: 'handover_pending' })).status, 200);
  assert.equal((await s.put({ status: 'picked_up' })).status, 200);
  await s.settle();
  assert.deepEqual(s.T.order_timeline.map(t => t.action), ['Produk siap serah terima', 'Produk diambil customer']);
  assert.equal(s.tulisStok().length, 0);
});

test('cara_serah di PUT tanpa ganti status diabaikan dan tidak sampai ke PostgREST', async () => {
  const s = setup({ status: 'production_done' });
  const r = await s.put({ catatan: 'pelanggan minta dibungkus', cara_serah: 'diambil' });
  assert.equal(r.status, 200);
  const patch = s.tulis().filter(c => c.method === 'PATCH');
  assert.equal(patch.length, 1);
  assert.ok(!('cara_serah' in JSON.parse(patch[0].body)));
  assert.equal(s.order().status, 'production_done');
});
