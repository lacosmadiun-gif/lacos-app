import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSubscriptionsHandler, parseSubscriptionBody, nextDue, jumlahTagihan, bungaEfektif,
  pecahAngsuran, statusCicilan, cekCicilan,
} from '../modules/subscriptions-handler.js';

// Angka sintetis (bukan kontrak pemilik): pinjaman 100 jt, bunga efektif 1%/bulan, 12× angsuran.
const P = 100_000_000;
const R = 0.01;
const A = Math.round(P * R / (1 - (1 + R) ** -12)); // 8.884.879
const SUB_ID = '11111111-1111-4111-8111-111111111111';
const CHARGE_ID = '22222222-2222-4222-8222-222222222222';
const ACC_BCA = '33333333-3333-4333-8333-333333333333';
const JE_ID = '44444444-4444-4444-8444-444444444444';
const ADMIN = { userId: '55555555-5555-4555-8555-555555555555', permissions: ['all'] };
const CICILAN = {
  id: SUB_ID, nama: 'Pickup', jenis: 'cicilan', siklus: 'monthly', tanggal_tagih: 10, next_due: '2026-12-10',
  berakhir: '2027-11-10', nominal: A, mata_uang: 'IDR', account_id: ACC_BCA, coa_kode: '5-7004',
  hutang_coa_kode: '2-2003', pokok_awal: P, aktif: true,
};

function fakeSb(routes) {
  const calls = [];
  const sbFetch = async (_env, path, opts = {}) => {
    const method = opts.method || 'GET';
    const body = opts.body ? JSON.parse(opts.body) : undefined;
    calls.push({ method, path, body });
    for (const [m, re, fn] of routes) {
      if (m === method && re.test(path)) {
        const out = fn(path, body);
        return out && Object.prototype.hasOwnProperty.call(out, 'ok') ? out : { ok: true, status: 200, data: out };
      }
    }
    throw new Error(`rute tidak ditiru: ${method} ${path}`);
  };
  return { sbFetch, calls };
}
const ok = (data) => ({ status: 200, data });
const err = (error, status) => ({ status, data: { error } });
const respond = (data, status) => ({ status, data });
const hasPermission = (u, perm) => (u?.permissions || []).some((p) => p === 'all' || p === perm || p.startsWith(`${perm}:`));
const req = (method, body) => new Request('https://w/subscriptions', { method, body: body ? JSON.stringify(body) : undefined });
const ruteJurnal = () => [
  ['GET', /^\/closed_periods/, () => []],
  ['GET', /^\/chart_of_accounts\?linked_account_id=eq\./, () => [{ id: 'c-bca', kode: '1-1102' }]],
  ['GET', /^\/chart_of_accounts\?kode=in\./, () => [{ id: 'c-hutang', kode: '2-2003' }, { id: 'c-bunga', kode: '5-7004' }, { id: 'c-bca', kode: '1-1102' }]],
  ['POST', /^\/journal_entries$/, () => [{ id: JE_ID }]],
  ['POST', /^\/journal_lines$/, () => []],
];

test('jadwal & anuitas: tanggal tagih, jumlah angsuran, bunga efektif, pecahan', () => {
  assert.equal(nextDue('2026-01-31', 31), '2026-02-28');
  assert.equal(nextDue('2026-02-28', 31), '2026-03-31');
  assert.equal(nextDue('2026-12-10', 10), '2027-01-10');
  assert.equal(jumlahTagihan('2026-12-10', '2027-11-10', 10), 12);
  assert.equal(jumlahTagihan('2027-12-10', '2027-11-10', 10), 0);
  assert.ok(Math.abs(bungaEfektif(P, A, 12) - R) < 1e-6);
  assert.equal(bungaEfektif(P, P / 12, 12), 0, 'tanpa bunga');
  assert.equal(bungaEfektif(P, 1, 12), 0, 'angka tidak cukup → 0, ditolak cekCicilan');
  assert.deepEqual(pecahAngsuran(P, R, A), { pokok: A - 1_000_000, bunga: 1_000_000 });
  assert.deepEqual(pecahAngsuran(5_000_000, R, 6_000_000, true), { pokok: 5_000_000, bunga: 1_000_000 }, 'terakhir melunasi sisa');
});

