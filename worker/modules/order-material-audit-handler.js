import { createJournalEntry } from './journal-helper.js';

const JASA_UNITS = new Set(['jasa', 'job', 'ls', 'mnt']);
const isJasa = s => JASA_UNITS.has((s || '').toLowerCase().trim());

export function createOrderMaterialAuditHandler({ sbFetch, ok, err }) {
  return async function handleOrderMaterialAudit(request, env, origin, orderId, sub) {
    const method = request.method;

    // GET /orders/:id/material-audit
    if (method === 'GET') {
      const { data: orderD } = await sbFetch(env,
        `/orders?id=eq.${orderId}&select=nomor_order,status,material_audited_at&limit=1`);
      const order = Array.isArray(orderD) ? orderD[0] : null;
      if (!order) return err('Order tidak ditemukan', 404, origin);
      if (order.status !== 'done') return err('Audit hanya tersedia untuk order yang sudah selesai', 422, origin);

      const [itemsRes, actualsRes] = await Promise.all([
        sbFetch(env, `/order_items?order_id=eq.${orderId}&select=tipe,ref_id,qty,satuan`),
        sbFetch(env, `/order_material_actuals?order_id=eq.${orderId}&select=*`),
      ]);
      const items = Array.isArray(itemsRes.data) ? itemsRes.data : [];
      const existingActuals = Array.isArray(actualsRes.data) ? actualsRes.data : [];
      const actualsMap = new Map(existingActuals.map(a => [a.material_id, a]));

      // Fetch product BOMs
      const productIds = [...new Set(
        items.filter(i => i.tipe === 'produk' && i.ref_id).map(i => i.ref_id),
      )];
      const prodMap = {};
      if (productIds.length) {
        const { data: prodsD } = await sbFetch(env,
          `/products?id=in.(${productIds.join(',')})&select=id,items`);
        (Array.isArray(prodsD) ? prodsD : []).forEach(p => { prodMap[p.id] = p; });
      }

      // Fetch all materials for lookup
      const { data: allMatsD } = await sbFetch(env,
        '/materials?select=id,nama,unit,stok_qty,harga_beli&limit=2000');
      const allMats = Array.isArray(allMatsD) ? allMatsD : [];
      const matById  = new Map(allMats.map(m => [m.id, m]));
      const matByName = new Map(allMats.map(m => [(m.nama || '').toLowerCase(), m]));

      // Aggregate estimated usage by material
      const needsMap = new Map();
      function addNeed(mat, qty, satuan) {
        if (!mat || qty <= 0) return;
        const ex = needsMap.get(mat.id);
        if (ex) ex.estimated_qty += qty;
        else needsMap.set(mat.id, { mat, estimated_qty: qty, satuan: satuan || mat.unit });
      }

      for (const it of items) {
        if (it.tipe === 'material') {
          if (isJasa(it.satuan)) continue;
          const mat = matById.get(it.ref_id);
          if (mat) addNeed(mat, Number(it.qty) || 0, it.satuan);
        } else if (it.tipe === 'produk') {
          const bom = Array.isArray(prodMap[it.ref_id]?.items) ? prodMap[it.ref_id].items : [];
          const mult = Number(it.qty) || 1;
          for (const row of bom) {
            if (row.item_type === 'jasa' || row.tipe === 'jasa_vendor' || isJasa(row.satuan)) continue;
            const mat = (row.mat_id ? matById.get(row.mat_id) : null)
              || matByName.get((row.nama || '').toLowerCase());
            if (mat) addNeed(mat, (Number(row.qty) || 0) * mult, row.satuan);
          }
        }
      }

      const resultItems = [...needsMap.values()].map(({ mat, estimated_qty, satuan }) => {
        const existing = actualsMap.get(mat.id);
        return {
          material_id:   mat.id,
          material_nama: mat.nama,
          satuan,
          estimated_qty,
          actual_qty: existing ? Number(existing.actual_qty) : estimated_qty,
          harga_beli: Number(mat.harga_beli) || 0,
        };
      });

      return ok({
        audited_at:   order.material_audited_at,
        nomor_order:  order.nomor_order,
        items:        resultItems,
      }, origin);
    }

    // POST /orders/:id/material-audit/mark-ok
    if (method === 'POST' && sub === 'mark-ok') {
      const { data: orderD } = await sbFetch(env,
        `/orders?id=eq.${orderId}&select=status,material_audited_at&limit=1`);
      const order = Array.isArray(orderD) ? orderD[0] : null;
      if (!order) return err('Order tidak ditemukan', 404, origin);
      if (order.status !== 'done') return err('Hanya untuk order selesai', 422, origin);
      if (order.material_audited_at) return err('Order sudah diaudit sebelumnya', 422, origin);

      await sbFetch(env, `/orders?id=eq.${orderId}`, {
        method: 'PATCH',
        body: JSON.stringify({ material_audited_at: new Date().toISOString() }),
      });
      return ok({ ok: true }, origin);
    }

    // POST /orders/:id/material-audit — simpan audit dengan koreksi
    if (method === 'POST') {
      const body = await request.json();
      const auditItems = Array.isArray(body.items) ? body.items : [];
      if (!auditItems.length) return err('Items audit wajib diisi', 422, origin);

      const { data: orderD } = await sbFetch(env,
        `/orders?id=eq.${orderId}&select=nomor_order,status,material_audited_at&limit=1`);
      const order = Array.isArray(orderD) ? orderD[0] : null;
      if (!order) return err('Order tidak ditemukan', 404, origin);
      if (order.status !== 'done') return err('Hanya untuk order selesai', 422, origin);
      if (order.material_audited_at) return err('Order sudah diaudit — tidak bisa diubah', 422, origin);

      const today = new Date().toISOString().slice(0, 10);
      const label = order.nomor_order || orderId;
      let correctionCount = 0;

      for (const item of auditItems) {
        const estimated = Number(item.estimated_qty) || 0;
        const actual    = Number(item.actual_qty) || 0;
        const variance  = estimated - actual; // positif = sisa, negatif = lebih pakai
        if (Math.abs(variance) < 0.001) continue;

        correctionCount++;
        const harga  = Number(item.harga_beli) || 0;
        const amount = Math.round(Math.abs(variance) * harga);

        // Update stok material
        const { data: matD } = await sbFetch(env,
          `/materials?id=eq.${item.material_id}&select=stok_qty&limit=1`);
        const mat = Array.isArray(matD) ? matD[0] : null;
        if (!mat) continue;

        const newStok = (Number(mat.stok_qty) || 0) + variance;
        await sbFetch(env, `/materials?id=eq.${item.material_id}`, {
          method: 'PATCH',
          body: JSON.stringify({ stok_qty: newStok, updated_at: new Date().toISOString() }),
        });

        // stok_mutasi koreksi
        await sbFetch(env, '/stok_mutasi', {
          method: 'POST',
          body: JSON.stringify({
            material_id:   item.material_id,
            tipe:          'koreksi',
            qty_delta:     variance,
            keterangan:    `Audit produksi — ${label}`,
            ref_id:        orderId,
            stok_qty_baru: newStok,
          }),
        });

        // Journal correction (hanya jika ada nilai)
        if (amount >= 1) {
          const memo = `Koreksi ${item.material_nama} — ${label}`;
          // variance > 0: sisa → stok naik, HPP turun
          // variance < 0: lebih pakai → stok turun, HPP naik
          const lines = variance > 0
            ? [
                { coa_kode: '1-1300', debit: amount, kredit: 0,      keterangan: memo },
                { coa_kode: '5-1001', debit: 0,      kredit: amount, keterangan: memo },
              ]
            : [
                { coa_kode: '5-1001', debit: amount, kredit: 0,      keterangan: memo },
                { coa_kode: '1-1300', debit: 0,      kredit: amount, keterangan: memo },
              ];
          await createJournalEntry(sbFetch, env, {
            tanggal: today, memo,
            source_type: 'order_material_audit',
            source_id:   orderId,
            lines,
          }).catch(e => console.warn('[audit journal]', e.message));
        }
      }

      // Simpan actuals
      const rows = auditItems.map(item => ({
        order_id:      orderId,
        material_id:   item.material_id || null,
        material_nama: item.material_nama,
        satuan:        item.satuan || null,
        estimated_qty: Number(item.estimated_qty) || 0,
        actual_qty:    Number(item.actual_qty) || 0,
        harga_beli:    Number(item.harga_beli) || 0,
      }));
      await sbFetch(env, '/order_material_actuals', {
        method: 'POST',
        body: JSON.stringify(rows),
      });

      await sbFetch(env, `/orders?id=eq.${orderId}`, {
        method: 'PATCH',
        body: JSON.stringify({ material_audited_at: new Date().toISOString() }),
      });

      return ok({ ok: true, corrections: correctionCount }, origin);
    }

    return err('Method tidak diizinkan', 405, origin);
  };
}
