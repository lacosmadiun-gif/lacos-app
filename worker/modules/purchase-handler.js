import { validateDeps } from './contracts.js';

async function generatePurchaseNumber(sbFetch, env) {
  const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const prefix = `PO-${today}-`;
  const { data } = await sbFetch(
    env,
    `/purchases?nomor_purchase=like.${prefix}%25&select=nomor_purchase&order=nomor_purchase.desc&limit=1`,
  );
  let seq = 1;
  if (Array.isArray(data) && data.length > 0) {
    const last = data[0].nomor_purchase;
    const n = parseInt(last.split('-').pop(), 10);
    if (!isNaN(n)) seq = n + 1;
  }
  return `${prefix}${String(seq).padStart(3, '0')}`;
}

export function createPurchaseHandler({ sbFetch, ok, err, respond }) {
  validateDeps('createPurchaseHandler', { sbFetch, ok, err, respond }, ['sbFetch', 'ok', 'err', 'respond']);

  async function enrichWithMaterials(env, items) {
    if (!Array.isArray(items) || !items.length) return items;
    const matIds = [...new Set(items.map(i => i.material_id).filter(Boolean))];
    if (!matIds.length) return items;
    const { data: mats } = await sbFetch(env, `/materials?id=in.(${matIds.join(',')})&select=id,nama,unit`);
    const matMap = {};
    (Array.isArray(mats) ? mats : []).forEach(m => { matMap[m.id] = { id: m.id, nama: m.nama, u: m.unit }; });
    return items.map(i => ({ ...i, materials: matMap[i.material_id] || null }));
  }

  async function enrichWithSuppliers(env, purchases) {
    if (!Array.isArray(purchases) || !purchases.length) return purchases;
    const supIds = [...new Set(purchases.map(p => p.supplier_id).filter(Boolean))];
    if (!supIds.length) return purchases.map(p => ({ ...p, suppliers: null }));
    const { data: sups } = await sbFetch(env, `/suppliers?id=in.(${supIds.join(',')})&select=id,nama`);
    const supMap = {};
    (Array.isArray(sups) ? sups : []).forEach(s => { supMap[s.id] = s; });
    return purchases.map(p => ({ ...p, suppliers: supMap[p.supplier_id] || null }));
  }

  async function recalcTotal(env, purchaseId) {
    const { data: items } = await sbFetch(env, `/purchase_items?purchase_id=eq.${purchaseId}&select=qty,unit_cost`);
    const total = (Array.isArray(items) ? items : []).reduce((s, i) => s + (Number(i.qty) || 0) * (Number(i.unit_cost) || 0), 0);
    await sbFetch(env, `/purchases?id=eq.${purchaseId}`, {
      method: 'PATCH',
      body: JSON.stringify({ total_amount: total, updated_at: new Date().toISOString() }),
    });
    return total;
  }

  async function processReceipt(env, purchaseId, receiptId, receiptItems) {
    const mutations = [];
    for (const ri of receiptItems) {
      const { material_id, qty_received } = ri;
      const qty = Number(qty_received) || 0;
      if (!material_id || qty <= 0) continue;
      const { data: matD } = await sbFetch(env, `/materials?id=eq.${material_id}&select=id,stok_qty`);
      const mat = Array.isArray(matD) ? matD[0] : null;
      if (!mat) continue;
      const stokBaru = (Number(mat.stok_qty) || 0) + qty;
      const nowIso = new Date().toISOString();
      mutations.push((async () => {
        await sbFetch(env, `/materials?id=eq.${material_id}`, {
          method: 'PATCH',
          body: JSON.stringify({ stok_qty: stokBaru, updated_at: nowIso }),
        });
        await sbFetch(env, '/stok_mutasi', {
          method: 'POST',
          body: JSON.stringify({
            material_id,
            tipe: 'pembelian',
            qty_delta: qty,
            stok_qty_baru: stokBaru,
            keterangan: `Goods Receipt #${receiptId.slice(-8)}`,
            ref_id: receiptId,
          }),
        });
      })());
    }
    await Promise.all(mutations);
  }

  async function getSupplierName(env, supplierId) {
    if (!supplierId) return 'Supplier';
    const { data } = await sbFetch(env, `/suppliers?id=eq.${supplierId}&select=nama`);
    return Array.isArray(data) && data[0] ? data[0].nama : 'Supplier';
  }

  // Fix: jika semua GR di-void, reset ke 'confirmed'; kalau masih ada, hitung ulang
  async function updatePurchaseStatusAfterReceipt(env, purchaseId) {
    const [{ data: piData }, { data: grData }] = await Promise.all([
      sbFetch(env, `/purchase_items?purchase_id=eq.${purchaseId}&select=material_id,qty`),
      sbFetch(env, `/goods_receipts?purchase_id=eq.${purchaseId}&select=id,status`),
    ]);
    const confirmedReceipts = (Array.isArray(grData) ? grData : []).filter(r => r.status === 'confirmed').map(r => r.id);
    if (!confirmedReceipts.length) {
      // Semua GR di-void — reset ke confirmed
      await sbFetch(env, `/purchases?id=eq.${purchaseId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'confirmed', updated_at: new Date().toISOString() }),
      });
      return;
    }
    const { data: griData } = await sbFetch(env, `/goods_receipt_items?goods_receipt_id=in.(${confirmedReceipts.join(',')})&select=material_id,qty_received`);
    const receivedMap = {};
    (Array.isArray(griData) ? griData : []).forEach(i => {
      receivedMap[i.material_id] = (receivedMap[i.material_id] || 0) + Number(i.qty_received);
    });
    const allReceived = (Array.isArray(piData) ? piData : []).every(i => (receivedMap[i.material_id] || 0) >= Number(i.qty));
    await sbFetch(env, `/purchases?id=eq.${purchaseId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: allReceived ? 'closed' : 'partial', updated_at: new Date().toISOString() }),
    });
  }

  return async function handlePurchases(request, env, origin, segments) {
    const method = request.method;
    // segments: ['purchases'] | ['purchases', id] | ['purchases', id, sub] | ['purchases', id, sub, subId]
    const purchaseId = segments[1] || null;
    const sub = segments[2] || null;
    const subId = segments[3] || null;

    // ── LIST / CREATE PURCHASES ──
    if (!purchaseId) {
      if (method === 'GET') {
        const { data } = await sbFetch(env, '/purchases?order=created_at.desc&limit=200');
        const enriched = await enrichWithSuppliers(env, Array.isArray(data) ? data : []);
        return ok(enriched, origin);
      }
      if (method === 'POST') {
        const body = await request.json();
        const { items, ...purchaseBody } = body;
        purchaseBody.nomor_purchase = await generatePurchaseNumber(sbFetch, env);
        const { ok: saveOk, data } = await sbFetch(env, '/purchases', {
          method: 'POST',
          body: JSON.stringify({ ...purchaseBody, status: 'draft', total_amount: 0 }),
        });
        if (!saveOk) return err('Gagal buat purchase', 500, origin);
        const saved = Array.isArray(data) ? data[0] : data;
        if (Array.isArray(items) && items.length) {
          await Promise.all(items.map(it =>
            sbFetch(env, '/purchase_items', {
              method: 'POST',
              body: JSON.stringify({ purchase_id: saved.id, material_id: it.material_id, qty: it.qty, unit_cost: it.unit_cost }),
            })
          ));
          await recalcTotal(env, saved.id);
        }
        const { data: full } = await sbFetch(env, `/purchases?id=eq.${saved.id}`);
        const enriched = await enrichWithSuppliers(env, Array.isArray(full) ? full : [full]);
        return respond(enriched[0] || enriched, 201, origin);
      }
      return err('Method tidak diizinkan', 405, origin);
    }

    // ── PURCHASE ITEMS ──
    if (sub === 'items') {
      if (!subId) {
        if (method === 'GET') {
          const { data } = await sbFetch(env, `/purchase_items?purchase_id=eq.${purchaseId}&select=*&order=created_at.asc`);
          const enriched = await enrichWithMaterials(env, Array.isArray(data) ? data : []);
          return ok(enriched, origin);
        }
        if (method === 'POST') {
          const body = await request.json();
          const { ok: saveOk, data } = await sbFetch(env, '/purchase_items', {
            method: 'POST',
            body: JSON.stringify({ purchase_id: purchaseId, material_id: body.material_id, qty: body.qty, unit_cost: body.unit_cost }),
          });
          if (!saveOk) return err('Gagal tambah item', 500, origin);
          await recalcTotal(env, purchaseId);
          const saved = Array.isArray(data) ? data[0] : data;
          return respond(saved, 201, origin);
        }
      }
      if (subId) {
        if (method === 'PUT') {
          const body = await request.json();
          const { ok: upOk, data } = await sbFetch(env, `/purchase_items?id=eq.${subId}&purchase_id=eq.${purchaseId}`, {
            method: 'PATCH',
            body: JSON.stringify({ qty: body.qty, unit_cost: body.unit_cost }),
          });
          if (!upOk) return err('Gagal update item', 500, origin);
          await recalcTotal(env, purchaseId);
          return ok(Array.isArray(data) ? data[0] : data, origin);
        }
        if (method === 'DELETE') {
          await sbFetch(env, `/purchase_items?id=eq.${subId}&purchase_id=eq.${purchaseId}`, { method: 'DELETE' });
          await recalcTotal(env, purchaseId);
          return ok({ ok: true }, origin);
        }
      }
      return err('Method tidak diizinkan', 405, origin);
    }

    // ── GOODS RECEIPTS ──
    if (sub === 'receipts') {

      // Fix #9: VOID GR — DELETE /purchases/:id/receipts/:receiptId
      if (subId && method === 'DELETE') {
        const { data: grData } = await sbFetch(env, `/goods_receipts?id=eq.${subId}&purchase_id=eq.${purchaseId}&select=id,status`);
        const gr = Array.isArray(grData) ? grData[0] : null;
        if (!gr) return err('Receipt tidak ditemukan', 404, origin);

        const { data: griData } = await sbFetch(env, `/goods_receipt_items?goods_receipt_id=eq.${subId}&select=material_id,qty_received`);
        const gris = Array.isArray(griData) ? griData : [];

        // Reverse stok per item secara sequential (agar stok_qty tidak race)
        for (const gri of gris) {
          const qty = Number(gri.qty_received) || 0;
          if (!qty) continue;
          const { data: matD } = await sbFetch(env, `/materials?id=eq.${gri.material_id}&select=id,stok_qty`);
          const mat = Array.isArray(matD) ? matD[0] : null;
          if (!mat) continue;
          const stokBaru = Math.max(0, (Number(mat.stok_qty) || 0) - qty);
          await Promise.all([
            sbFetch(env, `/materials?id=eq.${gri.material_id}`, {
              method: 'PATCH',
              body: JSON.stringify({ stok_qty: stokBaru, updated_at: new Date().toISOString() }),
            }),
            sbFetch(env, '/stok_mutasi', {
              method: 'POST',
              body: JSON.stringify({
                material_id: gri.material_id,
                tipe: 'koreksi',
                qty_delta: -qty,
                stok_qty_baru: stokBaru,
                keterangan: `Void GR #${subId.slice(-8)}`,
                ref_id: subId,
              }),
            }),
          ]);
        }

        await sbFetch(env, `/goods_receipt_items?goods_receipt_id=eq.${subId}`, { method: 'DELETE' });
        await sbFetch(env, `/goods_receipts?id=eq.${subId}`, { method: 'DELETE' });
        await updatePurchaseStatusAfterReceipt(env, purchaseId);
        return ok({ ok: true }, origin);
      }

      if (!subId) {
        if (method === 'GET') {
          const { data: grData } = await sbFetch(env, `/goods_receipts?purchase_id=eq.${purchaseId}&order=created_at.desc`);
          const grs = Array.isArray(grData) ? grData : [];
          if (!grs.length) return ok([], origin);
          const grIds = grs.map(g => g.id);
          const { data: griData } = await sbFetch(env, `/goods_receipt_items?goods_receipt_id=in.(${grIds.join(',')})&select=*`);
          const griItems = await enrichWithMaterials(env, Array.isArray(griData) ? griData : []);
          const griByGr = {};
          griItems.forEach(i => {
            if (!griByGr[i.goods_receipt_id]) griByGr[i.goods_receipt_id] = [];
            griByGr[i.goods_receipt_id].push(i);
          });
          return ok(grs.map(g => ({ ...g, goods_receipt_items: griByGr[g.id] || [] })), origin);
        }

        if (method === 'POST') {
          const body = await request.json();
          const { items: receiptItems, ...grBody } = body;
          if (!Array.isArray(receiptItems) || !receiptItems.length) return err('Items wajib', 400, origin);

          const { data: puData } = await sbFetch(env, `/purchases?id=eq.${purchaseId}&select=id,status`);
          const pu = Array.isArray(puData) ? puData[0] : null;
          if (!pu) return err('Purchase tidak ditemukan', 404, origin);
          if (!['confirmed', 'partial'].includes(pu.status)) return err('Purchase harus berstatus confirmed atau partial', 400, origin);

          // Fix #2 (worker): Validasi qty_received tidak melebihi remaining per material
          const { data: piData } = await sbFetch(env, `/purchase_items?purchase_id=eq.${purchaseId}&select=material_id,qty`);
          const piMap = {};
          (Array.isArray(piData) ? piData : []).forEach(i => { piMap[i.material_id] = Number(i.qty); });

          const { data: existGrData } = await sbFetch(env, `/goods_receipts?purchase_id=eq.${purchaseId}&status=eq.confirmed&select=id`);
          const existGrIds = (Array.isArray(existGrData) ? existGrData : []).map(g => g.id);
          const receivedMap = {};
          if (existGrIds.length) {
            const { data: prevGriData } = await sbFetch(env, `/goods_receipt_items?goods_receipt_id=in.(${existGrIds.join(',')})&select=material_id,qty_received`);
            (Array.isArray(prevGriData) ? prevGriData : []).forEach(i => {
              receivedMap[i.material_id] = (receivedMap[i.material_id] || 0) + Number(i.qty_received);
            });
          }

          for (const ri of receiptItems) {
            const ordered = piMap[ri.material_id] || 0;
            const alreadyReceived = receivedMap[ri.material_id] || 0;
            const remaining = ordered - alreadyReceived;
            if (Number(ri.qty_received) > remaining) {
              return err(`Qty melebihi sisa pesanan (sisa: ${remaining})`, 400, origin);
            }
          }

          const { ok: grOk, data: grSaved } = await sbFetch(env, '/goods_receipts', {
            method: 'POST',
            body: JSON.stringify({ purchase_id: purchaseId, status: 'confirmed', received_date: grBody.received_date || new Date().toISOString().slice(0, 10), catatan: grBody.catatan || null }),
          });
          if (!grOk) return err('Gagal buat receipt', 500, origin);
          const gr = Array.isArray(grSaved) ? grSaved[0] : grSaved;

          await Promise.all(receiptItems.map(ri =>
            sbFetch(env, '/goods_receipt_items', {
              method: 'POST',
              body: JSON.stringify({ goods_receipt_id: gr.id, material_id: ri.material_id, qty_received: ri.qty_received }),
            })
          ));

          await processReceipt(env, purchaseId, gr.id, receiptItems);
          await updatePurchaseStatusAfterReceipt(env, purchaseId);

          return respond(gr, 201, origin);
        }
      }

      return err('Method tidak diizinkan', 405, origin);
    }

    // ── SINGLE PURCHASE ──
    if (method === 'GET') {
      const { data } = await sbFetch(env, `/purchases?id=eq.${purchaseId}`);
      if (!Array.isArray(data) || !data.length) return err('Purchase tidak ditemukan', 404, origin);
      const purchase = data[0];
      const [enrichedArr, { data: rawItems }] = await Promise.all([
        enrichWithSuppliers(env, [purchase]),
        sbFetch(env, `/purchase_items?purchase_id=eq.${purchaseId}&select=*&order=created_at.asc`),
      ]);
      const enrichedItems = await enrichWithMaterials(env, Array.isArray(rawItems) ? rawItems : []);
      return ok({ ...enrichedArr[0], purchase_items: enrichedItems }, origin);
    }

    if (method === 'PUT') {
      const body = await request.json();
      // Pisahkan field khusus dari editable fields
      const { status: newStatus, account_id: accountId, ...editableFields } = body;

      // Fix #4: Guard — metadata edit hanya boleh untuk draft
      if (newStatus === undefined) {
        const { data: chk } = await sbFetch(env, `/purchases?id=eq.${purchaseId}&select=status`);
        const currentPo = Array.isArray(chk) ? chk[0] : null;
        if (!currentPo) return err('Purchase tidak ditemukan', 404, origin);
        if (currentPo.status !== 'draft') return err('Hanya purchase berstatus draft yang bisa diedit', 400, origin);
      }

      // Snapshot sebelum patch (untuk trigger outflow/hutang saat confirm)
      let oldPurchase = null;
      if (newStatus === 'confirmed') {
        const { data: oldD } = await sbFetch(env, `/purchases?id=eq.${purchaseId}&select=status,tipe,total_amount,supplier_id`);
        oldPurchase = Array.isArray(oldD) ? oldD[0] : null;
      }

      // Fix #1: PATCH semua field yang dikirim, bukan hanya status
      const patchPayload = { ...editableFields, updated_at: new Date().toISOString() };
      if (newStatus !== undefined) patchPayload.status = newStatus;

      const { ok: upOk, data } = await sbFetch(env, `/purchases?id=eq.${purchaseId}`, {
        method: 'PATCH',
        body: JSON.stringify(patchPayload),
      });
      if (!upOk) return err('Gagal update purchase', 500, origin);
      const updated = Array.isArray(data) ? data[0] : data;

      // On confirm: wire pembukuan + hutang (hanya sekali, dari non-confirmed → confirmed)
      if (newStatus === 'confirmed' && oldPurchase && oldPurchase.status !== 'confirmed') {
        const supNama = await getSupplierName(env, oldPurchase.supplier_id);
        const totalAmount = Number(oldPurchase.total_amount) || 0;

        if (oldPurchase.tipe === 'cash') {
          // Fix #5: Idempotency check untuk outflow cash
          const { data: existOut } = await sbFetch(env, `/outflow?ref_id=eq.${purchaseId}&kategori=eq.pembelian_bahan_baku&select=id`);
          if (!Array.isArray(existOut) || !existOut.length) {
            const outflowPayload = {
              tanggal: new Date().toISOString(),
              nominal: totalAmount,
              keterangan: `Pembelian Bahan Baku – ${supNama}`,
              kategori: 'pembelian_bahan_baku',
              ref_id: purchaseId,
            };
            if (accountId) outflowPayload.account_id = accountId;
            const { ok: outflowOk } = await sbFetch(env, '/outflow', {
              method: 'POST',
              body: JSON.stringify(outflowPayload),
            });
            if (!outflowOk) console.error(`[outflow-create] failed for purchase ${purchaseId}`);
          }
        } else if (oldPurchase.tipe === 'credit') {
          // Hutang: idempotency check sudah ada sebelumnya, dipertahankan
          const { data: existing } = await sbFetch(env, `/hutang?purchase_id=eq.${purchaseId}&select=id`);
          if (!Array.isArray(existing) || !existing.length) {
            const { ok: hutangOk } = await sbFetch(env, '/hutang', {
              method: 'POST',
              body: JSON.stringify({
                purchase_id: purchaseId,
                supplier_id: oldPurchase.supplier_id,
                total_amount: totalAmount,
                paid_amount: 0,
                status: 'unpaid',
              }),
            });
            if (!hutangOk) console.error(`[hutang-create] failed for purchase ${purchaseId}`);
          }
        }
      }

      return ok(updated, origin);
    }

    if (method === 'DELETE') {
      const { data: chk } = await sbFetch(env, `/purchases?id=eq.${purchaseId}&select=status`);
      const p = Array.isArray(chk) ? chk[0] : null;
      if (!p) return err('Purchase tidak ditemukan', 404, origin);
      if (p.status !== 'draft') return err('Hanya purchase berstatus draft yang bisa dihapus', 400, origin);
      await sbFetch(env, `/purchases?id=eq.${purchaseId}`, { method: 'DELETE' });
      return ok({ ok: true }, origin);
    }

    return err('Method tidak diizinkan', 405, origin);
  };
}
