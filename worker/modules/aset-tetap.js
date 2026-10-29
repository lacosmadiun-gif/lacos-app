// Aset tetap — penyusutan bulanan otomatis.
//
// Skema & rumus: supabase/migrations/20261029062940_cicilan_aset_tetap.sql. Fungsi DB
// fixed_asset_depreciate_due membuat satu jurnal Dr beban penyusutan / Cr akumulasi untuk tiap
// bulan yang sudah berakhir (bertanggal akhir bulan, source_type 'penyusutan'), idempoten per
// (aset, bulan) — jadi aman dipanggil cron tiap 5 menit. Bulan di periode tutup buku tidak
// dijurnal dan dilaporkan di `tertahan`.
import { sbRpc, todayWib } from './hr-common.js';

/** Dipanggil cron. TIDAK PERNAH melempar — cron yang sama menjalankan pengingat lain. */
export async function runPenyusutan({ sbFetch, env, now = new Date() }) {
  try {
    const hasil = await sbRpc(sbFetch, env, 'fixed_asset_depreciate_due', { p_hari_ini: todayWib(now.getTime()) });
    if (hasil?.tertahan?.length) console.warn('[penyusutan] tertahan', JSON.stringify(hasil.tertahan));
    return hasil;
  } catch (e) {
    console.warn('[penyusutan]', e?.message || e);
    return null;
  }
}
