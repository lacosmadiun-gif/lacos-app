import test from 'node:test';
import assert from 'node:assert/strict';
import { createStokMutasiHandler } from '../modules/stok-mutasi-handler.js';
import { createPostgrestEmulator } from '../../scripts/postgrest-emulator.mjs';

// POST /stok-mutasi — Stok Opname di Bahan dan kerugian material dari Kas Keluar.
// Bug sampai Okt 2026: Kas Keluar "kerugian material" mengirim tipe 'kerugian', yang ditolak
// CHECK stok_mutasi SESUDAH stok di-PATCH → stok berkurang tanpa catatan, pengguna melihat
// error, dan Simpan ulang memotong lagi (serta mencatat Kas Keluar dobel).
const MAT = '0a0a0a0a-0a0a-4a0a-8a0a-0a0a0a0a0a0a';
const TIPE_MUTASI = ['opname', 'penjualan', 'pembelian', 'koreksi']; // CHECK stok_mutasi_tipe_check
const helpers = {
  ok: (body) => ({ status: 200, body }),
  err: (message, status) => ({ status, body: { error: message } }),
  respond: (body, status) => ({ status, body }),
};

function setup({ stok = 10, failOn } = {}) {
  const T = { materials: [{ id: MAT, nama: 'Akrilik 3mm', stok_qty: stok }], stok_mutasi: [] };
  const emu = createPostgrestEmulator({
    tables: T,
    beforeWrite: ({ table, row }) => {
      if (table === 'stok_mutasi' && !TIPE_MUTASI.includes(row.tipe)) {
        throw { code: '23514', message: 'new row violates check constraint "stok_mutasi_tipe_check"' };
      }
    },
    failOn,
  });
  const handle = createStokMutasiHandler({ sbFetch: emu.sbFetch, ...helpers });
  const post = (body) => handle(new Request('https://api.test/stok-mutasi', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }), {}, '');
  const tulis = () => emu.calls.filter(c => c.method !== 'GET');
  return { T, post, tulis, stok: () => T.materials[0].stok_qty };
}

test('kerugian material dicatat sebagai koreksi berketerangan', async () => {
  const s = setup();
  const r = await s.post({ material_id: MAT, qty_delta: -2, tipe: 'kerugian', keterangan: 'Akrilik pecah saat dipotong' });
  assert.equal(r.status, 201);
  assert.equal(s.stok(), 8);
  assert.equal(s.T.stok_mutasi.length, 1);
  const m = s.T.stok_mutasi[0];
  assert.equal(m.tipe, 'koreksi');
  assert.equal(m.qty_delta, -2);
  assert.equal(m.stok_qty_baru, 8);
  assert.equal(m.keterangan, 'Kerugian material: Akrilik pecah saat dipotong');
});

test('opname tetap bawaan', async () => {
  const s = setup();
  const r = await s.post({ material_id: MAT, qty_delta: 3, keterangan: 'Stok opname' });
  assert.equal(r.status, 201);
  assert.equal(s.T.stok_mutasi[0].tipe, 'opname');
  assert.equal(s.stok(), 13);
});

test('catatan mutasi gagal → stok dikembalikan, bukan berkurang diam-diam', async () => {
  const s = setup({ failOn: (method, path) => method === 'POST' && path === '/stok_mutasi' });
  const r = await s.post({ material_id: MAT, qty_delta: -2, tipe: 'kerugian', keterangan: 'pecah' });
  assert.equal(r.status, 500);
  assert.match(r.body.error, /stok tidak diubah/);
  assert.equal(s.stok(), 10);
  assert.equal(s.T.stok_mutasi.length, 0);
});

test('tipe tak dikenal / penjualan / qty tidak valid → 422 tanpa tulis', async () => {
  const kasus = [
    { qty_delta: -1, tipe: 'hilang' },
    { qty_delta: -1, tipe: 'penjualan' }, // hanya dari alur order (ber-ref_id)
    { qty_delta: 'abc', tipe: 'opname' },
    { qty_delta: 0, tipe: 'opname' },
  ];
  for (const k of kasus) {
    const s = setup();
    const r = await s.post({ material_id: MAT, keterangan: 'x', ...k });
    assert.equal(r.status, 422, JSON.stringify(k));
    assert.equal(s.tulis().length, 0, JSON.stringify(k));
    assert.equal(s.stok(), 10);
  }
});

test('stok tidak cukup → 422 tanpa tulis', async () => {
  const s = setup({ stok: 1 });
  const r = await s.post({ material_id: MAT, qty_delta: -2, tipe: 'kerugian', keterangan: 'pecah' });
  assert.equal(r.status, 422);
  assert.match(r.body.error, /tidak cukup/);
  assert.equal(s.tulis().length, 0);
});
