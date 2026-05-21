import { validateDeps } from './contracts.js';

export function createOrderPaymentHandler({ sbFetch, ok, err, respond }) {
  validateDeps('createOrderPaymentHandler', { sbFetch, ok, err, respond }, ['sbFetch', 'ok', 'err', 'respond']);
  return async function handleOrderPayments(request, env, origin, orderId, ctx) {
    const method = request.method;
    if (method === 'GET') {
      const { ok: queryOk, data } = await sbFetch(env, `/order_payments?order_id=eq.${orderId}&order=created_at.asc`);
      if (!queryOk) return err('Gagal ambil pembayaran', 500, origin);
      return ok(data, origin);
    }
    if (method === 'POST') {
      const body = await request.json();
      const accountId = body.account_id ?? null;
      delete body.account_id;
      body.order_id = orderId;
      const { ok: saveOk, data } = await sbFetch(env, '/order_payments', { method: 'POST', body: JSON.stringify(body) });
      if (!saveOk) return err('Gagal catat pembayaran', 500, origin);
      const saved = Array.isArray(data) ? data[0] : data;

      // Catat ke inflow — pakai ctx.waitUntil agar tidak di-kill saat response dikirim
      ctx.waitUntil((async () => {
        try {
          const [orderRes, itemsRes, paysRes] = await Promise.all([
            sbFetch(env, `/orders?id=eq.${orderId}&select=nomor_order,diskon`),
            sbFetch(env, `/order_items?order_id=eq.${orderId}`),
            sbFetch(env, `/order_payments?order_id=eq.${orderId}&order=created_at.asc`),
          ]);

          if (!orderRes.ok) throw new Error(`Gagal fetch order: status ${orderRes.status}`);
          if (!itemsRes.ok) throw new Error(`Gagal fetch items: status ${itemsRes.status}`);
          if (!paysRes.ok) throw new Error(`Gagal fetch payments: status ${paysRes.status}`);

          const orderD = orderRes.data;
          const items = itemsRes.data;
          const existingPays = paysRes.data;

          const order = Array.isArray(orderD) ? orderD[0] : null;
          if (!order) throw new Error(`Order tidak ditemukan: ${orderId}`);
          if (!Array.isArray(items) || !items.length) throw new Error(`Tidak ada items di order: ${orderId}`);

          const diskon = order.diskon || 0;
          const nomorOrder = order.nomor_order || `Order ${orderId}`;
          const subNominal = items.reduce((a, it) => a + (Number(it.qty) || 0) * (Number(it.harga_satuan) || 0), 0);
          const totalNominal = Math.round(subNominal * (1 - diskon / 100));

          const pays = Array.isArray(existingPays) ? existingPays : [];
          const totalPaidNow = pays
            .filter((p) => p.id !== saved.id)
            .reduce((a, p) => a + (Number(p.nominal) || 0), 0) + (Number(saved.nominal) || 0);
          const isPaid100Percent = totalPaidNow >= totalNominal;
          void isPaid100Percent;

          const tipeLabel = saved.tipe === 'dp'
            ? 'DP'
            : saved.tipe
              ? saved.tipe.charAt(0).toUpperCase() + saved.tipe.slice(1)
              : 'Pembayaran';

          const inflowPayload = {
            tanggal: new Date().toISOString(),
            nominal: Number(saved.nominal) || 0,
            keterangan: `${tipeLabel} – ${nomorOrder}`,
            ref_id: orderId,
          };
          if (accountId) inflowPayload.account_id = accountId;

          const inflowRes = await sbFetch(env, '/inflow', {
            method: 'POST',
            body: JSON.stringify(inflowPayload),
          });
          if (!inflowRes.ok) throw new Error(`Gagal insert inflow: status ${inflowRes.status}, data: ${JSON.stringify(inflowRes.data)}`);
        } catch (e) {
          console.error(`[inflow-insert] orderId=${orderId}`, e.message || e);
        }
      })());

      return respond(saved, 201, origin);
    }
    if (method === 'DELETE') {
      const url = new URL(request.url);
      const payId = url.searchParams.get('id');
      if (!payId) return err('ID pembayaran wajib', 400, origin);

      const { data: payD } = await sbFetch(env, `/order_payments?id=eq.${payId}&select=order_id,nominal`);
      const payment = Array.isArray(payD) ? payD[0] : null;

      if (payment && payment.order_id && payment.nominal) {
        await sbFetch(env, `/inflow?ref_id=eq.${payment.order_id}&nominal=eq.${payment.nominal}&order=created_at.desc&limit=1`, { method: 'DELETE' }).catch(() => {});
      }

      const { ok: delOk } = await sbFetch(env, `/order_payments?id=eq.${payId}`, { method: 'DELETE' });
      if (!delOk) return err('Gagal hapus pembayaran', 500, origin);
      return ok({ ok: true }, origin);
    }
    return err('Method tidak diizinkan', 405, origin);
  };
}

