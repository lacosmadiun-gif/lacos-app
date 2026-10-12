import {
  buildOrderPL,
  buildPLPerOrderReport,
  buildCashFlow,
  buildPLAggregateFromJournal,
  buildNeracaFromJournal,
  buildTrialBalance,
  buildGeneralLedger,
  buildPLComparative,
  buildInventoryReconciliation,
  isDebitNormalCoa,
} from './engine.js';
import type { AllocationMap, MaterialRow } from './engine.js';
import type {
  SbFetch,
  OkFn,
  ErrFn,
  InflowEntry,
  OutflowEntry,
  OrderItemRow,
  PLOrder,
  AkunSaldo,
  GeneralLedgerReport,
  GeneralLedgerAllReport,
} from './types.js';
import { createJournalEntry, roundLinesToRupiah } from '../journal-helper.js';
import { fetchSalesExpensesReport, validScreeningPeriod } from './sales-expenses.js';
import { postTransferJournal, findMissingJournals, postOrderPaymentJournal, postPurchaseJournal } from '../journal-repost.js';
import { bacaPengaturanHpp, simpanPengaturanHpp, cekOpnameTutupPeriode, rasioBahan } from './hpp-periodik.js';
import { sbFetchAll, hasExactPerm, isAdmin, todayWib, cleanText } from '../hr-common.js';
import { saldoKasPerAkun } from '../saldo-kas.js';
import {
  isAkunGaji, bolehAkunGaji, pembuat, kodeAkunById, akunGajiDiJurnal, rincianDariBaris,
  simpanRincianGaji, batalkanJurnalGaji, MEMO_GAJI, PESAN_IZIN_GAJI, PESAN_KETERANGAN_GAJI,
} from '../gaji-manual.js';

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Error dengan status HTTP — ditangkap pembungkus handler, dijawab lewat err() */
class FinanceError extends Error {
  status: number;
  constructor(message: string, status = 500) {
    super(message);
    this.status = status;
  }
}

/**
 * Ambil SELURUH baris, dipaging. PostgREST memotong hasil top-level di max_rows
 * (bawaan Supabase 1000) berapa pun `limit` yang diminta, dan menyematkan
 * journal_lines tidak menolong: yang terpotong daftar journal_entries-nya. Per
 * Okt 2026 jurnal sudah >1000, jadi laporan yang membaca sekali jalan kehilangan
 * transaksi terbaru tanpa tanda apa pun. Gagal atau terpotong → lempar: laporan
 * keuangan yang separuh lebih berbahaya daripada error.
 */
async function ambilSemua<T>(sbFetch: SbFetch, env: unknown, path: string, label = 'jurnal'): Promise<T[]> {
  const res = await sbFetchAll(sbFetch, env, path) as { ok: boolean; data: T[]; truncated?: boolean; error?: string };
  if (!res.ok) throw new FinanceError(`Gagal memuat ${label}: ${res.error || 'database tidak menjawab'}`, 502);
  if (res.truncated) throw new FinanceError(`Data ${label} melebihi batas baca — laporan tidak dihitung`, 500);
  return res.data;
}

// source_type boleh NULL; `neq.x` saja ikut membuang baris NULL.
const BUKAN_CLOSING = 'or=(source_type.is.null,source_type.neq.closing)';
const BUKAN_TRANSFER = 'or=(source_type.is.null,source_type.neq.transfer)';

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

  // !inner: hanya jurnal yang menyentuh kas/bank — lebih sedikit halaman.
  type JeRow = { tanggal: string; journal_lines?: Array<{ coa_id: string; debit: number | string; kredit: number | string }> };
  const jeData = await ambilSemua<JeRow>(
    sbFetch, env,
    `/journal_entries?tanggal=gte.${from}&tanggal=lte.${to}T23:59:59&${BUKAN_TRANSFER}&select=id,tanggal,journal_lines!inner(coa_id,debit,kredit)&journal_lines.coa_id=in.(${coaIds})&order=id.asc`,
  );

  const inflows:  InflowEntry[]  = [];
  const outflows: OutflowEntry[] = [];

  for (const je of jeData) {
    for (const l of (je.journal_lines || [])) {
      const accountId = coaToAccount.get(l.coa_id);
      if (!accountId) continue;
      if (num(l.debit)  > 0) inflows.push( { tanggal: je.tanggal, nominal: num(l.debit),  account_id: accountId } as unknown as InflowEntry);
      if (num(l.kredit) > 0) outflows.push({ tanggal: je.tanggal, nominal: num(l.kredit), account_id: accountId } as unknown as OutflowEntry);
    }
  }

  return { inflows, outflows };
}

// Satu definisi saldo kas/bank untuk menu Akun dan Closing Harian (saldo-kas.js).
async function computeAccountBalances(
  sbFetch: SbFetch,
  env: unknown,
): Promise<AkunSaldo[]> {
  let akun: Array<{ id: string; nama: string; tipe: string; saldo_awal_akun: number; saldo: number }>;
  try {
    akun = await saldoKasPerAkun(sbFetch, env);
  } catch (e) {
    throw new FinanceError((e as Error).message, 502);
  }
  return akun.map(a => ({ id: a.id, nama: a.nama, tipe: a.tipe, saldo_awal: a.saldo_awal_akun, saldo: a.saldo }) as AkunSaldo);
}

type JournalLineSummaryRow = {
  coa_id:             string;
  coa_kode:           string;
  coa_tipe:           string;
  coa_nama:           string;
  coa_normal_balance: string | null;
  total_debit:        number;
  total_kredit:       number;
};

// from=null means "from inception" (cumulative balance sheet view)
async function fetchJournalLineSums(
  sbFetch: SbFetch,
  env: unknown,
  from: string | null,
  to: string,
  excludeClosing = false,
): Promise<JournalLineSummaryRow[]> {
  const dateQ = from
    ? `tanggal=gte.${from}&tanggal=lte.${to}T23:59:59`
    : `tanggal=lte.${to}T23:59:59`;
  // Closing entry ditanggali di hari terakhir periode yang ditutup, jadi ikut
  // kejumlah dalam rentang yang sama yang dia tutup — dan karena isinya persis
  // menol-kan saldo pendapatan/beban periode itu, P&L periode tertutup jadi
  // kosong kalau closing entry tidak dikecualikan. Pemanggil non-P&L (trial
  // balance, saldo kumulatif neraca) sengaja TIDAK exclude — closing entry
  // tetap bagian sah dari buku besar untuk keperluan itu.
  const closingQ = excludeClosing ? `&${BUKAN_CLOSING}` : '';

  // Embed journal_lines directly to avoid URL-length limit from large in.() lists
  const jes = await ambilSemua<{ id: string; journal_lines?: Array<{ coa_id: string; debit: number | string; kredit: number | string }> }>(
    sbFetch, env,
    `/journal_entries?${dateQ}${closingQ}&select=id,journal_lines(coa_id,debit,kredit)&order=id.asc`,
  );
  if (!jes.length) return [];

  const coaDebit  = new Map<string, number>();
  const coaKredit = new Map<string, number>();
  for (const je of jes) {
    for (const l of (je.journal_lines || [])) {
      coaDebit.set(l.coa_id,  (coaDebit.get(l.coa_id)  || 0) + num(l.debit));
      coaKredit.set(l.coa_id, (coaKredit.get(l.coa_id) || 0) + num(l.kredit));
    }
  }
  if (!coaDebit.size) return [];

  const coaIds = [...coaDebit.keys()];
  const { data: coaData, ok: coaOk } = await sbFetch(
    env,
    `/chart_of_accounts?id=in.(${coaIds.join(',')})&select=id,kode,tipe,nama,normal_balance&limit=500`,
  );
  if (!coaOk) throw new FinanceError('Gagal memuat daftar akun (COA)', 502);

  return asArray<{ id: string; kode: string; tipe: string; nama: string; normal_balance?: string | null }>(coaData).map(c => ({
    coa_id:             c.id,
    coa_kode:           c.kode,
    coa_tipe:           c.tipe,
    coa_nama:           c.nama,
    coa_normal_balance: c.normal_balance ?? null,
    total_debit:        coaDebit.get(c.id)  || 0,
    total_kredit:       coaKredit.get(c.id) || 0,
  }));
}

// ── Buku besar semua akun (ekspor) ─────────────────────────────────────────────

type JeBukuBesar = {
  id: string; tanggal: string; nomor: string; memo: string | null;
  source_type: string | null; source_id: string | null;
  journal_lines?: Array<{ coa_id: string; debit: number | string; kredit: number | string; keterangan: string | null }>;
};

