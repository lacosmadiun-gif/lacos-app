import { validateDeps } from './contracts.js';
import { createJournalEntry } from './journal-helper.js';

// Resolve COA kode for a kas/bank account (same pattern as other handlers)
async function resolveAccountCoa(sbFetch, env, accountId) {
  if (!accountId) return '1-1101';
  const { data } = await sbFetch(env, `/chart_of_accounts?linked_account_id=eq.${accountId}&select=kode&limit=1`);
  return (Array.isArray(data) && data[0]?.kode) ? data[0].kode : '1-1101';
}

// Fetch kas/bank COA leaf nodes with their linked account ids
async function fetchKasCoaMap(sbFetch, env) {
  const { data } = await sbFetch(env, '/chart_of_accounts?kode=like.1-11*&is_header=eq.false&select=id,kode,linked_account_id&limit=50');
  const rows = Array.isArray(data) ? data.filter(c => c.linked_account_id) : [];
  return {
    coaById:       new Map(rows.map(c => [c.id, c])),
    coaIds:        rows.map(c => c.id),
    accountToCoa:  new Map(rows.map(c => [c.linked_account_id, c])),
  };
}

const SOURCE_BADGE = {
  order_payment: 'Penjualan',
  purchase:      'Pembelian',
  hutang_payment: 'Bayar Hutang',
  subscription:  'Langganan',
  manual:        'Manual',
};

const SOURCE_KATEGORI = {
  purchase:       'pembelian_bahan_baku',
  hutang_payment: 'bayar_hutang',
  subscription:   'langganan',
};

