import {
  buildPLAggregate,
  buildOrderPL,
  buildPLPerOrderReport,
  buildCashFlow,
  buildNeraca,
} from './engine.js';
import type {
  SbFetch,
  OkFn,
  ErrFn,
  InflowEntry,
  OutflowEntry,
  OrderItemRow,
  PLOrder,
  Account,
  AkunSaldo,
} from './types.js';

// ── Helpers ───────────────────────────────────────────────────────────────────

function num(v: unknown): number {
  return Number(v) || 0;
}

function asArray<T>(v: unknown): T[] {
  return Array.isArray(v) ? (v as T[]) : [];
}

function ensurePeriod(url: URL): { from: string; to: string } | null {
  const from = url.searchParams.get('from');
  const to   = url.searchParams.get('to');
  if (!from || !to) return null;
  return { from, to };
}

async function fetchLedger(
  sbFetch: SbFetch,
  env: unknown,
  from: string,
  to: string,
): Promise<{ inflows: InflowEntry[]; outflows: OutflowEntry[] }> {
  const [ri, ro] = await Promise.all([
    sbFetch(env, `/inflow?tanggal=gte.${from}&tanggal=lte.${to}T23:59:59&order=tanggal.asc&limit=2000`),
    sbFetch(env, `/outflow?tanggal=gte.${from}&tanggal=lte.${to}T23:59:59&order=tanggal.asc&limit=2000`),
  ]);
  return {
    inflows:  asArray<InflowEntry>(ri.data),
    outflows: asArray<OutflowEntry>(ro.data),
  };
}

async function computeAccountBalances(
  sbFetch: SbFetch,
  env: unknown,
): Promise<AkunSaldo[]> {
  const { data: accs } = await sbFetch(env, '/accounts?order=created_at.asc');
  const accounts = asArray<Account>(accs);
  if (!accounts.length) return [];

  const [{ data: inflowD }, { data: outflowD }, { data: trsD }] = await Promise.all([
    sbFetch(env, '/inflow?account_id=not.is.null&select=account_id,nominal&limit=10000'),
    sbFetch(env, '/outflow?account_id=not.is.null&select=account_id,nominal&limit=10000'),
    sbFetch(env, '/account_transfers?select=from_account_id,to_account_id,nominal&limit=10000'),
  ]);

  const inflowSum  = new Map<string, number>();
  const outflowSum = new Map<string, number>();
  const trsIn      = new Map<string, number>();
  const trsOut     = new Map<string, number>();

  for (const r of asArray<{ account_id: string; nominal: number | string }>(inflowD))
    inflowSum.set(r.account_id, (inflowSum.get(r.account_id) || 0) + num(r.nominal));
  for (const r of asArray<{ account_id: string; nominal: number | string }>(outflowD))
    outflowSum.set(r.account_id, (outflowSum.get(r.account_id) || 0) + num(r.nominal));
  for (const t of asArray<{ from_account_id: string; to_account_id: string; nominal: number | string }>(trsD)) {
    trsOut.set(t.from_account_id, (trsOut.get(t.from_account_id) || 0) + num(t.nominal));
    trsIn.set(t.to_account_id,    (trsIn.get(t.to_account_id)    || 0) + num(t.nominal));
  }

  return accounts.map(a => ({
    id:         a.id,
    nama:       a.nama,
    tipe:       a.tipe,
    saldo_awal: num(a.saldo_awal),
    saldo:      num(a.saldo_awal)
         + (inflowSum.get(a.id)  || 0)
         - (outflowSum.get(a.id) || 0)
         + (trsIn.get(a.id)      || 0)
         - (trsOut.get(a.id)     || 0),
  }));
}

// ── Factory ───────────────────────────────────────────────────────────────────

