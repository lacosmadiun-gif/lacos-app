import type {
  Period,
  InflowEntry,
  OutflowEntry,
  TaggedInflow,
  TaggedOutflow,
  PLAggregate,
  PLOrder,
  PLPerOrderReport,
  OrderItemRow,
  MaterialCostRow,
  CashFlowMonth,
  CashFlowReport,
  NeracaReport,
  NeracaCoaReport,
  NeracaLineItem,
  AkunSaldo,
  TrialBalanceRow,
  TrialBalanceReport,
  GLLine,
  GeneralLedgerReport,
  ComparativeItem,
  PLComparativeReport,
  PLComparativeRow,
  InventoryMaterialDetail,
  InventoryReconciliationReport,
} from './types.js';
// Lookup bahan resep, deteksi jasa, dan konversi satuan dipakai bersama dengan
// jurnal HPP di orders-core-handler.js — laporan ini tidak boleh menyimpang darinya.
import { convertQtyToBase, isJasaUnit, isJasaMaterial, bomMaterialCostPerUnit } from '../bom-cost.js';

// ── Helpers ───────────────────────────────────────────────────────────────────

function n(v: unknown): number {
  return Number(v) || 0;
}

function sumNominal(entries: Array<{ nominal: number | string }>): number {
  return entries.reduce((s, e) => s + n(e.nominal), 0);
}

const MONTHS_ID = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

// ── P&L Aggregate ─────────────────────────────────────────────────────────────

export function buildPLAggregate(
  period: Period,
  inflows: InflowEntry[],
  outflows: OutflowEntry[],
  bebanHPPFromOrders = 0,
): PLAggregate {
  const pendapatan = sumNominal(inflows);

  const bebanHPP = bebanHPPFromOrders;
  let bebanLain = 0;

  for (const e of outflows) {
    const nom = n(e.nominal);
    const kat = e.kategori ?? '';
    if (kat === 'hpp_penjualan')
      continue; // HPP dihitung dari order/item, bukan transaksi kas
    else if (kat === 'pembelian_bahan_baku' || kat === 'bayar_hutang')
      continue; // bukan beban — asset purchase & liability payment
    else if (!kat)
      bebanLain += nom;
  }

  const totalBeban = bebanHPP + bebanLain;

  return {
    period,
    pendapatan,
    bebanHPP,
    bebanLain,
    totalBeban,
    labaBersih: pendapatan - totalBeban,
    entries: {
      inflow:  inflows.map(e  => ({ ...e, tipe: 'inflow'  as const })) as TaggedInflow[],
      outflow: outflows.map(e => ({ ...e, tipe: 'outflow' as const })) as TaggedOutflow[],
    },
  };
}

// ── P&L Per Order ─────────────────────────────────────────────────────────────

