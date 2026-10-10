// Saldo kas/bank per akun — SATU definisi untuk menu Akun (GET /finance/accounts) dan
// Closing Harian, supaya "saldo seharusnya" di closing sama dengan angka yang dilihat
// orang di menu Akun.
//
//   saldo = accounts.saldo_awal + Σ(debit − kredit) jurnal pada COA kas 1-11* yang
//           tertaut ke akun itu, KECUALI jurnal 'opening_balance'
//
// Jurnal saldo awal dilewati karena saldo_awal sudah diambil dari kolom akun (jurnalnya
// hanya dibentuk untuk akun tertaut bersaldo > 0 — menjumlah keduanya menghitung dobel).
import { asArray, sbErrorMessage, sbFetchAll } from './hr-common.js';

const num = (v) => Number(v) || 0;

/** COA kas/bank (1-11*, bukan header) yang tertaut ke tabel accounts. Gagal → lempar. */
export async function kasCoaTertaut(sbFetch, env) {
  const res = await sbFetch(env, '/chart_of_accounts?kode=like.1-11*&is_header=eq.false&select=id,kode,nama,linked_account_id&order=kode.asc&limit=100');
  if (!res.ok) throw new Error(sbErrorMessage(res, 'Gagal memuat COA kas/bank'));
  return asArray(res.data).filter((c) => c.linked_account_id);
}

/**
 * Saldo per akun kas/bank.
 *
 * @param {{ sampai?: string|null }} opsi  sampai = 'YYYY-MM-DD' → hanya jurnal bertanggal
 *   ≤ sampai, dan mutasi hari itu dipisah (saldo_sebelum / masuk / keluar). null = semua
 *   jurnal (menu Akun, termasuk yang bertanggal di masa depan — perilaku lama).
 * @returns {Promise<Array<{id, nama, tipe, saldo_awal_akun, coa_id, coa_kode, tertaut,
 *   saldo_sebelum, masuk, keluar, saldo}>>}  urutan = urutan akun dibuat
 * Gagal membaca atau bacaan terpotong → lempar (saldo separuh lebih berbahaya daripada error).
 */
export async function saldoKasPerAkun(sbFetch, env, { sampai = null } = {}) {
  const [accRes, coas] = await Promise.all([
    sbFetch(env, '/accounts?select=id,nama,tipe,saldo_awal,created_at&order=created_at.asc,id.asc'),
    kasCoaTertaut(sbFetch, env),
  ]);
  if (!accRes.ok) throw new Error(sbErrorMessage(accRes, 'Gagal memuat akun kas/bank'));
  const accounts = asArray(accRes.data);

  const coaPerAkun = new Map();
  for (const c of coas) if (!coaPerAkun.has(c.linked_account_id)) coaPerAkun.set(c.linked_account_id, c);
  const akunPerCoa = new Map(coas.map((c) => [c.id, c.linked_account_id]));

  const sebelum = new Map();
  const masuk = new Map();
  const keluar = new Map();
  if (coas.length) {
    const filterTanggal = sampai ? `&tanggal=lte.${sampai}` : '';
    const res = await sbFetchAll(
      sbFetch, env,
      `/journal_entries?select=id,tanggal,source_type,journal_lines!inner(coa_id,debit,kredit)&journal_lines.coa_id=in.(${coas.map((c) => c.id).join(',')})${filterTanggal}&order=id.asc`,
    );
    if (!res.ok) throw new Error(`Gagal memuat jurnal: ${res.error || 'database tidak menjawab'}`);
    if (res.truncated) throw new Error('Data jurnal melebihi batas baca — saldo tidak dihitung');
    for (const je of res.data) {
      if (je.source_type === 'opening_balance') continue;
      const hariItu = sampai && String(je.tanggal).slice(0, 10) === sampai;
      for (const l of asArray(je.journal_lines)) {
        const akunId = akunPerCoa.get(l.coa_id);
        if (!akunId) continue;
        if (hariItu) {
          masuk.set(akunId, (masuk.get(akunId) || 0) + num(l.debit));
          keluar.set(akunId, (keluar.get(akunId) || 0) + num(l.kredit));
        } else {
          sebelum.set(akunId, (sebelum.get(akunId) || 0) + num(l.debit) - num(l.kredit));
        }
      }
    }
  }

  return accounts.map((a) => {
    const coa = coaPerAkun.get(a.id) || null;
    const saldoAwalAkun = num(a.saldo_awal);
    const saldoSebelum = saldoAwalAkun + (sebelum.get(a.id) || 0);
    const m = masuk.get(a.id) || 0;
    const k = keluar.get(a.id) || 0;
    return {
      id: a.id,
      nama: a.nama,
      tipe: a.tipe,
      saldo_awal_akun: saldoAwalAkun,
      coa_id: coa?.id || null,
      coa_kode: coa?.kode || null,
      tertaut: !!coa,
      saldo_sebelum: saldoSebelum,
      masuk: m,
      keluar: k,
      saldo: saldoSebelum + m - k,
    };
  });
}
