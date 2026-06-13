import {
  buildOrderPL,
  buildPLPerOrderReport,
  buildCashFlow,
  buildPLAggregateFromJournal,
  buildNeracaFromJournal,
  buildTrialBalance,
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
import { createJournalEntry } from '../journal-helper.js';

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

async function fetchKasCoas(
  sbFetch: SbFetch,
  env: unknown,
): Promise<{ id: string; linked_account_id: string }[]> {
  const { data } = await sbFetch(
    env,
    '/chart_of_accounts?kode=like.1-11*&is_header=eq.false&select=id,linked_account_id&limit=50',
  );
  return asArray<{ id: string; linked_account_id: string }>(data).filter(c => c.linked_account_id);
}

async function fetchCashFlowLedger(
  sbFetch: SbFetch,
  env: unknown,
  from: string,
  to: string,
): Promise<{ inflows: InflowEntry[]; outflows: OutflowEntry[] }> {
  const kasCoas = await fetchKasCoas(sbFetch, env);
  if (!kasCoas.length) return { inflows: [], outflows: [] };

  const coaToAccount = new Map(kasCoas.map(c => [c.id, c.linked_account_id]));
  const coaIds = kasCoas.map(c => c.id).join(',');

  const { data: jeData } = await sbFetch(
    env,
    `/journal_entries?tanggal=gte.${from}&tanggal=lte.${to}T23:59:59&select=id,tanggal&limit=5000`,
  );
  const jes = asArray<{ id: string; tanggal: string }>(jeData);
  if (!jes.length) return { inflows: [], outflows: [] };

  const jeMap = new Map(jes.map(j => [j.id, j.tanggal]));
  const jeIds = jes.map(j => j.id).join(',');

  const { data: lineData } = await sbFetch(
    env,
    `/journal_lines?journal_entry_id=in.(${jeIds})&coa_id=in.(${coaIds})&select=journal_entry_id,coa_id,debit,kredit&limit=20000`,
  );

  const inflows:  InflowEntry[]  = [];
  const outflows: OutflowEntry[] = [];

  for (const l of asArray<{ journal_entry_id: string; coa_id: string; debit: number | string; kredit: number | string }>(lineData)) {
    const accountId = coaToAccount.get(l.coa_id);
    if (!accountId) continue;
    const tanggal = jeMap.get(l.journal_entry_id) || from;
    if (num(l.debit) > 0)  inflows.push({ tanggal, nominal: num(l.debit),  account_id: accountId } as unknown as InflowEntry);
    if (num(l.kredit) > 0) outflows.push({ tanggal, nominal: num(l.kredit), account_id: accountId } as unknown as OutflowEntry);
  }

  return { inflows, outflows };
}

async function computeAccountBalances(
  sbFetch: SbFetch,
  env: unknown,
): Promise<AkunSaldo[]> {
  const { data: accs } = await sbFetch(env, '/accounts?order=created_at.asc');
  const accounts = asArray<Account>(accs);
  if (!accounts.length) return [];

  const kasCoas = await fetchKasCoas(sbFetch, env);
  if (!kasCoas.length) return accounts.map(a => ({ id: a.id, nama: a.nama, tipe: a.tipe, saldo_awal: num(a.saldo_awal), saldo: num(a.saldo_awal) }));

  const coaToAccount = new Map(kasCoas.map(c => [c.id, c.linked_account_id]));
  const coaIds = kasCoas.map(c => c.id).join(',');

  const { data: lineData } = await sbFetch(
    env,
    `/journal_lines?coa_id=in.(${coaIds})&select=coa_id,debit,kredit&limit=50000`,
  );

  const netByAccount = new Map<string, number>();
  for (const l of asArray<{ coa_id: string; debit: number | string; kredit: number | string }>(lineData)) {
    const accountId = coaToAccount.get(l.coa_id);
    if (!accountId) continue;
    netByAccount.set(accountId, (netByAccount.get(accountId) || 0) + num(l.debit) - num(l.kredit));
  }

  return accounts.map(a => ({
    id:         a.id,
    nama:       a.nama,
    tipe:       a.tipe,
    saldo_awal: num(a.saldo_awal),
    saldo:      num(a.saldo_awal) + (netByAccount.get(a.id) || 0),
  }));
}

type JournalLineSummaryRow = {
  coa_id:       string;
  coa_kode:     string;
  coa_tipe:     string;
  coa_nama:     string;
  total_debit:  number;
  total_kredit: number;
};

// from=null means "from inception" (cumulative balance sheet view)
async function fetchJournalLineSums(
  sbFetch: SbFetch,
  env: unknown,
  from: string | null,
  to: string,
): Promise<JournalLineSummaryRow[]> {
  const dateQ = from
    ? `tanggal=gte.${from}&tanggal=lte.${to}T23:59:59`
    : `tanggal=lte.${to}T23:59:59`;
  const { data: jeData } = await sbFetch(env, `/journal_entries?${dateQ}&select=id&limit=5000`);
  const jeIds = asArray<{ id: string }>(jeData).map(j => j.id);
  if (!jeIds.length) return [];

  const { data: lineData } = await sbFetch(
    env,
    `/journal_lines?journal_entry_id=in.(${jeIds.join(',')})&select=coa_id,debit,kredit&limit=20000`,
  );
  const lines = asArray<{ coa_id: string; debit: number | string; kredit: number | string }>(lineData);
  if (!lines.length) return [];

  const coaDebit  = new Map<string, number>();
  const coaKredit = new Map<string, number>();
  for (const l of lines) {
    coaDebit.set(l.coa_id,  (coaDebit.get(l.coa_id)  || 0) + num(l.debit));
    coaKredit.set(l.coa_id, (coaKredit.get(l.coa_id) || 0) + num(l.kredit));
  }

  const coaIds = [...coaDebit.keys()];
  const { data: coaData } = await sbFetch(
    env,
    `/chart_of_accounts?id=in.(${coaIds.join(',')})&select=id,kode,tipe,nama&limit=500`,
  );

  return asArray<{ id: string; kode: string; tipe: string; nama: string }>(coaData).map(c => ({
    coa_id:       c.id,
    coa_kode:     c.kode,
    coa_tipe:     c.tipe,
    coa_nama:     c.nama,
    total_debit:  coaDebit.get(c.id)  || 0,
    total_kredit: coaKredit.get(c.id) || 0,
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
      const summaries = await fetchJournalLineSums(sbFetch, env, period.from, period.to);
      return ok(buildPLAggregateFromJournal(period, summaries), origin);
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
      const { inflows, outflows } = await fetchCashFlowLedger(sbFetch, env, period.from, period.to);
      return ok(buildCashFlow(period.from, period.to, inflows, outflows), origin);
    }

    if (sub0 === 'neraca') {
      if (method !== 'GET') return err('Method tidak diizinkan', 405, origin);
      const to   = url.searchParams.get('to')   || new Date().toISOString().slice(0, 10);
      const from = url.searchParams.get('from') || `${to.slice(0, 4)}-01-01`;

      // Cumulative balances up to 'to' (for aset/liabilitas/ekuitas)
      // Period P&L from 'from' to 'to' (for laba_periode)
      const [cumulative, plSummaries] = await Promise.all([
        fetchJournalLineSums(sbFetch, env, null, to),
        fetchJournalLineSums(sbFetch, env, from, to),
      ]);

      const labaPeriode = plSummaries.reduce((s, l) => {
        if (l.coa_tipe === 'revenue') return s + (l.total_kredit - l.total_debit);
        if (l.coa_tipe === 'expense') return s - (l.total_debit - l.total_kredit);
        return s;
      }, 0);

      return ok(buildNeracaFromJournal(to, cumulative, labaPeriode), origin);
    }

    // ── Trial Balance (Gap #4): integrity check debit = kredit per period ──────
    if (sub0 === 'trial-balance') {
      if (method !== 'GET') return err('Method tidak diizinkan', 405, origin);
      const period = ensurePeriod(url);
      if (!period) return err('Query from & to wajib (YYYY-MM-DD)', 400, origin);
      const summaries = await fetchJournalLineSums(sbFetch, env, period.from, period.to);
      return ok(buildTrialBalance(period, summaries), origin);
    }

    // ── Order Journal Trail (Gap #6): semua jurnal terkait satu order ──────────
    // GET /finance/order/:orderId/journal-trail
    if (sub0 === 'order' && sub1 && sub2 === 'journal-trail') {
      if (method !== 'GET') return err('Method tidak diizinkan', 405, origin);
      const orderId = sub1;

      // Jurnal order: order_done, order_ppn, order_pph pakai source_id = orderId.
      // Jurnal pembayaran (order_payment) pakai source_id = payment_id, jadi
      // kita kumpulkan dulu payment id milik order ini.
      const { data: payData } = await sbFetch(env, `/order_payments?order_id=eq.${orderId}&select=id`);
      const paymentIds = asArray<{ id: string }>(payData).map(p => p.id);

      const sourceIds = [orderId, ...paymentIds];
      const { data: jeData } = await sbFetch(env,
        `/journal_entries?source_id=in.(${sourceIds.join(',')})&order=tanggal.asc,created_at.asc&limit=200`,
      );
      const entries = asArray<{ id: string; source_id: string; source_type: string }>(jeData);
      if (!entries.length) return ok({ order_id: orderId, entries: [] }, origin);

      const ids = entries.map(e => e.id).join(',');
      const { data: lineData } = await sbFetch(env,
        `/journal_lines?journal_entry_id=in.(${ids})&select=id,journal_entry_id,coa_id,debit,kredit,keterangan,chart_of_accounts(kode,nama)`,
      );
      const linesByEntry = new Map<string, unknown[]>();
      for (const l of asArray<{ journal_entry_id: string }>(lineData)) {
        if (!linesByEntry.has(l.journal_entry_id)) linesByEntry.set(l.journal_entry_id, []);
        linesByEntry.get(l.journal_entry_id)!.push(l);
      }

      const trail = entries.map(e => {
        const lines = (linesByEntry.get(e.id) || []) as Array<{ debit: number | string; kredit: number | string }>;
        const totalDebit  = lines.reduce((s, l) => s + num(l.debit),  0);
        const totalKredit = lines.reduce((s, l) => s + num(l.kredit), 0);
        return { ...e, lines, totalDebit, totalKredit, balanced: Math.abs(totalDebit - totalKredit) < 0.01 };
      });

      const grandDebit  = trail.reduce((s, e) => s + e.totalDebit,  0);
      const grandKredit = trail.reduce((s, e) => s + e.totalKredit, 0);
      return ok({
        order_id:    orderId,
        entries:     trail,
        totalDebit:  grandDebit,
        totalKredit: grandKredit,
        balanced:    Math.abs(grandDebit - grandKredit) < 0.01,
      }, origin);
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
            const updatedTransfer = Array.isArray(data) ? data[0] : data;
            // Replace journal entry: delete old, create new
            ;(async () => {
              try {
                await sbFetch(env, `/journal_entries?source_type=eq.transfer&source_id=eq.${sub2}`, { method: 'DELETE' });
                const [fromCoaRes, toCoaRes] = await Promise.all([
                  sbFetch(env, `/chart_of_accounts?linked_account_id=eq.${body.from_account_id}&select=kode&limit=1`),
                  sbFetch(env, `/chart_of_accounts?linked_account_id=eq.${body.to_account_id}&select=kode&limit=1`),
                ]);
                const fromKode = (Array.isArray(fromCoaRes.data) && fromCoaRes.data[0]?.kode) ? fromCoaRes.data[0].kode : '1-1101';
                const toKode   = (Array.isArray(toCoaRes.data)   && toCoaRes.data[0]?.kode)   ? toCoaRes.data[0].kode   : '1-1102';
                await createJournalEntry(sbFetch, env, {
                  tanggal:     body.tanggal || new Date().toISOString().slice(0, 10),
                  memo:        body.keterangan || `Transfer ${fromKode} → ${toKode}`,
                  source_type: 'transfer',
                  source_id:   sub2,
                  lines: [
                    { coa_kode: toKode,   debit: body.nominal, kredit: 0 },
                    { coa_kode: fromKode, debit: 0, kredit: body.nominal },
                  ],
                });
              } catch (e) { console.warn('[journal] transfer update gagal:', (e as Error).message); }
            })();
            return ok(updatedTransfer, origin);
          }
          if (method === 'DELETE') {
            sbFetch(env, `/journal_entries?source_type=eq.transfer&source_id=eq.${sub2}`, { method: 'DELETE' }).catch(() => {});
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
          const transfer = Array.isArray(data) ? data[0] : data;
          // Journal entry untuk transfer
          ;(async () => {
            try {
              const [fromCoaRes, toCoaRes] = await Promise.all([
                sbFetch(env, `/chart_of_accounts?linked_account_id=eq.${body.from_account_id}&select=kode&limit=1`),
                sbFetch(env, `/chart_of_accounts?linked_account_id=eq.${body.to_account_id}&select=kode&limit=1`),
              ]);
              const fromKode = (Array.isArray(fromCoaRes.data) && fromCoaRes.data[0]?.kode) ? fromCoaRes.data[0].kode : '1-1101';
              const toKode   = (Array.isArray(toCoaRes.data)   && toCoaRes.data[0]?.kode)   ? toCoaRes.data[0].kode   : '1-1102';
              await createJournalEntry(sbFetch, env, {
                tanggal:     body.tanggal || new Date().toISOString().slice(0, 10),
                memo:        body.keterangan || `Transfer ${fromKode} → ${toKode}`,
                source_type: 'transfer',
                source_id:   transfer.id,
                lines: [
                  { coa_kode: toKode,   debit: body.nominal, kredit: 0 },
                  { coa_kode: fromKode, debit: 0, kredit: body.nominal },
                ],
              });
            } catch (e) { console.warn('[journal] transfer gagal:', (e as Error).message); }
          })();
          return ok(transfer, origin);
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
          const newAccount = (Array.isArray(data) ? data[0] : data) as Record<string, unknown>;

          // Auto-create COA entry dan link ke akun baru
          let coaWarning: string | null = null;
          try {
            const [parentRes, existRes] = await Promise.all([
              sbFetch(env, '/chart_of_accounts?kode=eq.1-1100&select=id&limit=1'),
              sbFetch(env, '/chart_of_accounts?kode=like.1-11*&is_header=eq.false&select=kode&order=kode.desc&limit=20'),
            ]);
            const parentId = Array.isArray(parentRes.data) && parentRes.data[0]
              ? (parentRes.data[0] as Record<string, string>).id : null;
            const maxSeq = (Array.isArray(existRes.data) ? existRes.data as Record<string, string>[] : [])
              .reduce((m, c) => {
                const match = c.kode?.match(/^1-11(\d+)$/);
                const n = match ? parseInt(match[1], 10) : 0;
                return n > m ? n : m;
              }, 0);
            const newKode = `1-11${String(maxSeq + 1).padStart(2, '0')}`;
            const { ok: coaSaved } = await sbFetch(env, '/chart_of_accounts', {
              method: 'POST',
              body: JSON.stringify({
                kode: newKode,
                nama: body.nama,
                tipe: 'asset',
                normal_balance: 'debit',
                parent_id: parentId,
                linked_account_id: newAccount.id,
                is_system: false,
                is_header: false,
              }),
            });
            if (!coaSaved) coaWarning = 'Akun dibuat, tapi COA entry gagal. Link manual dari tab COA.';
          } catch {
            coaWarning = 'Akun dibuat, tapi COA entry gagal. Link manual dari tab COA.';
          }

          return ok({ ...newAccount, coa_warning: coaWarning }, origin);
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

    // ── Chart of Accounts ─────────────────────────────────────────────────────

    if (sub0 === 'coa') {
      // GET /finance/coa — list all
      if (!sub1 && method === 'GET') {
        const { data } = await sbFetch(env, '/chart_of_accounts?order=urutan.asc,kode.asc');
        return ok(asArray(data), origin);
      }

      // POST /finance/coa — create new
      if (!sub1 && method === 'POST') {
        type CoaBody = { kode: string; nama: string; tipe: string; normal_balance: string; parent_id?: string; linked_account_id?: string; urutan?: number; is_header?: boolean };
        const body = await request.json() as CoaBody;
        if (!body.kode || !body.nama || !body.tipe || !body.normal_balance)
          return err('kode, nama, tipe, normal_balance wajib', 400, origin);
        const { data: dupl } = await sbFetch(env, `/chart_of_accounts?kode=eq.${body.kode}&select=id`);
        if (Array.isArray(dupl) && dupl.length) return err(`Kode ${body.kode} sudah dipakai`, 400, origin);
        const { data, ok: saved } = await sbFetch(env, '/chart_of_accounts', {
          method: 'POST',
          body: JSON.stringify({
            kode:              body.kode,
            nama:              body.nama,
            tipe:              body.tipe,
            normal_balance:    body.normal_balance,
            parent_id:         body.parent_id || null,
            linked_account_id: body.linked_account_id || null,
            urutan:            body.urutan || 0,
            is_header:         body.is_header || false,
            is_system:         false,
          }),
        });
        if (!saved) return err('Gagal buat akun COA', 500, origin);
        const newCoa = Array.isArray(data) ? data[0] : data;

        // Auto-create accounts entry untuk COA leaf node di bawah Kas & Setara Kas (1-11xx)
        if (!body.is_header && body.kode.match(/^1-11\d+$/)) {
          const nl = body.nama.toLowerCase();
          const acctTipe = /\b(bank|bca|bri|mandiri|bni|btn|rekening|jatim|jago|jenius|neo|seabank)\b/.test(nl) ? 'bank'
            : /\b(ovo|gopay|dana|shopee|linkaja|wallet|dompet)\b/.test(nl) ? 'ewallet'
            : 'kas';
          const { data: acctData } = await sbFetch(env, '/accounts', {
            method: 'POST',
            body: JSON.stringify({ nama: body.nama, tipe: acctTipe, saldo_awal: 0 }),
          });
          const acct = Array.isArray(acctData) ? acctData[0] : acctData;
          if (acct?.id) {
            await sbFetch(env, `/chart_of_accounts?id=eq.${newCoa.id}`, {
              method: 'PATCH',
              body: JSON.stringify({ linked_account_id: acct.id }),
            });
          }
        }

        return ok(newCoa, origin);
      }

      // PUT /finance/coa/:id
      if (sub1 && method === 'PUT') {
        type CoaPatch = { nama?: string; parent_id?: string; linked_account_id?: string; urutan?: number; is_header?: boolean };
        const body = await request.json() as CoaPatch;
        const patch: Record<string, unknown> = {};
        if (body.nama              !== undefined) patch.nama              = body.nama;
        if (body.parent_id         !== undefined) patch.parent_id         = body.parent_id;
        if (body.linked_account_id !== undefined) patch.linked_account_id = body.linked_account_id;
        if (body.urutan            !== undefined) patch.urutan            = body.urutan;
        if (body.is_header         !== undefined) patch.is_header         = body.is_header;
        const { data, ok: saved } = await sbFetch(env, `/chart_of_accounts?id=eq.${sub1}`, {
          method: 'PATCH',
          body: JSON.stringify(patch),
        });
        if (!saved) return err('Gagal update COA', 500, origin);
        return ok(Array.isArray(data) ? data[0] : data, origin);
      }

      // DELETE /finance/coa/:id — reject if is_system or has journal_lines
      if (sub1 && method === 'DELETE') {
        const { data: coaRow } = await sbFetch(env, `/chart_of_accounts?id=eq.${sub1}&select=is_system,kode`);
        const coa = Array.isArray(coaRow) ? coaRow[0] : null;
        if (!coa) return err('Akun tidak ditemukan', 404, origin);
        if ((coa as { is_system: boolean }).is_system) return err('Akun sistem tidak bisa dihapus', 400, origin);
        const { data: usedLines } = await sbFetch(env, `/journal_lines?coa_id=eq.${sub1}&select=id&limit=1`);
        if (Array.isArray(usedLines) && usedLines.length) return err('Akun sudah dipakai di jurnal, tidak bisa dihapus', 400, origin);
        const { ok: deleted } = await sbFetch(env, `/chart_of_accounts?id=eq.${sub1}`, { method: 'DELETE' });
        if (!deleted) return err('Gagal hapus COA', 500, origin);
        return ok({ ok: true }, origin);
      }
    }

    // ── Journal Entries ───────────────────────────────────────────────────────

    if (sub0 === 'journal') {

      // GET /finance/journal — list with optional filter
      if (!sub1 && method === 'GET') {
        const from        = url.searchParams.get('from');
        const to          = url.searchParams.get('to');
        const sourceType  = url.searchParams.get('source_type');
        let q = '/journal_entries?order=tanggal.desc,created_at.desc&limit=500';
        if (from) q += `&tanggal=gte.${from}`;
        if (to)   q += `&tanggal=lte.${to}`;
        if (sourceType) q += `&source_type=eq.${sourceType}`;
        const { data: entries } = await sbFetch(env, q);
        const list = asArray<{ id: string }>(entries);
        if (!list.length) return ok([], origin);

        const ids = list.map((e: { id: string }) => e.id).join(',');
        const { data: lines } = await sbFetch(env,
          `/journal_lines?journal_entry_id=in.(${ids})&select=id,journal_entry_id,coa_id,debit,kredit,keterangan,chart_of_accounts(kode,nama)`,
        );
        const linesByEntry = new Map<string, unknown[]>();
        for (const l of asArray<{ journal_entry_id: string }>(lines)) {
          if (!linesByEntry.has(l.journal_entry_id)) linesByEntry.set(l.journal_entry_id, []);
          linesByEntry.get(l.journal_entry_id)!.push(l);
        }
        const result = list.map((e: { id: string }) => ({ ...e, lines: linesByEntry.get(e.id) || [] }));
        return ok(result, origin);
      }

      // POST /finance/journal — create manual journal
      if (!sub1 && method === 'POST') {
        type JBody = { tanggal?: string; memo?: string; lines: Array<{ coa_id: string; debit?: number; kredit?: number; keterangan?: string }> };
        const body = await request.json() as JBody;
        if (!body.lines || body.lines.length < 2) return err('Minimal 2 baris jurnal', 400, origin);
        const totalD = body.lines.reduce((s, l) => s + (Number(l.debit)  || 0), 0);
        const totalK = body.lines.reduce((s, l) => s + (Number(l.kredit) || 0), 0);
        if (Math.abs(totalD - totalK) > 0.001) return err(`Jurnal tidak balance: debit ${totalD} != kredit ${totalK}`, 400, origin);

        const tanggal = body.tanggal || new Date().toISOString().slice(0, 10);
        const ym = tanggal.slice(0, 7).replace('-', '');
        const { data: existing } = await sbFetch(env, `/journal_entries?nomor=like.JE-${ym}-*&select=id`);
        const seq = String(((Array.isArray(existing) ? existing.length : 0)) + 1).padStart(3, '0');
        const { data: entry, ok: entryOk } = await sbFetch(env, '/journal_entries', {
          method: 'POST',
          body: JSON.stringify({ nomor: `JE-${ym}-${seq}`, tanggal, memo: body.memo || null, source_type: 'manual' }),
        });
        if (!entryOk) return err('Gagal buat jurnal', 500, origin);
        const je = Array.isArray(entry) ? entry[0] : entry;

        const lineRows = body.lines.map(l => ({
          journal_entry_id: je.id,
          coa_id:           l.coa_id,
          debit:            Number(l.debit)  || 0,
          kredit:           Number(l.kredit) || 0,
          keterangan:       l.keterangan || null,
        }));
        const { ok: linesOk } = await sbFetch(env, '/journal_lines', {
          method: 'POST',
          body: JSON.stringify(lineRows),
        });
        if (!linesOk) {
          await sbFetch(env, `/journal_entries?id=eq.${je.id}`, { method: 'DELETE' });
          return err('Gagal simpan baris jurnal', 500, origin);
        }
        return ok(je, origin);
      }

      // GET /finance/journal/:id — single with lines
      if (sub1 && method === 'GET') {
        const { data } = await sbFetch(env, `/journal_entries?id=eq.${sub1}`);
        const je = Array.isArray(data) ? data[0] : null;
        if (!je) return err('Jurnal tidak ditemukan', 404, origin);
        const { data: lines } = await sbFetch(env,
          `/journal_lines?journal_entry_id=eq.${sub1}&select=id,coa_id,debit,kredit,keterangan,chart_of_accounts(kode,nama)`,
        );
        return ok({ ...je, lines: asArray(lines) }, origin);
      }

      // DELETE /finance/journal/:id — only manual entries
      if (sub1 && method === 'DELETE') {
        const { data } = await sbFetch(env, `/journal_entries?id=eq.${sub1}&select=source_type`);
        const je = Array.isArray(data) ? data[0] : null;
        if (!je) return err('Jurnal tidak ditemukan', 404, origin);
        if ((je as { source_type: string }).source_type !== 'manual')
          return err('Hanya jurnal manual yang bisa dihapus', 400, origin);
        await sbFetch(env, `/journal_entries?id=eq.${sub1}`, { method: 'DELETE' });
        return ok({ ok: true }, origin);
      }
    }

    // ── Rekap Per Pos Akun (dari journal_lines) ───────────────────────────────

    if (sub0 === 'rekap-pos-akun') {
      if (method !== 'GET') return err('Method tidak diizinkan', 405, origin);
      const period = ensurePeriod(url);
      if (!period) return err('Query from & to wajib (YYYY-MM-DD)', 400, origin);

      const { data: coas } = await sbFetch(env, '/chart_of_accounts?is_header=eq.false&order=urutan.asc');
      const { data: entries } = await sbFetch(env,
        `/journal_entries?tanggal=gte.${period.from}&tanggal=lte.${period.to}&select=id`,
      );
      const entryIds = asArray<{ id: string }>(entries).map((e: { id: string }) => e.id);

      type RekapRow = { kode: string; nama: string; tipe: string; total_debit: number; total_kredit: number; saldo: number };
      const rows: RekapRow[] = [];

      if (entryIds.length) {
        const { data: lines } = await sbFetch(env,
          `/journal_lines?journal_entry_id=in.(${entryIds.join(',')})&select=coa_id,debit,kredit`,
        );
        const sumByCoa = new Map<string, { debit: number; kredit: number }>();
        for (const l of asArray<{ coa_id: string; debit: number | string; kredit: number | string }>(lines)) {
          const s = sumByCoa.get(l.coa_id) || { debit: 0, kredit: 0 };
          s.debit  += num(l.debit);
          s.kredit += num(l.kredit);
          sumByCoa.set(l.coa_id, s);
        }

        for (const coa of asArray<{ id: string; kode: string; nama: string; tipe: string; normal_balance: string }>(coas)) {
          const s = sumByCoa.get(coa.id);
          if (!s) continue;
          const saldo = coa.normal_balance === 'debit' ? s.debit - s.kredit : s.kredit - s.debit;
          rows.push({ kode: coa.kode, nama: coa.nama, tipe: coa.tipe, total_debit: s.debit, total_kredit: s.kredit, saldo });
        }
      }

      return ok({ period, rows }, origin);
    }

    return err('Endpoint tidak ditemukan', 404, origin);
  };
}