export function buildOrderPL(
  order: { id: string; nomor_order: string; customer_nama: string; updated_at: string | null },
  allItems: OrderItemRow[],
  payments: Array<{ order_id: string; nominal: number | string }>,
  materials: Map<string, MaterialCostRow> = new Map(),
  products: Map<string, any[]> = new Map(),
): PLOrder {
  const pendapatan = payments
    .filter(p => p.order_id === order.id)
    .reduce((s, p) => s + n(p.nominal), 0);

  // COGS computation — mirrors 3-bucket routing in orders-core-handler.js.
  // Opsi B: HPP material-only untuk Bucket D (jasa in-house sudah di payroll, bukan per-order cost).
  //
  // Bucket A: material                      → harga_beli live || hpp tersimpan || kolom h (legacy)
  // Bucket B: produk, vendor jasa           → harga_satuan (vendor cost is the line value)
  // Bucket C: produk, in-house jasa         → excluded (cost already in payroll 5-2001)
  // Bucket D: produk, regular (not service) → material-only HPP dari BOM || fallback ke hpp aggregate
  //
  // PENTING: Jika salah satu berubah, ubah keduanya — journal dan P&L tidak boleh diverge.
  const hpp = allItems
    .filter(it => it.order_id === order.id)
    .reduce((s, it) => {
      const qty  = n(it.qty);

      if (it.tipe === 'material') {
        // Bucket A: physical material
        const mat = materials.get(String(it.ref_id || it.material_id || ''));
        // Jasa in-house tersimpan di `materials` tapi bukan barang — tidak ada
        // persediaan yang keluar, biayanya sudah di payroll. Sama seperti Bucket C.
        if ((mat && isJasaMaterial(mat)) || isJasaUnit(it.satuan)) return s;
        if (mat) {
          const qtyBase = convertQtyToBase(qty, it.satuan, mat);
          // avg_cost = rata-rata harga beli AKTUAL dari Pengadaan (lihat purchase-handler.js
          // recomputeAvgCost); diprioritaskan di atas harga_beli (acuan quoting) supaya P&L
          // selaras dengan sumber cost yang sama dipakai jurnal COGS di orders-core-handler.js.
          const baseCost = n(it.hpp) || n(mat.avg_cost) || n(mat.harga_beli) || n(it.h);
          return s + qtyBase * baseCost;
        }
        // material not found — fall back to frozen hpp
        return s + qty * (n(it.hpp) || n(it.h));
      }

      // Produk / other — check service type
      if (it.is_service === true) {
        if (it.service_type === 'in-house') {
          // Bucket C: in-house jasa — exclude from COGS (cost in payroll)
          return s;
        }
        if (it.service_type === 'vendor') {
          // Bucket B: vendor jasa — cost = order line value (harga_satuan * qty)
          return s + qty * n(it.harga_satuan);
        }
      }

      // Bucket D: regular product — Opsi B: material-only HPP dari BOM.
      // Aturan fallback identik dengan Bucket D di orders-core-handler.js.
      {
        const bom = products.get(String(it.ref_id || '')) ?? [];
        const { cost, materialRows } = bomMaterialCostPerUnit(bom, materials);
        if (bom.length && (cost > 0 || materialRows === 0)) return s + qty * cost;
        // Fallback: produk tanpa resep, atau tidak satu pun bahan resepnya berharga → hpp aggregate
        return s + qty * n(it.hpp ?? it.h);
      }
    }, 0);

  const labaKotor = pendapatan - hpp;
  const marginPct = pendapatan > 0 ? (labaKotor / pendapatan) * 100 : 0;

  return {
    orderId:        order.id,
    nomorOrder:     order.nomor_order,
    customerNama:   order.customer_nama || 'Walk-in',
    tanggalSelesai: order.updated_at ? order.updated_at.slice(0, 10) : null,
    pendapatan,
    hpp,
    labaKotor,
    marginPct,
  };
}

export function buildPLPerOrderReport(period: Period, orders: PLOrder[]): PLPerOrderReport {
  const totalPendapatan = orders.reduce((s, o) => s + o.pendapatan, 0);
  const totalHpp        = orders.reduce((s, o) => s + o.hpp,        0);
  const totalLabaKotor  = orders.reduce((s, o) => s + o.labaKotor,  0);
  const avgMarginPct    = totalPendapatan > 0 ? (totalLabaKotor / totalPendapatan) * 100 : 0;
  return { period, orders, totalPendapatan, totalHpp, totalLabaKotor, avgMarginPct };
}

// ── Cash Flow ─────────────────────────────────────────────────────────────────