async function fetchPLOrders(
  sbFetch: SbFetch,
  env: unknown,
  from: string,
  to: string,
): Promise<PLOrder[]> {
  const { data: rawOrders } = await sbFetch(env,
    `/orders?status=eq.done` +
    `&updated_at=gte.${from}` +
    `&updated_at=lte.${to}T23:59:59` +
    `&select=id,nomor_order,customer_nama,updated_at` +
    `&order=updated_at.desc&limit=500`,
  );

  type OrderRow = { id: string; nomor_order: string; customer_nama: string; updated_at: string };
  const orders = asArray<OrderRow>(rawOrders);
  if (!orders.length) return [];

  const ids = orders.map(o => o.id).join(',');
  const [{ data: rawItems }, { data: rawPays }] = await Promise.all([
    sbFetch(env, `/order_items?order_id=in.(${ids})&select=order_id,ref_id,material_id,qty,satuan,harga_satuan,hpp,h,tipe`),
    sbFetch(env, `/order_payments?order_id=in.(${ids})&select=order_id,nominal`),
  ]);

  const items = asArray<OrderItemRow>(rawItems);
  const pays  = asArray<{ order_id: string; nominal: number | string }>(rawPays);
  const materialIds = [...new Set(
    items
      .filter(it => it.tipe === 'material')
      .map(it => it.ref_id || it.material_id)
      .filter(Boolean),
  )];
  let materialMap = new Map();
  if (materialIds.length) {
    const { data: rawMats } = await sbFetch(
      env,
      `/materials?id=in.(${materialIds.join(',')})&select=id,harga_beli,unit,vol_1,unit_1,vol_2,unit_2`,
    );
    materialMap = new Map(asArray<any>(rawMats).map(m => [m.id, m]));
  }

  return orders.map(o => buildOrderPL(o, items, pays, materialMap));
}

