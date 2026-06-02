import { validateDeps } from './contracts.js';

const STATUS_ACTIONS = {
  'draft→confirmed': 'Order dikonfirmasi',
  'confirmed→design_in_progress': 'Desain dimulai',
  'design_in_progress→design_review': 'Desain selesai, menunggu approval',
  'design_review→design_approved': 'Desain disetujui customer',
  'design_review→revision_requested': 'Revisi diminta',
  'revision_requested→design_in_progress': 'Revisi dimulai',
  'design_approved→ready_for_production': 'File dikirim ke produksi',
  'ready_for_production→in_production': 'Mulai produksi',
  'in_production→production_done': 'Produksi selesai',
  'production_done→done': 'Order selesai',
};

const VALID_TRANSITIONS = {
  draft: ['confirmed', 'cancelled'],
  confirmed: ['design_in_progress', 'cancelled'],
  design_in_progress: ['design_review', 'cancelled'],
  design_review: ['design_approved', 'revision_requested', 'cancelled'],
  revision_requested: ['design_in_progress', 'cancelled'],
  design_approved: ['ready_for_production', 'cancelled'],
  ready_for_production: ['in_production', 'cancelled'],
  in_production: ['production_done', 'cancelled'],
  production_done: ['done'],
  done: [],
  cancelled: [],
};

async function generateOrderNumber(sbFetch, env) {
  const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const prefix = `INV-${today}-`;
  const { data } = await sbFetch(
    env,
    `/orders?nomor_order=like.${prefix}%25&select=nomor_order&order=nomor_order.desc&limit=1`,
  );
  let seq = 1;
  if (Array.isArray(data) && data.length > 0) {
    const last = data[0].nomor_order;
    const n = parseInt(last.split('-').pop(), 10);
    if (!isNaN(n)) seq = n + 1;
  }
  return `${prefix}${String(seq).padStart(3, '0')}`;
}

async function insertTimeline(sbFetch, env, orderId, user, action, statusFrom, statusTo, catatan = null) {
  const base = {
    order_id: orderId,
    user_id: user.userId || null,
    user_nama: user.nama || user.email || 'Unknown',
    action,
    status_from: statusFrom,
    status_to: statusTo,
    catatan,
  };
  const attempts = [
    base,
    { ...base, user_id: null },
    { order_id: orderId, action, status_from: statusFrom, status_to: statusTo, catatan },
  ];
  let lastError = null;
  for (const payload of attempts) {
    const res = await sbFetch(env, '/order_timeline', { method: 'POST', body: JSON.stringify(payload) });
    if (res.ok) return { ok: true };
    lastError = res.data || { message: 'unknown error' };
  }
  return { ok: false, error: lastError };
}