export function buildCashFlow(
  from: string,
  to: string,
  inflows: InflowEntry[],
  outflows: OutflowEntry[],
  granularity: 'month' | 'day' = 'month',
): CashFlowReport {
  const bucketMap = new Map<string, { inflow: number; outflow: number }>();

  // Seed setiap bucket dalam rentang biar yang nol aktivitas tetap muncul (chart gak
  // bolong). Granularity 'day' dipakai sparkline dashboard (butuh titik harian beneran,
  // bukan per-bulan) — 'month' tetap default buat laporan Cashflow di halaman Keuangan.
  const cur = new Date(from + 'T00:00:00');
  const end = new Date(to   + 'T00:00:00');
  const dayKey = (d: Date) => d.toISOString().slice(0, 10);
  const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  if (granularity === 'day') {
    while (cur <= end) {
      bucketMap.set(dayKey(cur), { inflow: 0, outflow: 0 });
      cur.setDate(cur.getDate() + 1);
    }
  } else {
    cur.setDate(1);
    while (cur <= end) {
      bucketMap.set(monthKey(cur), { inflow: 0, outflow: 0 });
      cur.setMonth(cur.getMonth() + 1);
    }
  }

  const keyOf = (tanggal: string) => granularity === 'day' ? tanggal.slice(0, 10) : tanggal.slice(0, 7);
  for (const e of inflows) {
    const m = bucketMap.get(keyOf(e.tanggal));
    if (m) m.inflow += n(e.nominal);
  }
  for (const e of outflows) {
    const m = bucketMap.get(keyOf(e.tanggal));
    if (m) m.outflow += n(e.nominal);
  }

  let running = 0;
  let totalInflow  = 0;
  let totalOutflow = 0;
  const months: CashFlowMonth[] = [];

  for (const [period, { inflow, outflow }] of bucketMap) {
    const net = inflow - outflow;
    running      += net;
    totalInflow  += inflow;
    totalOutflow += outflow;
    let label: string;
    if (granularity === 'day') {
      const [y, m, d] = period.split('-');
      label = `${d} ${MONTHS_ID[parseInt(m) - 1].slice(0, 3)}`;
    } else {
      const [y, m] = period.split('-');
      label = `${MONTHS_ID[parseInt(m) - 1]} ${y}`;
    }
    months.push({ period, label, inflow, outflow, net, runningBalance: running });
  }

  return { from, to, months, totalInflow, totalOutflow, totalNet: totalInflow - totalOutflow };
}

// ── Neraca ────────────────────────────────────────────────────────────────────

export function buildNeraca(
  tanggal: string,
  kas: number,
  piutangUsaha: number,
  persediaan: number,
  hutangDagang: number,
  akunKas: AkunSaldo[] = [],
): NeracaReport {
  const totalAset       = kas + piutangUsaha + persediaan;
  const totalLiabilitas = hutangDagang;
  const modal           = totalAset - totalLiabilitas;

  return {
    tanggal,
    aset:       { kas, akunKas, piutangUsaha, persediaan, totalAset },
    liabilitas: { hutangDagang, totalLiabilitas },
    ekuitas:    { modal, totalEkuitas: modal },
  };
}

// ── P&L Aggregate from Journal ────────────────────────────────────────────────

type JournalSummary = {
  coa_kode: string;
  coa_tipe: string;
  total_debit: number;
  total_kredit: number;
};

export function buildPLAggregateFromJournal(
  period: Period,
  summaries: JournalSummary[],
): PLAggregate {
  let pendapatan = 0;
  let bebanHPP   = 0;
  let bebanLain  = 0;
  const bebanBreakdown: Array<{ kode: string; nama: string; nilai: number }> = [];
  const pendapatanBreakdown: Array<{ kode: string; nama: string; nilai: number }> = [];

  for (const l of summaries) {
    if (l.coa_tipe === 'revenue') {
      const netRev = l.total_kredit - l.total_debit;
      pendapatan += netRev;
      if (netRev !== 0) pendapatanBreakdown.push({ kode: l.coa_kode, nama: l.coa_nama, nilai: netRev });
    } else if (l.coa_tipe === 'expense') {
      const net = l.total_debit - l.total_kredit;
      // Bersaldo kredit (koreksi/kembalian beban) ikut MENGURANGI — dulu dibuang, sehingga
      // /pl tidak sama dengan /pl-aggregate untuk bulan yang sama.
      if (Math.abs(net) < 0.005) continue;
      // 5-1001 (HPP Penjualan) and 5-1002 (Biaya Material) = production/COGS
      if (l.coa_kode === '5-1001' || l.coa_kode === '5-1002') {
        bebanHPP += net;
      } else {
        bebanLain += net;
      }
      bebanBreakdown.push({ kode: l.coa_kode, nama: l.coa_nama, nilai: net });
    }
  }

  bebanBreakdown.sort((a, b) => b.nilai - a.nilai);
  pendapatanBreakdown.sort((a, b) => b.nilai - a.nilai);
  const totalBeban = bebanHPP + bebanLain;
  return {
    period,
    pendapatan,
    bebanHPP,
    bebanLain,
    totalBeban,
    labaBersih: pendapatan - totalBeban,
    entries: { inflow: [], outflow: [] },
    bebanBreakdown,
    pendapatanBreakdown,
  };
}

