// ── Core primitives ──────────────────────────────────────────────────────────

export interface Period {
  from: string; // YYYY-MM-DD
  to: string;   // YYYY-MM-DD
}

export interface SbResult {
  ok: boolean;
  data: unknown;
  status?: number;
}

export type SbFetch = (
  env: unknown,
  path: string,
  opts?: { method?: string; body?: string; headers?: Record<string, string> },
) => Promise<SbResult>;

export type OkFn  = (data: unknown, origin: string) => Response;
export type ErrFn = (msg: string, status: number, origin: string) => Response;

// ── Ledger entries ────────────────────────────────────────────────────────────

export interface InflowEntry {
  id: string;
  tanggal: string;
  nominal: number | string;
  keterangan: string;
  account_id: string | null;
  ref_id: string | null;
}

export interface OutflowEntry {
  id: string;
  tanggal: string;
  nominal: number | string;
  keterangan: string;
  kategori: string | null;
  account_id: string | null;
  ref_id: string | null;
}

export type TaggedInflow  = InflowEntry  & { tipe: 'inflow' };
export type TaggedOutflow = OutflowEntry & { tipe: 'outflow' };

// ── Accounts ──────────────────────────────────────────────────────────────────

export interface Account {
  id: string;
  nama: string;
  tipe: string;
  saldo_awal: number | string;
  created_at: string;
  saldo?: number; // computed
}

export interface AccountTransfer {
  id: string;
  from_account_id: string | null;
  to_account_id: string | null;
  nominal: number | string;
  tanggal: string;
  keterangan: string | null;
  created_at: string;
}

// ── P&L Aggregate ────────────────────────────────────────────────────────────

export interface PLAggregate {
  period: Period;
  pendapatan: number;
  bebanHPP: number;
  bebanLain: number;
  totalBeban: number;
  labaBersih: number;
  entries: {
    inflow:  TaggedInflow[];
    outflow: TaggedOutflow[];
  };
  bebanBreakdown?: Array<{ kode: string; nama: string; nilai: number }>;
  pendapatanBreakdown?: Array<{ kode: string; nama: string; nilai: number }>;
}

// ── P&L Per Order ─────────────────────────────────────────────────────────────

export interface OrderItemRow {
  order_id: string;
  ref_id?: string | null;
  material_id?: string | null;
  qty: number | string;
  satuan?: string | null;
  harga_satuan: number | string;
  hpp:  number | string | null;
  h:    number | string | null;
  tipe: string;
  // Mixed jasa model fields (from products join via ref_id)
  is_service?:    boolean | null;
  service_type?:  string  | null;
}

export interface MaterialCostRow {
  id: string;
  nama?: string | null;   // resep produk lama tanpa mat_id dicocokkan lewat nama
  jenis?: string | null;
  harga_beli: number | string | null;
  avg_cost?: number | string | null;
  unit?: string | null;
  vol_1?: number | string | null;
  unit_1?: string | null;
  vol_2?: number | string | null;
  unit_2?: string | null;
}

export interface PLOrder {
  orderId: string;
  nomorOrder: string;
  customerNama: string;
  tanggalSelesai: string | null;
  pendapatan: number;
  hpp: number;
  labaKotor: number;
  marginPct: number;
}

export interface PLPerOrderReport {
  period: Period;
  orders: PLOrder[];
  totalPendapatan: number;
  totalHpp: number;
  totalLabaKotor: number;
  avgMarginPct: number;
}

// ── Cash Flow ─────────────────────────────────────────────────────────────────

export interface CashFlowMonth {
  period: string;       // YYYY-MM
  label: string;        // "Mei 2026"
  inflow: number;
  outflow: number;
  net: number;
  runningBalance: number;
}

export interface CashFlowReport {
  from: string;
  to: string;
  months: CashFlowMonth[];
  totalInflow: number;
  totalOutflow: number;
  totalNet: number;
}

// ── Neraca ────────────────────────────────────────────────────────────────────

export interface AkunSaldo {
  id: string;
  nama: string;
  tipe: string;
  saldo_awal: number;
  saldo: number;
}

export interface NeracaReport {
  tanggal: string;
  aset: {
    kas: number;
    akunKas: AkunSaldo[];
    piutangUsaha: number;
    persediaan: number;
    totalAset: number;
  };
  liabilitas: {
    hutangDagang: number;
    totalLiabilitas: number;
  };
  ekuitas: {
    modal: number;
    totalEkuitas: number;
  };
}

// ── Neraca from journal COA ───────────────────────────────────────────────────

export interface NeracaLineItem {
  kode:  string;
  nama:  string;
  saldo: number;
}