/** Hari sebelum YYYY-MM-DD — aritmetika tanggal saja, tanpa zona waktu. */
function hariSebelum(tgl: string): string {
  const d = new Date(`${tgl}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/**
 * Buku besar seluruh akun non-header yang punya saldo awal atau mutasi di periode: satu bacaan
 * baris periode (berhalaman) + saldo awal kumulatif. Closing entry ikut — sama dengan mode satu
 * akun, karena buku besar mencatat semua jurnal. Urutan & saldo berjalan dari buildGeneralLedger.
 */
async function bukuBesarSemuaAkun(sbFetch: SbFetch, env: unknown, period: { from: string; to: string }): Promise<GeneralLedgerAllReport> {
  const { ok: coaOk, data: coaData } = await sbFetch(env, '/chart_of_accounts?is_header=eq.false&select=id,kode,nama,tipe,normal_balance&order=kode.asc&limit=1000');
  if (!coaOk) throw new FinanceError('Gagal memuat daftar akun (COA)', 502);
  const coas = asArray<{ id: string; kode: string; nama: string; tipe: string; normal_balance: string | null }>(coaData);

  const [jes, awal] = await Promise.all([
    ambilSemua<JeBukuBesar>(
      sbFetch, env,
      `/journal_entries?tanggal=gte.${period.from}&tanggal=lte.${period.to}T23:59:59&order=tanggal.asc,created_at.asc,id.asc`
        + '&select=id,tanggal,nomor,memo,source_type,source_id,journal_lines(coa_id,debit,kredit,keterangan)',
    ),
    fetchJournalLineSums(sbFetch, env, null, hariSebelum(period.from)),
  ]);

  const awalPer = new Map(awal.map(r => [r.coa_id, r]));
  const baris = new Map<string, Parameters<typeof buildGeneralLedger>[3]>();
  let total_debit = 0;
  let total_kredit = 0;
  for (const je of jes) {
    for (const l of (je.journal_lines || [])) {
      const list = baris.get(l.coa_id) || [];
      list.push({
        tanggal: je.tanggal, nomor_je: je.nomor, debit: l.debit, kredit: l.kredit,
        keterangan: l.keterangan, memo: je.memo, source_type: je.source_type, source_id: je.source_id, je_id: je.id,
      });
      baris.set(l.coa_id, list);
      total_debit += num(l.debit);
      total_kredit += num(l.kredit);
    }
  }

  const accounts: GeneralLedgerReport[] = [];
  for (const coa of coas) {
    const a = awalPer.get(coa.id);
    const isDebitNormal = isDebitNormalCoa(coa);
    const saldoAwal = a ? (isDebitNormal ? a.total_debit - a.total_kredit : a.total_kredit - a.total_debit) : 0;
    const lines = (baris.get(coa.id) || [])
      .sort((x, y) => x.tanggal.localeCompare(y.tanggal) || String(x.nomor_je || '').localeCompare(String(y.nomor_je || '')));
    if (!lines.length && Math.abs(saldoAwal) < 0.005) continue;
    accounts.push(buildGeneralLedger(coa, period, saldoAwal, lines));
  }
  return { period, accounts, total_debit, total_kredit };
}

// ── Closed Period validation ───────────────────────────────────────────────────

async function isDateInClosedPeriod(
  sbFetch: SbFetch,
  env: unknown,
  tanggal: string,
): Promise<boolean> {
  const { data, ok } = await sbFetch(
    env,
    `/closed_periods?period_start=lte.${String(tanggal).slice(0, 10)}&period_end=gte.${String(tanggal).slice(0, 10)}&select=id&limit=1`,
  );
  // Gagal-tertutup: kalau tidak bisa memastikan periodenya terbuka, jangan menulis.
  if (!ok) throw new FinanceError('Gagal memeriksa periode tutup buku — coba lagi', 503);
  return Array.isArray(data) && data.length > 0;
}

// ── Factory ───────────────────────────────────────────────────────────────────

async function fetchPLOrders(
  sbFetch: SbFetch,
  env: unknown,
  from: string,
  to: string,
): Promise<PLOrder[]> {
  type OrderRow = { id: string; nomor_order: string; customer_nama: string; updated_at: string };
  const orders = await ambilSemua<OrderRow>(sbFetch, env,
    `/orders?status=eq.done` +
    `&updated_at=gte.${from}` +
    `&updated_at=lte.${to}T23:59:59` +
    `&select=id,nomor_order,customer_nama,updated_at` +
    `&order=updated_at.desc,id.asc`,
    'order',
  );
  if (!orders.length) return [];

  const ids = orders.map(o => o.id).join(',');
  const [rawItemsList, pays] = await Promise.all([
    ambilSemua<OrderItemRow>(sbFetch, env, `/order_items?order_id=in.(${ids})&select=id,order_id,ref_id,material_id,qty,satuan,harga_satuan,hpp,h,tipe&order=id.asc`, 'item order'),
    ambilSemua<{ order_id: string; nominal: number | string }>(sbFetch, env, `/order_payments?order_id=in.(${ids})&select=id,order_id,nominal&order=id.asc`, 'pembayaran order'),
  ]);
  const materialIds = [...new Set(
    rawItemsList
      .filter(it => it.tipe === 'material')
      .map(it => it.ref_id || it.material_id)
      .filter(Boolean),
  )];
  // Collect product ref_ids for service-type enrichment (non-material items)
  const prodRefIds = [...new Set(
    rawItemsList
      .filter(it => it.tipe !== 'material' && it.ref_id)
      .map(it => it.ref_id)
      .filter(Boolean),
  )];

  let materialMap = new Map();
  let prodServiceMap = new Map<string, { is_service: boolean; service_type: string | null }>();
  let prodBomMap = new Map<string, any[]>();
  await Promise.all([
    (async () => {
      // Fetch semua materials — BOM produk bisa referensikan material di luar order items
      const rawMats = await ambilSemua<any>(
        sbFetch, env,
        `/materials?select=id,nama,jenis,harga_beli,avg_cost,unit,vol_1,unit_1,vol_2,unit_2&order=id.asc`,
        'bahan',
      );
      materialMap = new Map(rawMats.map(m => [m.id, m]));
    })(),
    (async () => {
      if (!prodRefIds.length) return;
      const { data: rawProds } = await sbFetch(
        env,
        `/products?id=in.(${prodRefIds.join(',')})&select=id,is_service,service_type,items`,
      );
      const prods = asArray<any>(rawProds);
      prodServiceMap = new Map(
        prods.map(p => [p.id, { is_service: !!p.is_service, service_type: p.service_type ?? null }]),
      );
      prodBomMap = new Map(prods.map(p => [p.id, Array.isArray(p.items) ? p.items : []]));
    })(),
  ]);

  // Enrich order items with is_service / service_type from product master
  const items: OrderItemRow[] = rawItemsList.map(it => {
    if (it.tipe !== 'material' && it.ref_id) {
      const prod = prodServiceMap.get(it.ref_id);
      if (prod) return { ...it, is_service: prod.is_service, service_type: prod.service_type };
    }
    return it;
  });

  // Koreksi HPP dari audit material (order_material_audit): buildOrderPL menghitung
  // ulang HPP dari order_items (estimasi). Pemakaian aktual yang berbeda dicatat sebagai
  // jurnal koreksi (Dr/Cr 5-1001) saat audit, BUKAN dengan mengubah order_items — jadi
  // recompute saja akan meleset. Tambahkan net debit 5-1001 dari jurnal audit per order.
  const auditMap = new Map<string, number>();
  {
    const { data: auditJes } = await sbFetch(env,
      `/journal_entries?source_type=eq.order_material_audit&source_id=in.(${ids})` +
      `&select=source_id,journal_lines(debit,kredit,chart_of_accounts(kode))`,
    );
    for (const je of asArray<{ source_id: string; journal_lines?: Array<{ debit: number | string; kredit: number | string; chart_of_accounts?: { kode?: string } }> }>(auditJes)) {
      let net = 0;
      for (const ln of je.journal_lines ?? []) {
        if (ln.chart_of_accounts?.kode === '5-1001') net += (Number(ln.debit) || 0) - (Number(ln.kredit) || 0);
      }
      if (net) auditMap.set(je.source_id, (auditMap.get(je.source_id) ?? 0) + net);
    }
  }

  // Refund/koreksi manual yang ditautkan ke order mengurangi/menambah pendapatan,
  // tanpa mengubah histori pembayaran atau menjurnal kas untuk kedua kalinya.
  const revenueAdjustmentMap = new Map<string, number>();
  const { data: correctionJes, ok: correctionsOk } = await sbFetch(env,
    `/journal_entries?source_type=eq.manual&source_id=in.(${ids})` +
    `&tanggal=lte.${to}T23:59:59` +
    `&select=source_id,journal_lines(debit,kredit,chart_of_accounts(tipe))&limit=5000`,
  );
  if (!correctionsOk) throw new Error('Gagal memuat koreksi pendapatan per order');
  for (const je of asArray<{ source_id: string; journal_lines?: Array<{ debit: number | string; kredit: number | string; chart_of_accounts?: { tipe?: string } }> }>(correctionJes)) {
    const net = (je.journal_lines ?? []).reduce((sum, line) =>
      line.chart_of_accounts?.tipe === 'revenue'
        ? sum + num(line.kredit) - num(line.debit)
        : sum, 0);
    revenueAdjustmentMap.set(je.source_id, (revenueAdjustmentMap.get(je.source_id) ?? 0) + net);
  }

  return orders.map(o => {
    const pl = buildOrderPL(o, items, pays, materialMap, prodBomMap);
    const adj = auditMap.get(o.id) ?? 0;
    const revenueAdj = revenueAdjustmentMap.get(o.id) ?? 0;
    if (adj || revenueAdj) {
      pl.pendapatan += revenueAdj;
      pl.hpp += adj;
      pl.labaKotor = pl.pendapatan - pl.hpp;
      pl.marginPct = pl.pendapatan > 0 ? (pl.labaKotor / pl.pendapatan) * 100 : 0;
    }
    return pl;
  });
}

export function createFinanceHandler({
  sbFetch,
  ok,
  err,
  hasPermission,
}: {
  sbFetch: SbFetch;
  ok:      OkFn;
  err:     ErrFn;
  // Tanpa hasPermission (tes lama) izin tidak diperiksa sama sekali.
  hasPermission?: (user: unknown, perm: string) => boolean;
}) {
  const boleh = (user: unknown, perm: string) => (hasPermission ? hasPermission(user, perm) : true);
  const bolehTulis = (user: unknown, perlu: string[] | 'admin') => {
    if (!hasPermission) return true;
    if (perlu === 'admin') return isAdmin(user);
    return perlu.some(k => hasExactPerm(user, k));
  };
  // Daftar akun kas/bank dipakai juga form non-Keuangan (bayar order, PO, bayar gaji,
  // kasbon) — mereka cukup nama akunnya; saldo hanya untuk pemegang izin keuangan.
  const aksesAkun = (user: unknown): 'saldo' | 'nama' | 'tidak' => {
    if (boleh(user, 'keuangan')) return 'saldo';
    if (boleh(user, 'penjualan') || boleh(user, 'pengadaan')
      || hasExactPerm(user, 'hr:payroll_process') || hasExactPerm(user, 'hr:loan_manage')) return 'nama';
    return 'tidak';
  };

  async function handleFinance(
    request: Request,
    env: unknown,
    origin: string,
    sub: string,
    user?: { userId?: string } | null,
  ): Promise<Response> {
    const url    = new URL(request.url);
    const method = request.method;
    const parts  = sub.split('/');
    const sub0   = parts[0];
    const sub1   = parts[1] ?? null;
    const sub2   = parts[2] ?? null;

    // Membaca laporan butuh izin keuangan (sejak 11 Okt 2026; dulu cukup login).
    if (method === 'GET') {
      const perlu = izinBaca(sub0, sub1);
      if (perlu && !boleh(user, perlu)) return err('Butuh izin keuangan untuk membaca laporan keuangan', 403, origin);
    } else {
      const perlu = izinTulis(sub0, sub1);
      if (perlu && !bolehTulis(user, perlu)) {
        return err(perlu === 'admin'
          ? 'Hanya Admin yang bisa melakukan ini'
          : 'Butuh izin keuangan untuk mengubah data keuangan', 403, origin);
      }
    }

    // ── Report endpoints (GET only) ───────────────────────────────────────────

    if (sub0 === 'material-ratio' && !sub1) {
      if (method !== 'GET') return err('Method tidak diizinkan', 405, origin);
      if (!boleh(user, 'keuangan:see_laba')) return err('Butuh izin lihat laba', 403, origin);
      const period = ensurePeriod(url);
      if (!period) return err('Query from & to wajib (YYYY-MM-DD)', 400, origin);
      return ok({ bulan: await rasioBahan(sbFetch, env, period.from, period.to) }, origin);
    }

    if (sub0 === 'settings' && sub1 === 'hpp') {
      if (method === 'GET') return ok(await bacaPengaturanHpp(sbFetch, env), origin);
      if (method === 'PUT') {
        if (!boleh(user, 'settings:manage')) return err('Mengubah metode HPP butuh izin pengaturan', 403, origin);
        const hasil = await simpanPengaturanHpp(sbFetch, env, await request.json().catch(() => ({})));
        return hasil.ok ? ok(hasil.data, origin) : err(hasil.error, hasil.status, origin);
      }
      return err('Method tidak diizinkan', 405, origin);
    }

    if (sub0 === 'sales-expenses') {
      if (method !== 'GET') return err('Method tidak diizinkan', 405, origin);
      const period = ensurePeriod(url);
      if (!period || !validScreeningPeriod(period)) return err('Periode from & to tidak valid (YYYY-MM-DD)', 400, origin);
      return ok(await fetchSalesExpensesReport(sbFetch, env, period), origin);
    }

    if (sub0 === 'pl') {
      if (method !== 'GET') return err('Method tidak diizinkan', 405, origin);
      const period = ensurePeriod(url);
      if (!period) return err('Query from & to wajib (YYYY-MM-DD)', 400, origin);
      const summaries = await fetchJournalLineSums(sbFetch, env, period.from, period.to, true);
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
      const granularityParam = url.searchParams.get('granularity');
      const granularity = granularityParam === 'day' ? 'day' : 'month';
      const { inflows, outflows } = await fetchCashFlowLedger(sbFetch, env, period.from, period.to);
      return ok(buildCashFlow(period.from, period.to, inflows, outflows, granularity), origin);
    }

    if (sub0 === 'neraca') {
      if (method !== 'GET') return err('Method tidak diizinkan', 405, origin);
      const to = url.searchParams.get('to') || todayWib();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(to)) return err('to wajib format YYYY-MM-DD', 400, origin);

      // Laba yang belum ditutup = saldo kumulatif SEMUA akun pendapatan & beban
      // sampai 'to', closing entry ikut dihitung. Closing entry menol-kan saldo
      // pendapatan/beban periode yang ditutup ke Laba Ditahan, jadi sisanya persis
      // laba yang belum ditutup — berapa pun periode yang ditutup, bolong atau
      // tidak. Karena tiap jurnal berimbang, neraca dari satu himpunan saldo ini
      // selalu balance.
      //
      // Dulu labanya dihitung dari rentang 'from'..'to' tanpa closing entry, dan
      // UI mengirim from = 1 Januari: begitu satu bulan ditutup, labanya terhitung
      // dua kali (di Laba Ditahan dan di laba periode). Menutup Agustus saja
      // (Juni–Juli dibiarkan) juga membuat laba Juni–Juli hilang dari neraca.
      // 'from' kini diabaikan.
      const cumulative = await fetchJournalLineSums(sbFetch, env, null, to);
      const labaPeriode = cumulative.reduce((s, l) => {
        if (l.coa_tipe === 'revenue') return s + (l.total_kredit - l.total_debit);
        if (l.coa_tipe === 'expense') return s - (l.total_debit - l.total_kredit);
        return s;
      }, 0);

      return ok(buildNeracaFromJournal(to, cumulative, labaPeriode), origin);
    }

    // ── Pendapatan per kategori ────────────────────────────────────────────────
    // Merinci 4-1003/1004/1005 memakai dimensi journal_lines.kategori. Bucket-nya
    // datang dari akun; kategori hanya mengisi rincian di dalam bucket produk.
    //
    // Sengaja TIDAK memakai satu COA per kategori: kategori adalah konsep produk,
    // jadi kategori baru cukup diisi di master produk tanpa migrasi COA. Lihat
    // migrasi 20260825000000_pendapatan_per_kategori_expand.sql.
    if (sub0 === 'pendapatan-kategori') {
      if (method !== 'GET') return err('Method tidak diizinkan', 405, origin);
      const period = ensurePeriod(url);
      if (!period) return err('Query from & to wajib (YYYY-MM-DD)', 400, origin);

      // Embed dari sisi journal_entries seperti fetchJournalLineSums: daftar id
      // yang panjang di in.() bisa menembus batas panjang URL PostgREST.
      // Closing entry dikecualikan — isinya menol-kan pendapatan periode tertutup.
      type Baris = { coa_id: string; debit: number | string; kredit: number | string; kategori: string | null };
      const jes = await ambilSemua<{ journal_lines?: Baris[] }>(
        sbFetch, env,
        `/journal_entries?tanggal=gte.${period.from}&tanggal=lte.${period.to}T23:59:59`
        + `&${BUKAN_CLOSING}`
        + `&select=id,journal_lines(coa_id,debit,kredit,kategori)&order=id.asc`,
      );

      // coa_id -> kategori -> nilai bersih (kredit - debit)
      const perCoa = new Map<string, Map<string, number>>();
      for (const je of jes) {
        for (const l of (je.journal_lines || [])) {
          // Pendapatan bersaldo normal kredit; debit (mis. potongan pajak) mengurangi.
          const nilai = num(l.kredit) - num(l.debit);
          if (nilai === 0) continue;
          // Baris tanpa kategori mencakup seluruh jurnal sebelum 25 Agt 2026 —
          // ditandai apa adanya, jangan dibuang diam-diam.
          const k = l.kategori || '(tanpa kategori)';
          let m = perCoa.get(l.coa_id);
          if (!m) { m = new Map(); perCoa.set(l.coa_id, m); }
          m.set(k, (m.get(k) || 0) + nilai);
        }
      }
      if (!perCoa.size) {
        return ok({ from: period.from, to: period.to, total: 0, buckets: [] }, origin);
      }

      // Saring ke akun pendapatan saja — bucket ditentukan akun, kategori hanya
      // merinci di dalamnya.
      const { data: coaData } = await sbFetch(
        env,
        `/chart_of_accounts?id=in.(${[...perCoa.keys()].join(',')})&select=id,kode,nama,tipe&limit=500`,
      );

      const buckets = new Map<string, { kode: string; nama: string; total: number; rincian: Map<string, number> }>();
      let total = 0;
      for (const c of asArray<{ id: string; kode: string; nama: string; tipe: string }>(coaData)) {
        if (c.tipe !== 'revenue') continue;
        const rincian = perCoa.get(c.id);
        if (!rincian) continue;
        let sub = 0;
        for (const v of rincian.values()) sub += v;
        if (sub === 0 && rincian.size === 0) continue;
        total += sub;
        buckets.set(c.kode, { kode: c.kode, nama: c.nama, total: sub, rincian });
      }
      const hasil = [...buckets.values()]
        .map(b => ({
          coa_kode: b.kode,
          coa_nama: b.nama,
          total: b.total,
          persen: total !== 0 ? (b.total / total) * 100 : 0,
          rincian: [...b.rincian.entries()]
            .map(([kategori, nilai]) => ({
              kategori,
              nilai,
              persen: total !== 0 ? (nilai / total) * 100 : 0,
            }))
            .sort((a, b2) => b2.nilai - a.nilai),
        }))
        .sort((a, b2) => b2.total - a.total);

      return ok({ from: period.from, to: period.to, total, buckets: hasil }, origin);
    }

    // ── Trial Balance (Gap #4): integrity check debit = kredit per period ──────
    if (sub0 === 'pl-aggregate') {
      if (method !== 'GET') return err('Method tidak diizinkan', 405, origin);
      const period = ensurePeriod(url);
      if (!period) return err('Query from & to wajib (YYYY-MM-DD)', 400, origin);

      // Build monthly P&L breakdown
      const [fromY, fromM, fromD] = period.from.split('-').map(Number);
      const [toY, toM, toD] = period.to.split('-').map(Number);
      const result: Array<{ period: string; revenue: number; cogs: number; operating_expense: number }> = [];

      let currY = fromY, currM = fromM;
      while (currY < toY || (currY === toY && currM <= toM)) {
        const monthStart = `${currY}-${String(currM).padStart(2, '0')}-01`;
        const lastDay = new Date(currY, currM, 0).getDate();
        const monthEnd = `${currY}-${String(currM).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;

        // Only include months within the requested range
        if (monthStart <= period.to && monthEnd >= period.from) {
          const monthFrom = monthStart < period.from ? period.from : monthStart;
          const monthTo = monthEnd > period.to ? period.to : monthEnd;

          const summaries = await fetchJournalLineSums(sbFetch, env, monthFrom, monthTo, true);
          let revenue = 0, cogs = 0, opExp = 0;

          for (const s of summaries) {
            if (s.coa_tipe === 'revenue') {
              revenue += s.total_kredit - s.total_debit;
            } else if (s.coa_tipe === 'expense') {
              const net = s.total_debit - s.total_kredit;
              if (s.coa_kode === '5-1001' || s.coa_kode === '5-1002') {
                cogs += net;
              } else {
                opExp += net;
              }
            }
          }

          const monthLabel = new Date(currY, currM - 1).toLocaleString('id-ID', { year: 'numeric', month: 'long' });
          result.push({ period: monthLabel, revenue, cogs, operating_expense: opExp });
        }

        currM++;
        if (currM > 12) {
          currM = 1;
          currY++;
        }
      }

      return ok(result, origin);
    }

    if (sub0 === 'trial-balance') {
      if (method !== 'GET') return err('Method tidak diizinkan', 405, origin);
      const period = ensurePeriod(url);
      if (!period) return err('Query from & to wajib (YYYY-MM-DD)', 400, origin);
      // Mutasi periode + saldo kumulatif s/d akhir periode (sisi saldo dinilai dari yang kedua).
      const [summaries, kumulatif] = await Promise.all([
        fetchJournalLineSums(sbFetch, env, period.from, period.to),
        fetchJournalLineSums(sbFetch, env, null, period.to),
      ]);
      return ok(buildTrialBalance(period, summaries, kumulatif), origin);
    }

    // ── Payment Order ID Lookup: ambil order_id dari payment_id ──
    // GET /finance/payment-order-id/:paymentId
    if (sub0 === 'payment-order-id' && sub1) {
      if (method !== 'GET') return err('Method tidak diizinkan', 405, origin);
      const { data } = await sbFetch(env, `/order_payments?id=eq.${sub1}&select=order_id&limit=1`);
      const orderId = Array.isArray(data) ? data[0]?.order_id : (data as { order_id?: string })?.order_id;
      return ok({ order_id: orderId || null }, origin);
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
          type TransferRow = { id: string; tanggal: string; from_account_id: string; to_account_id: string; nominal: number; keterangan: string | null };
          const { data: lamaData, ok: lamaOk } = await sbFetch(env,
            `/account_transfers?id=eq.${sub2}&select=id,tanggal,from_account_id,to_account_id,nominal,keterangan&limit=1`);
          if (!lamaOk) return err('Gagal memuat transfer', 502, origin);
          const lama = Array.isArray(lamaData) ? lamaData[0] as TransferRow | undefined : undefined;
          if (!lama) return err('Transfer tidak ditemukan', 404, origin);
          // Transfer di periode yang sudah ditutup tidak boleh berubah — saldo kas
          // yang sudah dikunci jadi tidak cocok lagi dengan jurnalnya.
          if (await isDateInClosedPeriod(sbFetch, env, lama.tanggal))
            return err('Transfer ini ada di periode yang sudah ditutup — buka periodenya dulu kalau memang harus diubah', 422, origin);

          if (method === 'PUT') {
            type TBody = { from_account_id?: string; to_account_id?: string; nominal?: number; tanggal?: string; keterangan?: string };
            const body = await request.json() as TBody;
            if (!body.from_account_id || !body.to_account_id)
              return err('from_account_id dan to_account_id wajib', 400, origin);
            if (body.from_account_id === body.to_account_id)
              return err('Akun asal dan tujuan harus berbeda', 400, origin);
            if (!body.nominal || body.nominal <= 0)
              return err('Nominal wajib > 0', 400, origin);
            // Tanpa tanggal di body, tanggal lama dipertahankan — dulu jatuh ke hari
            // ini, jadi menyunting keterangan saja memindahkan transfernya.
            const tanggal = String(body.tanggal || lama.tanggal).slice(0, 10);
            if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggal)) return err('tanggal wajib format YYYY-MM-DD', 400, origin);
            if (tanggal !== String(lama.tanggal).slice(0, 10) && await isDateInClosedPeriod(sbFetch, env, tanggal))
              return err('Tanggal baru ada di periode yang sudah ditutup', 422, origin);
            const patch: Record<string, unknown> = {
              from_account_id: body.from_account_id,
              to_account_id:   body.to_account_id,
              nominal:         body.nominal,
              tanggal,
            };
            if (body.keterangan !== undefined) patch.keterangan = body.keterangan;
            const { data, ok: saved } = await sbFetch(env, `/account_transfers?id=eq.${sub2}`, {
              method: 'PATCH',
              body: JSON.stringify(patch),
            });
            if (!saved) return err('Gagal update transfer', 500, origin);
            const updatedTransfer = Array.isArray(data) ? data[0] : data;

            // Ganti jurnalnya — di-await dengan alasan yang sama seperti POST.
            // JE lama baru dihapus setelah jurnal penggantinya berhasil dibuat,
            // supaya kegagalan di tengah tidak meninggalkan transfer tanpa
            // jurnal sama sekali. Kalau JE lama gagal dihapus, jurnal baru dan
            // isi transfernya dikembalikan — dua jurnal untuk satu transfer
            // menggandakan perpindahan kasnya.
            const kembalikan = () => sbFetch(env, `/account_transfers?id=eq.${sub2}`, {
              method: 'PATCH',
              body: JSON.stringify({
                from_account_id: lama.from_account_id, to_account_id: lama.to_account_id,
                nominal: lama.nominal, tanggal: lama.tanggal, keterangan: lama.keterangan,
              }),
            }).catch(() => null);
            let newJeId: string;
            try {
              newJeId = await postTransferJournal(sbFetch, env, {
                transferId:    sub2,
                fromAccountId: body.from_account_id,
                toAccountId:   body.to_account_id,
                nominal:       body.nominal,
                tanggal,
                keterangan:    body.keterangan ?? lama.keterangan ?? undefined,
                createdBy:     user?.userId || null,
              });
            } catch (e) {
              await kembalikan();
              return err(`Transfer tidak diubah — jurnal penggantinya gagal dibuat: ${(e as Error).message}`, 500, origin);
            }
            const { ok: lamaDihapus } = await sbFetch(
              env,
              `/journal_entries?source_type=eq.transfer&source_id=eq.${sub2}&id=neq.${newJeId}`,
              { method: 'DELETE' },
            );
            if (!lamaDihapus) {
              await sbFetch(env, `/journal_entries?id=eq.${newJeId}`, { method: 'DELETE' }).catch(() => null);
              await kembalikan();
              return err('Transfer tidak diubah — jurnal lamanya gagal diganti. Coba lagi.', 500, origin);
            }
            return ok(updatedTransfer, origin);
          }
          if (method === 'DELETE') {
            // Jurnal dihapus lebih dulu dan WAJIB berhasil. Kalau transfernya yang
            // gagal dihapus sesudahnya, transfer tanpa jurnal masih bisa dibentuk
            // ulang lewat repost; jurnal yatim tanpa transfer tidak terlihat siapa pun.
            const { ok: jeDel } = await sbFetch(env, `/journal_entries?source_type=eq.transfer&source_id=eq.${sub2}`, { method: 'DELETE' });
            if (!jeDel) return err('Gagal menghapus jurnal transfer — transfer tidak dihapus', 500, origin);
            const { ok: deleted } = await sbFetch(env, `/account_transfers?id=eq.${sub2}`, { method: 'DELETE' });
            if (!deleted) return err('Jurnal transfer terhapus tapi transfernya gagal dihapus — hapus sekali lagi', 500, origin);
            return ok({ ok: true }, origin);
          }
          return err('Method tidak diizinkan', 405, origin);
        }

        // ── Collection ──
        if (method === 'GET') {
          return ok(await ambilSemua(sbFetch, env,
            '/account_transfers?order=tanggal.desc,created_at.desc,id.asc', 'transfer'), origin);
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
          const tanggal = String(body.tanggal || todayWib()).slice(0, 10);
          if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggal)) return err('tanggal wajib format YYYY-MM-DD', 400, origin);
          if (await isDateInClosedPeriod(sbFetch, env, tanggal))
            return err('Tanggal transfer ada di periode yang sudah ditutup', 422, origin);
          const { data, ok: saved } = await sbFetch(env, '/account_transfers', {
            method: 'POST',
            body: JSON.stringify({
              from_account_id: body.from_account_id,
              to_account_id:   body.to_account_id,
              nominal:         body.nominal,
              tanggal:         tanggal,
              keterangan:      body.keterangan || null,
            }),
          });
          if (!saved) return err('Gagal catat transfer', 500, origin);
          const transfer = Array.isArray(data) ? data[0] : data;

          // Jurnal transfer WAJIB di-await.
          //
          // Sebelumnya ini promise fire-and-forget `;(async () => {...})()`.
          // Cloudflare Workers membatalkan pekerjaan yang belum selesai begitu
          // response dikirim, dan handler ini tidak menerima `ctx` sehingga
          // tidak bisa memakai ctx.waitUntil(). Akibatnya jurnalnya sering
          // tidak pernah terbentuk — dan errornya cuma jadi console.warn yang
          // tidak dilihat siapa pun. Kas berpindah di operasional tapi tidak di
          // buku besar.
          try {
            await postTransferJournal(sbFetch, env, {
              transferId: String(transfer.id),
              fromAccountId: body.from_account_id,
              toAccountId:   body.to_account_id,
              nominal:       body.nominal,
              tanggal,
              keterangan:    body.keterangan,
              createdBy:     user?.userId || null,
            });
          } catch (e) {
            // Transfer tanpa jurnal adalah kas yang hilang jejak. Lebih baik
            // dibatalkan sekalian daripada tercatat separuh.
            await sbFetch(env, `/account_transfers?id=eq.${transfer.id}`, { method: 'DELETE' }).catch(() => {});
            return err(`Transfer dibatalkan — jurnalnya gagal dibuat: ${(e as Error).message}`, 500, origin);
          }
          return ok(transfer, origin);
        }
        return err('Method tidak diizinkan', 405, origin);
      }

      // GET|POST /finance/accounts
      if (!sub1) {
        if (method === 'GET') {
          const akses = aksesAkun(user);
          // 200 kosong, bukan 403: modal order memuat daftar ini untuk semua peran.
          if (akses === 'tidak') return ok([], origin);
          const accounts = await computeAccountBalances(sbFetch, env);
          return ok(akses === 'saldo' ? accounts : accounts.map(({ id, nama, tipe }) => ({ id, nama, tipe })), origin);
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
          let createdCoaKode: string | null = null;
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
            else createdCoaKode = newKode;
          } catch {
            coaWarning = 'Akun dibuat, tapi COA entry gagal. Link manual dari tab COA.';
          }

          // Opening balance journal entry jika saldo_awal > 0
          const salAwal = Number(body.saldo_awal) || 0;
          if (salAwal > 0 && createdCoaKode) {
            await createJournalEntry(sbFetch, env, {
              tanggal: todayWib(),
              memo: `Saldo Awal — ${body.nama}`,
              source_type: 'opening_balance',
              source_id: String(newAccount.id),
              created_by: user?.userId || null,
              lines: [
                { coa_kode: createdCoaKode, debit: salAwal, kredit: 0, keterangan: 'Saldo awal akun' },
                { coa_kode: '3-3001',        debit: 0, kredit: salAwal, keterangan: 'Ekuitas pembuka' },
              ],
            }).catch((e: Error) => {
              // Saldo akun dihitung dari accounts.saldo_awal, neraca dari jurnal —
              // tanpa jurnal ini keduanya berbeda. Jangan diam.
              coaWarning = `Akun dibuat, tapi jurnal saldo awalnya gagal (${e.message}). Simpan ulang saldo awal dari menu edit akun.`;
            });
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
        const { data: lamaData, ok: lamaOk } = await sbFetch(env, `/accounts?id=eq.${accountId}&limit=1`);
        if (!lamaOk) return err('Gagal memuat akun', 502, origin);
        const lama = Array.isArray(lamaData) ? lamaData[0] as Record<string, unknown> | undefined : undefined;
        if (!lama) return err('Akun tidak ditemukan', 404, origin);

        // UI selalu mengirim saldo_awal bersama nama & tipe. Dulu jurnal saldo awal
        // dihapus lalu dibuat ulang bertanggal HARI INI tiap kali akun disimpan:
        // mengganti nama saja memindahkan saldo pembukaan ke hari itu, dan neraca
        // per tanggal sebelumnya kehilangan saldo awalnya. Kini jurnalnya hanya
        // disentuh kalau angkanya benar-benar berubah, dan tanggal aslinya dipakai.
        const saldoLama = num(lama.saldo_awal);
        const saldoBaru = body.saldo_awal !== undefined ? num(body.saldo_awal) : saldoLama;
        const saldoBerubah = saldoBaru !== saldoLama;

        let jeLama: Array<{ id: string; tanggal: string }> = [];
        if (saldoBerubah) {
          const r = await sbFetch(env,
            `/journal_entries?source_type=eq.opening_balance&source_id=eq.${accountId}&select=id,tanggal&order=tanggal.asc`);
          if (!r.ok) return err('Gagal memuat jurnal saldo awal', 502, origin);
          jeLama = asArray<{ id: string; tanggal: string }>(r.data);
          for (const je of jeLama) {
            if (await isDateInClosedPeriod(sbFetch, env, je.tanggal))
              return err(`Saldo awal akun ini dijurnal ${je.tanggal}, di periode yang sudah ditutup — buka periodenya dulu`, 422, origin);
          }
        }

        const patch: Record<string, unknown> = {};
        if (body.nama !== undefined) patch.nama = body.nama;
        if (body.tipe !== undefined) patch.tipe = body.tipe;
        if (saldoBerubah) patch.saldo_awal = saldoBaru;
        if (!Object.keys(patch).length) return ok(lama, origin);
        const { data, ok: saved } = await sbFetch(env, `/accounts?id=eq.${accountId}`, {
          method: 'PATCH',
          body: JSON.stringify(patch),
        });
        if (!saved) return err('Gagal update akun', 500, origin);
        const akun = (Array.isArray(data) ? data[0] : data) as Record<string, unknown>;
        if (!saldoBerubah) return ok(akun, origin);

        // Jurnal pengganti dibuat dulu, baru yang lama dihapus (pola transfer).
        // Gagal di tengah → saldo_awal dikembalikan supaya akun & jurnal tetap cocok.
        const kembalikan = () => sbFetch(env, `/accounts?id=eq.${accountId}`, {
          method: 'PATCH', body: JSON.stringify({ saldo_awal: saldoLama }),
        }).catch(() => null);
        let newJeId: string | null = null;
        let jurnalWarning: string | null = null;
        if (saldoBaru > 0) {
          const { data: coaRows } = await sbFetch(env,
            `/chart_of_accounts?linked_account_id=eq.${accountId}&select=kode&limit=1`);
          const coaKode = Array.isArray(coaRows) && coaRows[0] ? (coaRows[0] as Record<string, string>).kode : null;
          if (!coaKode) {
            jurnalWarning = 'Akun belum tertaut ke COA — saldo awal belum dijurnal. Tautkan dari tab COA.';
          } else {
            try {
              newJeId = await createJournalEntry(sbFetch, env, {
                tanggal: jeLama[0]?.tanggal || todayWib(),
                memo: `Saldo Awal — ${akun?.nama ?? accountId}`,
                source_type: 'opening_balance',
                source_id: accountId,
                created_by: user?.userId || null,
                lines: [
                  { coa_kode: coaKode, debit: saldoBaru, kredit: 0, keterangan: 'Saldo awal akun' },
                  { coa_kode: '3-3001', debit: 0, kredit: saldoBaru, keterangan: 'Ekuitas pembuka' },
                ],
              });
            } catch (e) {
              await kembalikan();
              return err(`Saldo awal tidak diubah — jurnalnya gagal dibuat: ${(e as Error).message}`, 500, origin);
            }
          }
        }
        if (jeLama.length) {
          const { ok: delOk } = await sbFetch(env, `/journal_entries?id=in.(${jeLama.map(j => j.id).join(',')})`, { method: 'DELETE' });
          if (!delOk) {
            if (newJeId) await sbFetch(env, `/journal_entries?id=eq.${newJeId}`, { method: 'DELETE' }).catch(() => null);
            await kembalikan();
            return err('Saldo awal tidak diubah — jurnal lamanya gagal diganti. Coba lagi.', 500, origin);
          }
        }
        return ok(jurnalWarning ? { ...akun, jurnal_warning: jurnalWarning } : akun, origin);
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
        const from       = url.searchParams.get('from');
        const to         = url.searchParams.get('to');
        const sourceType = url.searchParams.get('source_type');
        // Ambil 1 lebih banyak dari yang dikembalikan: kalau kebagian, berarti
        // masih ada sisa. Tanpa ini daftar terpotong diam-diam dan user mengira
        // periode itu memang cuma segitu isinya.
        const LIMIT = 500;
        let q = `/journal_entries?order=tanggal.desc,created_at.desc&limit=${LIMIT + 1}`;
        q += '&select=id,tanggal,nomor,memo,source_type,created_at,journal_lines(id,coa_id,debit,kredit,keterangan,chart_of_accounts(kode,nama))';
        if (from) q += `&tanggal=gte.${from}`;
        if (to)   q += `&tanggal=lte.${to}`;
        // Terima daftar dipisah koma supaya UI bisa mengelompokkan tipe yang
        // berkerabat jadi satu chip (mis. Pajak = order_ppn + order_pph) tanpa
        // memaksa satu chip per tipe untuk 12 source_type yang ada.
        if (sourceType) {
          const types = sourceType.split(',').map(s => s.trim()).filter(Boolean);
          if (types.length === 1)      q += `&source_type=eq.${types[0]}`;
          else if (types.length > 1)   q += `&source_type=in.(${types.join(',')})`;
        }
        const { data: entries } = await sbFetch(env, q);
        const rows      = asArray<{ journal_lines?: unknown[] }>(entries);
        const truncated = rows.length > LIMIT;
        const result = rows.slice(0, LIMIT).map(e => ({
          ...e,
          lines: (e.journal_lines || []),
        }));
        return ok({ entries: result, truncated, limit: LIMIT }, origin);
      }

      // POST /finance/journal — create manual journal
      if (!sub1 && method === 'POST') {
        type JBody = { tanggal?: string; memo?: string; lines: Array<{ coa_id: string; debit?: number; kredit?: number; keterangan?: string }> };
        const body = await request.json() as JBody;
        if (!body.lines || body.lines.length < 2) return err('Minimal 2 baris jurnal', 400, origin);
        if (body.lines.some(l => !l.coa_id)) return err('Setiap baris jurnal wajib punya coa_id', 400, origin);

        const tanggal = String(body.tanggal || todayWib()).slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggal)) return err('tanggal wajib format YYYY-MM-DD', 400, origin);

        // Akun gaji/kasbon/hutang gaji: hanya pemegang izin payroll, dan teks
        // aslinya pindah ke HR — memo & keterangan jurnal terbaca semua akun (gaji-manual.js).
        // coa_id dinormalisasi ke huruf kecil: Postgres menerima UUID huruf besar,
        // pencocokan di bawah membandingkan string — tanpa ini penjaganya bisa dilewati.
        const baris = body.lines.map(l => ({ ...l, coa_id: String(l.coa_id).trim().toLowerCase() }));
        const kodeById = await kodeAkunById(sbFetch, env, baris.map(l => l.coa_id));
        if (!kodeById) return err('Gagal memeriksa akun jurnal — coba lagi', 503, origin);
        const gaji = baris.some(l => isAkunGaji(kodeById.get(l.coa_id)));
        if (gaji && hasPermission && !bolehAkunGaji(user)) return err(PESAN_IZIN_GAJI, 403, origin);
        const ketGaji = gaji
          ? cleanText([body.memo, ...baris.map(l => l.keterangan)].map(t => cleanText(t)).filter(Boolean).join(' · '), 1000)
          : null;
        if (gaji && !ketGaji) return err(PESAN_KETERANGAN_GAJI, 422, origin);

        if (await isDateInClosedPeriod(sbFetch, env, tanggal))
          return err('Periode ini sudah ditutup — tidak bisa input jurnal backdated', 422, origin);

        // createJournalEntry yang mengurus pembulatan rupiah, validasi balance,
        // dan rollback header kalau baris gagal masuk. Sebelumnya logika itu
        // ditulis ulang di sini dan sempat menyimpang dari versi helper-nya.
        // Dibulatkan di sini juga (hasilnya sama) supaya rincian HR memakai angka
        // yang persis masuk buku besar.
        const lines = roundLinesToRupiah(baris.map(l => ({
          coa_id:     l.coa_id,
          debit:      Number(l.debit)  || 0,
          kredit:     Number(l.kredit) || 0,
          keterangan: gaji ? null : (l.keterangan || null),
        })));
        let jeId: string;
        try {
          jeId = await createJournalEntry(sbFetch, env, {
            tanggal,
            memo:        gaji ? MEMO_GAJI : (body.memo || null),
            source_type: 'manual',
            created_by:  user?.userId || null,
            lines,
          });
        } catch (e) {
          return err((e as Error).message || 'Gagal buat jurnal', 400, origin);
        }

        if (gaji) {
          const kas = [...new Set(lines.map(l => kodeById.get(l.coa_id)).filter(k => String(k || '').startsWith('1-11')))];
          const rincian = rincianDariBaris(lines, (l: { coa_id: string }) => kodeById.get(l.coa_id), {
            je_id: jeId, tanggal, keterangan: ketGaji, kas_kode: kas.length === 1 ? kas[0] : null,
            sumber: 'jurnal_manual', created_by: pembuat(user),
          });
          try {
            await simpanRincianGaji(sbFetch, env, rincian);
          } catch (e) {
            return err(await batalkanJurnalGaji(sbFetch, env, jeId, (e as Error).message), 500, origin);
          }
        }

        const { data: created } = await sbFetch(env, `/journal_entries?id=eq.${jeId}`);
        const je = Array.isArray(created) ? created[0] : { id: jeId };
        return ok(gaji ? { ...je, rincian_hr: true } : je, origin);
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

      // DELETE /finance/journal/:id — only manual entries, only in open periods
      if (sub1 && method === 'DELETE') {
        const { data } = await sbFetch(env, `/journal_entries?id=eq.${sub1}&select=source_type,tanggal`);
        const je = Array.isArray(data) ? data[0] as { source_type: string; tanggal: string } : null;
        if (!je) return err('Jurnal tidak ditemukan', 404, origin);
        if (je.source_type !== 'manual')
          return err('Hanya jurnal manual yang bisa dihapus', 400, origin);
        // Jurnal gaji/kasbon: rinciannya di HR ikut terhapus (FK CASCADE).
        const akunGaji = await akunGajiDiJurnal(sbFetch, env, sub1);
        if (akunGaji === null) return err('Gagal memeriksa akun jurnal — coba lagi', 503, origin);
        if (akunGaji.length && hasPermission && !bolehAkunGaji(user)) return err(PESAN_IZIN_GAJI, 403, origin);
        // Tanpa cek ini, periode yang sudah ditutup masih bisa diubah isinya —
        // trial balance dan laba ditahan yang sudah dikunci jadi tidak cocok
        // lagi dengan jurnalnya. POST sudah dijaga, DELETE ikut dijaga.
        if (await isDateInClosedPeriod(sbFetch, env, je.tanggal))
          return err('Periode ini sudah ditutup — jurnal di dalamnya tidak bisa dihapus. Buka periode dulu (reopen) kalau memang harus diubah.', 422, origin);
        await sbFetch(env, `/journal_entries?id=eq.${sub1}`, { method: 'DELETE' });
        return ok({ ok: true }, origin);
      }
    }

    // ── Repost jurnal yang hilang ─────────────────────────────────────────────
    // GET  /finance/repost-missing-journals        → daftar saja (tidak menulis)
    // POST /finance/repost-missing-journals        → bentuk ulang jurnalnya
    //
    // Jurnal bisa hilang tanpa jejak: pemanggilannya dibungkus
    // `.catch(console.warn)` di dalam ctx.waitUntil(), jadi kegagalan tidak
    // pernah sampai ke user. Endpoint ini membandingkan transaksi operasional
    // dengan jurnal yang ada, lalu membentuk ulang yang belum terjurnal memakai
    // fungsi yang SAMA dengan posting normal (worker/modules/journal-repost.js).
    //
    // order_done tidak ditangani di sini: pengakuan pendapatannya butuh
    // perhitungan DPP/HPP/pajak yang hidup di orders-core-handler. Untuk itu
    // kirim PUT /orders/:id dengan { repost_journals: true } — jalur asli yang
    // sama, lengkap dengan pengecekan idempotensinya.
    if (sub0 === 'repost-missing-journals' && !sub1) {
      if (method !== 'GET' && method !== 'POST') return err('Method tidak diizinkan', 405, origin);

      const missing = await findMissingJournals(sbFetch, env);
      const ringkas = {
        order_payment: missing.order_payment.length,
        purchase:      missing.purchase.length,
        transfer:      missing.transfer.length,
        order_done:    missing.order_done.length,
      };

      if (method === 'GET') {
        return ok({
          dry_run: true,
          ringkas,
          jurnal_hantu: missing.jurnal_hantu,
          detail: missing,
          catatan: 'order_done harus di-repost lewat PUT /orders/:id dengan body { repost_journals: true }',
        }, origin);
      }

      // Bersihkan header tanpa baris lebih dulu: ia tidak memindahkan apa pun di
      // buku besar, tapi membuat transaksinya terlihat sudah terjurnal.
      const hantu = (missing.jurnal_hantu || []) as Array<{ id: string }>;
      let hantuDihapus = 0;
      if (hantu.length) {
        const ids = hantu.map(h => h.id).join(',');
        const { ok: delOk } = await sbFetch(env, `/journal_entries?id=in.(${ids})`, { method: 'DELETE' });
        if (delOk) hantuDihapus = hantu.length;
      }

      const berhasil: Array<{ tipe: string; id: string; je_id: string }> = [];
      const gagal:    Array<{ tipe: string; id: string; alasan: string }> = [];
      const createdBy = user?.userId || null;

      // Akun kas/bank asal TIDAK tersimpan di order_payments maupun purchases —
      // hanya pernah ada di request body saat posting, dan inflow_id NULL di
      // seluruh 148 pembayaran. Jadi akunnya tidak bisa disimpulkan dari data
      // dan HARUS ditentukan pemanggil. Menebak berarti mendebit akun yang
      // salah; lebih baik menolak.
      type RepostBody = { default_account_id?: string; account_overrides?: Record<string, string> };
      let rbody: RepostBody = {};
      try { rbody = await request.json() as RepostBody; } catch { rbody = {}; }
      const overrides = rbody.account_overrides || {};
      const akunUntuk = (id: string) => overrides[id] || rbody.default_account_id || null;

      // Cloudflare Workers membatasi ~50 subrequest per request. Satu item
      // butuh ~5 (lookup order/COA + insert header + insert baris), jadi
      // memproses 19 item sekaligus pasti tembus dan sisanya gagal dengan
      // "Too many subrequests". Karena itu tiap panggilan hanya mengerjakan
      // sebagian; pemanggil mengulang sampai `sisa` habis.
      // Pembacaan daftar (dipaging) memakan ±8 subrequest; tiap pembayaran ±6.
      const batas = Math.max(1, Math.min(Number(url.searchParams.get('limit')) || 5, 6));
      let kuota = batas;

      const butuhAkun = missing.order_payment.length + missing.purchase.length;
      if (butuhAkun > 0 && !rbody.default_account_id && Object.keys(overrides).length === 0) {
        return err(
          `${butuhAkun} pembayaran/pembelian butuh akun kas/bank yang tidak tersimpan di data. ` +
          `Kirim { default_account_id } dan/atau { account_overrides: { "<id>": "<account_id>" } }.`,
          422, origin,
        );
      }

      for (const p of missing.order_payment) {
        if (kuota <= 0) break;
        kuota--;
        try {
          const accountId = akunUntuk(p.id);
          if (!accountId) throw new Error('Akun kas/bank belum ditentukan untuk pembayaran ini');
          // Lawan akun ditentukan oleh status order SAAT pembayaran, bukan sekarang:
          // repost 20 Agt 2026 memakai status sekarang ('done'), sehingga 13
          // pembayaran yang masuk sebelum order selesai terjurnal ke Piutang.
          const [{ data: ordData }, { data: doneData, ok: doneOk }] = await Promise.all([
            sbFetch(env, `/orders?id=eq.${p.order_id}&select=nomor_order,status`),
            sbFetch(env, `/order_timeline?order_id=eq.${p.order_id}&status_to=eq.done&select=created_at&order=created_at.asc&limit=1`),
          ]);
          if (!doneOk) throw new Error('Gagal membaca riwayat status order');
          const order = Array.isArray(ordData) ? ordData[0] : null;
          const doneAt = Array.isArray(doneData) && doneData[0] ? (doneData[0] as { created_at: string }).created_at : null;
          const jeId = await postOrderPaymentJournal(sbFetch, env, {
            payment: p, order: order ? { ...order, done_at: doneAt } : null, accountId, createdBy,
          });
          berhasil.push({ tipe: 'order_payment', id: p.id, je_id: jeId });
        } catch (e) {
          gagal.push({ tipe: 'order_payment', id: p.id, alasan: (e as Error).message });
        }
      }

      for (const pu of missing.purchase) {
        if (kuota <= 0) break;
        kuota--;
        try {
          const accountId = akunUntuk(pu.id);
          if (pu.tipe !== 'credit' && !accountId) throw new Error('Akun kas/bank belum ditentukan untuk pembelian cash ini');
          const { data: supData } = await sbFetch(env, `/suppliers?id=eq.${pu.supplier_id}&select=nama`);
          const supplierNama = (Array.isArray(supData) && supData[0]?.nama) || 'Supplier';
          const jeId = await postPurchaseJournal(sbFetch, env, {
            purchase: pu,
            totalAmount: num(pu.total_amount),
            supplierNama,
            accountId,
            tanggal: String(pu.created_at || '').slice(0, 10),
            createdBy,
          });
          berhasil.push({ tipe: 'purchase', id: pu.id, je_id: jeId });
        } catch (e) {
          gagal.push({ tipe: 'purchase', id: pu.id, alasan: (e as Error).message });
        }
      }

      for (const t of missing.transfer) {
        if (kuota <= 0) break;
        kuota--;
        try {
          const jeId = await postTransferJournal(sbFetch, env, {
            transferId:    t.id,
            fromAccountId: t.from_account_id,
            toAccountId:   t.to_account_id,
            nominal:       num(t.nominal),
            tanggal:       t.tanggal,
            keterangan:    t.keterangan,
            createdBy,
          });
          berhasil.push({ tipe: 'transfer', id: t.id, je_id: jeId });
        } catch (e) {
          gagal.push({ tipe: 'transfer', id: t.id, alasan: (e as Error).message });
        }
      }

      const diproses = berhasil.length + gagal.length;
      const sisaBatch = (missing.order_payment.length + missing.purchase.length + missing.transfer.length) - berhasil.length;
      return ok({
        dry_run: false,
        ringkas,
        batas_per_panggilan: batas,
        jurnal_hantu_dihapus: hantuDihapus,
        dibentuk: berhasil.length,
        gagal_count: gagal.length,
        diproses,
        sisa: Math.max(0, sisaBatch),
        masih_ada: sisaBatch > 0,
        berhasil,
        gagal,
        order_done_tersisa: missing.order_done,
        catatan: 'Panggil lagi selama masih_ada=true. order_done lewat PUT /orders/:id body { repost_journals: true }',
      }, origin);
    }

    // ── Rekap Per Pos Akun (dari journal_lines) ───────────────────────────────

    if (sub0 === 'rekap-pos-akun') {
      if (method !== 'GET') return err('Method tidak diizinkan', 405, origin);
      const period = ensurePeriod(url);
      if (!period) return err('Query from & to wajib (YYYY-MM-DD)', 400, origin);

      const { data: coas } = await sbFetch(env, '/chart_of_accounts?is_header=eq.false&order=urutan.asc');
      const jeData = await ambilSemua<{ journal_lines?: Array<{ coa_id: string; debit: number | string; kredit: number | string }> }>(
        sbFetch, env,
        `/journal_entries?tanggal=gte.${period.from}&tanggal=lte.${period.to}&select=id,journal_lines(coa_id,debit,kredit)&order=id.asc`,
      );

      type RekapRow = { coa_id: string; kode: string; nama: string; tipe: string; total_debit: number; total_kredit: number; saldo: number };
      const rows: RekapRow[] = [];
      const sumByCoa = new Map<string, { debit: number; kredit: number }>();

      for (const je of jeData) {
        for (const l of (je.journal_lines || [])) {
          const s = sumByCoa.get(l.coa_id) || { debit: 0, kredit: 0 };
          s.debit  += num(l.debit);
          s.kredit += num(l.kredit);
          sumByCoa.set(l.coa_id, s);
        }
      }

      for (const coa of asArray<{ id: string; kode: string; nama: string; tipe: string; normal_balance: string }>(coas)) {
        const s = sumByCoa.get(coa.id);
        if (!s) continue;
        const saldo = coa.normal_balance === 'debit' ? s.debit - s.kredit : s.kredit - s.debit;
        rows.push({ coa_id: coa.id, kode: coa.kode, nama: coa.nama, tipe: coa.tipe, total_debit: s.debit, total_kredit: s.kredit, saldo });
      }

      return ok({ period, rows }, origin);
    }

    // ── Closed Periods — list ──────────────────────────────────────────────────
    // GET /finance/closed-periods

    if (sub0 === 'closed-periods' && !sub1) {
      if (method !== 'GET') return err('Method tidak diizinkan', 405, origin);
      const { data } = await sbFetch(env, '/closed_periods?order=period_end.desc&limit=100');
      return ok(asArray(data), origin);
    }

    // ── Close Period ───────────────────────────────────────────────────────────
    // POST /finance/close-period?period_end=YYYY-MM-DD
    // Optional: period_start=YYYY-MM-DD (default = first day of period_end's month)

    if (sub0 === 'close-period' && !sub1) {
      if (method !== 'POST') return err('Method tidak diizinkan', 405, origin);

      const periodEnd = url.searchParams.get('period_end');
      if (!periodEnd || !/^\d{4}-\d{2}-\d{2}$/.test(periodEnd))
        return err('period_end wajib, format YYYY-MM-DD', 400, origin);

      // Periode yang belum berakhir tidak bisa ditutup: transaksi hari ini dan
      // seterusnya akan jatuh di periode terkunci (UI dulu mengisi tanggal hari ini).
      if (periodEnd >= todayWib())
        return err(`Periode s/d ${periodEnd} belum berakhir — tutup buku paling cepat sehari sesudahnya`, 422, origin);

      // Default period_start = first day of same month as period_end
      const defaultStart = periodEnd.slice(0, 7) + '-01';
      const periodStart  = url.searchParams.get('period_start') || defaultStart;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(periodStart) || periodStart > periodEnd)
        return err('period_start harus YYYY-MM-DD dan tidak sesudah period_end', 400, origin);

      // Metode periodik: biaya bahan bulan ini datang dari opname
      const opnameCek = await cekOpnameTutupPeriode(sbFetch, env, periodStart, periodEnd, url.searchParams.get('tanpa_opname') === '1');
      if (!opnameCek.ok) return err(opnameCek.error, opnameCek.status, origin);
      // Kolom `catatan` lahir di migrasi 20261008160000 — hanya dikirim kalau terisi
      const catatanTutup = opnameCek.data.catatan ? { catatan: opnameCek.data.catatan } : {};

      // Check overlap with existing closed period
      const { data: overlap } = await sbFetch(
        env,
        `/closed_periods?period_start=lte.${periodEnd}&period_end=gte.${periodStart}&select=id,period_start,period_end&limit=1`,
      );
      if (Array.isArray(overlap) && overlap.length) {
        const ex = overlap[0] as { period_start: string; period_end: string };
        return err(`Overlap dengan periode tertutup ${ex.period_start} s/d ${ex.period_end}`, 422, origin);
      }

      // Compute net income for the period from journals
      const summaries = await fetchJournalLineSums(sbFetch, env, periodStart, periodEnd);
      let netIncome = 0;
      const revenueCoaIds: string[]  = [];
      const expenseCoaIds: string[]  = [];

      for (const s of summaries) {
        if (s.coa_tipe === 'revenue') {
          netIncome += (s.total_kredit - s.total_debit);
          revenueCoaIds.push(s.coa_id);
        } else if (s.coa_tipe === 'expense') {
          netIncome -= (s.total_debit - s.total_kredit);
          expenseCoaIds.push(s.coa_id);
        }
      }

      // Lookup Laba Ditahan COA
      const { data: ldData } = await sbFetch(env, '/chart_of_accounts?kode=eq.3-3001&select=id&limit=1');
      const labaCoaId = Array.isArray(ldData) && ldData[0]
        ? (ldData[0] as { id: string }).id
        : null;
      if (!labaCoaId)
        return err('COA Laba Ditahan (3-3001) tidak ditemukan — jalankan migration terlebih dahulu', 500, origin);

      // Build closing journal lines: tiap akun pendapatan/beban dibalik saldonya
      // sampai nol, selisihnya ke Laba Ditahan.
      //
      // Arah baris mengikuti TANDA saldo, bukan tipe akun. Akun kontra (retur,
      // potongan PPh yang mendebit pendapatan, koreksi audit yang mengkredit HPP)
      // bisa bersaldo terbalik; dulu saldonya tetap ditaruh di sisi baku sebagai
      // angka negatif, dan CHECK (debit >= 0) menolak seluruh closing entry —
      // September & Oktober 2026 tidak bisa ditutup.
      const closingLines: Array<{ coa_id: string; debit: number; kredit: number; keterangan: string }> = [];

      for (const s of summaries) {
        if (s.coa_tipe !== 'revenue' && s.coa_tipe !== 'expense') continue;
        // saldo debit bersih; pembaliknya ada di sisi seberang
        const saldoDebit = s.total_debit - s.total_kredit;
        if (Math.abs(saldoDebit) <= 0.001) continue;
        closingLines.push({
          coa_id:     s.coa_id,
          debit:      saldoDebit < 0 ? -saldoDebit : 0,
          kredit:     saldoDebit > 0 ? saldoDebit : 0,
          keterangan: `Closing: ${s.coa_kode} ${s.coa_nama}`,
        });
      }

      // Laba Ditahan line (net income → kredit if profit, debit if loss)
      if (Math.abs(netIncome) > 0.001) {
        closingLines.push({
          coa_id:     labaCoaId,
          debit:      netIncome < 0 ? Math.abs(netIncome) : 0,
          kredit:     netIncome >= 0 ? netIncome : 0,
          keterangan: `Closing entry ${periodStart} s/d ${periodEnd}`,
        });
      }

      if (closingLines.length < 2) {
        // No revenue/expense movement → still register the closed period (no JE needed)
        const { data: cpData, ok: cpOk } = await sbFetch(env, '/closed_periods', {
          method: 'POST',
          body: JSON.stringify({ period_start: periodStart, period_end: periodEnd, ...catatanTutup }),
        });
        if (!cpOk) return err('Gagal tutup periode', 500, origin);
        const cp = Array.isArray(cpData) ? cpData[0] : cpData;
        return ok({ closed_period: cp, closing_je_id: null, net_income: 0 }, origin);
      }

      // Create closing journal entry
      let closingJeId: string;
      try {
        closingJeId = await createJournalEntry(sbFetch, env, {
          tanggal:     periodEnd,
          memo:        `Closing entry ${periodStart} s/d ${periodEnd}`,
          source_type: 'closing',
          source_id:   null,
          created_by:  user?.userId || null,
          lines:       closingLines,
        });
      } catch (e) {
        return err(`Gagal buat closing entry: ${(e as Error).message}`, 500, origin);
      }

      // Register closed period
      const { data: cpData, ok: cpOk } = await sbFetch(env, '/closed_periods', {
        method: 'POST',
        body: JSON.stringify({
          period_start: periodStart,
          period_end:   periodEnd,
          je_id:        closingJeId,
          closed_by:    user?.userId || null,
          ...catatanTutup,
        }),
      });
      if (!cpOk) {
        // Rollback closing JE
        await sbFetch(env, `/journal_entries?id=eq.${closingJeId}`, { method: 'DELETE' }).catch(() => {});
        return err('Gagal simpan closed_period — closing entry sudah dibuat tapi dibatalkan', 500, origin);
      }
      const cp = Array.isArray(cpData) ? cpData[0] : cpData;
      return ok({ closed_period: cp, closing_je_id: closingJeId, net_income: netIncome }, origin);
    }

    // ── Reopen Period ──────────────────────────────────────────────────────────
    // POST /finance/reopen-period?period_id=UUID

    if (sub0 === 'reopen-period' && !sub1) {
      if (method !== 'POST') return err('Method tidak diizinkan', 405, origin);
      const periodId = url.searchParams.get('period_id');
      if (!periodId) return err('period_id wajib', 400, origin);

      const { data: cpData } = await sbFetch(env, `/closed_periods?id=eq.${periodId}&select=id,je_id&limit=1`);
      const cp = Array.isArray(cpData) ? cpData[0] as { id: string; je_id: string | null } : null;
      if (!cp) return err('Closed period tidak ditemukan', 404, origin);

      // Closing entry dihapus lebih dulu dan WAJIB berhasil: periode yang dibuka
      // dengan closing entry tertinggal akan ditutup dua kali saat ditutup ulang.
      if (cp.je_id) {
        const { ok: jeDel } = await sbFetch(env, `/journal_entries?id=eq.${cp.je_id}`, { method: 'DELETE' });
        if (!jeDel) return err('Gagal menghapus closing entry — periode tetap tertutup', 500, origin);
      }

      // Delete closed_period row
      const { ok: deleted } = await sbFetch(env, `/closed_periods?id=eq.${periodId}`, { method: 'DELETE' });
      if (!deleted) return err('Gagal reopen periode', 500, origin);

      return ok({ ok: true, reopened_period_id: periodId, closing_je_deleted: !!cp.je_id }, origin);
    }

    // ── General Ledger ─────────────────────────────────────────────────────────
    // GET /finance/general-ledger?coa_id=UUID&from=YYYY-MM-DD&to=YYYY-MM-DD
    // GET /finance/general-ledger?all=1&from&to — semua akun (ekspor Excel buku besar)

    if (sub0 === 'general-ledger' && !sub1) {
      if (method !== 'GET') return err('Method tidak diizinkan', 405, origin);

      const period = ensurePeriod(url);
      if (!period) return err('Query from & to wajib (YYYY-MM-DD)', 400, origin);

      if (url.searchParams.get('all') === '1') {
        return ok(await bukuBesarSemuaAkun(sbFetch, env, period), origin);
      }

      const coaId = url.searchParams.get('coa_id');
      if (!coaId) return err('coa_id wajib', 400, origin);

      // Fetch COA info
      const { data: coaData } = await sbFetch(env, `/chart_of_accounts?id=eq.${coaId}&select=id,kode,nama,tipe,normal_balance&limit=1`);
      const coa = Array.isArray(coaData) ? coaData[0] as { id: string; kode: string; nama: string; tipe: string; normal_balance: string } : null;
      if (!coa) return err('COA tidak ditemukan', 404, origin);

      // Embed journal_lines filtered by coa_id — avoids in.(uuid-list) URL length limit
      type JeWithLines = { id: string; tanggal: string; nomor: string; memo: string | null; source_type: string | null; source_id: string | null; journal_lines?: Array<{ debit: number | string; kredit: number | string; keterangan: string | null }> };
      const jeData = await ambilSemua<JeWithLines>(
        sbFetch, env,
        `/journal_entries?tanggal=gte.${period.from}&tanggal=lte.${period.to}T23:59:59&order=tanggal.asc,created_at.asc,id.asc&select=id,tanggal,nomor,memo,source_type,source_id,journal_lines!inner(debit,kredit,keterangan)&journal_lines.coa_id=eq.${coaId}`,
      );

      const glLines = jeData
        .filter(je => je.journal_lines && je.journal_lines.length > 0)
        .flatMap(je => (je.journal_lines || []).map(l => ({
          tanggal:     je.tanggal,
          nomor_je:    je.nomor,
          debit:       l.debit,
          kredit:      l.kredit,
          keterangan:  l.keterangan,
          memo:        je.memo,
          source_type: je.source_type,
          source_id:   je.source_id,
          je_id:       je.id,
        })))
        .sort((a, b) => a.tanggal.localeCompare(b.tanggal) || a.nomor_je.localeCompare(b.nomor_je));

      // Opening balance — same embedded approach, no in.() needed
      const prevJeData = await ambilSemua<{ journal_lines?: Array<{ debit: number | string; kredit: number | string }> }>(
        sbFetch, env,
        `/journal_entries?tanggal=lt.${period.from}&select=id,journal_lines!inner(debit,kredit)&journal_lines.coa_id=eq.${coaId}&order=id.asc`,
      );
      const isDebitNormal = isDebitNormalCoa(coa);
      let saldo_awal = 0;
      for (const je of prevJeData) {
        for (const l of (je.journal_lines || [])) {
          saldo_awal += isDebitNormal ? (num(l.debit) - num(l.kredit)) : (num(l.kredit) - num(l.debit));
        }
      }

      return ok(buildGeneralLedger(coa, period, saldo_awal, glLines), origin);
    }

    // ── PL Comparative ─────────────────────────────────────────────────────────
    // GET /finance/pl-comparative?period1=YYYY-MM&period2=YYYY-MM

    if (sub0 === 'pl-comparative' && !sub1) {
      if (method !== 'GET') return err('Method tidak diizinkan', 405, origin);

      const p1Str = url.searchParams.get('period1');
      const p2Str = url.searchParams.get('period2');
      if (!p1Str || !p2Str || !/^\d{4}-\d{2}$/.test(p1Str) || !/^\d{4}-\d{2}$/.test(p2Str))
        return err('period1 dan period2 wajib, format YYYY-MM', 400, origin);

      function monthRange(ym: string): { from: string; to: string } {
        const [y, m] = ym.split('-').map(Number);
        const lastDay = new Date(y, m, 0).getDate(); // day 0 of next month = last day of this month
        return { from: `${ym}-01`, to: `${ym}-${String(lastDay).padStart(2, '0')}` };
      }

      const range1 = monthRange(p1Str);
      const range2 = monthRange(p2Str);

      const [sums1, sums2] = await Promise.all([
        fetchJournalLineSums(sbFetch, env, range1.from, range1.to, true),
        fetchJournalLineSums(sbFetch, env, range2.from, range2.to, true),
      ]);

      const pl1 = buildPLAggregateFromJournal(range1, sums1);
      const pl2 = buildPLAggregateFromJournal(range2, sums2);

      // Bulan tanpa jurnal (sebelum buku dimulai Agt 2026) ditandai, bukan ditampilkan sebagai nol.
      return ok(buildPLComparative(p1Str, p2Str, pl1, pl2, { period1: sums1.length > 0, period2: sums2.length > 0 }), origin);
    }

    // ── Inventory Reconciliation ───────────────────────────────────────────────
    // GET /finance/inventory-reconciliation?as_of=YYYY-MM-DD
    //
    // Compares journal 1-1300 (Persediaan) cumulative balance with
    // Σ(materials.stok_qty × materials.harga_beli) to detect valuation drift.

    if (sub0 === 'inventory-reconciliation' && !sub1) {
      if (method !== 'GET') return err('Method tidak diizinkan', 405, origin);

      const asOf = url.searchParams.get('as_of') || todayWib();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf))
        return err('as_of wajib format YYYY-MM-DD', 400, origin);

      // 1. Fetch the 1-1300 COA id
      const { data: coaData } = await sbFetch(env, '/chart_of_accounts?kode=eq.1-1300&select=id&limit=1');
      const persediaanCoaId = Array.isArray(coaData) && coaData.length
        ? (coaData[0] as { id: string }).id
        : null;

      // 2. Compute cumulative 1-1300 balance as-of date (asset: debit normal).
      // Embed journal_lines to bypass PostgREST max_rows — avoids in.(large-id-list) URI issue too.
      let journalPersediaanBalance = 0;
      if (persediaanCoaId) {
        type JeRow = { id: string; journal_lines?: Array<{ debit: number | string; kredit: number | string }> };
        const jeData = await ambilSemua<JeRow>(
          sbFetch, env,
          `/journal_entries?tanggal=lte.${asOf}T23:59:59&select=id,journal_lines!inner(debit,kredit)&journal_lines.coa_id=eq.${persediaanCoaId}&order=id.asc`,
        );
        for (const je of jeData) {
          for (const l of (je.journal_lines || [])) {
            journalPersediaanBalance += num(l.debit) - num(l.kredit);
          }
        }
      }

      // 3. Fetch all active materials with stok_qty, harga_beli (acuan), dan avg_cost (aktual)
      const materials = await ambilSemua<MaterialRow>(
        sbFetch, env,
        '/materials?select=id,nama,unit,stok_qty,harga_beli,avg_cost&order=nama.asc,id.asc',
        'bahan',
      );

      // 4. Build per-material journal allocation from purchase + order journals
      //    to find how much of 1-1300 is attributable to each material.
      //
      //    Purchase: source_type='purchase', source_id=purchaseId
      //      → lookup purchase_items for that purchase → material_id + total cost
      //      → allocate proportionally: (item_total / purchase_total) × journal_debit_1300
      //
      //    Order COGS: source_type='order_done', source_id=orderId
      //      → lookup order_items for that order → material_id + hpp per unit × qty
      //      → allocate proportionally: (item_hpp / total_hpp) × journal_kredit_1300

      const allocation: AllocationMap = new Map();

      if (persediaanCoaId) {
        // Fetch purchase/order_done JEs with embedded 1-1300 lines — avoids separate journal_lines query
        // and bypasses max_rows cap (embedded rows are not subject to it).
        type JeAllocRow = { id: string; source_type: string; source_id: string | null; journal_lines?: Array<{ debit: number | string; kredit: number | string }> };
        const jeAll = await ambilSemua<JeAllocRow>(
          sbFetch, env,
          `/journal_entries?tanggal=lte.${asOf}T23:59:59&source_type=in.(purchase,order_done)&select=id,source_type,source_id,journal_lines!inner(debit,kredit)&journal_lines.coa_id=eq.${persediaanCoaId}&order=id.asc`,
        );

        if (jeAll.length) {
          const jeLineMap = new Map<string, number>(); // journal_entry_id → net (debit - kredit) on 1-1300
          for (const je of jeAll) {
            const net = (je.journal_lines || []).reduce((s, l) => s + num(l.debit) - num(l.kredit), 0);
            if (net !== 0) jeLineMap.set(je.id, net);
          }

          // Group JEs by source type
          const purchaseJes  = jeAll.filter(j => j.source_type === 'purchase'   && j.source_id);
          const orderDoneJes = jeAll.filter(j => j.source_type === 'order_done' && j.source_id);

          // ── Purchase allocations ────────────────────────────────────────────
          if (purchaseJes.length) {
            const purchaseIds = [...new Set(purchaseJes.map(j => j.source_id!))];
            type PurchaseItem = { purchase_id: string; material_id: string | null; qty: number | string; harga_satuan: number | string };
            const piRows = await ambilSemua<PurchaseItem>(
              sbFetch, env,
              `/purchase_items?purchase_id=in.(${purchaseIds.join(',')})&select=id,purchase_id,material_id,qty,harga_satuan&order=id.asc`,
              'item pembelian',
            );

            // Build purchase_id → {material_id, item_total}[] map
            const purchaseTotals = new Map<string, number>();
            const purchaseItemsByPid = new Map<string, PurchaseItem[]>();
            for (const pi of piRows) {
              const itemTotal = num(pi.qty) * num(pi.harga_satuan);
              purchaseTotals.set(pi.purchase_id, (purchaseTotals.get(pi.purchase_id) ?? 0) + itemTotal);
              if (!purchaseItemsByPid.has(pi.purchase_id)) purchaseItemsByPid.set(pi.purchase_id, []);
              purchaseItemsByPid.get(pi.purchase_id)!.push(pi);
            }

            for (const je of purchaseJes) {
              const jeNet  = jeLineMap.get(je.id) ?? 0;
              const pid    = je.source_id!;
              const total  = purchaseTotals.get(pid) ?? 0;
              const items  = purchaseItemsByPid.get(pid) ?? [];
              if (total <= 0 || !items.length) continue;

              for (const pi of items) {
                if (!pi.material_id) continue;
                const itemTotal = num(pi.qty) * num(pi.harga_satuan);
                const proportion = itemTotal / total;
                allocation.set(pi.material_id, (allocation.get(pi.material_id) ?? 0) + jeNet * proportion);
              }
            }
          }

          // ── Order COGS allocations (subtract from allocated balance) ────────
          if (orderDoneJes.length) {
            const orderIds = [...new Set(orderDoneJes.map(j => j.source_id!))];
            type OrderItem = { order_id: string; material_id: string | null; qty: number | string; hpp: number | string | null };
            const oiRows = await ambilSemua<OrderItem>(
              sbFetch, env,
              `/order_items?order_id=in.(${orderIds.join(',')})&tipe=eq.material&select=id,order_id,material_id,qty,hpp&order=id.asc`,
              'item order',
            );

            // Build order_id → {material_id, item_hpp_total}[] map
            const orderTotals = new Map<string, number>();
            const orderItemsByOid = new Map<string, OrderItem[]>();
            for (const oi of oiRows) {
              const itemHpp = num(oi.qty) * num(oi.hpp);
              orderTotals.set(oi.order_id, (orderTotals.get(oi.order_id) ?? 0) + itemHpp);
              if (!orderItemsByOid.has(oi.order_id)) orderItemsByOid.set(oi.order_id, []);
              orderItemsByOid.get(oi.order_id)!.push(oi);
            }

            for (const je of orderDoneJes) {
              const jeNet  = jeLineMap.get(je.id) ?? 0; // negative = credit on 1-1300
              const oid    = je.source_id!;
              const total  = orderTotals.get(oid) ?? 0;
              const items  = orderItemsByOid.get(oid) ?? [];
              if (total <= 0 || !items.length) continue;

              for (const oi of items) {
                if (!oi.material_id) continue;
                const itemHpp    = num(oi.qty) * num(oi.hpp);
                const proportion = itemHpp / total;
                // jeNet for COGS is negative (debit 5-1001, kredit 1-1300)
                allocation.set(oi.material_id, (allocation.get(oi.material_id) ?? 0) + jeNet * proportion);
              }
            }
          }
        }
      }

      return ok(
        buildInventoryReconciliation(asOf, journalPersediaanBalance, materials, allocation),
        origin,
      );
    }

    // ── GET|PUT /finance/settings/ppn — PPN rate toggle (11% or 12%) ──────────
    if (sub0 === 'settings' && sub1 === 'ppn') {
      if (method === 'GET') {
        const { data, error } = await sbFetch(env, '/settings?id=eq.1&select=ppn_rate');
        if (error || !Array.isArray(data) || data.length === 0) {
          return ok({ ppn_rate: 12 }, origin);
        }
        return ok({ ppn_rate: data[0].ppn_rate || 12 }, origin);
      }
      if (method === 'PUT') {
        type PBody = { ppn_rate: number };
        const body = await request.json() as PBody;
        if (![11, 12].includes(body.ppn_rate)) {
          return err('PPN rate harus 11 atau 12', 400, origin);
        }
        const { ok: saved } = await sbFetch(env, '/settings?id=eq.1', {
          method: 'PATCH',
          body: JSON.stringify({ ppn_rate: body.ppn_rate }),
        });
        if (!saved) return err('Gagal update setting PPN', 500, origin);
        return ok({ ppn_rate: body.ppn_rate, message: `PPN rate diubah menjadi ${body.ppn_rate}%` }, origin);
      }
      return err('Method tidak diizinkan', 405, origin);
    }

    return err('Endpoint tidak ditemukan', 404, origin);
  }

  // worker/index.js tidak membungkus rute dengan try/catch: error yang lolos
  // (database tidak menjawab saat paging, body bukan JSON) menjadi 500 tanpa
  // header CORS, dan di browser terlihat seperti masalah CORS.
  return async function handleFinanceAman(
    request: Request,
    env: unknown,
    origin: string,
    sub: string,
    user?: { userId?: string } | null,
  ): Promise<Response> {
    try {
      return await handleFinance(request, env, origin, sub, user);
    } catch (e) {
      if (e instanceof SyntaxError) return err('Body request bukan JSON yang valid', 400, origin);
      console.error('[finance]', sub, e);
      const status = e instanceof FinanceError ? e.status : 500;
      return err((e as Error)?.message || 'Gagal memproses data keuangan', status, origin);
    }
  };
}