// ── Neraca from Journal COA ───────────────────────────────────────────────────

type NeracaSummary = {
  coa_kode:     string;
  coa_tipe:     string;
  coa_nama:     string;
  total_debit:  number;
  total_kredit: number;
};

export function buildNeracaFromJournal(
  tanggal: string,
  cumulative: NeracaSummary[],
  labaPeriode: number,
): NeracaCoaReport {
  const aset:      NeracaLineItem[] = [];
  const liabilitas: NeracaLineItem[] = [];
  const ekuitas:   NeracaLineItem[] = [];

  for (const l of cumulative) {
    if (l.coa_tipe === 'asset') {
      aset.push({ kode: l.coa_kode, nama: l.coa_nama, saldo: l.total_debit - l.total_kredit });
    } else if (l.coa_tipe === 'liability') {
      liabilitas.push({ kode: l.coa_kode, nama: l.coa_nama, saldo: l.total_kredit - l.total_debit });
    } else if (l.coa_tipe === 'equity') {
      ekuitas.push({ kode: l.coa_kode, nama: l.coa_nama, saldo: l.total_kredit - l.total_debit });
    }
  }

  aset.sort((a, b)       => a.kode.localeCompare(b.kode));
  liabilitas.sort((a, b) => a.kode.localeCompare(b.kode));
  ekuitas.sort((a, b)    => a.kode.localeCompare(b.kode));

  const total_aset               = aset.reduce((s, x)      => s + x.saldo, 0);
  const total_liabilitas         = liabilitas.reduce((s, x) => s + x.saldo, 0);
  const total_ekuitas            = ekuitas.reduce((s, x)    => s + x.saldo, 0);
  const total_liabilitas_ekuitas = total_liabilitas + total_ekuitas + labaPeriode;

  return {
    tanggal,
    aset,
    liabilitas,
    ekuitas,
    laba_periode:             labaPeriode,
    total_aset,
    total_liabilitas,
    total_ekuitas,
    total_liabilitas_ekuitas,
    selisih: total_aset - total_liabilitas_ekuitas,
  };
}

/**
 * Sisi normal akun: kolom COA `normal_balance` (Prive = debit walau ekuitas); tanpa kolom itu
 * dari tipe (aset/beban debit, lainnya kredit). Saldo bertanda di buku besar & neraca saldo
 * memakai aturan ini: positif = sisi normal.
 */
export function isDebitNormalCoa(coa: { tipe?: string | null; normal_balance?: string | null }): boolean {
  if (coa.normal_balance === 'debit') return true;
  if (coa.normal_balance === 'kredit') return false;
  return coa.tipe === 'asset' || coa.tipe === 'expense';
}

// ── Trial Balance ───────────────────────────────────────────────────────────────

type TrialBalanceSummary = {
  coa_id:              string;
  coa_kode:            string;
  coa_nama:            string;
  coa_tipe:            string;
  coa_normal_balance?: string | null;
  total_debit:         number;
  total_kredit:        number;
};

const sen = (x: number) => Math.round(x * 100) / 100;

/**
 * `summaries` = mutasi periode; `kumulatif` = jumlah debit/kredit sejak awal buku s/d akhir periode →
 * `saldo_akhir` per baris (positif = sisi normal) dan `saldo_awal` = saldo_akhir − mutasi periode.
 * Dengan `kumulatif`, akun bersaldo tanpa mutasi periode ikut tampil (laporan saldo, bukan hanya
 * mutasi); tanpa itu kedua saldo null dan hanya akun bermutasi yang tampil.
 */