export interface NeracaCoaReport {
  tanggal:                  string;
  aset:                     NeracaLineItem[];
  liabilitas:               NeracaLineItem[];
  ekuitas:                  NeracaLineItem[];
  laba_periode:             number;
  total_aset:               number;
  total_liabilitas:         number;
  total_ekuitas:            number;
  total_liabilitas_ekuitas: number;
  selisih:                  number;
}

// ── Trial Balance ─────────────────────────────────────────────────────────────

export interface TrialBalanceRow {
  coa_id:          string;
  coa_kode:        string;
  coa_nama:        string;
  coa_tipe:        string;
  normal_balance:  'debit' | 'kredit';
  /** Saldo kumulatif sebelum periode, positif = sisi normal */
  saldo_awal:      number | null;
  /** Mutasi periode */
  debit:           number;
  kredit:          number;
  /** Saldo kumulatif s/d akhir periode, positif = sisi normal */
  saldo_akhir:     number | null;
}

export interface TrialBalanceReport {
  period:      Period;
  rows:        TrialBalanceRow[];
  totalDebit:  number;
  totalKredit: number;
  selisih:     number;
  balanced:    boolean;
}

// ── Closed Periods ────────────────────────────────────────────────────────────

export interface ClosedPeriod {
  id:           string;
  period_start: string; // YYYY-MM-DD
  period_end:   string; // YYYY-MM-DD
  closed_at:    string;
  closed_by:    string | null;
  je_id:        string | null;
}

export interface ClosePeriodResult {
  closed_period: ClosedPeriod;
  closing_je_id: string;
  net_income:    number;
}

// ── General Ledger ────────────────────────────────────────────────────────────

export interface GLLine {
  tanggal:        string;
  nomor_je:       string;
  debit:          number;
  kredit:         number;
  /** Keterangan baris jurnal; kosong → memo jurnalnya */
  keterangan:     string | null;
  memo:           string | null;
  saldo_running:  number;
  source_type:    string | null;
  source_id:      string | null;
  je_id:          string | null;
}

export interface GeneralLedgerReport {
  coa:           { id: string; kode: string; nama: string; tipe: string; normal_balance?: string | null };
  period:        Period;
  saldo_awal:    number;
  transaksi:     GLLine[];
  saldo_akhir:   number;
  total_debit:   number;
  total_kredit:  number;
}

/** GET /finance/general-ledger?all=1 — semua akun yang punya saldo awal atau mutasi */
export interface GeneralLedgerAllReport {
  period:        Period;
  accounts:      GeneralLedgerReport[];
  total_debit:   number;
  total_kredit:  number;
}

// ── Inventory Reconciliation ─────────────────────────────────────────────────

export interface InventoryMaterialDetail {
  material_id:         string;
  nama:                string;
  unit:                string | null;
  stok_qty:            number;
  harga_beli:          number;
  avg_cost:            number;
  operational_value:   number;
  journal_allocated:   number;
  variance:            number;
  variance_pct:        number | null;
  notes:               string | null;
}

export interface InventoryReconciliationReport {
  as_of:                       string;
  journal_persediaan_balance:  number;
  operational_valuation:       number;
  variance:                    number;
  variance_pct:                number | null;
  status:                      'ok' | 'warning' | 'critical';
  detail_by_material:          InventoryMaterialDetail[];
  summary: {
    total_materials:     number;
    perfect_match:       number;
    variance_gt_5pct:    number;
    variance_gt_10pct:   number;
  };
}

// ── PL Comparative ────────────────────────────────────────────────────────────

export interface ComparativeItem {
  period1:       number;
  period2:       number;
  variance:      number;
  variance_pct:  number | null;
}

export interface PLComparativeRow extends ComparativeItem {
  kode:      string;
  nama:      string;
  kelompok:  'pendapatan' | 'hpp' | 'beban';
}

export interface PLComparativeReport {
  period1:       string; // YYYY-MM
  period2:       string; // YYYY-MM
  label1:        string; // "September 2026"
  label2:        string;
  revenue:       ComparativeItem;
  hpp:           ComparativeItem;
  laba_kotor:    ComparativeItem;
  beban:         ComparativeItem;
  laba_bersih:   ComparativeItem;
  margin_pct:    { period1: number; period2: number };
  /** Rincian per akun pendapatan/beban, gabungan akun kedua bulan */
  rows:          PLComparativeRow[];
  /** Ada jurnal (selain closing) di bulan itu — data keuangan dimulai Agustus 2026 */
  ada_data:      { period1: boolean; period2: boolean };
}
