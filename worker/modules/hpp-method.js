/**
 * Metode HPP bahan yang berlaku — docs/HPP_PERIODIK_PLAN.md.
 *
 * - perpetual: HPP dijurnal per order saat selesai, dari resep (perilaku lama).
 * - periodic : HPP bahan dijurnal sebulan sekali dari opname; order selesai
 *              hanya menyimpan HPP resep sebagai anggaran.
 * - beban    : bahan baku DIBEBANKAN SAAT DIBELI (Dr 5-1002 Biaya Material), tanpa jurnal
 *              HPP per order dan tanpa persediaan di buku (pemilik 2 Nov 2026, buku baru
 *              1 Nov 2026 — dulu HPP resep membuat 1-1300 minus ±Rp51 jt). Potong stok
 *              bahan (jumlah) tetap jalan; opname tidak dijurnal.
 *
 * `hpp_periodic_since` = tanggal mulai metode selain perpetual (periodic maupun beban).
 *
 * Kolom `settings.hpp_method` lahir di migrasi 20261008160000. Selama migrasi itu
 * belum jalan, atau settings gagal dibaca, hasilnya 'perpetual' — sama dengan
 * perilaku sebelum fitur ini ada.
 */
export async function getHppMethod(sbFetch, env) {
  const { ok, data } = await sbFetch(env, '/settings?id=eq.1&select=hpp_method,hpp_periodic_since');
  const row = ok && Array.isArray(data) ? data[0] : null;
  if ((row?.hpp_method === 'periodic' || row?.hpp_method === 'beban') && row.hpp_periodic_since) {
    return { method: row.hpp_method, since: String(row.hpp_periodic_since).slice(0, 10) };
  }
  return { method: 'perpetual', since: null };
}

/** Apakah transaksi bertanggal `tanggal` (YYYY-MM-DD) sudah memakai metode periodik. */
export function isPeriodicOn(hpp, tanggal) {
  return hpp?.method === 'periodic' && !!hpp.since && String(tanggal).slice(0, 10) >= hpp.since;
}

/** Apakah transaksi bertanggal `tanggal` sudah memakai metode bahan = beban saat dibeli. */
export function isBebanOn(hpp, tanggal) {
  return hpp?.method === 'beban' && !!hpp.since && String(tanggal).slice(0, 10) >= hpp.since;
}

/**
 * Tanpa jurnal HPP/persediaan per order (periodik: dari opname; beban: saat dibeli). Jurnal
 * 1-1300 lewat HPP order dan koreksi audit bahan dilewati.
 */
export function tanpaJurnalBahanOrder(hpp, tanggal) {
  return isPeriodicOn(hpp, tanggal) || isBebanOn(hpp, tanggal);
}

/** Akun debit pembelian bahan baku: 5-1002 kalau metode beban berlaku, selain itu 1-1300. */
export function coaPembelianBahan(hpp, tanggal) {
  return isBebanOn(hpp, tanggal) ? '5-1002' : '1-1300';
}
