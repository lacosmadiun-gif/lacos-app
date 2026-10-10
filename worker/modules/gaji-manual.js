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
 *
 * Per karyawan (2026-10-10): penerima dipilih dari profil karyawan — wajib, kecuali
 * ditandai "penerima belum punya profil" (`tanpa_profil`, nama diketik seperti dulu).
 * Satu jurnal, satu baris rincian per karyawan (`employee_id`); baris lama ditautkan
 * atau dipecah lewat PUT /hr/payroll/manual/:id.
 */
import { asArray, hrCaps, isUuid, sbErrorMessage } from './hr-common.js';

export const AKUN_GAJI = ['5-4001', '1-1500', '2-1004'];
export const MEMO_GAJI = 'Gaji karyawan — rincian di HR';
export const PESAN_IZIN_GAJI = 'Gaji, kasbon, dan hutang gaji hanya bisa dicatat pemegang izin payroll (HR → Payroll)';
export const PESAN_KETERANGAN_GAJI = 'Tulis untuk siapa / periode gaji ini di keterangan — disimpan di HR, tidak di jurnal';
export const PESAN_PILIH_KARYAWAN = 'Pilih karyawan penerima gaji ini, atau centang "Penerima belum punya profil karyawan" lalu tulis namanya di keterangan (muat ulang halaman kalau pilihannya belum muncul)';
const MAKS_KARYAWAN = 100;

export const rupiah = (n) => `Rp${Math.round(Number(n) || 0).toLocaleString('id-ID')}`;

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

/**
 * Rincian per karyawan dari form (Kas Keluar/Masuk akun gaji; Tautkan/Pecah di HR → Gaji Manual).
 * Nominal bulat > 0 tanpa tanda (pemanggil menerapkan ±), karyawan tidak dobel, Σ = total, profil
 * ada. `bolehKosong` = employee_id null diterima (melepas tautan satu baris).
 * @returns {{ rows?: {employee_id: string|null, nominal: number}[], error?: string, status?: number }}
 */
export async function validasiRincianKaryawan(sbFetch, env, list, total, { bolehKosong = false } = {}) {
  if (!Array.isArray(list) || !list.length) return { error: 'Rincian karyawan kosong' };
  if (list.length > MAKS_KARYAWAN) return { error: `Maksimal ${MAKS_KARYAWAN} karyawan per catatan` };
  const rows = [];
  const seen = new Set();
  for (const r of list) {
    const raw = r?.employee_id ?? null;
    if (raw === null || raw === '') {
      if (!bolehKosong) return { error: 'Pilih karyawan di setiap baris' };
    } else if (!isUuid(raw)) {
      return { error: 'Pilih karyawan di setiap baris' };
    }
    const employeeId = raw ? String(raw).toLowerCase() : null;
    const key = employeeId || '';
    if (seen.has(key)) return { error: 'Karyawan yang sama dipilih dua kali — gabungkan nominalnya' };
    seen.add(key);
    const nominal = Number(r?.nominal);
    if (!Number.isInteger(nominal) || nominal <= 0) return { error: 'Nominal tiap karyawan harus bilangan bulat lebih dari 0' };
    rows.push({ employee_id: employeeId, nominal });
  }
  const sum = rows.reduce((acc, r) => acc + r.nominal, 0);
  if (sum !== Math.round(Number(total) || 0)) {
    return { error: `Jumlah per karyawan (${rupiah(sum)}) harus sama dengan nominal (${rupiah(total)})` };
  }
  const ids = rows.map(r => r.employee_id).filter(Boolean);
  if (ids.length) {
    const res = await sbFetch(env, `/employee_profiles?id=in.(${ids.join(',')})&select=id`);
    if (!res.ok) return { error: 'Gagal memeriksa profil karyawan — coba lagi', status: 503 };
    const ada = new Set(asArray(res.data).map(e => String(e.id).toLowerCase()));
    if (ids.some(id => !ada.has(id))) return { error: 'Profil karyawan tidak ditemukan — muat ulang halaman' };
  }
  return { rows };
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
