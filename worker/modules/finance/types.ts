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
}

export interface MaterialCostRow {
  id: string;
  harga_beli: number | string | null;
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
  coa_kode:  string;
  coa_nama:  string;
  coa_tipe:  string;
  debit:     number;
  kredit:    number;
}

export interface TrialBalanceReport {
  period:      Period;
  rows:        TrialBalanceRow[];
  totalDebit:  number;
  totalKredit: number;
  selisih:     number;
  balanced:    boolean;
}