test('statusCicilan: 12 saran berurutan melunasi pokok tepat 0', () => {
  const charges = Array.from({ length: 12 }, (_, i) => ({ id: `c${i}`, subscription_id: SUB_ID, status: 'pending', jatuh_tempo: `2027-${String(i + 1).padStart(2, '0')}-10` }));
  const st = statusCicilan({ ...CICILAN, next_due: '2027-12-10' }, charges);
  assert.equal(st.angsuran_tersisa, 12);
  assert.equal(st.sisa_pokok, P);
  const saran = charges.map((c) => st.saran.get(c.id));
  assert.equal(saran.reduce((t, x) => t + x.pokok, 0), P);
  assert.ok(saran.every((x) => x.pokok + x.bunga === A));
  assert.equal(saran[0].bunga, 1_000_000);
  assert.ok(saran[11].bunga < saran[0].bunga, 'bunga turun mengikuti sisa pokok');

  const lunas = statusCicilan(CICILAN, [{ id: 'x', subscription_id: SUB_ID, status: 'paid', pokok: P }]);
  assert.equal(lunas.sisa_pokok, 0);
  assert.equal(lunas.selesai, true);
});

test('validasi cicilan: bawaan akun, wajib bulanan rupiah, angka masuk akal', () => {
  const sah = parseSubscriptionBody({ nama: 'Pickup', jenis: 'cicilan', next_due: '2026-12-10', nominal: A, pokok_awal: P, berakhir: '2027-11-10' });
  assert.equal(sah.error, undefined);
  assert.equal(sah.row.coa_kode, '5-7004');
  assert.equal(sah.row.hutang_coa_kode, '2-2003');
  assert.equal(sah.row.pokok_awal, P);
  assert.equal(cekCicilan(sah.row), null);
  assert.match(parseSubscriptionBody({ nama: 'x', jenis: 'cicilan', siklus: 'yearly', next_due: '2026-12-10', nominal: 1, pokok_awal: 1 }).error, /bulanan/);
  assert.match(parseSubscriptionBody({ nama: 'x', jenis: 'cicilan', mata_uang: 'USD', next_due: '2026-12-10', nominal: 1, pokok_awal: 1 }).error, /rupiah/);
  assert.match(parseSubscriptionBody({ nama: 'x', jenis: 'cicilan', next_due: '2026-12-10', nominal: 1, pokok_awal: 0 }).error, /Sisa pokok/);
  assert.match(parseSubscriptionBody({ nama: 'x', jenis: 'cicilan', next_due: '2026-12-10', nominal: 1, pokok_awal: 1, hutang_coa_kode: '5-7004' }).error, /liabilitas/);
  assert.match(cekCicilan({ ...sah.row, berakhir: null }), /Angsuran terakhir wajib/);
  assert.match(cekCicilan({ ...sah.row, berakhir: '2026-11-10' }), /sebelum tagihan berikutnya/);
  assert.match(cekCicilan({ ...sah.row, nominal: 5_000_000 }), /× 12 kali = Rp60\.000\.000, lebih kecil dari sisa pokok Rp100\.000\.000/);
  // Cicilan belum lunas tetap bisa dinonaktifkan (angsuran tersisa jadi 0 karena tidak aktif)
  assert.equal(cekCicilan({ ...sah.row, aktif: false, next_due: '2027-12-10' }), null);
  // Biaya rutin biasa tidak terpengaruh dan pindah ke biaya mengosongkan kolom cicilan
  const biaya = parseSubscriptionBody({ nama: 'GDrive', next_due: '2026-10-05', nominal: 45000 });
  assert.equal(biaya.row.jenis, 'biaya');
  assert.equal(biaya.row.coa_kode, '5-3013');
  assert.equal(biaya.row.pokok_awal, null);
});

test('bayar cicilan: Dr hutang pokok + Dr bunga / Cr bank, pokok & bunga tersimpan', async () => {
  // Tagihan Des menunggu, berikutnya Jan → 12 angsuran tersisa s/d Nov 2027
  const sub = { ...CICILAN, next_due: '2027-01-10' };
  const tagihan = [{ id: CHARGE_ID, subscription_id: SUB_ID, jatuh_tempo: '2026-12-10', status: 'pending' }];
  const { sbFetch, calls } = fakeSb([
    ['GET', /^\/subscriptions\?id=eq\./, () => [sub]],
    ['GET', /^\/subscription_charges\?id=eq\./, () => tagihan],
    ['GET', /^\/subscription_charges\?subscription_id=eq\./, () => tagihan],
    ...ruteJurnal(),
    ['PATCH', /^\/subscription_charges\?id=eq\..*status=in\.\(pending,skipped\)/, (_p, b) => [{ id: CHARGE_ID, ...b }]],
  ]);
  const { handleSubscriptions } = createSubscriptionsHandler({ sbFetch, ok, err, respond, hasPermission });
  const res = await handleSubscriptions(req('POST', { charge_id: CHARGE_ID, nominal: A, tanggal: '2026-10-10' }), {}, '', SUB_ID, 'pay', ADMIN);
  assert.equal(res.status, 201, JSON.stringify(res.data));
  assert.deepEqual([res.data.pokok, res.data.bunga, res.data.nominal], [A - 1_000_000, 1_000_000, A]);
  const je = calls.find((c) => c.method === 'POST' && c.path === '/journal_entries').body;
  assert.equal(je.memo, 'Cicilan Pickup — Des 2026');
  const lines = calls.find((c) => c.method === 'POST' && c.path === '/journal_lines').body;
  assert.deepEqual(lines.map((l) => [l.coa_id, l.debit, l.kredit, l.keterangan]), [
    ['c-hutang', A - 1_000_000, 0, 'Pokok'], ['c-bunga', 1_000_000, 0, 'Bunga'], ['c-bca', 0, A, null],
  ]);
});