export function buildTrialBalance(
  period: Period,
  summaries: TrialBalanceSummary[],
  kumulatif?: TrialBalanceSummary[],
): TrialBalanceReport {
  const periodePer = new Map(summaries.map(s => [s.coa_id, s]));
  const akhirPer = new Map((kumulatif || []).map(k => [k.coa_id, k]));
  const akunIds = new Set([...periodePer.keys(), ...akhirPer.keys()]);
  const rows: TrialBalanceRow[] = [...akunIds]
    .map(id => {
      const s = periodePer.get(id);
      const k = akhirPer.get(id);
      const info = (s || k)!;
      const debitNormal = isDebitNormalCoa({ tipe: info.coa_tipe, normal_balance: info.coa_normal_balance });
      const debit = s ? n(s.total_debit) : 0;
      const kredit = s ? n(s.total_kredit) : 0;
      const netDebitAkhir = k ? n(k.total_debit) - n(k.total_kredit) : 0;
      const saldoAkhir = debitNormal ? netDebitAkhir : -netDebitAkhir;
      const mutasi = debitNormal ? debit - kredit : kredit - debit;
      return {
        coa_id:         info.coa_id,
        coa_kode:       info.coa_kode,
        coa_nama:       info.coa_nama,
        coa_tipe:       info.coa_tipe,
        normal_balance: debitNormal ? 'debit' as const : 'kredit' as const,
        saldo_awal:     kumulatif ? sen(saldoAkhir - mutasi) : null,
        debit,
        kredit,
        saldo_akhir:    kumulatif ? sen(saldoAkhir) : null,
      };
    })
    // Akun bermutasi di periode, atau bersaldo di akhir periode
    .filter(r => r.debit !== 0 || r.kredit !== 0 || (r.saldo_akhir !== null && Math.abs(r.saldo_akhir) >= 0.005))
    .sort((a, b) => a.coa_kode.localeCompare(b.coa_kode));

  const totalDebit  = rows.reduce((s, r) => s + r.debit,  0);
  const totalKredit = rows.reduce((s, r) => s + r.kredit, 0);
  const selisih     = totalDebit - totalKredit;

  return {
    period,
    rows,
    totalDebit,
    totalKredit,
    selisih,
    balanced: Math.abs(selisih) < 0.01,
  };
}

// ── General Ledger (per-COA drill-down) ──────────────────────────────────────

type GLRawLine = {
  tanggal:     string;
  nomor_je:    string;
  debit:       number | string;
  kredit:      number | string;
  keterangan:  string | null;
  memo?:       string | null;
  source_type: string | null;
  source_id:   string | null;
  je_id:       string;
};

export function buildGeneralLedger(
  coa: { id: string; kode: string; nama: string; tipe: string; normal_balance?: string | null },
  period: Period,
  saldo_awal: number,
  lines: GLRawLine[],
): GeneralLedgerReport {
  // Saldo naik di sisi normal akun (normal_balance; Prive = debit walau ekuitas)
  const isDebitNormal = isDebitNormalCoa(coa);

  let running = saldo_awal;
  let total_debit  = 0;
  let total_kredit = 0;

  const transaksi: GLLine[] = lines.map(l => {
    const d = n(l.debit);
    const k = n(l.kredit);
    total_debit  += d;
    total_kredit += k;
    running += isDebitNormal ? (d - k) : (k - d);
    return {
      tanggal:       l.tanggal,
      nomor_je:      l.nomor_je,
      debit:         d,
      kredit:        k,
      // Keterangan baris sering kosong (jurnal otomatis) — memo jurnalnya yang menjelaskan.
      keterangan:    l.keterangan || l.memo || null,
      memo:          l.memo ?? null,
      saldo_running: running,
      source_type:   l.source_type,
      source_id:     l.source_id,
      je_id:         l.je_id,
    };
  });

  return {
    coa,
    period,
    saldo_awal,
    transaksi,
    saldo_akhir: running,
    total_debit,
    total_kredit,
  };
}

