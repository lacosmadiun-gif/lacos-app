import type { Period, SbFetch } from './types.js';
import { getHppMethod } from '../hpp-method.js';

type Coa = { kode: string; nama: string; tipe: string; is_header: boolean };
type JournalLine = {
  id: string;
  debit: number | string;
  kredit: number | string;
  keterangan: string | null;
  chart_of_accounts: Coa | null;
};
export type ScreeningJournal = {
  id: string;
  nomor: string;
  tanggal: string;
  memo: string;
  source_type: string;
  source_id: string | null;
  journal_lines: JournalLine[];
};
type Group = 'Penjualan' | 'Expenses' | 'Nonpenjualan';
type ReportAccount = {
  kode: string;
  nama: string;
  kelompok: Group;
  debit: number;
  kredit: number;
  nilai: number;
  kodeSumber: string[];
};

function amount(value: number | string): number {
  const result = Number(value);
  if (!Number.isFinite(result)) throw new Error('Nominal jurnal tidak valid');
  return result;
}

export function validScreeningPeriod(period: Period): boolean {
  const validDate = (date: string) => /^\d{4}-\d{2}-\d{2}$/.test(date)
    && Number.isFinite(Date.parse(date))
    && new Date(date).toISOString().slice(0, 10) === date;
  return validDate(period.from) && validDate(period.to) && period.from <= period.to;
}

// HPP yang dihitung dari RESEP (per order) — bukan uang yang keluar. Dibuang.
const HPP_RESEP = new Set(['order_done', 'order_material_audit']);

export type SalesExpensesOptions = {
  /** Tanggal mulai metode periodik (settings.hpp_periodic_since), null = perpetual */
  periodicSince?: string | null;
  /** Bulan (YYYY-MM) periodik dalam periode laporan yang belum punya opname terposting */
  bulanTanpaOpname?: string[];
};

// Management reporting only: preserve source journals and perpetual-inventory books.
//
// Biaya bahan per jurnal, menurut tanggalnya:
// - sebelum metode periodik: pembelian bahan baku TUNAI (1-1300 di jurnal purchase
//   yang menggerakkan kas/bank) — dasar "masuk − keluar". HPP resep per order
//   (order_done / order_material_audit) dan penyesuaian opname dibuang.
// - sejak metode periodik: SELURUH 5-1001 — HPP opname, plus HPP per order yang
//   terlanjur dijurnal di hari-hari transisi (sudah mengurangi saldo yang dihitung
//   opname, jadi bersama-sama tetap = stok awal + pembelian − stok akhir).
//   Pembelian 1-1300 tidak dihitung lagi karena sudah tercakup di opname.
// Jurnal manual ke 5-1001 adalah belanja nyata (cetak stiker, box, print UV
// dibayar kas) dan DIHITUNG di kedua masa — dulu ikut terbuang bersama HPP resep.
export function buildSalesExpensesReport(period: Period, journals: ScreeningJournal[], opts: SalesExpensesOptions = {}) {
  const since = opts.periodicSince || null;
  const accounts = new Map<string, ReportAccount>();
  const transactions = [];
  let excludedHpp = 0;
  for (const journal of journals) {
    if (journal.source_type === 'closing' || journal.source_type === 'opening_balance') continue;
    const periodik = !!since && String(journal.tanggal).slice(0, 10) >= since;
    const cashPurchase = !periodik && journal.source_type === 'purchase'
      && journal.journal_lines.some(line => line.chart_of_accounts?.kode.startsWith('1-11')
        && amount(line.debit) !== amount(line.kredit));
    for (const line of journal.journal_lines) {
      const debit = amount(line.debit), kredit = amount(line.kredit);
      if (debit === 0 && kredit === 0) continue;
      const coa = line.chart_of_accounts;
      if (!coa) throw new Error(`Akun sumber jurnal ${journal.nomor} tidak ditemukan`);
      if (coa.is_header) throw new Error(`Jurnal ${journal.nomor} memakai akun header`);
      if (coa.kode === '5-1001' && !periodik
        && (HPP_RESEP.has(journal.source_type) || journal.source_type === 'stock_count')) {
        excludedHpp += debit - kredit;
        continue;
      }
      const materialPurchase = cashPurchase && coa.kode === '1-1300';
      if (coa.tipe !== 'revenue' && coa.tipe !== 'expense' && !materialPurchase) continue;
      const material = materialPurchase || ['5-1001', '5-1002', '5-2004'].includes(coa.kode);
      const kelompok: Group = material || coa.tipe === 'expense' ? 'Expenses'
        : coa.kode.startsWith('4-1') ? 'Penjualan' : 'Nonpenjualan';
      const kode = material ? 'BB-MAT' : coa.kode;
      const nama = material ? 'Bahan Baku dan Material' : coa.nama;
      const nilai = kelompok === 'Expenses' ? debit - kredit : kredit - debit;
      const account = accounts.get(kode) || {
        kode, nama, kelompok, debit: 0, kredit: 0, nilai: 0, kodeSumber: [],
      };
      account.debit += debit;
      account.kredit += kredit;
      account.nilai += nilai;
      if (!account.kodeSumber.includes(coa.kode)) account.kodeSumber.push(coa.kode);
      accounts.set(kode, account);
      transactions.push({
        id: line.id, journalId: journal.id, nomor: journal.nomor,
        tanggal: journal.tanggal, memo: journal.memo,
        keterangan: line.keterangan || journal.memo,
        sourceType: journal.source_type, sourceId: journal.source_id,
        kodeSumber: coa.kode, namaSumber: coa.nama,
        kode, nama, kelompok, debit, kredit, nilai,
      });
    }
  }
  const groupOrder: Record<Group, number> = { Penjualan: 0, Expenses: 1, Nonpenjualan: 2 };
  const rows = [...accounts.values()].sort((a, b) => groupOrder[a.kelompok] - groupOrder[b.kelompok]
    || (a.kode === 'BB-MAT' ? -1 : b.kode === 'BB-MAT' ? 1 : a.kode.localeCompare(b.kode)));
  const total = (group: Group) => rows.filter(row => row.kelompok === group)
    .reduce((sum, row) => sum + row.nilai, 0);
  const pendapatan = total('Penjualan'), totalBeban = total('Expenses');
  const nonpenjualan = total('Nonpenjualan');
  return {
    basis: 'sales-expenses' as const, period, pendapatan, totalBeban,
    labaBersih: pendapatan - totalBeban, nonpenjualan,
    hasilSetelahPenyesuaian: pendapatan - totalBeban + nonpenjualan,
    hppDikecualikan: excludedHpp,
    akun: rows, transaksi: transactions,
    scope: since
      ? { pembelianBahanBaku: `tunai sebelum ${since}`, hpp: `opname sejak ${since}`, stok: 'opname bulanan' }
      : { pembelianBahanBaku: 'tunai', hpp: 'dikecualikan', stok: 'tidak digunakan' },
    periodikSejak: since,
    // Biaya bahan bulan-bulan ini baru muncul setelah opname diposting; sampai
    // itu labanya terlihat lebih tinggi dari kenyataan.
    bulanTanpaOpname: opts.bulanTanpaOpname || [],
  };
}

