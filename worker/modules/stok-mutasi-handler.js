// Mutasi stok manual: Stok Opname di Bahan (tipe opname) dan kerugian material dari
// Kas Keluar (dicatat sebagai koreksi). Potong stok order ada di orders-core-handler.js.
import { validateDeps } from './contracts.js';

export function createStokMutasiHandler({ sbFetch, ok, err, respond }) {
  validateDeps('createStokMutasiHandler', { sbFetch, ok, err, respond }, ['sbFetch', 'ok', 'err', 'respond']);

  return async function handleStokMutasi(request, env, origin) {
    const url    = new URL(request.url);
    const matId  = url.searchParams.get('material_id');
    const method = request.method;

    if (method === 'GET') {
      let q = '/stok_mutasi?order=created_at.desc&limit=100';
      if (matId) q = `/stok_mutasi?material_id=eq.${matId}&order=created_at.desc&limit=100`;
      const { ok: o, data } = await sbFetch(env, q);
      if (!o) return err('Gagal ambil mutasi', 500, origin);
      return ok(data, origin);
    }

    if (method === 'POST') {
      const body = await request.json();
      const { material_id, qty_delta, tipe = 'opname' } = body;
      let { keterangan } = body;
      if (!material_id || qty_delta === undefined) return err('material_id dan qty_delta wajib', 400, origin);
      const delta = Number(qty_delta);
      if (!Number.isFinite(delta) || delta === 0) return err('qty_delta tidak valid', 422, origin);
      // Tipe yang diterima CHECK stok_mutasi.tipe — 'penjualan' hanya dari alur order.
      // 'kerugian' (Kas Keluar → kerugian material) dicatat sebagai koreksi: dulu ditolak
      // CHECK SESUDAH stok di-PATCH, jadi stok berkurang tanpa catatan dan pengguna melihat
      // error (simpan ulang = berkurang lagi).
      let tipeMutasi = tipe;
      if (tipe === 'kerugian') {
        tipeMutasi = 'koreksi';
        keterangan = `Kerugian material: ${keterangan || '-'}`;
      }
      if (!['opname', 'koreksi', 'pembelian'].includes(tipeMutasi)) return err('Tipe mutasi stok tidak dikenal', 422, origin);

      const { data: matD } = await sbFetch(env, `/materials?id=eq.${material_id}&select=stok_qty,nama`);
      const mat = Array.isArray(matD) ? matD[0] : null;
      if (!mat) return err('Material tidak ditemukan', 404, origin);

      const stokLama = Number(mat.stok_qty) || 0;
      const newStok = stokLama + delta;
      if (newStok < 0) {
        return err(`Stok ${mat.nama || 'material'} tidak cukup`, 422, origin);
      }
      const nowIso = new Date().toISOString();
      const patchRes = await sbFetch(env, `/materials?id=eq.${material_id}`, {
        method: 'PATCH',
        body: JSON.stringify({ stok_qty: newStok, updated_at: nowIso }),
      });
      if (!patchRes.ok) return err('Gagal update stok', 500, origin);
      const mutRes = await sbFetch(env, '/stok_mutasi', {
        method: 'POST',
        body: JSON.stringify({ material_id, tipe: tipeMutasi, qty_delta: delta, keterangan, stok_qty_baru: newStok }),
      });
      if (!mutRes.ok) {
        // Stok tidak boleh berubah tanpa catatan mutasinya.
        await sbFetch(env, `/materials?id=eq.${material_id}`, {
          method: 'PATCH',
          body: JSON.stringify({ stok_qty: stokLama, updated_at: new Date().toISOString() }),
        }).catch(() => null);
        return err('Gagal catat mutasi — stok tidak diubah', 500, origin);
      }
      const saved = Array.isArray(mutRes.data) ? mutRes.data[0] : mutRes.data;
      return respond({ ...saved, stok_qty_baru: newStok }, 201, origin);
    }

    return err('Method tidak diizinkan', 405, origin);
  };
}