export function createPembukuanHandler({ sbFetch, ok, err, respond }) {
  validateDeps('createPembukuanHandler', { sbFetch, ok, err, respond }, ['sbFetch', 'ok', 'err', 'respond']);
  return async function handlePembukuan(request, env, origin, id) {
    const method = request.method;
    const url    = new URL(request.url);
    const tipe   = url.searchParams.get('tipe');

    // ── GET /pembukuan ─────────────────────────────────────────────────────────
    if (method === 'GET') {
      const limit  = parseInt(url.searchParams.get('limit') || '500', 10);
      const from   = url.searchParams.get('from');
      const to     = url.searchParams.get('to');
      const srcFilter = url.searchParams.get('source_type'); // optional filter
      const sortDir = url.searchParams.get('sort') === 'asc' ? 'asc' : 'desc';

      // 1. Fetch kas/bank COA map
      const { coaById, coaIds } = await fetchKasCoaMap(sbFetch, env);
      if (!coaIds.length) return ok([], origin);

      // 2. Fetch journal entries for period (exclude transfers)
      let jeQ = `/journal_entries?source_type=neq.transfer&order=tanggal.${sortDir},created_at.${sortDir}`;
      if (from && to) jeQ += `&tanggal=gte.${from}&tanggal=lte.${to}T23:59:59`;
      if (srcFilter)  jeQ += `&source_type=eq.${srcFilter}`;
      jeQ += `&select=id,tanggal,memo,source_type,source_id,created_at&limit=2000`;
      const { data: jeData } = await sbFetch(env, jeQ);
      const jes = Array.isArray(jeData) ? jeData : [];
      if (!jes.length) return ok([], origin);

      const jeMap = new Map(jes.map(j => [j.id, j]));
      const jeIds = jes.map(j => j.id).join(',');

      // 3. Fetch journal lines yang menyentuh kas/bank
      const { data: lineData } = await sbFetch(
        env,
        `/journal_lines?journal_entry_id=in.(${jeIds})&coa_id=in.(${coaIds.join(',')})&select=journal_entry_id,coa_id,debit,kredit&limit=10000`,
      );
      const lines = Array.isArray(lineData) ? lineData : [];

      // 4. Batch-fetch order_id for order_payment source_ids (gotcha: source_id = payment_id, not order_id)
      const opSourceIds = jes
        .filter(j => j.source_type === 'order_payment' && j.source_id)
        .map(j => j.source_id);
      const paymentToOrder = new Map();
      if (opSourceIds.length) {
        const { data: pays } = await sbFetch(env, `/order_payments?id=in.(${opSourceIds.join(',')})&select=id,order_id`);
        if (Array.isArray(pays)) pays.forEach(p => paymentToOrder.set(p.id, p.order_id));
      }

      // 5. Build response rows (one row per kas line)
      const rows = [];
      for (const l of lines) {
        const je  = jeMap.get(l.journal_entry_id);
        if (!je) continue;
        const coa = coaById.get(l.coa_id);
        if (!coa) continue;

        const debit  = Number(l.debit)  || 0;
        const kredit = Number(l.kredit) || 0;
        if (debit === 0 && kredit === 0) continue;

        const rowTipe   = debit > 0 ? 'inflow' : 'outflow';
        const nominal   = debit > 0 ? debit : kredit;
        const account_id = coa.linked_account_id;

        // ref_id: for order_payment resolve to order_id; others use source_id directly
        const ref_id = je.source_type === 'order_payment'
          ? (paymentToOrder.get(je.source_id) || je.source_id)
          : je.source_id;

        // filter by tipe if requested
        if (tipe && tipe !== rowTipe) continue;

        rows.push({
          id:          je.id,
          tanggal:     je.tanggal,
          created_at:  je.created_at,
          keterangan:  je.memo,
          tipe:        rowTipe,
          nominal,
          account_id,
          ref_id,
          source_type: je.source_type,
          kategori:    SOURCE_KATEGORI[je.source_type] || null,
        });
      }

      const dateKey = row => String(row.tanggal || row.created_at || '').slice(0, 10);
      const timeMs = row => row.created_at
        ? new Date(row.created_at).getTime()
        : new Date(`${dateKey(row) || '1970-01-01'}T00:00:00`).getTime();
      rows.sort((a, b) => {
        const dateCmp = dateKey(a).localeCompare(dateKey(b));
        const timeCmp = timeMs(a) - timeMs(b);
        const cmp = dateCmp || timeCmp || String(a.id || '').localeCompare(String(b.id || ''));
        return sortDir === 'asc' ? cmp : -cmp;
      });
      return ok(rows.slice(0, limit), origin);
    }

    // ── POST /pembukuan ────────────────────────────────────────────────────────
    if (method === 'POST') {
      const body     = await request.json();
      const tipeBody = body.tipe || tipe;
      if (!['inflow', 'outflow'].includes(tipeBody)) return err('Tipe wajib: inflow / outflow', 400, origin);

      const nominal    = Number(body.nominal) || 0;
      const keterangan = body.keterangan || (tipeBody === 'inflow' ? 'Penerimaan kas manual' : 'Pengeluaran kas manual');
      const tanggal    = (body.tanggal || new Date().toISOString()).slice(0, 10);

      const kasKode   = await resolveAccountCoa(sbFetch, env, body.account_id || null);
      const contraCoa = body.coa_kode || (tipeBody === 'inflow' ? '4-9001' : '5-3004');
      const lines     = tipeBody === 'inflow'
        ? [{ coa_kode: kasKode,   debit: nominal, kredit: 0 }, { coa_kode: contraCoa, debit: 0, kredit: nominal }]
        : [{ coa_kode: contraCoa, debit: nominal, kredit: 0 }, { coa_kode: kasKode,   debit: 0, kredit: nominal }];

      const jeId = await createJournalEntry(sbFetch, env, {
        tanggal,
        memo: keterangan,
        source_type: 'manual',
        source_id: null,
        lines,
      });

      return respond({
        id:          jeId,
        tanggal,
        keterangan,
        tipe:        tipeBody,
        nominal,
        account_id:  body.account_id || null,
        ref_id:      null,
        source_type: 'manual',
        kategori:    null,
      }, 201, origin);
    }

    // ── DELETE /pembukuan/:id ──────────────────────────────────────────────────
    if (method === 'DELETE' && id) {
      const { data: jeRows } = await sbFetch(env, `/journal_entries?id=eq.${id}&select=id,source_type`);
      const je = Array.isArray(jeRows) ? jeRows[0] : null;
      if (!je) return err('Entry tidak ditemukan', 404, origin);
      if (je.source_type !== 'manual') return err('Entry linked ke sumber – hapus dari sumbernya', 400, origin);

      const { ok: delOk } = await sbFetch(env, `/journal_entries?id=eq.${id}`, { method: 'DELETE' });
      if (!delOk) return err('Gagal hapus', 500, origin);
      return ok({ ok: true }, origin);
    }

    return err('Method tidak diizinkan', 405, origin);
  };
}
