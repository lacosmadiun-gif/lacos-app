/**
 * Gaji, kasbon, dan hutang gaji di jurnal Keuangan (2026-10-10).
 *
 * Memo dan keterangan jurnal terbaca oleh setiap akun yang login (Mutasi Kas,
 * Jurnal, Buku Besar, ekspor Excel). Gaji yang dicatat lewat Kas Keluar dulu
 * menulis nama penerima di situ. Jurnal yang menyentuh AKUN_GAJI karena itu:
 *
 *   - hanya boleh ditulis/dihapus pemegang izin payroll (`hr:payroll_process`,
 *     eksak — izin modul `keuangan` saja TIDAK cukup);
 *   - memonya diganti MEMO_GAJI dan keterangan barisnya dikosongkan;
 *   - teks aslinya (untuk siapa, periode apa) disimpan di
 *     `payroll_manual_entries`, yang hanya dibaca lewat GET /hr/payroll/manual
 *     dengan izin `hr:payroll_view`.
 *
 * Upah harian/borongan (5-2001, 5-2002) sengaja TIDAK termasuk — tetap di
 * Keuangan (keputusan pemilik). Jurnal payroll & kasbon dari modul HR sendiri
 * sudah bermemo generik dan rinciannya ada di tabel HR-nya.
 */
import { asArray, hrCaps, isUuid, sbErrorMessage } from './hr-common.js';

export const AKUN_GAJI = ['5-4001', '1-1500', '2-1004'];
export const MEMO_GAJI = 'Gaji karyawan — rincian di HR';
export const PESAN_IZIN_GAJI = 'Gaji, kasbon, dan hutang gaji hanya bisa dicatat pemegang izin payroll (HR → Payroll)';
export const PESAN_KETERANGAN_GAJI = 'Tulis untuk siapa / periode gaji ini di keterangan — disimpan di HR, tidak di jurnal';

export const isAkunGaji = (kode) => AKUN_GAJI.includes(String(kode ?? '').trim());
export const bolehAkunGaji = (user) => hrCaps(user).payrollProcess;
export const pembuat = (user) => (isUuid(user?.userId) ? user.userId : null);

/** coa_id → kode. null = gagal membaca (pemanggil menolak: jangan meloloskan tanpa tahu). */
export async function kodeAkunById(sbFetch, env, ids) {
  const unik = [...new Set(ids.filter(isUuid))];
  if (!unik.length) return new Map();
  const res = await sbFetch(env, `/chart_of_accounts?id=in.(${unik.join(',')})&select=id,kode`);
  if (!res.ok) return null;
  return new Map(asArray(res.data).map(c => [c.id, c.kode]));
}

/** Kode akun gaji yang disentuh satu jurnal. null = gagal membaca. */
export async function akunGajiDiJurnal(sbFetch, env, jeId) {
  const res = await sbFetch(env, `/journal_lines?journal_entry_id=eq.${jeId}&select=coa_id,chart_of_accounts(kode)`);
  if (!res.ok) return null;
  return asArray(res.data).map(l => l.chart_of_accounts?.kode).filter(isAkunGaji);
}

/**
 * Rincian per akun gaji dari baris jurnal yang SUDAH dibulatkan:
 * nominal = debit − kredit di akun itu (gaji dibayar +, dikembalikan −).
 */
export function rincianDariBaris(baris, kodeOf, dasar) {
  const perAkun = new Map();
  for (const l of baris) {
    const kode = kodeOf(l);
    if (!isAkunGaji(kode)) continue;
    perAkun.set(kode, (perAkun.get(kode) || 0) + (Number(l.debit) || 0) - (Number(l.kredit) || 0));
  }
  return [...perAkun].filter(([, nominal]) => nominal !== 0)
    .map(([coa_kode, nominal]) => ({ ...dasar, coa_kode, nominal }));
}

/** Simpan rincian; gagal → lempar Error (pemanggil membatalkan jurnalnya). */
export async function simpanRincianGaji(sbFetch, env, rows) {
  if (!rows.length) return [];
  const res = await sbFetch(env, '/payroll_manual_entries', { method: 'POST', body: JSON.stringify(rows) });
  if (!res.ok) throw new Error(sbErrorMessage(res, 'Gagal menyimpan rincian gaji di HR'));
  return asArray(res.data);
}

/**
 * Jurnal sudah masuk tapi rinciannya gagal tersimpan → batalkan jurnalnya.
 * Membiarkannya berarti pengeluaran bermemo generik tanpa catatan untuk siapa.
 */
export async function batalkanJurnalGaji(sbFetch, env, jeId, sebab) {
  const res = await sbFetch(env, `/journal_entries?id=eq.${jeId}`, { method: 'DELETE' });
  return res.ok
    ? `Rincian gaji gagal disimpan di HR — pencatatan dibatalkan (${sebab})`
    : `Rincian gaji gagal disimpan di HR dan jurnalnya gagal dibatalkan — hapus jurnal ${jeId} dari menu Jurnal (${sebab})`;
}