/** Bulan (YYYY-MM) dalam [from, to] yang sudah memakai metode periodik. */
export function bulanPeriodik(period: Period, since: string | null): string[] {
  if (!since) return [];
  const mulai = (period.from > since ? period.from : since).slice(0, 7);
  const akhir = period.to.slice(0, 7);
  const out: string[] = [];
  let [y, m] = mulai.split('-').map(Number);
  for (;;) {
    const bulan = `${y}-${String(m).padStart(2, '0')}`;
    if (bulan > akhir) break;
    out.push(bulan);
    if (m === 12) { y++; m = 1; } else m++;
  }
  return out;
}

export async function fetchSalesExpensesReport(sbFetch: SbFetch, env: unknown, period: Period) {
  const hpp = await getHppMethod(sbFetch, env);
  const since: string | null = hpp.method === 'periodic' ? hpp.since : null;
  const perluOpname = bulanPeriodik(period, since);
  let bulanTanpaOpname: string[] = [];
  if (perluOpname.length) {
    const { ok, data } = await sbFetch(env,
      `/stock_counts?status=eq.posted&period_end=gte.${perluOpname[0]}-01&select=period_end`);
    if (!ok) throw new Error('Gagal memeriksa opname');
    const ada = new Set((Array.isArray(data) ? data : []).map((c: { period_end: string }) => String(c.period_end).slice(0, 7)));
    bulanTanpaOpname = perluOpname.filter(b => !ada.has(b));
  }
  const journals: ScreeningJournal[] = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const result = await sbFetch(env,
      `/journal_entries?tanggal=gte.${period.from}&tanggal=lte.${period.to}T23:59:59`
      + '&source_type=not.in.(closing,opening_balance)&order=tanggal.asc,id.asc'
      + '&select=id,nomor,tanggal,memo,source_type,source_id,'
      + 'journal_lines(id,debit,kredit,keterangan,chart_of_accounts(kode,nama,tipe,is_header))'
      + `&limit=${pageSize}&offset=${offset}`);
    if (!result.ok || !Array.isArray(result.data)) throw new Error('Gagal mengambil jurnal screening');
    journals.push(...result.data as ScreeningJournal[]);
    if (result.data.length < pageSize) break;
  }
  return buildSalesExpensesReport(period, journals, { periodicSince: since, bulanTanpaOpname });
}