// ── Inventory Reconciliation ─────────────────────────────────────────────────

export type MaterialRow = {
  id:         string;
  nama:       string;
  unit:       string | null;
  stok_qty:   number | string;
  harga_beli: number | string | null;
  avg_cost:   number | string | null;
};

// Allocation map: material_id → net journal amount allocated to that material
// via purchase journal (debit 1-1300) minus COGS journal (credit 1-1300)
export type AllocationMap = Map<string, number>;

export function buildInventoryReconciliation(
  asOf:                    string,
  journalPersediaanBalance: number,
  materials:               MaterialRow[],
  allocation:              AllocationMap,
): InventoryReconciliationReport {
  let operationalValuation = 0;
  const details: InventoryMaterialDetail[] = [];

  for (const mat of materials) {
    const stok        = n(mat.stok_qty);
    const hargaBeli   = n(mat.harga_beli);
    const avgCost     = n(mat.avg_cost);
    // Valuasi pakai avg_cost (harga beli AKTUAL rata-rata dari GR Pengadaan) — sama seperti
    // sumber COGS di orders-core-handler.js / buildOrderPL — bukan harga_beli (acuan quoting
    // yang boleh sengaja beda dari harga riil). Fallback ke harga_beli kalau material belum
    // pernah di-GR sejak fitur avg_cost ada, supaya reconciliation tetap nangkep error
    // sungguhan, bukan noise dari gap acuan-vs-aktual yang memang disengaja.
    const costBasis   = avgCost || hargaBeli;
    const opVal       = stok * costBasis;
    const allocated   = allocation.get(mat.id) ?? 0;
    const variance    = opVal - allocated;
    const varPct      = Math.abs(allocated) > 0.001
      ? (variance / Math.abs(allocated)) * 100
      : (Math.abs(opVal) > 0.001 ? null : 0);

    let notes: string | null = null;
    if (allocated === 0 && opVal > 0) {
      notes = 'Stok tercatat tapi tidak ada alokasi jurnal 1-1300 untuk material ini';
    } else if (allocated > 0 && opVal === 0 && stok === 0) {
      notes = 'Ada alokasi jurnal tapi stok = 0 (habis terpakai atau stok tidak terupdate)';
    } else if (allocated > 0 && !avgCost && mat.harga_beli === null) {
      notes = 'avg_cost dan harga_beli tidak diset — operational value dihitung 0';
    }

    operationalValuation += opVal;

    details.push({
      material_id:        mat.id,
      nama:               mat.nama,
      unit:               mat.unit,
      stok_qty:           stok,
      harga_beli:         hargaBeli,
      avg_cost:           avgCost,
      operational_value:  opVal,
      journal_allocated:  allocated,
      variance,
      variance_pct:       varPct !== null ? parseFloat(varPct.toFixed(2)) : null,
      notes,
    });
  }

  const totalVariance = operationalValuation - journalPersediaanBalance;
  const totalVarPct   = Math.abs(journalPersediaanBalance) > 0.001
    ? (totalVariance / Math.abs(journalPersediaanBalance)) * 100
    : null;

  // Status thresholds
  let status: 'ok' | 'warning' | 'critical' = 'ok';
  const absTotalPct = totalVarPct !== null ? Math.abs(totalVarPct) : 0;
  const anyGt10 = details.some(d => d.variance_pct !== null && Math.abs(d.variance_pct) > 10);
  const anyGt5  = details.some(d => d.variance_pct !== null && Math.abs(d.variance_pct) > 5);

  if (absTotalPct > 5 || anyGt10) {
    status = 'critical';
  } else if (absTotalPct > 1 || anyGt5) {
    status = 'warning';
  }

  const summary = {
    total_materials:   details.length,
    perfect_match:     details.filter(d => Math.abs(d.variance_pct ?? 1) < 0.01).length,
    variance_gt_5pct:  details.filter(d => d.variance_pct !== null && Math.abs(d.variance_pct) > 5).length,
    variance_gt_10pct: details.filter(d => d.variance_pct !== null && Math.abs(d.variance_pct) > 10).length,
  };

  return {
    as_of:                      asOf,
    journal_persediaan_balance:  journalPersediaanBalance,
    operational_valuation:       parseFloat(operationalValuation.toFixed(2)),
    variance:                    parseFloat(totalVariance.toFixed(2)),
    variance_pct:                totalVarPct !== null ? parseFloat(totalVarPct.toFixed(2)) : null,
    status,
    detail_by_material:          details,
    summary,
  };
}

