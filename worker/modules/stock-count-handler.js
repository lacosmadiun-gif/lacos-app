import { validateDeps } from './contracts.js';
import { sbRpc, sbFetchAll, hasExactPerm } from './hr-common.js';
import { getHppMethod, isBebanOn } from './hpp-method.js';
import { isJasaMaterial } from './bom-cost.js';

/**
 * Opname bulanan — dasar HPP bahan metode periodik (docs/HPP_PERIODIK_PLAN.md §5).
 *
 *   GET  /stock-counts                  daftar opname
 *   POST /stock-counts                  buat draft: satu baris per material `ikut_opname`
 *   GET  /stock-counts/materials        material + usulan material utama (Pareto 90 hari)
 *   PUT  /stock-counts/materials        tandai / lepas `ikut_opname`
 *   GET  /stock-counts/:id              baris hitungan + pratinjau jurnal
 *   PUT  /stock-counts/:id/lines        simpan hitungan fisik (autosave, bisa bertahap)
 *   POST /stock-counts/:id/post         posting — fungsi DB post_stock_count, satu transaksi
 *   POST /stock-counts/:id/void         batalkan — fungsi DB void_stock_count
 *
 * Izin dicek di sini, bukan hanya di menu: menghitung stok (gudang) dan
 * memposting jurnal (keuangan) sengaja dipisah.
 */

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const USULAN_HARI = 90;
const USULAN_CAKUPAN = 0.8;

