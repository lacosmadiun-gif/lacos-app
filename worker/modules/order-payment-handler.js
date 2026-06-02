import { validateDeps } from './contracts.js';

export function createOrderPaymentHandler({ sbFetch, ok, err, respond }) {
  validateDeps('createOrderPaymentHandler', { sbFetch, ok, err, respond }, ['sbFetch', 'ok', 'err', 'respond']);
  return async function handleOrderPayments(request, env, origin, orderId) {
    const method = request.method;
    if (method === 'GET') {
      const { ok: queryOk, data } = await sbFetch(env, `/order_payments?order_id=eq.${orderId}&order=created_at.asc`);
      if (!queryOk) return err('Gagal ambil pembayaran', 500, origin);
      return ok(data, origin);
    }

    if (method === 'POST') {
      const body = await request.json();
      if (!body.nominal || Number(body.nominal) <= 0) {
        return err('Nominal pembayaran harus lebih dari 0.', 422, origin);
      }
      const accountId = body.account_id ?? null;
      delete body.account_id;
      body.order_id = orderId;

      const [orderRes, itemsRes] = await Promise.all([
        sbFetch(env, `/orders?id=eq.${orderId}&select=nomor_order`),
        sbFetch(env, `/order_items?order_id=eq.${orderId}&select=id`),
      ]);
      const order = orderRes.ok && Array.isArray(orderRes.data) ? orderRes.data[0] : null;
      if (!order) return err('Order tidak ditemukan', 404, origin);
      if (!itemsRes.ok) return err('Gagal validasi item order', 500, origin);
      if (!Array.isArray(itemsRes.data) || itemsRes.data.length === 0) {
        return err('Order harus memiliki item sebelum pembayaran dicatat.', 422, origin);
      }

      const { ok: saveOk, data } = await sbFetch(env, '/order_payments', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      if (!saveOk) return err('Gagal catat pembayaran', 500, origin);
      const saved = Array.isArray(data) ? data[0] : data;

      const tipeLabel = saved.tipe === 'dp'
        ? 'DP'
        : saved.tipe
          ? saved.tipe.charAt(0).toUpperCase() + saved.tipe.slice(1)
          : 'Pembayaran';
      const inflowPayload = {
        tanggal: saved.tanggal || new Date().toISOString(),
        nominal: Number(saved.nominal) || 0,
        keterangan: `${tipeLabel} - ${order.nomor_order || `Order ${orderId}`}`,
        ref_id: orderId,
      };
      if (accountId) inflowPayload.account_id = accountId;

      const inflowRes = await sbFetch(env, '/inflow', {
        method: 'POST',
        body: JSON.stringify(inflowPayload),
      });
      if (!inflowRes.ok) {
        await sbFetch(env, `/order_payments?id=eq.${saved.id}`, { method: 'DELETE' }).catch(() => {});
        return err('Gagal catat pembayaran ke kas. Pembayaran dibatalkan.', 500, origin);
      }

      const inflow = Array.isArray(inflowRes.data) ? inflowRes.data[0] : inflowRes.data;
      const inflowId = inflow?.id || null;
      if (inflowId) {
        const linkRes = await sbFetch(env, `/order_payments?id=eq.${saved.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ inflow_id: inflowId }),
        });
        if (!linkRes.ok) {
          await sbFetch(env, `/inflow?id=eq.${inflowId}`, { method: 'DELETE' }).catch(() => {});
          await sbFetch(env, `/order_payments?id=eq.${saved.id}`, { method: 'DELETE' }).catch(() => {});
          return err('Gagal menghubungkan pembayaran ke transaksi kas. Pembayaran dibatalkan.', 500, origin);
        }
        return respond({ ...saved, inflow_id: inflowId }, 201, origin);
      }

      return respond(saved, 201, origin);
    }

    if (method === 'DELETE') {
      const url = new URL(request.url);
      const payId = url.searchParams.get('id');
      if (!payId) return err('ID pembayaran wajib', 400, origin);

      const { data: payD } = await sbFetch(env, `/order_payments?id=eq.${payId}&select=order_id,nominal,inflow_id`);
      const payment = Array.isArray(payD) ? payD[0] : null;

      if (payment?.inflow_id) {
        await sbFetch(env, `/inflow?id=eq.${payment.inflow_id}`, { method: 'DELETE' }).catch(() => {});
      } else if (payment && payment.order_id && payment.nominal) {
        await sbFetch(env, `/inflow?ref_id=eq.${payment.order_id}&nominal=eq.${payment.nominal}&order=created_at.desc&limit=1`, { method: 'DELETE' }).catch(() => {});
      }

      const { ok: delOk } = await sbFetch(env, `/order_payments?id=eq.${payId}`, { method: 'DELETE' });
      if (!delOk) return err('Gagal hapus pembayaran', 500, origin);
      return ok({ ok: true }, origin);
    }

    return err('Method tidak diizinkan', 405, origin);
  };
}