export function createFinanceHandler({
  sbFetch,
  ok,
  err,
}: {
  sbFetch: SbFetch;
  ok:      OkFn;
  err:     ErrFn;
}) {
  return async function handleFinance(
    request: Request,
    env: unknown,
    origin: string,
    sub: string,
  ): Promise<Response> {
    const url    = new URL(request.url);
    const method = request.method;
    const parts  = sub.split('/');
    const sub0   = parts[0];
    const sub1   = parts[1] ?? null;
    const sub2   = parts[2] ?? null;

    // ── Report endpoints (GET only) ───────────────────────────────────────────

    if (sub0 === 'pl') {
      if (method !== 'GET') return err('Method tidak diizinkan', 405, origin);
      const period = ensurePeriod(url);
      if (!period) return err('Query from & to wajib (YYYY-MM-DD)', 400, origin);
      const [{ inflows, outflows }, plOrders] = await Promise.all([
        fetchLedger(sbFetch, env, period.from, period.to),
        fetchPLOrders(sbFetch, env, period.from, period.to),
      ]);
      const orderHpp = plOrders.reduce((s, o) => s + o.hpp, 0);
      return ok(buildPLAggregate(period, inflows, outflows, orderHpp), origin);
    }

    if (sub0 === 'pl-orders') {
      if (method !== 'GET') return err('Method tidak diizinkan', 405, origin);
      const period = ensurePeriod(url);
      if (!period) return err('Query from & to wajib (YYYY-MM-DD)', 400, origin);

      const plOrders = await fetchPLOrders(sbFetch, env, period.from, period.to);
      return ok(buildPLPerOrderReport(period, plOrders), origin);
    }

    if (sub0 === 'cashflow') {
      if (method !== 'GET') return err('Method tidak diizinkan', 405, origin);
      const period = ensurePeriod(url);
      if (!period) return err('Query from & to wajib (YYYY-MM-DD)', 400, origin);
      const { inflows, outflows } = await fetchLedger(sbFetch, env, period.from, period.to);
      return ok(buildCashFlow(
        period.from,
        period.to,
        inflows.filter(e => !!e.account_id),
        outflows.filter(e => !!e.account_id),
      ), origin);
    }

    if (sub0 === 'neraca') {
      if (method !== 'GET') return err('Method tidak diizinkan', 405, origin);
      const at = url.searchParams.get('at') || new Date().toISOString().slice(0, 10);

      // Compute account balances first (includes saldo_awal + all transactions)
      const akunKas = await computeAccountBalances(sbFetch, env);
      const kas = akunKas.reduce((sum, a) => sum + a.saldo, 0);

      const { data: activeOrders } = await sbFetch(env,
        `/orders?status=not.in.(done,cancelled)&select=id&limit=500`,
      );
      let piutangUsaha = 0;
      const activeIds = asArray<{ id: string }>(activeOrders).map(o => o.id);
      if (activeIds.length) {
        const ids = activeIds.join(',');
        const [{ data: piItems }, { data: piPays }] = await Promise.all([
          sbFetch(env, `/order_items?order_id=in.(${ids})&select=order_id,qty,harga_satuan`),
          sbFetch(env, `/order_payments?order_id=in.(${ids})&select=order_id,nominal`),
        ]);
        type PiItem = { order_id: string; qty: number | string; harga_satuan: number | string };
        type PiPay  = { order_id: string; nominal: number | string };
        const totalByOrder = new Map<string, number>();
        const paidByOrder  = new Map<string, number>();
        for (const it of asArray<PiItem>(piItems))
          totalByOrder.set(it.order_id, (totalByOrder.get(it.order_id) || 0) + num(it.qty) * num(it.harga_satuan));
        for (const p of asArray<PiPay>(piPays))
          paidByOrder.set(p.order_id, (paidByOrder.get(p.order_id) || 0) + num(p.nominal));
        for (const [ordId, total] of totalByOrder) {
          const remaining = total - (paidByOrder.get(ordId) || 0);
          if (remaining > 0) piutangUsaha += remaining;
        }
      }

      const { data: mats } = await sbFetch(env, `/materials?select=stok_qty,harga_beli&limit=2000`);
      const persediaan = asArray<{ stok_qty: number | string; harga_beli: number | string }>(mats)
        .reduce((s, m) => s + num(m.stok_qty) * num(m.harga_beli), 0);

      const { data: hutangList } = await sbFetch(env,
        `/hutang?status=not.eq.paid&select=total_amount,paid_amount&limit=1000`,
      );
      const hutangDagang = asArray<{ total_amount: number | string; paid_amount: number | string }>(hutangList)
        .reduce((s, h) => s + Math.max(0, num(h.total_amount) - num(h.paid_amount)), 0);

      return ok(buildNeraca(at, kas, piutangUsaha, persediaan, hutangDagang, akunKas), origin);
    }

    // ── Accounts ──────────────────────────────────────────────────────────────

    if (sub0 === 'accounts') {

      // GET|POST /finance/accounts/transfers
      // PUT|DELETE /finance/accounts/transfers/:id
      if (sub1 === 'transfers') {
        // ── Single transfer by ID ──
        if (sub2) {
          if (method === 'PUT') {
            type TBody = { from_account_id?: string; to_account_id?: string; nominal?: number; tanggal?: string; keterangan?: string };
            const body = await request.json() as TBody;
            if (!body.from_account_id || !body.to_account_id)
              return err('from_account_id dan to_account_id wajib', 400, origin);
            if (body.from_account_id === body.to_account_id)
              return err('Akun asal dan tujuan harus berbeda', 400, origin);
            if (!body.nominal || body.nominal <= 0)
              return err('Nominal wajib > 0', 400, origin);
            const patch: Record<string, unknown> = {};
            if (body.from_account_id !== undefined) patch.from_account_id = body.from_account_id;
            if (body.to_account_id   !== undefined) patch.to_account_id   = body.to_account_id;
            if (body.nominal         !== undefined) patch.nominal          = body.nominal;
            if (body.tanggal         !== undefined) patch.tanggal          = body.tanggal;
            if (body.keterangan      !== undefined) patch.keterangan       = body.keterangan;
            const { data, ok: saved } = await sbFetch(env, `/account_transfers?id=eq.${sub2}`, {
              method: 'PATCH',
              body: JSON.stringify(patch),
            });
            if (!saved) return err('Gagal update transfer', 500, origin);
            return ok(Array.isArray(data) ? data[0] : data, origin);
          }
          if (method === 'DELETE') {
            const { ok: deleted } = await sbFetch(env, `/account_transfers?id=eq.${sub2}`, { method: 'DELETE' });
            if (!deleted) return err('Gagal hapus transfer', 500, origin);
            return ok({ ok: true }, origin);
          }
          return err('Method tidak diizinkan', 405, origin);
        }

        // ── Collection ──
        if (method === 'GET') {
          const { data } = await sbFetch(env,
            '/account_transfers?order=tanggal.desc,created_at.desc&limit=200',
          );
          return ok(asArray(data), origin);
        }
        if (method === 'POST') {
          type TBody = { from_account_id: string; to_account_id: string; nominal: number; tanggal?: string; keterangan?: string };
          const body = await request.json() as TBody;
          if (!body.from_account_id || !body.to_account_id)
            return err('from_account_id dan to_account_id wajib', 400, origin);
          if (body.from_account_id === body.to_account_id)
            return err('Akun asal dan tujuan harus berbeda', 400, origin);
          if (!body.nominal || body.nominal <= 0)
            return err('Nominal wajib > 0', 400, origin);
          const { data, ok: saved } = await sbFetch(env, '/account_transfers', {
            method: 'POST',
            body: JSON.stringify({
              from_account_id: body.from_account_id,
              to_account_id:   body.to_account_id,
              nominal:         body.nominal,
              tanggal:         body.tanggal || new Date().toISOString().slice(0, 10),
              keterangan:      body.keterangan || null,
            }),
          });
          if (!saved) return err('Gagal catat transfer', 500, origin);
          return ok(Array.isArray(data) ? data[0] : data, origin);
        }
        return err('Method tidak diizinkan', 405, origin);
      }

      // GET|POST /finance/accounts
      if (!sub1) {
        if (method === 'GET') {
          const accounts = await computeAccountBalances(sbFetch, env);
          return ok(accounts, origin);
        }
        if (method === 'POST') {
          type ABody = { nama: string; tipe?: string; saldo_awal?: number };
          const body = await request.json() as ABody;
          if (!body.nama) return err('nama wajib diisi', 400, origin);
          const { data, ok: saved } = await sbFetch(env, '/accounts', {
            method: 'POST',
            body: JSON.stringify({
              nama:       body.nama,
              tipe:       body.tipe || 'kas',
              saldo_awal: body.saldo_awal || 0,
            }),
          });
          if (!saved) return err('Gagal buat akun', 500, origin);
          return ok(Array.isArray(data) ? data[0] : data, origin);
        }
        return err('Method tidak diizinkan', 405, origin);
      }

      // PUT|DELETE /finance/accounts/:id
      const accountId = sub1;
      if (method === 'PUT') {
        type PBody = { nama?: string; tipe?: string; saldo_awal?: number };
        const body = await request.json() as PBody;
        const patch: Record<string, unknown> = {};
        if (body.nama       !== undefined) patch.nama       = body.nama;
        if (body.tipe       !== undefined) patch.tipe       = body.tipe;
        if (body.saldo_awal !== undefined) patch.saldo_awal = body.saldo_awal;
        const { data, ok: saved } = await sbFetch(env, `/accounts?id=eq.${accountId}`, {
          method: 'PATCH',
          body: JSON.stringify(patch),
        });
        if (!saved) return err('Gagal update akun', 500, origin);
        return ok(Array.isArray(data) ? data[0] : data, origin);
      }
      if (method === 'DELETE') {
        const { ok: deleted } = await sbFetch(env, `/accounts?id=eq.${accountId}`, { method: 'DELETE' });
        if (!deleted) return err('Gagal hapus akun', 500, origin);
        return ok({ ok: true }, origin);
      }
      return err('Method tidak diizinkan', 405, origin);
    }

    return err('Endpoint tidak ditemukan', 404, origin);
  };
}
