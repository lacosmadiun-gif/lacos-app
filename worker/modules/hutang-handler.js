import { validateDeps } from './contracts.js';
import { createJournalEntry } from './journal-helper.js';

async function resolveAccountCoa(sbFetch, env, accountId) {
  if (!accountId) return '1-1101';
  const { data } = await sbFetch(env, `/chart_of_accounts?linked_account_id=eq.${accountId}&select=kode&limit=1`);
  return (Array.isArray(data) && data[0]?.kode) ? data[0].kode : '1-1101';
}

export function createHutangHandler({ sbFetch, ok, err, respond }) {
  validateDeps('createHutangHandler', { sbFetch, ok, err, respond }, ['sbFetch', 'ok', 'err', 'respond']);

  async function recalcHutang(env, hutangId) {
    const { data: payments } = await sbFetch(env, `/hutang_payments?hutang_id=eq.${hutangId}&select=amount`);
    const paidAmount = (Array.isArray(payments) ? payments : []).reduce((s, p) => s + (Number(p.amount) || 0), 0);
    const { data: h } = await sbFetch(env, `/hutang?id=eq.${hutangId}&select=total_amount`);
    const total = Array.isArray(h) ? Number(h[0]?.total_amount || 0) : 0;
    const remaining = total - paidAmount;
    const status = paidAmount <= 0 ? 'unpaid' : remaining <= 0 ? 'paid' : 'partial';
    await sbFetch(env, `/hutang?id=eq.${hutangId}`, {
      method: 'PATCH',
      body: JSON.stringify({ paid_amount: paidAmount, status, updated_at: new Date().toISOString() }),
    });
    return { paidAmount, remaining, status };
  }

  async function enrichHutangList(env, list) {
    if (!list.length) return list;
    const supIds = [...new Set(list.map(h => h.supplier_id).filter(Boolean))];
    const supMap = {};
    if (supIds.length) {
      const { data: sups } = await sbFetch(env, `/suppliers?id=in.(${supIds.join(',')})&select=id,nama`);
      (Array.isArray(sups) ? sups : []).forEach(s => { supMap[s.id] = s; });
    }
    return list.map(h => ({
      ...h,
      remaining_amount: (Number(h.total_amount) || 0) - (Number(h.paid_amount) || 0),
      suppliers: supMap[h.supplier_id] || null,
    }));
  }

  return async function handleHutang(request, env, origin, id, sub) {
    const method = request.method;

    // ── LIST ──
    if (!id) {
      if (method === 'GET') {
        const url = new URL(request.url);
        const status = url.searchParams.get('status');
        let q = '/hutang?order=created_at.desc';
        if (status) q += `&status=eq.${status}`;
        const { data } = await sbFetch(env, q);
        const enriched = await enrichHutangList(env, Array.isArray(data) ? data : []);
        return ok(enriched, origin);
      }
      return err('Method tidak diizinkan', 405, origin);
    }

    // ── PAYMENTS sub-route ──
    if (sub === 'payments') {
      if (method === 'GET') {
        const { data } = await sbFetch(env, `/hutang_payments?hutang_id=eq.${id}&order=paid_date.desc`);
        return ok(Array.isArray(data) ? data : [], origin);
      }
      if (method === 'POST') {
        const body = await request.json();
        const amount = Number(body.amount);
        if (!amount || amount <= 0) return err('Nominal tidak valid', 400, origin);

        // cek sisa hutang
        const { data: hd } = await sbFetch(env, `/hutang?id=eq.${id}&select=total_amount,paid_amount,status`);
        const h = Array.isArray(hd) ? hd[0] : null;
        if (!h) return err('Hutang tidak ditemukan', 404, origin);
        if (h.status === 'paid') return err('Hutang sudah lunas', 400, origin);
        const remaining = (Number(h.total_amount) || 0) - (Number(h.paid_amount) || 0);
        if (amount > remaining) return err(`Nominal melebihi sisa hutang (Rp ${remaining.toLocaleString('id-ID')})`, 400, origin);

        const paidDate = body.paid_date || new Date().toISOString().slice(0, 10);
        const { ok: saveOk, data: saved } = await sbFetch(env, '/hutang_payments', {
          method: 'POST',
          body: JSON.stringify({
            hutang_id: id,
            amount,
            paid_date: paidDate,
            catatan: body.catatan || null,
          }),
        });
        if (!saveOk) return err('Gagal simpan pembayaran', 500, origin);

        const recalc = await recalcHutang(env, id);

        // Catat ke buku besar sebagai outflow
        const { data: hutangD } = await sbFetch(env, `/hutang?id=eq.${id}&select=supplier_id`);
        const supplierId = Array.isArray(hutangD) && hutangD[0] ? hutangD[0].supplier_id : null;
        let supNama = 'Supplier';
        if (supplierId) {
          const { data: supD } = await sbFetch(env, `/suppliers?id=eq.${supplierId}&select=nama`);
          supNama = Array.isArray(supD) && supD[0] ? supD[0].nama : 'Supplier';
        }
        const outflowPayload = {
          tanggal: new Date().toISOString(),
          nominal: amount,
          keterangan: `Bayar Hutang – ${supNama}`,
          kategori: 'bayar_hutang',
          ref_id: id,
        };
        if (body.account_id) outflowPayload.account_id = body.account_id;
        const { data: outflowSaved } = await sbFetch(env, '/outflow', {
          method: 'POST',
          body: JSON.stringify(outflowPayload),
        });

        const payment = Array.isArray(saved) ? saved[0] : saved;
        const outflow = Array.isArray(outflowSaved) ? outflowSaved[0] : outflowSaved;
        if (payment?.id && outflow?.id) {
          await sbFetch(env, `/hutang_payments?id=eq.${payment.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ outflow_id: outflow.id }),
          });
        }

        // Journal: DEBIT Hutang Usaha, KREDIT Kas/Bank
        resolveAccountCoa(sbFetch, env, body.account_id).then(kasCoa => createJournalEntry(sbFetch, env, {
          tanggal: paidDate,
          memo: `Bayar Hutang – ${supNama}`,
          source_type: 'hutang_payment',
          source_id: payment?.id || null,
          lines: [
            { coa_kode: '2-1002', debit: amount, kredit: 0 },
            { coa_kode: kasCoa,   debit: 0, kredit: amount },
          ],
        })).catch(e => console.warn('[journal] hutang_payment gagal:', e.message));

        return respond({ ...payment, outflow_id: outflow?.id || payment?.outflow_id || null, ...recalc }, 201, origin);
      }
      if (method === 'DELETE') {
        const url = new URL(request.url);
        const paymentId = url.searchParams.get('payment_id');
        if (!paymentId) return err('payment_id wajib', 400, origin);
        let { ok: payOk, data: payRows } = await sbFetch(env, `/hutang_payments?id=eq.${paymentId}&hutang_id=eq.${id}&select=id,amount,outflow_id`);
        if (!payOk) {
          ({ data: payRows } = await sbFetch(env, `/hutang_payments?id=eq.${paymentId}&hutang_id=eq.${id}&select=id,amount`));
        }
        const payment = Array.isArray(payRows) ? payRows[0] : null;
        if (!payment) return err('Pembayaran tidak ditemukan', 404, origin);
        await sbFetch(env, `/hutang_payments?id=eq.${paymentId}&hutang_id=eq.${id}`, { method: 'DELETE' });
        if (payment.outflow_id) {
          await sbFetch(env, `/outflow?id=eq.${payment.outflow_id}`, { method: 'DELETE' });
        } else {
          await sbFetch(env, `/outflow?ref_id=eq.${id}&kategori=eq.bayar_hutang&nominal=eq.${payment.amount}`, { method: 'DELETE' });
        }
        await recalcHutang(env, id);
        return ok({ ok: true }, origin);
      }
      return err('Method tidak diizinkan', 405, origin);
    }

    // ── SINGLE HUTANG ──
    if (method === 'GET') {
      const { data } = await sbFetch(env, `/hutang?id=eq.${id}`);
      if (!Array.isArray(data) || !data.length) return err('Hutang tidak ditemukan', 404, origin);
      const [enriched] = await enrichHutangList(env, [data[0]]);
      const { data: payments } = await sbFetch(env, `/hutang_payments?hutang_id=eq.${id}&order=paid_date.desc`);
      return ok({ ...enriched, payments: Array.isArray(payments) ? payments : [] }, origin);
    }

    return err('Method tidak diizinkan', 405, origin);
  };
}