// ── PL Comparative ────────────────────────────────────────────────────────────

function makeComparativeItem(p1: number, p2: number): ComparativeItem {
  const variance     = p2 - p1;
  const variance_pct = Math.abs(p1) > 0.001 ? (variance / Math.abs(p1)) * 100 : null;
  return { period1: p1, period2: p2, variance, variance_pct };
}

/** "2026-09" → "September 2026" */
export function labelBulan(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  return MONTHS_ID[m - 1] ? `${MONTHS_ID[m - 1]} ${y}` : ym;
}

const URUT_KELOMPOK: Record<PLComparativeRow['kelompok'], number> = { pendapatan: 0, hpp: 1, beban: 2 };

/** Gabungan akun pendapatan/beban kedua periode, per kelompok laba rugi, urut kode. */
function comparativeRows(pl1: PLAggregate, pl2: PLAggregate): PLComparativeRow[] {
  const akun = new Map<string, { nama: string; kelompok: PLComparativeRow['kelompok']; p1: number; p2: number }>();
  const tambah = (rows: Array<{ kode: string; nama: string; nilai: number }> | undefined, sisi: 'p1' | 'p2', pendapatan: boolean) => {
    for (const r of rows || []) {
      const kelompok = pendapatan ? 'pendapatan' : (r.kode === '5-1001' || r.kode === '5-1002' ? 'hpp' : 'beban');
      const cur = akun.get(r.kode) || { nama: r.nama, kelompok, p1: 0, p2: 0 };
      cur[sisi] += r.nilai;
      akun.set(r.kode, cur);
    }
  };
  tambah(pl1.pendapatanBreakdown, 'p1', true);
  tambah(pl2.pendapatanBreakdown, 'p2', true);
  tambah(pl1.bebanBreakdown, 'p1', false);
  tambah(pl2.bebanBreakdown, 'p2', false);
  return [...akun.entries()]
    .map(([kode, a]) => ({ kode, nama: a.nama, kelompok: a.kelompok, ...makeComparativeItem(a.p1, a.p2) }))
    .sort((a, b) => URUT_KELOMPOK[a.kelompok] - URUT_KELOMPOK[b.kelompok] || a.kode.localeCompare(b.kode));
}

export function buildPLComparative(
  period1: string,
  period2: string,
  pl1: PLAggregate,
  pl2: PLAggregate,
  adaData: { period1: boolean; period2: boolean } = { period1: true, period2: true },
): PLComparativeReport {
  const margin1 = pl1.pendapatan > 0 ? (pl1.labaBersih / pl1.pendapatan) * 100 : 0;
  const margin2 = pl2.pendapatan > 0 ? (pl2.labaBersih / pl2.pendapatan) * 100 : 0;

  return {
    period1,
    period2,
    label1:      labelBulan(period1),
    label2:      labelBulan(period2),
    revenue:     makeComparativeItem(pl1.pendapatan,  pl2.pendapatan),
    hpp:         makeComparativeItem(pl1.bebanHPP,    pl2.bebanHPP),
    laba_kotor:  makeComparativeItem(pl1.pendapatan - pl1.bebanHPP, pl2.pendapatan - pl2.bebanHPP),
    beban:       makeComparativeItem(pl1.bebanLain,   pl2.bebanLain),
    laba_bersih: makeComparativeItem(pl1.labaBersih,  pl2.labaBersih),
    margin_pct:  { period1: margin1, period2: margin2 },
    rows:        comparativeRows(pl1, pl2),
    ada_data:    adaData,
  };
}