export function createStockCountHandler({ sbFetch, ok, err, respond, hasPermission }) {
  validateDeps(
    'createStockCountHandler',
    { sbFetch, ok, err, respond, hasPermission },
    ['sbFetch', 'ok', 'err', 'respond', 'hasPermission'],
  );

  const bolehLihatNilai = (user) => hasPermission(user, 'database:see_hpp') || hasPermission(user, 'keuangan:view');
  const hargaHidup = (m) => Number(m?.avg_cost) || Number(m?.harga_beli) || 0;

  function rpcError(e, origin) {
    const status = e.code === 'P0002' ? 404 : (e.code === 'P0001' || e.code === '23505') ? 422 : 500;
    return err(e.message || 'Gagal memproses opname', status, origin);
  }

  async function bacaHeader(env, id) {
    const { ok: hOk, data } = await sbFetch(env, `/stock_counts?id=eq.${id}&select=*&limit=1`);
    return hOk && Array.isArray(data) ? data[0] || null : null;
  }

  // ── Usulan material utama: nilai beli bahan baku + nilai pakai 90 hari ──────
  async function materialDenganUsulan(env) {
    const sejak = new Date(Date.now() - USULAN_HARI * 86400000).toISOString().slice(0, 10);
    const [mats, pos, mutasi] = await Promise.all([
      sbFetchAll(sbFetch, env, '/materials?select=id,nama,jenis,unit,stok_qty,avg_cost,harga_beli,ikut_opname&order=nama.asc,id.asc'),
      sbFetchAll(sbFetch, env, `/purchases?created_at=gte.${sejak}&status=not.in.(draft,voided)&select=id,kategori&order=id.asc`),
      sbFetchAll(sbFetch, env, `/stok_mutasi?tipe=eq.penjualan&created_at=gte.${sejak}&select=material_id,qty_delta&order=id.asc`),
    ]);
    if (!mats.ok) throw new Error(mats.error || 'Gagal memuat material');

    const kategoriPo = new Map((pos.data || []).map(p => [p.id, p.kategori || 'bahan_baku']));
    const beliBahan = new Map();
    const beliLain = new Map();
    const poIds = [...kategoriPo.keys()];
    for (let i = 0; i < poIds.length; i += 150) {
      const chunk = poIds.slice(i, i + 150);
      const { data } = await sbFetch(env, `/purchase_items?purchase_id=in.(${chunk.join(',')})&select=purchase_id,material_id,qty,unit_cost&limit=5000`);
      for (const it of Array.isArray(data) ? data : []) {
        if (!it.material_id) continue;
        const nilai = (Number(it.qty) || 0) * (Number(it.unit_cost) || 0);
        const target = kategoriPo.get(it.purchase_id) === 'bahan_baku' ? beliBahan : beliLain;
        target.set(it.material_id, (target.get(it.material_id) || 0) + nilai);
      }
    }
    const byId = new Map(mats.data.map(m => [m.id, m]));
    const pakai = new Map();
    for (const mt of mutasi.data || []) {
      const m = byId.get(mt.material_id);
      if (!m) continue;
      pakai.set(m.id, (pakai.get(m.id) || 0) + Math.abs(Number(mt.qty_delta) || 0) * hargaHidup(m));
    }

    const rows = mats.data
      .filter(m => !isJasaMaterial(m))
      .map(m => {
        const bahan = beliBahan.get(m.id) || 0;
        const lain = beliLain.get(m.id) || 0;
        return {
          id: m.id, nama: m.nama, jenis: m.jenis, unit: m.unit,
          stok_qty: Number(m.stok_qty) || 0,
          ikut_opname: !!m.ikut_opname,
          // Dibeli lewat PO subkon/penolong/perlengkapan saja = langsung jadi beban,
          // tidak pernah masuk 1-1300. Menghitungnya di opname akan mengurangi HPP
          // untuk barang yang biayanya sudah diakui.
          dibeli_sebagai_beban: lain > 0 && bahan === 0,
          skor: bahan + (pakai.get(m.id) || 0),
        };
      })
      .sort((a, b) => b.skor - a.skor || a.nama.localeCompare(b.nama));

    const layak = rows.filter(r => !r.dibeli_sebagai_beban && r.skor > 0);
    const total = layak.reduce((s, r) => s + r.skor, 0);
    let kumulatif = 0;
    const usulan = new Set();
    for (const r of layak) {
      if (total > 0 && kumulatif / total >= USULAN_CAKUPAN) break;
      usulan.add(r.id);
      kumulatif += r.skor;
    }
    return rows.map((r, i) => ({ ...r, peringkat: i + 1, usulan: usulan.has(r.id) }));
  }

  return async function handleStockCounts(request, env, origin, segments, user) {
    const method = request.method;
    const id = segments[1] || null;
    const sub = segments[2] || null;
    const lihatNilai = bolehLihatNilai(user);

    // ── /stock-counts/materials ──────────────────────────────────────────────
    if (id === 'materials' && !sub) {
      if (method === 'GET') {
        if (!hasPermission(user, 'database:view')) return err('Butuh izin Database', 403, origin);
        try {
          const rows = await materialDenganUsulan(env);
          return ok(rows.map(r => (lihatNilai ? r : { ...r, skor: undefined })), origin);
        } catch (e) {
          return err(e.message, 500, origin);
        }
      }
      if (method === 'PUT') {
        if (!hasExactPerm(user, 'database:edit')) return err('Butuh izin ubah Database', 403, origin);
        const body = await request.json().catch(() => ({}));
        const ikut = (Array.isArray(body.ikut) ? body.ikut : []).filter(x => UUID.test(x));
        const lepas = (Array.isArray(body.lepas) ? body.lepas : []).filter(x => UUID.test(x));
        if (!ikut.length && !lepas.length) return err('Tidak ada material yang diubah', 400, origin);
        for (const [ids, nilai] of [[ikut, true], [lepas, false]]) {
          if (!ids.length) continue;
          const { ok: pOk } = await sbFetch(env, `/materials?id=in.(${ids.join(',')})`, {
            method: 'PATCH',
            headers: { Prefer: 'return=minimal' },
            body: JSON.stringify({ ikut_opname: nilai }),
          });
          if (!pOk) return err('Gagal menyimpan pilihan material', 500, origin);
        }
        // Draft yang sedang berjalan ikut menyesuaikan: material baru ditambahkan,
        // yang dilepas dibuang selama belum dihitung.
        const { data: drafts } = await sbFetch(env, '/stock_counts?status=eq.draft&select=id');
        for (const d of Array.isArray(drafts) ? drafts : []) {
          if (ikut.length) {
            await sbFetch(env, '/stock_count_lines?on_conflict=stock_count_id,material_id', {
              method: 'POST',
              headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
              body: JSON.stringify(ikut.map(material_id => ({ stock_count_id: d.id, material_id }))),
            });
          }
          if (lepas.length) {
            await sbFetch(env, `/stock_count_lines?stock_count_id=eq.${d.id}&material_id=in.(${lepas.join(',')})&qty_fisik=is.null`, {
              method: 'DELETE',
            });
          }
        }
        return ok({ ikut: ikut.length, lepas: lepas.length }, origin);
      }
      return err('Method tidak diizinkan', 405, origin);
    }

    // ── /stock-counts ────────────────────────────────────────────────────────
    if (!id) {
      if (method === 'GET') {
        if (!hasPermission(user, 'database:view')) return err('Butuh izin Database', 403, origin);
        const [{ data: list, ok: lOk }, metode] = await Promise.all([
          sbFetch(env, '/stock_counts?select=*&order=period_end.desc,created_at.desc&limit=36'),
          getHppMethod(sbFetch, env),
        ]);
        if (!lOk) return err('Gagal memuat opname', 500, origin);
        const counts = Array.isArray(list) ? list : [];
        const progres = new Map();
        if (counts.length) {
          const lines = await sbFetchAll(sbFetch, env,
            `/stock_count_lines?stock_count_id=in.(${counts.map(c => c.id).join(',')})&select=stock_count_id,qty_fisik&order=id.asc`);
          for (const l of lines.data || []) {
            const p = progres.get(l.stock_count_id) || { baris: 0, dihitung: 0 };
            p.baris++;
            if (l.qty_fisik !== null && l.qty_fisik !== undefined) p.dihitung++;
            progres.set(l.stock_count_id, p);
          }
        }
        return ok({
          metode,
          opname: counts.map(c => {
            const base = { ...c, ...(progres.get(c.id) || { baris: 0, dihitung: 0 }) };
            if (!lihatNilai) for (const k of ['saldo_buku', 'nilai_fisik', 'nilai_transit', 'selisih']) delete base[k];
            return base;
          }),
        }, origin);
      }

      if (method === 'POST') {
        if (!hasExactPerm(user, 'database:stock_adjust')) return err('Butuh izin penyesuaian stok', 403, origin);
        const body = await request.json().catch(() => ({}));
        const periodEnd = String(body.period_end || '');
        const mode = body.mode === 'transisi' ? 'transisi' : 'rutin';
        if (!ISO_DATE.test(periodEnd)) return err('Tanggal opname wajib (YYYY-MM-DD)', 400, origin);
        if (mode === 'transisi') {
          // Ke mana selisih transisi dibukukan adalah keputusan keuangan.
          if (!hasExactPerm(user, 'keuangan:journal_post')) return err('Opname transisi hanya bisa dibuat Keuangan', 403, origin);
          if (!/^\d-\d{4}$/.test(String(body.lawan_kode || ''))) return err('Opname transisi butuh akun lawan selisih', 400, origin);
        }
        const { data: matD, ok: mOk } = await sbFetch(env, '/materials?ikut_opname=is.true&select=id&limit=1000');
        if (!mOk) return err('Gagal memuat material', 500, origin);
        const matIds = (Array.isArray(matD) ? matD : []).map(m => m.id);
        if (!matIds.length) return err('Belum ada material yang ditandai "Ikut opname"', 422, origin);

        const { ok: hOk, status: hStatus, data: hData } = await sbFetch(env, '/stock_counts', {
          method: 'POST',
          body: JSON.stringify({
            period_end: periodEnd, mode,
            lawan_kode: mode === 'transisi' ? body.lawan_kode : null,
            catatan: body.catatan ? String(body.catatan).slice(0, 500) : null,
            created_by: user?.userId || null,
          }),
        });
        if (!hOk) {
          if (hStatus === 409) return err(`Opname per ${periodEnd} sudah ada`, 409, origin);
          return err('Gagal membuat opname', 500, origin);
        }
        const header = Array.isArray(hData) ? hData[0] : hData;
        const { ok: lOk } = await sbFetch(env, '/stock_count_lines', {
          method: 'POST',
          headers: { Prefer: 'return=minimal' },
          body: JSON.stringify(matIds.map(material_id => ({ stock_count_id: header.id, material_id }))),
        });
        if (!lOk) {
          await sbFetch(env, `/stock_counts?id=eq.${header.id}`, { method: 'DELETE' });
          return err('Gagal menyiapkan daftar bahan opname', 500, origin);
        }
        return respond({ ...header, baris: matIds.length, dihitung: 0 }, 201, origin);
      }
      return err('Method tidak diizinkan', 405, origin);
    }

    if (!UUID.test(id)) return err('ID opname tidak valid', 400, origin);

    // ── GET /stock-counts/:id ────────────────────────────────────────────────
    if (!sub && method === 'GET') {
      if (!hasPermission(user, 'database:view')) return err('Butuh izin Database', 403, origin);
      const header = await bacaHeader(env, id);
      if (!header) return err('Opname tidak ditemukan', 404, origin);
      const lines = await sbFetchAll(sbFetch, env,
        `/stock_count_lines?stock_count_id=eq.${id}&select=*,materials(nama,jenis,unit,stok_qty,avg_cost,harga_beli)&order=id.asc`);
      if (!lines.ok) return err(lines.error || 'Gagal memuat baris opname', 500, origin);

      const baris = lines.data.map(l => {
        const m = l.materials || {};
        const harga = l.harga_satuan != null ? Number(l.harga_satuan) : hargaHidup(m);
        const row = {
          id: l.id, material_id: l.material_id, nama: m.nama, jenis: m.jenis, unit: m.unit,
          stok_sistem: Number(m.stok_qty) || 0,
          qty_sistem: l.qty_sistem, qty_fisik: l.qty_fisik, catatan: l.catatan, dihitung_pada: l.dihitung_pada,
        };
        if (lihatNilai) {
          row.harga_satuan = harga;
          row.nilai = l.qty_fisik == null ? null : Math.round(Number(l.qty_fisik) * harga);
        }
        return row;
      }).sort((a, b) => String(a.nama || '').localeCompare(String(b.nama || '')));

      const out = { ...header, baris };
      if (lihatNilai) {
        if (header.status === 'draft') {
          try {
            const [hitung] = await sbRpc(sbFetch, env, 'stock_count_hitung', { p_id: id });
            const transit = await sbRpc(sbFetch, env, 'stock_in_transit', {
              p_tanggal: header.period_end, p_material_ids: baris.map(b => b.material_id),
            });
            out.pratinjau = { ...hitung, lawan_kode: header.mode === 'rutin' ? '5-1001' : header.lawan_kode };
            out.transit = transit;
          } catch (e) {
            out.pratinjau_error = e.message;
          }
        }
        if (header.je_id) {
          const { data: je } = await sbFetch(env, `/journal_entries?id=eq.${header.je_id}&select=nomor,tanggal,memo&limit=1`);
          out.jurnal = Array.isArray(je) ? je[0] || null : null;
        }
      } else {
        for (const k of ['saldo_buku', 'nilai_fisik', 'nilai_transit', 'selisih']) delete out[k];
      }
      return ok(out, origin);
    }

    // ── PUT /stock-counts/:id/lines ──────────────────────────────────────────
    if (sub === 'lines' && method === 'PUT') {
      if (!hasExactPerm(user, 'database:stock_adjust')) return err('Butuh izin penyesuaian stok', 403, origin);
      const header = await bacaHeader(env, id);
      if (!header) return err('Opname tidak ditemukan', 404, origin);
      if (header.status !== 'draft') return err('Opname sudah diposting atau dibatalkan', 422, origin);

      const body = await request.json().catch(() => ({}));
      const input = Array.isArray(body.lines) ? body.lines : [];
      if (!input.length) return err('Tidak ada hitungan yang dikirim', 400, origin);
      for (const l of input) {
        if (!UUID.test(String(l.material_id || ''))) return err('material_id tidak valid', 400, origin);
        if (l.qty_fisik !== null && l.qty_fisik !== undefined && l.qty_fisik !== '') {
          const q = Number(l.qty_fisik);
          if (!Number.isFinite(q) || q < 0) return err('Jumlah fisik harus angka ≥ 0', 400, origin);
        }
      }

      const ids = [...new Set(input.map(l => l.material_id))];
      const [{ data: existD }, { data: matD }] = await Promise.all([
        sbFetch(env, `/stock_count_lines?stock_count_id=eq.${id}&material_id=in.(${ids.join(',')})&select=material_id,qty_sistem,qty_fisik,dihitung_pada,dihitung_oleh`),
        sbFetch(env, `/materials?id=in.(${ids.join(',')})&select=id,stok_qty`),
      ]);
      const exist = new Map((Array.isArray(existD) ? existD : []).map(l => [l.material_id, l]));
      const stok = new Map((Array.isArray(matD) ? matD : []).map(m => [m.id, Number(m.stok_qty) || 0]));
      const now = new Date().toISOString();

      const rows = input.map(l => {
        const kosong = l.qty_fisik === null || l.qty_fisik === undefined || l.qty_fisik === '';
        const lama = exist.get(l.material_id);
        // qty_sistem dibekukan saat barang PERTAMA kali dihitung. Koreksi salah
        // ketik sesudahnya tetap merujuk ke momen hitung yang sama.
        const sudahDihitung = lama && lama.qty_fisik !== null && lama.qty_fisik !== undefined;
        return {
          stock_count_id: id,
          material_id: l.material_id,
          qty_fisik: kosong ? null : Number(l.qty_fisik),
          qty_sistem: kosong ? null : (sudahDihitung ? lama.qty_sistem : (stok.get(l.material_id) ?? 0)),
          catatan: l.catatan ? String(l.catatan).slice(0, 300) : null,
          dihitung_oleh: kosong ? null : (sudahDihitung ? lama.dihitung_oleh : (user?.userId || null)),
          dihitung_pada: kosong ? null : (sudahDihitung ? lama.dihitung_pada : now),
        };
      });
      const { ok: uOk } = await sbFetch(env, '/stock_count_lines?on_conflict=stock_count_id,material_id', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify(rows),
      });
      if (!uOk) return err('Gagal menyimpan hitungan', 500, origin);
      return ok({ disimpan: rows.length }, origin);
    }

    // ── POST /stock-counts/:id/post ──────────────────────────────────────────
    if (sub === 'post' && method === 'POST') {
      if (!hasExactPerm(user, 'keuangan:journal_post')) return err('Posting opname butuh izin posting jurnal', 403, origin);
      // Metode beban (buku baru 1 Nov 2026): bahan sudah jadi beban saat dibeli, persediaan di buku 0.
      // post_stock_count menjurnal selisih ke 1-1300 — itu menghidupkan lagi persediaan yang sengaja
      // dinolkan. Jumlah stok dikoreksi lewat koreksi stok di menu Bahan.
      const [{ data: scD }, metode] = await Promise.all([
        sbFetch(env, `/stock_counts?id=eq.${id}&select=period_end&limit=1`),
        getHppMethod(sbFetch, env),
      ]);
      const periodEnd = Array.isArray(scD) && scD[0] ? scD[0].period_end : null;
      if (periodEnd && isBebanOn(metode, periodEnd)) {
        return err(`Metode bahan sejak ${metode.since}: dibebankan saat dibeli, persediaan tidak dijurnal — opname ini tidak bisa diposting. Koreksi jumlah stok lewat menu Bahan.`, 422, origin);
      }
      try {
        const hasil = await sbRpc(sbFetch, env, 'post_stock_count', { p_id: id, p_actor: user?.userId || null });
        return ok(hasil, origin);
      } catch (e) {
        return rpcError(e, origin);
      }
    }

    // ── POST /stock-counts/:id/void ──────────────────────────────────────────
    if (sub === 'void' && method === 'POST') {
      if (!hasExactPerm(user, 'keuangan:period_closing')) return err('Membatalkan opname butuh izin tutup buku', 403, origin);
      try {
        const hasil = await sbRpc(sbFetch, env, 'void_stock_count', { p_id: id, p_actor: user?.userId || null });
        return ok(hasil, origin);
      } catch (e) {
        return rpcError(e, origin);
      }
    }

    return err('Method tidak diizinkan', 405, origin);
  };
}
