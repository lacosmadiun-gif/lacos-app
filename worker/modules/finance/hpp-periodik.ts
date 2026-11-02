/**
 * Pengaturan & laporan metode HPP periodik — docs/HPP_PERIODIK_PLAN.md §5.5.
 *
 *   GET/PUT /finance/settings/hpp   saklar metode
 *   GET     /finance/material-ratio rasio biaya bahan aktual (opname) ÷ HPP resep
 *   close-period                    penjaga: bulan periodik wajib punya opname
 */
import { getHppMethod } from '../hpp-method.js';
import { sbFetchAll } from '../hr-common.js';
import type { SbFetch } from './types.js';

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export function hariSebelum(tanggal: string): string {
  const d = new Date(`${tanggal}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

type Hasil<T> = { ok: true; data: T } | { ok: false; status: number; error: string };

export async function bacaPengaturanHpp(sbFetch: SbFetch, env: unknown) {
  const metode = await getHppMethod(sbFetch, env);
  const { data } = await sbFetch(env, '/stock_counts?status=eq.posted&select=period_end,mode&order=period_end.desc&limit=1');
  return { ...metode, opname_terakhir: Array.isArray(data) && data[0] ? data[0] : null };
}

/**
 * Mulai periodik hanya boleh sehari sesudah opname terposting: hitungan itulah
 * saldo awal persediaan. Tanpa itu bulan pertama ikut menelan seluruh selisih
 * persediaan masa lalu sebagai HPP. Kembali ke perpetual selalu boleh (rollback).
 */
export async function simpanPengaturanHpp(
  sbFetch: SbFetch, env: unknown, body: { method?: string; since?: string },
): Promise<Hasil<Awaited<ReturnType<typeof bacaPengaturanHpp>>>> {
  if (body?.method !== 'periodic' && body?.method !== 'perpetual') {
    return { ok: false, status: 400, error: 'Metode harus "periodic" atau "perpetual"' };
  }
  // Metode beban (bahan dibebankan saat dibeli, buku baru 1 Nov 2026) dipasang lewat database
  // bersama saldo awal tanpa persediaan. Beralih dari sini tanpa saldo awal persediaan membuat
  // HPP berikutnya mengkredit 1-1300 yang 0 — jadi tidak dari aplikasi.
  const sekarang = await getHppMethod(sbFetch, env);
  if (sekarang.method === 'beban') {
    return { ok: false, status: 422, error: `Metode bahan = dibebankan saat dibeli (sejak ${sekarang.since}). Mengubahnya butuh saldo awal persediaan — dilakukan lewat database, bukan dari aplikasi.` };
  }
  let patch: Record<string, unknown> = { hpp_method: 'perpetual' };
  if (body.method === 'periodic') {
    const since = String(body.since || '');
    if (!ISO.test(since)) return { ok: false, status: 400, error: 'Tanggal mulai wajib (YYYY-MM-DD)' };
    const opnameAwal = hariSebelum(since);
    const { data: sc } = await sbFetch(env, `/stock_counts?status=eq.posted&period_end=eq.${opnameAwal}&select=id&limit=1`);
    if (!Array.isArray(sc) || !sc.length) {
      return { ok: false, status: 422, error: `Metode periodik mulai ${since} butuh opname terposting per ${opnameAwal} — hitungan itu menjadi saldo awal persediaan` };
    }
    const { data: cp } = await sbFetch(env, `/closed_periods?period_end=gte.${since}&select=period_end&limit=1`);
    if (Array.isArray(cp) && cp.length) {
      return { ok: false, status: 422, error: `Sudah ada periode tertutup sesudah ${since}` };
    }
    patch = { hpp_method: 'periodic', hpp_periodic_since: since };
  }
  const { ok } = await sbFetch(env, '/settings?id=eq.1', { method: 'PATCH', body: JSON.stringify(patch) });
  if (!ok) return { ok: false, status: 500, error: 'Gagal menyimpan metode HPP' };
  return { ok: true, data: await bacaPengaturanHpp(sbFetch, env) };
}

/**
 * Penjaga tutup periode. Di bulan periodik, HPP bahan baru ada setelah opname
 * diposting — menutup periode tanpa opname membuat biaya bahannya 0 dan
 * tertumpuk ke opname berikutnya. Boleh, tapi harus disengaja dan tercatat.
 */
export async function cekOpnameTutupPeriode(
  sbFetch: SbFetch, env: unknown, periodStart: string, periodEnd: string, tanpaOpname: boolean,
): Promise<Hasil<{ catatan: string | null }>> {
  const metode = await getHppMethod(sbFetch, env);
  if (metode.method !== 'periodic' || !metode.since || periodEnd < metode.since) return { ok: true, data: { catatan: null } };
  const { ok, data } = await sbFetch(env,
    `/stock_counts?status=eq.posted&period_end=gte.${periodStart}&period_end=lte.${periodEnd}&select=id&limit=1`);
  if (!ok) return { ok: false, status: 500, error: 'Gagal memeriksa opname' };
  if (Array.isArray(data) && data.length) return { ok: true, data: { catatan: null } };
  if (!tanpaOpname) {
    return {
      ok: false, status: 422,
      error: `Belum ada opname terposting untuk ${periodStart} s/d ${periodEnd}. Metode periodik menghitung biaya bahan dari opname — posting opname dulu, atau tutup tanpa opname (biaya bahan periode ini tertunda ke opname berikutnya).`,
    };
  }
  return { ok: true, data: { catatan: 'Ditutup tanpa opname — biaya bahan periode ini tertunda ke opname berikutnya' } };
}

type BarisJurnal = {
  debit: number | string; kredit: number | string;
  chart_of_accounts: { kode: string } | null;
  journal_entries: { tanggal: string; source_type: string } | null;
};

/**
 * Rasio bahan per bulan: biaya bahan AKTUAL ÷ HPP RESEP (anggaran kalkulator).
 *
 * - anggaran : Σ orders.hpp_anggaran menurut tanggal bahan dipotong stok
 * - aktual   : 5-1001 + 5-1002 bulan itu — hanya bermakna untuk bulan yang
 *              sudah punya opname rutin terposting (sebelum itu 5-1001 adalah
 *              HPP resep sendiri, rasionya pasti ~1)
 * - vendor   : 5-2004 jasa/cetak subkon, ditampilkan terpisah — resep kalkulator
 *              tidak memuatnya secara konsisten
 * Rasio 1,25 berarti lapangan memakai bahan 25% lebih banyak dari yang dihitung
 * kalkulator: margin di harga jual sebenarnya lebih tipis dari yang terlihat.
 */
export async function rasioBahan(sbFetch: SbFetch, env: unknown, from: string, to: string) {
  const [orders, lines, opname] = await Promise.all([
    sbFetchAll(sbFetch, env,
      `/orders?hpp_anggaran_tanggal=gte.${from}&hpp_anggaran_tanggal=lte.${to}&select=id,hpp_anggaran,hpp_anggaran_tanggal&order=id.asc`),
    sbFetchAll(sbFetch, env,
      '/journal_lines?select=debit,kredit,chart_of_accounts!inner(kode),journal_entries!inner(tanggal,source_type)'
      + '&chart_of_accounts.kode=in.(5-1001,5-1002,5-2004)'
      + `&journal_entries.tanggal=gte.${from}&journal_entries.tanggal=lte.${to}`
      + '&journal_entries.source_type=not.in.(closing,opening_balance)&order=id.asc'),
    sbFetch(env, `/stock_counts?status=eq.posted&mode=eq.rutin&period_end=gte.${from}&period_end=lte.${to}&select=period_end`),
  ]);
  if (!orders.ok || !lines.ok || !opname.ok) throw new Error('Gagal memuat data rasio bahan');

  const bulan = new Map<string, { bulan: string; anggaran: number; aktual: number; vendor: number; order: number; opname: boolean }>();
  const ambil = (b: string) => {
    if (!bulan.has(b)) bulan.set(b, { bulan: b, anggaran: 0, aktual: 0, vendor: 0, order: 0, opname: false });
    return bulan.get(b)!;
  };
  for (const o of orders.data as Array<{ hpp_anggaran: number | string | null; hpp_anggaran_tanggal: string }>) {
    const b = ambil(String(o.hpp_anggaran_tanggal).slice(0, 7));
    b.anggaran += Number(o.hpp_anggaran) || 0;
    b.order++;
  }
  for (const l of lines.data as BarisJurnal[]) {
    const kode = l.chart_of_accounts?.kode;
    const tgl = l.journal_entries?.tanggal;
    if (!kode || !tgl) continue;
    const net = (Number(l.debit) || 0) - (Number(l.kredit) || 0);
    const b = ambil(String(tgl).slice(0, 7));
    if (kode === '5-2004') b.vendor += net; else b.aktual += net;
  }
  for (const c of (Array.isArray(opname.data) ? opname.data : []) as Array<{ period_end: string }>) {
    ambil(String(c.period_end).slice(0, 7)).opname = true;
  }
  return [...bulan.values()]
    .sort((a, b) => a.bulan.localeCompare(b.bulan))
    .map(b => ({
      ...b,
      anggaran: Math.round(b.anggaran), aktual: Math.round(b.aktual), vendor: Math.round(b.vendor),
      rasio: b.opname && b.anggaran > 0 ? Math.round((b.aktual / b.anggaran) * 100) / 100 : null,
    }));
}
