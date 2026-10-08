/**
 * Metode HPP bahan yang berlaku — docs/HPP_PERIODIK_PLAN.md.
 *
 * - perpetual: HPP dijurnal per order saat selesai, dari resep (perilaku lama).
 * - periodic : HPP bahan dijurnal sebulan sekali dari opname; order selesai
 *              hanya menyimpan HPP resep sebagai anggaran.
 *
 * Kolom `settings.hpp_method` lahir di migrasi 20261008160000. Selama migrasi itu
 * belum jalan, atau settings gagal dibaca, hasilnya 'perpetual' — sama dengan
 * perilaku sebelum fitur ini ada.
 */
export async function getHppMethod(sbFetch, env) {
  const { ok, data } = await sbFetch(env, '/settings?id=eq.1&select=hpp_method,hpp_periodic_since');
  const row = ok && Array.isArray(data) ? data[0] : null;
  if (row?.hpp_method === 'periodic' && row.hpp_periodic_since) {
    return { method: 'periodic', since: String(row.hpp_periodic_since).slice(0, 10) };
  }
  return { method: 'perpetual', since: null };
}

/** Apakah transaksi bertanggal `tanggal` (YYYY-MM-DD) sudah memakai metode periodik. */
export function isPeriodicOn(hpp, tanggal) {
  return hpp?.method === 'periodic' && !!hpp.since && String(tanggal).slice(0, 10) >= hpp.since;
}