export function createOrdersCoreHandler({
  sbFetch,
  ok,
  err,
  respond,
  syncTrelloByOrderStatus,
  trelloRenameCard,
  trelloDeleteCard,
  ensureTrelloCard,
}) {
  validateDeps(
    'createOrdersCoreHandler',
    { sbFetch, ok, err, respond, syncTrelloByOrderStatus, trelloRenameCard, trelloDeleteCard },
    ['sbFetch', 'ok', 'err', 'respond', 'syncTrelloByOrderStatus', 'trelloRenameCard', 'trelloDeleteCard'],
  );
  return async function handleOrders(request, env, origin, id, user, ctx) {
    const method = request.method;

    if (method === 'GET' && !id) {
      const url = new URL(request.url);
      const status = url.searchParams.get('status');
      let q = '/orders?order=created_at.desc';
      if (status) q += `&status=eq.${status}`;
      const { ok: queryOk, data } = await sbFetch(env, q);
      if (!queryOk) return err('Gagal ambil data', 500, origin);
      return ok(data, origin);
    }
    if (method === 'GET' && id) {
      const { ok: queryOk, data } = await sbFetch(env, `/orders?id=eq.${id}`);
      if (!queryOk) return err('Gagal ambil order', 500, origin);
      return ok(Array.isArray(data) ? data[0] : data, origin);
    }
    if (method === 'POST') {
      const body = await request.json();
      body.nomor_order = await generateOrderNumber(sbFetch, env);
      body.updated_at = new Date().toISOString();
      const { ok: saveOk, data } = await sbFetch(env, '/orders', { method: 'POST', body: JSON.stringify(body) });
      if (!saveOk) return err(`Gagal buat order: ${JSON.stringify(data)}`, 500, origin);
      return respond(Array.isArray(data) ? data[0] : data, 201, origin);
    }
    if (method === 'PUT' && id) {
      const body = await request.json();
      const newStatus = body.status;
      const catatanTimeline = body.catatan_timeline || null;
      delete body.catatan_timeline;

      let oldStatus = null;
      let oldOrderType = null;
      let oldCustomerNama = null;
      let oldTrelloCardId = null;
      let oldNomorOrder = null;
      const needOldSnapshot = !!newStatus || typeof body.customer_nama !== 'undefined' || typeof body.catatan !== 'undefined';
      if (needOldSnapshot) {
        const oldStatusRes = await sbFetch(env, `/orders?id=eq.${id}&select=status,order_type,nomor_order,customer_nama,trello_card_id`);
        const oldOrder = oldStatusRes.ok && Array.isArray(oldStatusRes.data) ? oldStatusRes.data[0] : null;
        oldStatus = oldOrder?.status || null;
        oldOrderType = oldOrder?.order_type || null;
        oldCustomerNama = oldOrder?.customer_nama || null;
        oldTrelloCardId = oldOrder?.trello_card_id || null;
        oldNomorOrder = oldOrder?.nomor_order || null;

        if (newStatus === 'revision_requested') {
          const revRes = await sbFetch(env, `/orders?id=eq.${id}&select=revision_count`);
          const revOrder = revRes.ok && Array.isArray(revRes.data) ? revRes.data[0] : null;
          body.revision_count = (Number(revOrder?.revision_count) || 0) + 1;
        }

        // Enforcement: wajib ada foto sebelum production_done
        if (newStatus === 'production_done' && oldStatus === 'in_production') {
          const attRes = await sbFetch(env, `/order_attachments?order_id=eq.${id}&select=id&limit=1`);
          const hasPhoto = attRes.ok && Array.isArray(attRes.data) && attRes.data.length > 0;
          if (!hasPhoto) {
            return err('Wajib upload minimal 1 foto dokumentasi produksi sebelum menyelesaikan produksi.', 422, origin);
          }
        }
      }

      // 1.1 Status transition guard
      if (newStatus && oldStatus && oldStatus !== newStatus) {
        const allowed = VALID_TRANSITIONS[oldStatus] ?? [];
        const directDone = oldStatus === 'confirmed' && newStatus === 'done' && oldOrderType === 'direct';
        if (!allowed.includes(newStatus) && !directDone) {
          return err(`Transisi status tidak valid: ${oldStatus} → ${newStatus}`, 422, origin);
        }
      }

      // Pre-confirmed: wajib ada minimal 1 item
      if (newStatus === 'confirmed' && oldStatus === 'draft') {
        const { data: chkItems } = await sbFetch(env, `/order_items?order_id=eq.${id}&select=id&limit=1`);
        if (!Array.isArray(chkItems) || chkItems.length === 0) {
          return err('Order harus memiliki minimal 1 item sebelum dikonfirmasi.', 422, origin);
        }
      }

      // Pre-done: wajib lunas (semua tipe order)
      if (newStatus === 'done') {
        const [ordSnap, itemsRes, paysRes] = await Promise.all([
          sbFetch(env, `/orders?id=eq.${id}&select=diskon`),
          sbFetch(env, `/order_items?order_id=eq.${id}`),
          sbFetch(env, `/order_payments?order_id=eq.${id}`),
        ]);
        const diskon = Array.isArray(ordSnap.data) ? (Number(ordSnap.data[0]?.diskon) || 0) : 0;
        const items = Array.isArray(itemsRes.data) ? itemsRes.data : [];
        const pays = Array.isArray(paysRes.data) ? paysRes.data : [];
        const subTotal = items.reduce((a, it) => a + (Number(it.qty) || 0) * (Number(it.harga_satuan) || 0), 0);
        const totalOrder = Math.round(subTotal * (1 - diskon / 100));
        const totalPaid = pays.reduce((a, p) => a + (Number(p.nominal) || 0), 0);
        if (totalPaid < totalOrder) {
          return err(`Order belum lunas. Dibayar: Rp ${totalPaid.toLocaleString('id-ID')}, total: Rp ${totalOrder.toLocaleString('id-ID')}.`, 422, origin);
        }
      }

      // 1.4 Pre-cancel: cek stok sudah keluar
      if (newStatus === 'cancelled') {
        const { data: mutD } = await sbFetch(env, `/stok_mutasi?ref_id=eq.${id}&select=id&limit=1`);
        if (Array.isArray(mutD) && mutD.length > 0) {
          return err('Order tidak bisa dibatalkan karena stok material sudah dipotong. Hubungi admin untuk koreksi manual.', 422, origin);
        }
      }

      function normalizeUnit(unit) {
        return String(unit || '').replace(/Â/g, '').trim().toLowerCase();
      }

      function convertQtyToBase(qtyDisplay, satuan, mat) {
        let qtyBase = Number(qtyDisplay) || 0;
        const unit = normalizeUnit(satuan);
        if (unit && mat.unit_1 && unit === normalizeUnit(mat.unit_1) && mat.vol_1) {
          qtyBase /= Number(mat.vol_1);
        } else if (unit && mat.unit_2 && unit === normalizeUnit(mat.unit_2) && mat.vol_2) {
          qtyBase /= Number(mat.vol_2);
        }
        return qtyBase;
      }

      async function collectOrderStockNeeds(orderId) {
        const { data: itemsD } = await sbFetch(env, `/order_items?order_id=eq.${orderId}`);
        const items = Array.isArray(itemsD) ? itemsD : [];
        if (!items.length) return [];

        const { data: matsD } = await sbFetch(env, '/materials?select=id,nama,unit,stok_qty,vol_1,unit_1,vol_2,unit_2&limit=2000');
        const materials = Array.isArray(matsD) ? matsD : [];
        const matById = new Map(materials.map(m => [m.id, m]));
        const matByName = new Map(materials.map(m => [(m.nama || '').toLowerCase(), m]));
        const needs = new Map();
        const addNeed = (mat, qtyBase) => {
          if (!mat || qtyBase <= 0) return;
          const current = needs.get(mat.id);
          if (current) current.qtyBase += qtyBase;
          else needs.set(mat.id, { mat, qtyBase });
        };

        for (const item of items.filter(it => it.tipe === 'material')) {
          const mat = matById.get(item.ref_id || item.material_id);
          if (!mat) continue;
          addNeed(mat, convertQtyToBase(Number(item.qty) || 0, item.satuan, mat));
        }

        const productIds = [...new Set(items.filter(it => it.tipe === 'produk').map(it => it.ref_id).filter(Boolean))];
        if (productIds.length) {
          const { data: productsD } = await sbFetch(env, `/products?id=in.(${productIds.join(',')})&select=id,nama,items`);
          const products = new Map((Array.isArray(productsD) ? productsD : []).map(p => [p.id, p]));
          for (const item of items.filter(it => it.tipe === 'produk')) {
            const product = products.get(item.ref_id);
            const bom = Array.isArray(product?.items) ? product.items : [];
            const multiplier = Number(item.qty) || 1;
            for (const row of bom) {
              const mat = matById.get(row.material_id || row.ref_id) || matByName.get((row.nama || '').toLowerCase());
              if (!mat) continue;
              addNeed(mat, convertQtyToBase((Number(row.qty) || 0) * multiplier, row.satuan, mat));
            }
          }
        }

        return [...needs.values()];
      }

      async function deductStockNeeds(needs, orderLabel) {
        const applied = [];
        async function rollbackApplied() {
          for (const entry of applied.reverse()) {
            await sbFetch(env, `/materials?id=eq.${entry.matId}`, {
              method: 'PATCH',
              body: JSON.stringify({ stok_qty: entry.stokLama, updated_at: new Date().toISOString() }),
            }).catch(() => {});
            if (entry.mutasiId) {
              await sbFetch(env, `/stok_mutasi?id=eq.${entry.mutasiId}`, { method: 'DELETE' }).catch(() => {});
            }
          }
        }

        for (const need of needs) {
          const matId = need.mat.id;
          const stokLama = Number(need.mat.stok_qty) || 0;
          const stokBaru = stokLama - need.qtyBase;
          const nowIso = new Date().toISOString();
          const patchStock = await sbFetch(env, `/materials?id=eq.${matId}`, {
            method: 'PATCH',
            body: JSON.stringify({ stok_qty: stokBaru, updated_at: nowIso }),
          });
          if (!patchStock.ok) {
            warnings.push(`Stok ${need.mat.nama || matId} gagal diupdate`);
            await rollbackApplied();
            return;
          }
          const mutRes = await sbFetch(env, '/stok_mutasi', {
            method: 'POST',
            body: JSON.stringify({
              material_id: matId,
              tipe: 'penjualan',
              qty_delta: -need.qtyBase,
              keterangan: `Order ${orderLabel}`,
              ref_id: id,
              stok_qty_baru: stokBaru,
            }),
          });
          if (!mutRes.ok) {
            await sbFetch(env, `/materials?id=eq.${matId}`, {
              method: 'PATCH',
              body: JSON.stringify({ stok_qty: stokLama, updated_at: new Date().toISOString() }),
            }).catch(() => {});
            warnings.push(`Mutasi stok ${need.mat.nama || matId} gagal dicatat`);
            await rollbackApplied();
            return;
          }
          const mutasi = Array.isArray(mutRes.data) ? mutRes.data[0] : mutRes.data;
          applied.push({ matId, stokLama, mutasiId: mutasi?.id || null });
        }
      }

      const willDeductStock =
        (newStatus === 'production_done' && oldStatus && oldStatus !== 'production_done') ||
        (newStatus === 'done' && oldStatus !== 'done' && (oldOrderType === 'direct' || body.order_type === 'direct'));
      const stockNeeds = willDeductStock ? await collectOrderStockNeeds(id) : [];
      const insufficient = stockNeeds.filter(n => (Number(n.mat.stok_qty) || 0) - n.qtyBase < 0);
      if (insufficient.length) {
        const detail = insufficient
          .map(n => `${n.mat.nama || n.mat.id}: butuh ${n.qtyBase.toFixed(3)} ${n.mat.unit || ''}, stok ${Number(n.mat.stok_qty) || 0}`)
          .join('; ');
        return err(`Stok material tidak cukup. ${detail}`, 422, origin);
      }

      // 1.5 Deduct stock SEBELUM patch status agar rollback bisa dilakukan jika gagal
      const warnings = [];
      if (stockNeeds.length) {
        await deductStockNeeds(stockNeeds, oldNomorOrder || id);
        if (warnings.length > 0) {
          return err(`Gagal memotong stok material: ${warnings.join('; ')}`, 500, origin);
        }
      }

      body.updated_at = new Date().toISOString();
      let patchRes = await sbFetch(env, `/orders?id=eq.${id}`, { method: 'PATCH', body: JSON.stringify(body) });
      if (!patchRes.ok && newStatus === 'revision_requested' && 'revision_count' in body) {
        const retryBody = { ...body };
        delete retryBody.revision_count;
        patchRes = await sbFetch(env, `/orders?id=eq.${id}`, { method: 'PATCH', body: JSON.stringify(retryBody) });
      }
      if (!patchRes.ok) return err('Gagal update order', 500, origin);
      const updated = Array.isArray(patchRes.data) ? patchRes.data[0] : patchRes.data;

      if (newStatus && oldStatus !== newStatus && user) {
        const fromStatus = oldStatus || null;
        const actionKey = `${fromStatus || 'unknown'}→${newStatus}`;
        const action = STATUS_ACTIONS[actionKey] || `Status berubah: ${fromStatus || 'unknown'} → ${newStatus}`;
        const tl = await insertTimeline(sbFetch, env, id, user, action, fromStatus, newStatus, catatanTimeline);
        if (!tl.ok) warnings.push('Riwayat status gagal dicatat');
      }

      // Helper: deduct material stock, converting satuan → base units if needed
      async function deductMaterialItems(items) {
        if (!Array.isArray(items)) return;
        for (const item of items) {
          const matId = item.ref_id;
          const qtyDisplay = Number(item.qty) || 0;
          if (!matId || qtyDisplay <= 0) continue;
          const { data: matD } = await sbFetch(env, `/materials?id=eq.${matId}&select=id,unit,stok_qty,vol_1,unit_1,vol_2,unit_2`);
          const mat = Array.isArray(matD) ? matD[0] : null;
          if (!mat) continue;
          // Convert to base units based on stored satuan
          let qtyBase = qtyDisplay;
          if (item.satuan && mat.unit_1 && item.satuan === mat.unit_1 && mat.vol_1) {
            qtyBase = qtyDisplay / Number(mat.vol_1);
          } else if (item.satuan && mat.unit_2 && item.satuan === mat.unit_2 && mat.vol_2) {
            qtyBase = qtyDisplay / Number(mat.vol_2);
          }
          const stokLama = Number(mat.stok_qty) || 0;
          const stokBaru = stokLama - qtyBase;
          await Promise.all([
            sbFetch(env, `/materials?id=eq.${matId}`, { method: 'PATCH', body: JSON.stringify({ stok_qty: stokBaru }) }),
            sbFetch(env, '/stok_mutasi', {
              method: 'POST',
              body: JSON.stringify({ material_id: matId, tipe: 'penjualan', qty_delta: -qtyBase, keterangan: `Order ${updated?.nomor_order || id}`, ref_id: id, stok_qty_baru: stokBaru }),
            }),
          ]);
          if (stokBaru < 0) warnings.push(`Stok material kurang: butuh ${qtyBase.toFixed(3)} ${mat.unit || ''}, sisa ${stokLama}`);
        }
      }

      if (false && newStatus === 'production_done' && oldStatus && oldStatus !== 'production_done') {
        const { data: items } = await sbFetch(env, `/order_items?order_id=eq.${id}&tipe=eq.material`);
        await deductMaterialItems(items);
      }

      // Direct orders skip in_production → deduct material stock at done
      if (false && newStatus === 'done' && oldStatus !== 'done' && updated?.order_type === 'direct') {
        const { data: ditems } = await sbFetch(env, `/order_items?order_id=eq.${id}&tipe=eq.material`);
        await deductMaterialItems(ditems);
      }

      if (false && newStatus === 'done' && oldStatus !== 'done') {
        const hppTask = (async () => {
          try {
            const { data: items } = await sbFetch(env, `/order_items?order_id=eq.${id}`);
            if (!Array.isArray(items) || !items.length) return;
            const materialIds = [...new Set(
              items
                .filter(it => it.tipe === 'material')
                .map(it => it.ref_id || it.material_id)
                .filter(Boolean),
            )];
            let materialMap = new Map();
            if (materialIds.length) {
              const { data: matsD } = await sbFetch(
                env,
                `/materials?id=in.(${materialIds.join(',')})&select=id,harga_beli,unit,vol_1,unit_1,vol_2,unit_2`,
              );
              materialMap = new Map((Array.isArray(matsD) ? matsD : []).map(m => [m.id, m]));
            }
            let totalHpp = 0;
            for (const it of items) {
              const qty = Number(it.qty) || 0;
              const hpp = Number(it.hpp) || Number(it.h) || 0;
              if (it.tipe === 'material') {
                const mat = materialMap.get(it.ref_id || it.material_id);
                if (mat) {
                  const qtyBase = convertQtyToBase(qty, it.satuan, mat);
                  const baseCost = Number(it.hpp) || Number(mat.harga_beli) || Number(it.h) || 0;
                  totalHpp += qtyBase * baseCost;
                  continue;
                }
              }
              totalHpp += qty * hpp;
            }
            if (totalHpp <= 0) return;
            await sbFetch(env, '/outflow', {
              method: 'POST',
              body: JSON.stringify({
                tanggal: new Date().toISOString().slice(0, 10),
                nominal: Math.round(totalHpp),
                keterangan: `HPP – ${updated?.nomor_order || id}`,
                kategori: 'hpp_penjualan',
                ref_id: id,
              }),
            });
          } catch (e) {
            console.error('[hpp-outflow]', e.message || e);
          }
        })();
        if (ctx?.waitUntil) ctx.waitUntil(hppTask);
        else hppTask.catch(() => {});
      }

      if (newStatus && oldStatus !== newStatus) {
        // Saat pertama kali confirmed: auto-create Trello card jika belum ada
        if (newStatus === 'confirmed' && !oldTrelloCardId && ensureTrelloCard) {
          const cardTask = ensureTrelloCard(env, { ...updated, id }).catch(() => {});
          if (ctx?.waitUntil) ctx.waitUntil(cardTask);
        }
        const syncTask = syncTrelloByOrderStatus(env, updated, newStatus).catch(() => {});
        if (ctx?.waitUntil) ctx.waitUntil(syncTask);
      }

      if (typeof body.customer_nama !== 'undefined') {
        const nowName = updated?.customer_nama || null;
        const beforeName = oldCustomerNama || null;
        const cardId = updated?.trello_card_id || oldTrelloCardId || null;
        if (cardId && nowName !== beforeName) {
          const renameTask = trelloRenameCard(env, cardId, updated).catch(() => {});
          if (ctx?.waitUntil) ctx.waitUntil(renameTask);
        }
      }

      if (typeof body.catatan !== 'undefined') {
        const cardId = updated?.trello_card_id || oldTrelloCardId || null;
        if (cardId) {
          const descTask = (async () => {
            const key = env.TRELLO_API_KEY;
            const token = env.TRELLO_API_TOKEN;
            if (!key || !token) return;
            const url = `https://api.trello.com/1/cards/${cardId}?key=${encodeURIComponent(key)}&token=${encodeURIComponent(token)}`;
            await fetch(url, {
              method: 'PUT',
              headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
              body: new URLSearchParams({ desc: body.catatan || '' }),
            });
          })().catch(() => {});
          if (ctx?.waitUntil) ctx.waitUntil(descTask);
        }
      }

      return ok({ ...updated, warnings }, origin);
    }
    if (method === 'DELETE' && id) {
      const oldRes = await sbFetch(env, `/orders?id=eq.${id}&select=trello_card_id,status`);
      const oldOrder = oldRes.ok && Array.isArray(oldRes.data) ? oldRes.data[0] : null;
      const trelloCardId = oldOrder?.trello_card_id || null;
      // 1.4 Larang hapus jika stok sudah pernah dipotong untuk order ini
      const mutCheck = await sbFetch(env, `/stok_mutasi?ref_id=eq.${id}&select=id&limit=1`);
      if (mutCheck.ok && Array.isArray(mutCheck.data) && mutCheck.data.length > 0) {
        return err('Order tidak bisa dihapus karena stok material sudah dipotong. Hubungi admin untuk koreksi manual.', 422, origin);
      }
      await sbFetch(env, `/inflow?ref_id=eq.${id}`, { method: 'DELETE' }).catch(() => {});
      await sbFetch(env, `/outflow?ref_id=eq.${id}`, { method: 'DELETE' }).catch(() => {});
      const { ok: delOk } = await sbFetch(env, `/orders?id=eq.${id}`, { method: 'DELETE' });
      if (!delOk) return err('Gagal hapus order', 500, origin);
      if (trelloCardId) {
        const delTask = trelloDeleteCard(env, trelloCardId).catch(() => {});
        if (ctx?.waitUntil) ctx.waitUntil(delTask);
      }
      return ok({ ok: true }, origin);
    }

    return err('Method tidak diizinkan', 405, origin);
  };
}

