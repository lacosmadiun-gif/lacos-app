import { validateDeps } from './contracts.js';
import { createJournalEntry } from './journal-helper.js';
import { postPurchaseJournal } from './journal-repost.js';
import { todayWib, hasExactPerm } from './hr-common.js';

async function resolveAccountCoa(sbFetch, env, accountId) {
  if (!accountId) return '1-1101';
  const { data } = await sbFetch(env, `/chart_of_accounts?linked_account_id=eq.${accountId}&select=kode&limit=1`);
  return (Array.isArray(data) && data[0]?.kode) ? data[0].kode : '1-1101';
}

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

  async function getPurchase(env, purchaseId, select = 'id,status,tipe,total_amount,supplier_id,kategori,order_id') {
    const { data } = await sbFetch(env, `/purchases?id=eq.${purchaseId}&select=${select}`);
    return Array.isArray(data) ? data[0] : null;
  }

  async function requireDraftPurchase(env, purchaseId, actionLabel) {
    const purchase = await getPurchase(env, purchaseId, 'id,status');
    if (!purchase) return { error: ['Purchase tidak ditemukan', 404] };
    if (purchase.status !== 'draft') return { error: [`${actionLabel} hanya bisa dilakukan saat purchase draft`, 400] };
    return { purchase };
  }

  async function getPurchaseItemsTotal(env, purchaseId) {
    const { data } = await sbFetch(env, `/purchase_items?purchase_id=eq.${purchaseId}&select=id,qty,unit_cost`);
    const items = Array.isArray(data) ? data : [];
    const total = items.reduce((s, i) => s + (Number(i.qty) || 0) * (Number(i.unit_cost) || 0), 0);
    return { items, total };
  }

  async function hasActiveReceipt(env, purchaseId) {
    const { data } = await sbFetch(env, `/goods_receipts?purchase_id=eq.${purchaseId}&status=eq.confirmed&select=id&limit=1`);
    return Array.isArray(data) && data.length > 0;
  }

  async function processReceipt(env, purchaseId, receiptId, receiptItems) {
    // Agregasi qty per material (antisipasi material muncul >1x), buang yang invalid.
    const qtyByMat = new Map();
    for (const ri of receiptItems) {
      const qty = Number(ri.qty_received) || 0;
      if (!ri.material_id || qty <= 0) continue;
      qtyByMat.set(ri.material_id, (qtyByMat.get(ri.material_id) || 0) + qty);
    }
    const matIds = [...qtyByMat.keys()];
    if (!matIds.length) return;

    // 1 fetch untuk semua material (bukan per-item) → hemat subrequest.
    const { data: matsD } = await sbFetch(env,
      `/materials?id=in.(${matIds.join(',')})&select=id,stok_qty`);
    const stokById = new Map((Array.isArray(matsD) ? matsD : []).map(m => [m.id, Number(m.stok_qty) || 0]));
    const nowIso = new Date().toISOString();

    // PATCH stok tetap per-material (PostgREST tak bisa update beda nilai sekaligus),
    // tapi insert stok_mutasi dibatch jadi 1 request.
    const mutasiRows = [];
    const patches = [];
    for (const matId of matIds) {
      if (!stokById.has(matId)) continue;
      const stokBaru = stokById.get(matId) + qtyByMat.get(matId);
      patches.push(sbFetch(env, `/materials?id=eq.${matId}`, {
        method: 'PATCH',
        body: JSON.stringify({ stok_qty: stokBaru, updated_at: nowIso }),
      }));
      mutasiRows.push({
        material_id: matId,
        tipe: 'pembelian',
        qty_delta: qtyByMat.get(matId),
        stok_qty_baru: stokBaru,
        keterangan: `Goods Receipt #${receiptId.slice(-8)}`,
        ref_id: receiptId,
      });
    }
    await Promise.all(patches);
    if (mutasiRows.length) {
      await sbFetch(env, '/stok_mutasi', { method: 'POST', body: JSON.stringify(mutasiRows) });
    }
  }

  async function getSupplierName(env, supplierId) {
    if (!supplierId) return 'Supplier';
    const { data } = await sbFetch(env, `/suppliers?id=eq.${supplierId}&select=nama`);
    return Array.isArray(data) && data[0] ? data[0].nama : 'Supplier';
  }

  // Recompute materials.avg_cost dari SEMUA GR confirmed untuk material ini
  // (Σ qty_received × purchase_items.unit_cost / Σ qty_received). Dihitung ulang dari nol
  // tiap kali dipanggil (bukan patch incremental) — supaya tetap benar walau GR di-void
  // tidak berurutan (LIFO), tanpa perlu simpan snapshot before/after per receipt item.
  // avg_cost dipakai COGS/P&L/reconciliation; materials.harga_beli (acuan quoting) tidak disentuh.
  async function recomputeAvgCost(env, materialId) {
    const { data: griD } = await sbFetch(env, `/goods_receipt_items?material_id=eq.${materialId}&select=goods_receipt_id,qty_received`);
    const gris = Array.isArray(griD) ? griD : [];
    let avgCost = null;
    if (gris.length) {
      const receiptIds = [...new Set(gris.map(g => g.goods_receipt_id))];
      const { data: grD } = await sbFetch(env, `/goods_receipts?id=in.(${receiptIds.join(',')})&status=eq.confirmed&select=id,purchase_id`);
      const confirmedReceipts = Array.isArray(grD) ? grD : [];
      const purchaseByReceipt = new Map(confirmedReceipts.map(r => [r.id, r.purchase_id]));
      const purchaseIds = [...new Set(confirmedReceipts.map(r => r.purchase_id))];
      if (purchaseIds.length) {
        const { data: piD } = await sbFetch(env, `/purchase_items?material_id=eq.${materialId}&purchase_id=in.(${purchaseIds.join(',')})&select=purchase_id,unit_cost`);
        const costByPurchase = new Map((Array.isArray(piD) ? piD : []).map(i => [i.purchase_id, Number(i.unit_cost) || 0]));
        let totalQty = 0, totalCost = 0;
        for (const gri of gris) {
          const purchaseId = purchaseByReceipt.get(gri.goods_receipt_id);
          if (!purchaseId) continue; // goods_receipt-nya voided — exclude dari rata-rata
          const cost = costByPurchase.get(purchaseId);
          const qty = Number(gri.qty_received) || 0;
          if (qty <= 0 || cost === undefined) continue;
          totalQty += qty;
          totalCost += qty * cost;
        }
        avgCost = totalQty > 0 ? totalCost / totalQty : null;
      }
    }
    await sbFetch(env, `/materials?id=eq.${materialId}`, {
      method: 'PATCH',
      body: JSON.stringify({ avg_cost: avgCost, updated_at: new Date().toISOString() }),
    });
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

  return async function handlePurchases(request, env, origin, segments, ctx, user = null) {
    const method = request.method;
    // segments: ['purchases'] | ['purchases', id] | ['purchases', id, sub] | ['purchases', id, sub, subId]
    const purchaseId = segments[1] || null;
    const sub = segments[2] || null;
    const subId = segments[3] || null;

    // ── RESTOCK NEEDS: GET /purchases/restock-needs ──
    // Material yang perlu di-restock: stok_qty < target (target = stok_min, atau 0 jika min kosong).
    // suggested_qty = target - stok_qty → nutup minus + isi sampai stok_min.
    if (purchaseId === 'restock-needs' && method === 'GET') {
      const { data: matsD } = await sbFetch(env,
        '/materials?select=id,nama,unit,jenis,stok_qty,stok_min,harga_beli&limit=5000',
      );
      const allMats = Array.isArray(matsD) ? matsD : [];
      // Supplier + harga PO diambil dari default material_suppliers (single source of truth).
      // Dulu supplier_id keisi materials.supplier (string nama) — salah, karena field ini id.
      const { data: msD } = await sbFetch(env, '/material_suppliers?is_default=eq.true&select=material_id,supplier_id,harga');
      const defSup = new Map((Array.isArray(msD) ? msD : []).map(r => [r.material_id, r]));
      const round3 = n => Math.round(n * 1000) / 1000;
      // Beli dibulatkan ke ATAS ke satuan beli utuh (tidak bisa beli pecahan).
      const ceilUnit = n => { const v = Math.max(0, n); return v > 0.0001 ? Math.ceil(v - 1e-9) : 0; };
      const result = allMats
        .filter(m => (m.jenis || '').toLowerCase() !== 'jasa')
        .map(m => {
          const stok = Number(m.stok_qty) || 0;
          const target = Math.max(Number(m.stok_min) || 0, 0);
          const shortfall = target - stok;
          return { m, stok, target, shortfall };
        })
        .filter(x => x.shortfall > 0.0001)
        .map(({ m, stok, target, shortfall }) => ({
          material_id:  m.id,
          nama:         m.nama,
          unit:         m.unit,
          stok_qty:     round3(stok),
          stok_min:     Number(m.stok_min) || 0,
          target_qty:   round3(target),
          shortfall_qty: ceilUnit(shortfall),
          harga_beli:   Number(defSup.get(m.id)?.harga ?? m.harga_beli) || 0,
          supplier_id:  defSup.get(m.id)?.supplier_id || null,
          is_negative:  stok < 0,
        }))
        .sort((a, b) => Number(a.stok_qty) - Number(b.stok_qty)); // paling minus dulu
      return ok(result, origin);
    }

    // ── QUICK BUY NEEDS: GET /purchases/quick-buy-needs?order_id=X ──
    if (purchaseId === 'quick-buy-needs' && method === 'GET') {
      const url = new URL(request.url);
      const orderId = url.searchParams.get('order_id');
      if (!orderId) return err('order_id wajib', 400, origin);

      const { data: itemsD } = await sbFetch(env, `/order_items?order_id=eq.${orderId}&select=tipe,ref_id,qty,satuan`);
      const items = Array.isArray(itemsD) ? itemsD : [];
      if (!items.length) return ok([], origin);

      // Fetch products BOM for produk items
      const productIds = [...new Set(items.filter(it => it.tipe === 'produk').map(it => it.ref_id).filter(Boolean))];
      const prodMap = {};
      if (productIds.length) {
        const { data: prodsD } = await sbFetch(env, `/products?id=in.(${productIds.join(',')})&select=id,items`);
        (Array.isArray(prodsD) ? prodsD : []).forEach(p => { prodMap[p.id] = p; });
      }

      // Fetch all materials — BOM rows only have `nama`, no material_id/ref_id
      const { data: matsD } = await sbFetch(env,
        '/materials?select=id,nama,unit,stok_qty,harga_beli,vol_1,unit_1,vol_2,unit_2&limit=2000',
      );
      const allMats = Array.isArray(matsD) ? matsD : [];
      // Supplier + harga PO dari default material_suppliers (lihat catatan di restock-needs).
      const { data: msD } = await sbFetch(env, '/material_suppliers?is_default=eq.true&select=material_id,supplier_id,harga');
      const defSup = new Map((Array.isArray(msD) ? msD : []).map(r => [r.material_id, r]));
      const matById = new Map(allMats.map(m => [m.id, m]));
      const matByName = new Map(allMats.map(m => [(m.nama || '').toLowerCase(), m]));

      // Check if there are any order items at all that we can resolve
      const hasMaterial = items.some(it => it.tipe === 'material' && it.ref_id);
      const hasProduk = items.some(it => it.tipe === 'produk' && prodMap[it.ref_id]?.items?.length);
      if (!hasMaterial && !hasProduk) return ok([], origin);

      function normUnit(s) { return (s || '').toLowerCase().trim(); }
      function toBase(qty, satuan, mat) {
        let q = Number(qty) || 0;
        const u = normUnit(satuan);
        if (u && mat.unit_1 && u === normUnit(mat.unit_1) && mat.vol_1) q /= Number(mat.vol_1);
        else if (u && mat.unit_2 && u === normUnit(mat.unit_2) && mat.vol_2) q /= Number(mat.vol_2);
        return q;
      }

      const JASA_UNITS = new Set(['jasa', 'job', 'ls', 'mnt']);
      const isJasa = (satuan) => JASA_UNITS.has((satuan || '').toLowerCase().trim());

      const needsMap = new Map();
      function addNeed(mat, qtyBase) {
        if (!mat || qtyBase <= 0) return;
        const ex = needsMap.get(mat.id);
        if (ex) ex.required += qtyBase;
        else needsMap.set(mat.id, { mat, required: qtyBase });
      }

      for (const it of items.filter(i => i.tipe === 'material')) {
        if (isJasa(it.satuan)) continue;
        const mat = matById.get(it.ref_id);
        if (mat) addNeed(mat, toBase(it.qty, it.satuan, mat));
      }
      for (const it of items.filter(i => i.tipe === 'produk')) {
        const bom = Array.isArray(prodMap[it.ref_id]?.items) ? prodMap[it.ref_id].items : [];
        const mult = Number(it.qty) || 1;
        for (const row of bom) {
          if (row.item_type === 'jasa' || row.tipe === 'jasa_vendor' || isJasa(row.satuan)) continue;
          const mat = matById.get(row.mat_id || row.material_id || row.ref_id) || matByName.get((row.nama || '').toLowerCase());
          if (mat) addNeed(mat, toBase((Number(row.qty) || 0) * mult, row.satuan, mat));
        }
      }

      const round3 = n => Math.round(n * 1000) / 1000;
      // Beli dibulatkan ke ATAS ke satuan beli utuh (1 box, dst) — tidak bisa beli pecahan box.
      // Kekurangan = ceil(butuh − stok). Sisa masuk stok (self-correcting di order berikutnya).
      const ceilUnit = n => { const v = Math.max(0, n); return v > 0.0001 ? Math.ceil(v - 1e-9) : 0; };
      const result = [...needsMap.values()].map(({ mat, required }) => {
        const stok = Number(mat.stok_qty) || 0;
        return {
          material_id: mat.id,
          nama: mat.nama,
          unit: mat.unit,
          required_qty: round3(required),
          stok_qty: round3(stok),
          shortfall_qty: ceilUnit(required - stok),
          harga_beli: Number(defSup.get(mat.id)?.harga ?? mat.harga_beli) || 0,
          supplier_id: defSup.get(mat.id)?.supplier_id || null,
        };
      });
      return ok(result, origin);
    }

    // ── LIST / CREATE PURCHASES ──
    if (!purchaseId) {
      if (method === 'GET') {
        const url = new URL(request.url);
        const orderId = url.searchParams.get('order_id');
        const queryStr = orderId
          ? `/purchases?order_id=eq.${orderId}&order=created_at.desc&limit=50`
          : '/purchases?order=created_at.desc&limit=200';
        const { data } = await sbFetch(env, queryStr);
        const enriched = await enrichWithSuppliers(env, Array.isArray(data) ? data : []);
        return ok(enriched, origin);
      }
      if (method === 'POST') {
        const body = await request.json();
        const { items, ...purchaseBody } = body;
        purchaseBody.nomor_purchase = await generatePurchaseNumber(sbFetch, env);
        // Guard: jasa tidak bisa masuk PO — cek semua items sekaligus
        if (Array.isArray(items) && items.length) {
          const matIds = [...new Set(items.map(i => i.material_id).filter(Boolean))];
          if (matIds.length) {
            const { data: matsCheck } = await sbFetch(env, `/materials?id=in.(${matIds.join(',')})&select=id,jenis,nama`);
            const jasaMats = (Array.isArray(matsCheck) ? matsCheck : []).filter(m => m.jenis === 'jasa');
            if (jasaMats.length) {
              const names = jasaMats.map(m => m.nama || m.id).join(', ');
              return err(`Material jasa tidak bisa masuk Purchase Order: ${names}`, 422, origin);
            }
          }
        }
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
              body: JSON.stringify({
                purchase_id: saved.id,
                material_id: it.material_id || null,
                item_name: it.item_name || null,
                qty: it.qty,
                unit_cost: it.unit_cost,
              }),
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
    if (sub === 'void') {
      if (method !== 'POST') return err('Method tidak diizinkan', 405, origin);

      let body = {};
      try { body = await request.json(); } catch { body = {}; }
      const reason = String(body.reason || body.catatan || '').trim() || null;
      const purchase = await getPurchase(env, purchaseId);
      if (!purchase) return err('Purchase tidak ditemukan', 404, origin);
      if (purchase.status === 'voided') return ok(purchase, origin);
      if (purchase.status === 'draft') return err('Purchase draft bisa dihapus langsung, tidak perlu void', 400, origin);
      if (purchase.status !== 'confirmed') return err('Void PO hanya bisa untuk purchase confirmed tanpa GR aktif. Void GR dulu untuk PO partial/closed.', 400, origin);
      if (await hasActiveReceipt(env, purchaseId)) return err('PO sudah punya penerimaan barang. Void GR dulu sebelum void PO.', 400, origin);

      let deletedHutang = null;

      if (purchase.tipe === 'credit') {
        const { data: hutangRows } = await sbFetch(env, `/hutang?purchase_id=eq.${purchaseId}&select=*`);
        const hutang = Array.isArray(hutangRows) ? hutangRows[0] : null;
        if (hutang) {
          const paidAmount = Number(hutang.paid_amount) || 0;
          const { data: payments } = await sbFetch(env, `/hutang_payments?hutang_id=eq.${hutang.id}&select=id&limit=1`);
          if (paidAmount > 0 || (Array.isArray(payments) && payments.length)) {
            return err('Hutang sudah punya pembayaran. Batalkan pembayaran hutang dulu sebelum void PO.', 400, origin);
          }
          const { ok: delOk, data: deleted } = await sbFetch(env, `/hutang?id=eq.${hutang.id}`, { method: 'DELETE' });
          if (!delOk) return err('Gagal membatalkan hutang dagang', 500, origin);
          deletedHutang = Array.isArray(deleted) ? deleted[0] : hutang;
        }
      }

      const { ok: upOk, data } = await sbFetch(env, `/purchases?id=eq.${purchaseId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'voided', voided_at: new Date().toISOString(), void_reason: reason, updated_at: new Date().toISOString() }),
      });
      if (!upOk) {
        if (deletedHutang) await sbFetch(env, '/hutang', { method: 'POST', body: JSON.stringify(deletedHutang) });
        return err('Gagal update status void purchase', 500, origin);
      }

      // Reverse journal entry yang dibuat saat purchase confirm
      const { data: jes } = await sbFetch(env, `/journal_entries?source_type=eq.purchase&source_id=eq.${purchaseId}&select=id&limit=1`);
      const jeId = Array.isArray(jes) && jes.length ? jes[0].id : null;
      if (jeId) {
        const { data: jLines } = await sbFetch(env, `/journal_lines?journal_entry_id=eq.${jeId}&select=coa_id,debit,kredit`);
        if (Array.isArray(jLines) && jLines.length) {
          const reversalTask = createJournalEntry(sbFetch, env, {
            // Tanggal WIB — toISOString() memberi tanggal UTC (00.00–06.59 WIB jatuh ke kemarin).
            tanggal: todayWib(),
            memo: `Reversal Void PO – ${purchase.supplier_nama || purchase.supplier_id || '-'}`,
            source_type: 'purchase',
            source_id: purchaseId,
            lines: jLines.map(l => ({ coa_id: l.coa_id, debit: Number(l.kredit) || 0, kredit: Number(l.debit) || 0 })),
          }).catch(e => console.warn('[journal] purchase void reversal gagal:', e.message));
          // Tanpa `else await`, promise ini dibatalkan Workers begitu response
          // dikirim kalau ctx kebetulan tidak ada — jurnalnya hilang diam-diam.
          // Persis begini jurnal transfer sempat tidak pernah terbentuk.
          if (ctx?.waitUntil) ctx.waitUntil(reversalTask); else await reversalTask;
        }
      }

      return ok(Array.isArray(data) ? data[0] : data, origin);
    }

    if (sub === 'items') {
      if (!subId) {
        if (method === 'GET') {
          const { data } = await sbFetch(env, `/purchase_items?purchase_id=eq.${purchaseId}&select=*&order=created_at.asc`);
          const enriched = await enrichWithMaterials(env, Array.isArray(data) ? data : []);
          return ok(enriched, origin);
        }
        if (method === 'POST') {
          const guard = await requireDraftPurchase(env, purchaseId, 'Item purchase');
          if (guard.error) return err(guard.error[0], guard.error[1], origin);
          const body = await request.json();
          // Guard: jasa tidak bisa masuk PO
          if (body.material_id) {
            const { data: matCheck } = await sbFetch(env, `/materials?id=eq.${body.material_id}&select=jenis&limit=1`);
            const matJenis = Array.isArray(matCheck) ? matCheck[0]?.jenis : null;
            if (matJenis === 'jasa') return err('Material jasa tidak bisa masuk Purchase Order', 422, origin);
          }
          const { ok: saveOk, data } = await sbFetch(env, '/purchase_items', {
            method: 'POST',
            body: JSON.stringify({
              purchase_id: purchaseId,
              material_id: body.material_id || null,
              item_name: body.item_name || null,
              qty: body.qty,
              unit_cost: body.unit_cost,
            }),
          });
          if (!saveOk) return err('Gagal tambah item', 500, origin);
          await recalcTotal(env, purchaseId);
          const saved = Array.isArray(data) ? data[0] : data;
          return respond(saved, 201, origin);
        }
      }
      if (subId) {
        if (method === 'PUT') {
          const guard = await requireDraftPurchase(env, purchaseId, 'Item purchase');
          if (guard.error) return err(guard.error[0], guard.error[1], origin);
          const body = await request.json();
          const patchObj = { qty: body.qty, unit_cost: body.unit_cost };
          if (body.material_id !== undefined) patchObj.material_id = body.material_id || null;
          if (body.item_name !== undefined) patchObj.item_name = body.item_name || null;
          const { ok: upOk, data } = await sbFetch(env, `/purchase_items?id=eq.${subId}&purchase_id=eq.${purchaseId}`, {
            method: 'PATCH',
            body: JSON.stringify(patchObj),
          });
          if (!upOk) return err('Gagal update item', 500, origin);
          await recalcTotal(env, purchaseId);
          return ok(Array.isArray(data) ? data[0] : data, origin);
        }
        if (method === 'DELETE') {
          const guard = await requireDraftPurchase(env, purchaseId, 'Item purchase');
          if (guard.error) return err(guard.error[0], guard.error[1], origin);
          await sbFetch(env, `/purchase_items?id=eq.${subId}&purchase_id=eq.${purchaseId}`, { method: 'DELETE' });
          await recalcTotal(env, purchaseId);
          return ok({ ok: true }, origin);
        }
      }
      return err('Method tidak diizinkan', 405, origin);
    }

    // ── GOODS RECEIPTS ──
    if (sub === 'receipts') {

      // Fix #9: VOID GR — preserve receipt as audit trail
      if (subId && method === 'DELETE') {
        let body = {};
        try { body = await request.json(); } catch { body = {}; }
        const reason = String(body.reason || body.catatan || '').trim() || 'Dibatalkan dari UI Pengadaan';
        const { data: grData } = await sbFetch(env, `/goods_receipts?id=eq.${subId}&purchase_id=eq.${purchaseId}&select=id,status`);
        const gr = Array.isArray(grData) ? grData[0] : null;
        if (!gr) return err('Receipt tidak ditemukan', 404, origin);
        if (gr.status === 'voided') return ok({ ok: true, already_voided: true }, origin);
        if (gr.status !== 'confirmed') return err('Hanya receipt confirmed yang bisa di-void', 400, origin);

        const { data: griData } = await sbFetch(env, `/goods_receipt_items?goods_receipt_id=eq.${subId}&select=material_id,qty_received`);
        const gris = Array.isArray(griData) ? griData : [];
        const reversals = [];
        const rollbackReversals = async () => {
          for (const reversal of [...reversals].reverse()) {
            await sbFetch(env, `/materials?id=eq.${reversal.material_id}`, {
              method: 'PATCH',
              body: JSON.stringify({ stok_qty: reversal.previous_stock, updated_at: new Date().toISOString() }),
            });
            if (reversal.mutation_id) {
              await sbFetch(env, `/stok_mutasi?id=eq.${reversal.mutation_id}`, { method: 'DELETE' });
            }
          }
        };

        // Reverse stok per item secara sequential (agar stok_qty tidak race)
        for (const gri of gris) {
          const qty = Number(gri.qty_received) || 0;
          if (!qty) continue;
          const { data: matD } = await sbFetch(env, `/materials?id=eq.${gri.material_id}&select=id,stok_qty`);
          const mat = Array.isArray(matD) ? matD[0] : null;
          if (!mat) continue;
          const previousStock = Number(mat.stok_qty) || 0;
          const stokBaru = Math.max(0, previousStock - qty);
          const { ok: matOk } = await sbFetch(env, `/materials?id=eq.${gri.material_id}`, {
            method: 'PATCH',
            body: JSON.stringify({ stok_qty: stokBaru, updated_at: new Date().toISOString() }),
          });
          if (!matOk) {
            await rollbackReversals();
            return err('Gagal membalik stok receipt', 500, origin);
          }
          const reversal = { material_id: gri.material_id, previous_stock: previousStock, mutation_id: null };
          reversals.push(reversal);
          const { ok: mutOk, data: mutData } = await sbFetch(env, '/stok_mutasi', {
            method: 'POST',
            body: JSON.stringify({
              material_id: gri.material_id,
              tipe: 'koreksi',
              qty_delta: -qty,
              stok_qty_baru: stokBaru,
              keterangan: `Void GR #${subId.slice(-8)}`,
              ref_id: subId,
            }),
          });
          if (!mutOk) {
            await rollbackReversals();
            return err('Gagal mencatat mutasi void receipt', 500, origin);
          }
          const mutation = Array.isArray(mutData) ? mutData[0] : mutData;
          reversal.mutation_id = mutation?.id || null;
        }

        const { ok: receiptOk } = await sbFetch(env, `/goods_receipts?id=eq.${subId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            status: 'voided',
            voided_at: new Date().toISOString(),
            void_reason: reason,
            updated_at: new Date().toISOString(),
          }),
        });
        if (!receiptOk) {
          await rollbackReversals();
          return err('Gagal update status void receipt', 500, origin);
        }
        // Recompute avg_cost SETELAH status receipt jadi 'voided' — supaya GR yang baru
        // dibatalkan ini otomatis ter-exclude dari rata-rata (recomputeAvgCost filter status=confirmed).
        const affectedMatIds = [...new Set(gris.map(g => g.material_id))];
        await Promise.all(affectedMatIds.map(matId => recomputeAvgCost(env, matId)));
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
            body: JSON.stringify({ purchase_id: purchaseId, status: 'confirmed', received_date: grBody.received_date || todayWib(), catatan: grBody.catatan || null }),
          });
          if (!grOk) return err('Gagal buat receipt', 500, origin);
          const gr = Array.isArray(grSaved) ? grSaved[0] : grSaved;

          await sbFetch(env, '/goods_receipt_items', {
            method: 'POST',
            body: JSON.stringify(receiptItems.map(ri => ({
              goods_receipt_id: gr.id, material_id: ri.material_id, qty_received: ri.qty_received,
            }))),
          });

          await processReceipt(env, purchaseId, gr.id, receiptItems);
          const receivedMatIds = [...new Set(receiptItems.map(ri => ri.material_id).filter(Boolean))];
          await Promise.all(receivedMatIds.map(matId => recomputeAvgCost(env, matId)));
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
        const guard = await requireDraftPurchase(env, purchaseId, 'Edit purchase');
        if (guard.error) return err(guard.error[0], guard.error[1], origin);

        const patchPayload = { ...editableFields, updated_at: new Date().toISOString() };
        const { ok: upOk, data } = await sbFetch(env, `/purchases?id=eq.${purchaseId}`, {
          method: 'PATCH',
          body: JSON.stringify(patchPayload),
        });
        if (!upOk) return err('Gagal update purchase', 500, origin);
        return ok(Array.isArray(data) ? data[0] : data, origin);
      }

      if (newStatus !== 'confirmed') {
        return err('Status purchase hanya bisa dikonfirmasi dari draft. Status penerimaan diubah lewat GR.', 400, origin);
      }

      const oldPurchase = await getPurchase(env, purchaseId);
      if (!oldPurchase) return err('Purchase tidak ditemukan', 404, origin);
      // Klik ganda yang tiba sesudah konfirmasi pertama selesai: tujuan sudah tercapai.
      if (oldPurchase.status === 'confirmed') return ok({ ...oldPurchase, duplicate: true }, origin);
      if (oldPurchase.status !== 'draft') return err('Hanya purchase draft yang bisa dikonfirmasi', 400, origin);

      const { items, total: totalAmount } = await getPurchaseItemsTotal(env, purchaseId);
      if (!items.length) return err('Purchase wajib punya minimal 1 item', 400, origin);
      if (totalAmount <= 0) return err('Total purchase harus lebih dari 0', 400, origin);
      if (oldPurchase.tipe === 'cash' && !accountId) return err('Akun sumber wajib untuk PO cash', 400, origin);
      // PO tunai = uang keluar dari kas/bank saat dikonfirmasi: butuh izin kas keluar seperti Kas
      // Keluar (izin pengadaan saja cukup untuk PO kredit). Tanpa `user` (tes lama) tidak dicek.
      if (oldPurchase.tipe === 'cash' && user && !['keuangan:cash_out', 'keuangan:transactions_create'].some((k) => hasExactPerm(user, k)))
        return err('Konfirmasi PO tunai butuh izin kas keluar (Keuangan)', 403, origin);

      // Klaim draft → confirmed secara atomik SEBELUM hutang & jurnal dibentuk.
      // Dulu statusnya baru ditulis di akhir: dua PUT yang tiba bersamaan sama-sama
      // melihat 'draft' lalu masing-masing membuat hutang + jurnal (persediaan dan
      // hutang tercatat dua kali). PATCH bersyarat ini hanya berhasil untuk satu.
      const claim = await sbFetch(env, `/purchases?id=eq.${purchaseId}&status=eq.draft`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'confirmed', total_amount: totalAmount, updated_at: new Date().toISOString() }),
      });
      if (!claim.ok) return err('Gagal update status purchase', 500, origin);
      if (!Array.isArray(claim.data) || !claim.data.length) {
        const cur = await getPurchase(env, purchaseId);
        if (cur?.status === 'confirmed') return ok({ ...cur, duplicate: true }, origin);
        return err(`Status purchase sudah berubah menjadi ${cur?.status || 'tidak diketahui'}. Muat ulang lalu coba lagi.`, 409, origin);
      }
      const confirmed = claim.data[0];
      // Gagal sesudah klaim → PO kembali draft supaya bisa dikonfirmasi ulang.
      const kembalikanDraft = () => sbFetch(env, `/purchases?id=eq.${purchaseId}&status=eq.confirmed`, {
        method: 'PATCH',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({ status: 'draft', updated_at: new Date().toISOString() }),
      }).catch(() => null);

      const supNama = await getSupplierName(env, oldPurchase.supplier_id);
      const tanggal = todayWib();

      // Jurnal di-await: PO terkonfirmasi tanpa jurnal = persediaan & kas/hutang yang
      // tidak tercatat di buku besar. Lebih baik PO tetap draft dan dicoba lagi.
      if (oldPurchase.tipe === 'cash') {
        const { data: existJe } = await sbFetch(env, `/journal_entries?source_type=eq.purchase&source_id=eq.${purchaseId}&select=id&limit=1`);
        if (!Array.isArray(existJe) || !existJe.length) {
          // Perpetual inventory: DEBIT Persediaan Bahan Baku (1-1300), KREDIT Kas/Bank.
          // Material masuk sebagai aset, bukan beban — beban diakui via HPP saat order done.
          try {
            await postPurchaseJournal(sbFetch, env, {
              purchase: { ...oldPurchase, id: purchaseId, tipe: 'cash' },
              totalAmount,
              supplierNama: supNama,
              accountId,
              tanggal,
            });
          } catch (e) {
            await kembalikanDraft();
            return err(`PO tetap draft — jurnal pembeliannya gagal dibuat: ${e.message}`, 500, origin);
          }
        }
      } else if (oldPurchase.tipe === 'credit') {
        const { data: existing } = await sbFetch(env, `/hutang?purchase_id=eq.${purchaseId}&select=id`);
        if (!Array.isArray(existing) || !existing.length) {
          const { ok: hutangOk, data: hutangData } = await sbFetch(env, '/hutang', {
            method: 'POST',
            body: JSON.stringify({
              purchase_id: purchaseId,
              supplier_id: oldPurchase.supplier_id,
              total_amount: totalAmount,
              paid_amount: 0,
              status: 'unpaid',
            }),
          });
          if (!hutangOk) {
            await kembalikanDraft();
            return err('Gagal buat hutang dagang — PO tetap draft', 500, origin);
          }
          const hutang = Array.isArray(hutangData) ? hutangData[0] : hutangData;

          // Perpetual inventory: DEBIT Persediaan Bahan Baku (1-1300), KREDIT Hutang Usaha.
          try {
            await postPurchaseJournal(sbFetch, env, {
              purchase: { ...oldPurchase, id: purchaseId, tipe: 'credit' },
              totalAmount,
              supplierNama: supNama,
              tanggal,
            });
          } catch (e) {
            if (hutang?.id) await sbFetch(env, `/hutang?id=eq.${hutang.id}`, { method: 'DELETE' }).catch(() => null);
            await kembalikanDraft();
            return err(`PO tetap draft — jurnal pembeliannya gagal dibuat: ${e.message}`, 500, origin);
          }
        }
      }

      return ok(confirmed, origin);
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
