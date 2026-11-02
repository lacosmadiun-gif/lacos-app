import { createJournalEntry } from './journal-helper.js';
import { getHppMethod, tanpaJurnalBahanOrder } from './hpp-method.js';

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
      const actualsMap = new Map(
        existingActuals.filter(a => a.tipe !== 'jasa' && a.material_id).map(a => [a.material_id, a]),
      );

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
          tipe:          'material',
          material_id:   mat.id,
          material_nama: mat.nama,
          satuan,
          estimated_qty,
          actual_qty: existing ? Number(existing.actual_qty) : estimated_qty,
          harga_beli: Number(mat.harga_beli) || 0,
          is_tambahan: false,
        };
      });

      // Baris tambahan yang disimpan saat audit sebelumnya (bahan di luar
      // komposisi + jasa) tidak bisa direkonstruksi dari order/BOM, jadi
      // dibaca langsung dari order_material_actuals.
      const extraRows = existingActuals
        .filter(a => a.is_tambahan || a.tipe === 'jasa')
        .map(a => ({
          tipe:          a.tipe || 'material',
          material_id:   a.material_id,
          material_nama: a.material_nama,
          satuan:        a.satuan,
          estimated_qty: Number(a.estimated_qty) || 0,
          actual_qty:    Number(a.actual_qty) || 0,
          harga_beli:    Number(a.harga_beli) || 0,
          service_type:  a.service_type || null,
          keterangan:    a.keterangan || null,
          is_tambahan:   true,
        }));

      // Daftar bahan untuk dropdown "tambah bahan" di form audit
      const materialOptions = allMats.map(m => ({
        id: m.id, nama: m.nama, unit: m.unit, harga_beli: Number(m.harga_beli) || 0,
      }));

      return ok({
        audited_at:   order.material_audited_at,
        nomor_order:  order.nomor_order,
        items:        [...resultItems, ...extraRows],
        material_options: materialOptions,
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
    //
    // Tiga perlakuan berbeda, jangan disamakan:
    //   material      → gerakkan stok + jurnal 1-1300 / 5-1001
    //   jasa vendor   → Dr 5-2004 Biaya Jasa Vendor / Cr 2-1002 Hutang Usaha, tanpa stok
    //   jasa in-house → TIDAK dijurnal; biayanya sudah ada di payroll bulanan
    //                   (5-2001), menjurnalnya berarti menghitung dua kali.
    //                   Sejalan dengan bucket B & C di orders-core-handler.js.
    //
    // Kenaikan biaya di sini menekan margin, BUKAN menaikkan harga jual —
    // barangnya sudah terjual dan dibayar, jadi pendapatan tidak disentuh.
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

      // Validasi SEBELUM menulis apa pun: audit ini sekali jalan dan
      // menggerakkan stok, jadi jangan sampai separuh masuk lalu gagal.
      for (const item of auditItems) {
        const tipe = item.tipe === 'jasa' ? 'jasa' : 'material';
        if (tipe === 'jasa') {
          if (!item.material_nama || !String(item.material_nama).trim()) {
            return err('Nama jasa wajib diisi', 422, origin);
          }
          if (item.service_type !== 'vendor' && item.service_type !== 'in-house') {
            return err(`Jasa "${item.material_nama}" harus ditandai vendor atau in-house`, 422, origin);
          }
        } else if (!item.material_id) {
          return err(`Baris bahan "${item.material_nama || '-'}" tidak punya material_id`, 422, origin);
        }
      }

      const today = new Date().toISOString().slice(0, 10);
      // Metode periodik: biaya bahan aktual sudah tertangkap opname akhir bulan. Metode beban:
      // bahannya sudah dibebankan saat dibeli. Jurnal koreksi HPP per order di sini akan
      // menghitungnya dua kali — stok tetap dikoreksi.
      const periodik = tanpaJurnalBahanOrder(await getHppMethod(sbFetch, env), today);
      const label = order.nomor_order || orderId;
      let correctionCount = 0;
      const jurnalGagal = [];

      for (const item of auditItems) {
        const tipe = item.tipe === 'jasa' ? 'jasa' : 'material';

        // ── Jasa ──────────────────────────────────────────────────────────
        if (tipe === 'jasa') {
          const amount = Math.round((Number(item.actual_qty) || 0) * (Number(item.harga_beli) || 0));
          if (amount < 1) continue;
          // In-house: tidak dijurnal, barisnya tetap disimpan sebagai catatan.
          if (item.service_type === 'in-house') continue;

          correctionCount++;
          const memo = `Jasa vendor ${item.material_nama} — ${label}`;
          try {
            await createJournalEntry(sbFetch, env, {
              tanggal: today, memo,
              source_type: 'order_material_audit',
              source_id:   orderId,
              lines: [
                { coa_kode: '5-2004', debit: amount, kredit: 0,      keterangan: memo },
                { coa_kode: '2-1002', debit: 0,      kredit: amount, keterangan: memo },
              ],
            });
          } catch (e) {
            jurnalGagal.push({ baris: item.material_nama, alasan: e.message });
          }
          continue;
        }

        // ── Material ──────────────────────────────────────────────────────
        const estimated = Number(item.estimated_qty) || 0;
        const actual    = Number(item.actual_qty) || 0;
        const variance  = estimated - actual; // positif = sisa, negatif = lebih pakai
        if (Math.abs(variance) < 0.001) continue;

        correctionCount++;
        const harga  = Number(item.harga_beli) || 0;
        const amount = Math.round(Math.abs(variance) * harga);

        const { data: matD } = await sbFetch(env,
          `/materials?id=eq.${item.material_id}&select=stok_qty&limit=1`);
        const mat = Array.isArray(matD) ? matD[0] : null;
        if (!mat) {
          jurnalGagal.push({ baris: item.material_nama, alasan: 'Material tidak ditemukan' });
          continue;
        }

        const newStok = (Number(mat.stok_qty) || 0) + variance;
        await sbFetch(env, `/materials?id=eq.${item.material_id}`, {
          method: 'PATCH',
          body: JSON.stringify({ stok_qty: newStok, updated_at: new Date().toISOString() }),
        });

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

        if (amount >= 1 && !periodik) {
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
          try {
            await createJournalEntry(sbFetch, env, {
              tanggal: today, memo,
              source_type: 'order_material_audit',
              source_id:   orderId,
              lines,
            });
          } catch (e) {
            // Dulu `.catch(console.warn)`: kegagalan jurnal tidak pernah sampai
            // ke user padahal stoknya sudah terlanjur bergerak.
            jurnalGagal.push({ baris: item.material_nama, alasan: e.message });
          }
        }
      }

      // Simpan actuals
      const rows = auditItems.map(item => {
        const tipe = item.tipe === 'jasa' ? 'jasa' : 'material';
        return {
          order_id:      orderId,
          material_id:   tipe === 'jasa' ? null : (item.material_id || null),
          material_nama: item.material_nama,
          satuan:        item.satuan || null,
          estimated_qty: Number(item.estimated_qty) || 0,
          actual_qty:    Number(item.actual_qty) || 0,
          harga_beli:    Number(item.harga_beli) || 0,
          tipe,
          service_type:  tipe === 'jasa' ? item.service_type : null,
          keterangan:    item.keterangan || null,
          is_tambahan:   !!item.is_tambahan,
        };
      });
      await sbFetch(env, '/order_material_actuals', {
        method: 'POST',
        body: JSON.stringify(rows),
      });

      await sbFetch(env, `/orders?id=eq.${orderId}`, {
        method: 'PATCH',
        body: JSON.stringify({ material_audited_at: new Date().toISOString() }),
      });

      return ok({ ok: true, corrections: correctionCount, jurnal_gagal: jurnalGagal }, origin);
    }

    return err('Method tidak diizinkan', 405, origin);
  };
}
