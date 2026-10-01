import type { Period, SbFetch } from './types.js';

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

// Management reporting only: preserve source journals and perpetual-inventory books.
export function buildSalesExpensesReport(period: Period, journals: ScreeningJournal[]) {
  const accounts = new Map<string, ReportAccount>();
  const transactions = [];
  let excludedHpp = 0;
  for (const journal of journals) {
    if (journal.source_type === 'closing' || journal.source_type === 'opening_balance') continue;
    const cashPurchase = journal.source_type === 'purchase'
      && journal.journal_lines.some(line => line.chart_of_accounts?.kode.startsWith('1-11')
        && amount(line.debit) !== amount(line.kredit));
    for (const line of journal.journal_lines) {
      const debit = amount(line.debit), kredit = amount(line.kredit);
      if (debit === 0 && kredit === 0) continue;
      const coa = line.chart_of_accounts;
      if (!coa) throw new Error(`Akun sumber jurnal ${journal.nomor} tidak ditemukan`);
      if (coa.is_header) throw new Error(`Jurnal ${journal.nomor} memakai akun header`);
      if (coa.kode === '5-1001') { excludedHpp += debit - kredit; continue; }
      const materialPurchase = cashPurchase && coa.kode === '1-1300';
      if (coa.tipe !== 'revenue' && coa.tipe !== 'expense' && !materialPurchase) continue;
      const material = materialPurchase || ['5-1002', '5-2004'].includes(coa.kode);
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
    scope: { pembelianBahanBaku: 'tunai', hpp: 'dikecualikan', stok: 'tidak digunakan' },
  };
}

export async function fetchSalesExpensesReport(sbFetch: SbFetch, env: unknown, period: Period) {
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
  return buildSalesExpensesReport(period, journals);
}