// Kunci izin tulis per rute (dicek eksak lewat hasExactPerm: 'all', modul
// 'keuangan', atau kunci itu sendiri). hasPermission Worker TIDAK dipakai di sini:
// ia meloloskan pemegang induk satu tingkat, jadi 'keuangan:view' yang hanya
// boleh membaca ikut lolos sebagai 'keuangan:journal_manage'.
const IZIN_JURNAL = ['keuangan:journal_manage', 'keuangan:journal_post', 'keuangan:journal_edit'];
const IZIN_KAS    = ['keuangan:transactions_create', 'keuangan:cash_in', 'keuangan:cash_out'];

// Gerbang baca (11 Okt 2026): modul 'keuangan' lewat hasPermission Worker — 'all', modul
// keuangan, atau kunci keuangan:* (payables:view juga). null = semua yang login, atau
// rutenya menyaring sendiri.
function izinBaca(sub0: string, sub1: string | null): string | null {
  if (sub0 === 'settings' && sub1 === 'ppn') return null;   // tarif PPN dipakai semua halaman
  if (sub0 === 'accounts' && !sub1) return null;            // disensor per pengguna (aksesAkun)
  return 'keuangan';
}

function izinTulis(sub0: string, sub1: string | null): string[] | 'admin' | null {
  if (sub0 === 'settings' && sub1 === 'hpp') return null;        // dijaga di rutenya (settings:manage)
  if (sub0 === 'reopen-period' || sub0 === 'repost-missing-journals') return 'admin';
  if (sub0 === 'close-period') return ['keuangan:period_closing'];
  if (sub0 === 'accounts' && sub1 === 'transfers') return IZIN_KAS;
  return IZIN_JURNAL;   // journal, coa, accounts, settings/ppn, dan rute tulis lain
}
