import { validateDeps } from './contracts.js';
import { createJournalEntry } from './journal-helper.js';

async function resolveAccountCoa(sbFetch, env, accountId) {
  if (!accountId) return '1-1101';
  const { data } = await sbFetch(env, `/chart_of_accounts?linked_account_id=eq.${accountId}&select=kode&limit=1`);
  return (Array.isArray(data) && data[0]?.kode) ? data[0].kode : '1-1101';
}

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
      if (!body.nominal || Number(body.nominal) <= 0) {
        return err('Nominal pembayaran harus lebih dari 0.', 422, origin);
      }
      const accountId = body.account_id ?? null;
      delete body.account_id;
      body.order_id = orderId;

      const [orderRes, itemsRes, existingDpRes] = await Promise.all([
        sbFetch(env, `/orders?id=eq.${orderId}&select=nomor_order,order_type,status`),
        sbFetch(env, `/order_items?order_id=eq.${orderId}&select=id`),
        body.tipe === 'dp'
          ? sbFetch(env, `/order_payments?order_id=eq.${orderId}&tipe=eq.dp&select=id`)
          : Promise.resolve({ data: [] }),
      ]);
      const order = orderRes.ok && Array.isArray(orderRes.data) ? orderRes.data[0] : null;
      if (!order) return err('Order tidak ditemukan', 404, origin);
      if (!itemsRes.ok) return err('Gagal validasi item order', 500, origin);
      if (!Array.isArray(itemsRes.data) || itemsRes.data.length === 0) {
        return err('Order harus memiliki item sebelum pembayaran dicatat.', 422, origin);
      }

      // Hitung nomor urut DP (hanya untuk tipe 'dp')
      const nomor_seq = body.tipe === 'dp'
        ? (Array.isArray(existingDpRes.data) ? existingDpRes.data.length : 0) + 1
        : null;
      if (nomor_seq !== null) body.nomor_seq = nomor_seq;

      const { ok: saveOk, data } = await sbFetch(env, '/order_payments', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      if (!saveOk) return err('Gagal catat pembayaran', 500, origin);
      const saved = Array.isArray(data) ? data[0] : data;

      const tipeLabel = saved.tipe === 'dp' && saved.nomor_seq
        ? `DP #${saved.nomor_seq}`
        : saved.tipe
          ? saved.tipe.charAt(0).toUpperCase() + saved.tipe.slice(1)
          : 'Pembayaran';
      const memo = `${tipeLabel} - ${order.nomor_order || `Order ${orderId}`}`;
      const tglPayment = (saved.tanggal || new Date().toISOString()).slice(0, 10);

      // Double-entry journal — accrual basis.
      // - Order BELUM done: pendapatan belum diakui → pembayaran masuk Uang Muka (2-1001).
      // - Order SUDAH done: pendapatan & piutang sudah diakui saat selesai →
      //   pelunasan menutup Piutang Usaha (1-1200), bukan Uang Muka.
      const lawanCoa = order.status === 'done' ? '1-1200' : '2-1001';
      const journalTask = resolveAccountCoa(sbFetch, env, accountId).then(kasCoa =>
        createJournalEntry(sbFetch, env, {
          tanggal: tglPayment,
          memo,
          source_type: 'order_payment',
          source_id: saved.id,
          lines: [
            { coa_kode: kasCoa,    debit: Number(saved.nominal), kredit: 0, keterangan: memo },
            { coa_kode: lawanCoa,  debit: 0, kredit: Number(saved.nominal), keterangan: memo },
          ],
        }),
      ).catch(e => console.warn('[journal] order_payment gagal:', e.message));
      if (ctx?.waitUntil) ctx.waitUntil(journalTask);

      return respond(saved, 201, origin);
    }

    if (method === 'DELETE') {
      const url = new URL(request.url);
      const payId = url.searchParams.get('id');
      if (!payId) return err('ID pembayaran wajib', 400, origin);

      // Hapus journal entry yang terhubung (await agar tidak ada jurnal orphan)
      await sbFetch(env, `/journal_entries?source_type=eq.order_payment&source_id=eq.${payId}`, { method: 'DELETE' }).catch(() => {});

      const { ok: delOk } = await sbFetch(env, `/order_payments?id=eq.${payId}`, { method: 'DELETE' });
      if (!delOk) return err('Gagal hapus pembayaran', 500, origin);
      return ok({ ok: true }, origin);
    }

    return err('Method tidak diizinkan', 405, origin);
  };
}