test('bayar cicilan: bunga dari bukti leasing dipakai; pokok melebihi sisa ditolak sebelum jurnal', async () => {
  const sub = { ...CICILAN, next_due: '2027-11-10', berakhir: '2027-11-10', pokok_awal: 3_000_000, nominal: 6_000_000 };
  const mk = () => fakeSb([
    ['GET', /^\/subscriptions\?id=eq\./, () => [sub]],
    ['GET', /^\/subscription_charges\?id=eq\./, () => [{ id: CHARGE_ID, subscription_id: SUB_ID, jatuh_tempo: '2027-10-10', status: 'pending' }]],
    ['GET', /^\/subscription_charges\?subscription_id=eq\./, () => [{ id: CHARGE_ID, subscription_id: SUB_ID, jatuh_tempo: '2027-10-10', status: 'pending' }]],
    ...ruteJurnal(),
    ['PATCH', /^\/subscription_charges\?id=eq\./, (_p, b) => [{ id: CHARGE_ID, ...b }]],
  ]);
  let { sbFetch, calls } = mk();
  let h = createSubscriptionsHandler({ sbFetch, ok, err, respond, hasPermission });
  const tolak = await h.handleSubscriptions(req('POST', { charge_id: CHARGE_ID, nominal: 6_000_000, bunga: 100_000 }), {}, '', SUB_ID, 'pay', ADMIN);
  assert.equal(tolak.status, 422);
  assert.match(tolak.data.error, /melebihi sisa hutang Rp3\.000\.000/);
  assert.ok(!calls.some((c) => c.path === '/journal_entries'));

  ({ sbFetch, calls } = mk());
  h = createSubscriptionsHandler({ sbFetch, ok, err, respond, hasPermission });
  const res = await h.handleSubscriptions(req('POST', { charge_id: CHARGE_ID, nominal: 6_000_000, bunga: 3_150_000 }), {}, '', SUB_ID, 'pay', ADMIN);
  assert.equal(res.status, 201, JSON.stringify(res.data));
  assert.deepEqual([res.data.pokok, res.data.bunga], [2_850_000, 3_150_000]);
});

test('daftar: sisa hutang, angsuran tersisa, saran per tagihan, ringkasan terpisah dari biaya', async () => {
  const { sbFetch } = fakeSb([
    ['POST', /^\/rpc\/subscription_generate_due$/, () => 0],
    ['GET', /^\/subscriptions\?select=/, () => [
      { ...CICILAN, next_due: '2027-01-10' },
      { id: 'g', nama: 'GDrive', jenis: 'biaya', siklus: 'yearly', nominal: 1_200_000, aktif: true },
    ]],
    ['GET', /^\/subscription_charges\?select=/, () => [{ id: CHARGE_ID, subscription_id: SUB_ID, jatuh_tempo: '2026-12-10', status: 'pending' }]],
  ]);
  const { handleSubscriptions } = createSubscriptionsHandler({ sbFetch, ok, err, respond, hasPermission });
  const res = await handleSubscriptions(req('GET'), {}, '', null, null, ADMIN);
  assert.equal(res.status, 200);
  const pickup = res.data.subscriptions.find((s) => s.id === SUB_ID);
  assert.deepEqual([pickup.cicilan.sisa_pokok, pickup.cicilan.angsuran_tersisa, pickup.cicilan.selesai], [P, 12, false]);
  assert.ok(Math.abs(pickup.cicilan.bunga_bulanan - R) < 1e-6);
  assert.deepEqual(res.data.charges[0].saran, { pokok: A - 1_000_000, bunga: 1_000_000 });
  assert.deepEqual([res.data.ringkasan.per_bulan, res.data.ringkasan.cicilan_per_bulan, res.data.ringkasan.sisa_hutang], [100_000, A, P]);
});
