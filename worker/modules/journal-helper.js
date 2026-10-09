import { todayWib } from './hr-common.js';

/**
 * createJournalEntry — insert a balanced double-entry journal record.
 * Uses sbFetch (PostgREST) to match the worker's existing pattern.
 *
 * Nomor jurnal TIDAK dibuat di sini — trigger `trg_journal_entries_assign_nomor`
 * di DB yang mengisinya secara atomik (lihat migrasi
 * 20260815100000_journal_nomor_sequence_and_rounding.sql). Versi lama menghitung
 * `count(*) + 1` dari worker, yang menghasilkan nomor kembar saat dua posting
 * berjalan bersamaan dan nomor terpakai ulang setiap kali ada JE yang dihapus.
 *
 * @param {Function} sbFetch  Worker's sbFetch(env, path, opts?)
 * @param {object}   env      Worker env (SUPABASE_URL, SUPABASE_KEY)
 * @param {object}   opts
 * @param {string}   opts.tanggal      ISO date 'YYYY-MM-DD'
 * @param {string}   opts.memo
 * @param {string}   opts.source_type  'order_payment'|'purchase'|'hutang_payment'|'transfer'|'manual'
 * @param {string}   [opts.source_id]
 * @param {string}   [opts.created_by] auth.users uuid
 * @param {Array}    opts.lines  [{coa_kode?, coa_id?, debit, kredit, keterangan?, kategori?}]
 * @returns {Promise<string>} journal_entry id
 */

/**
 * Bulatkan baris jurnal ke rupiah utuh.
 *
 * Rupiah tidak punya sen, tapi perhitungan DPP (nilai ÷ 1,12) dan alokasi
 * proporsional HPP menghasilkan pecahan panjang seperti 145553.67231638418 yang
 * bocor sampai ke laporan. Membulatkan tiap baris sendiri-sendiri bisa membuat
 * total debit ≠ total kredit, jadi sisa pembulatan dilempar ke baris bernilai
 * terbesar — dampak relatifnya paling kecil di situ.
 *
 * HANYA sisa pembulatan. Dulu selisih berapa pun ikut diserap, sehingga jurnal
 * yang memang tidak seimbang (bug perhitungan pemanggil) lolos diam-diam dengan
 * satu baris dibengkokkan, dan pemeriksaan balance di bawah tidak pernah gagal.
 * Pembulatan tiap baris bergeser paling banyak 0,5 — selisih asal yang lebih
 * besar dari jumlah baris bukan pembulatan, dan dibiarkan ditolak.
 */
export function roundLinesToRupiah(lines) {
  const rounded = lines.map(l => ({
    ...l,
    debit:  Math.round(Number(l.debit)  || 0),
    kredit: Math.round(Number(l.kredit) || 0),
  }));

  const totalDebit  = rounded.reduce((s, l) => s + l.debit,  0);
  const totalKredit = rounded.reduce((s, l) => s + l.kredit, 0);
  const selisih     = totalDebit - totalKredit;
  if (selisih === 0) return rounded;

  const selisihAsal = lines.reduce((s, l) => s + (Number(l.debit) || 0) - (Number(l.kredit) || 0), 0);
  if (Math.abs(selisihAsal) > lines.length) return rounded; // bukan pembulatan — biar validasi menolak

  // Selisih > 0 → debit kelebihan, kurangi dari sisi debit. Sebaliknya untuk kredit.
  const sisi      = selisih > 0 ? 'debit' : 'kredit';
  const kandidat  = rounded.filter(l => l[sisi] > 0);
  if (!kandidat.length) return rounded; // biarkan validasi balance di bawah yang menolak

  const terbesar = kandidat.reduce((a, b) => (b[sisi] > a[sisi] ? b : a));
  terbesar[sisi] += sisi === 'debit' ? -selisih : selisih;

  return rounded;
}

export async function createJournalEntry(sbFetch, env, { tanggal, memo, source_type, source_id, created_by, lines }) {
  if (!lines || lines.length < 2) {
    throw new Error('Journal entry butuh minimal 2 baris');
  }

  const roundedLines = roundLinesToRupiah(lines);

  const totalDebit  = roundedLines.reduce((s, l) => s + l.debit,  0);
  const totalKredit = roundedLines.reduce((s, l) => s + l.kredit, 0);

  if (totalDebit !== totalKredit) {
    throw new Error(`Journal tidak balance: debit ${totalDebit} != kredit ${totalKredit}`);
  }

  // Resolve coa_kode → coa_id jika ada
  const kodes = roundedLines.filter(l => l.coa_kode && !l.coa_id).map(l => l.coa_kode);
  const kodeMap = {};
  if (kodes.length > 0) {
    const { ok: coaOk, data: coas } = await sbFetch(
      env,
      `/chart_of_accounts?kode=in.(${kodes.join(',')})&select=id,kode`,
    );
    if (!coaOk || !Array.isArray(coas)) throw new Error('Gagal lookup COA');
    for (const kode of kodes) {
      const match = coas.find(c => c.kode === kode);
      if (!match) throw new Error(`COA tidak ditemukan: ${kode}`);
      kodeMap[kode] = match.id;
    }
  }

  // Insert header — `nomor` sengaja tidak dikirim supaya trigger DB yang mengisi
  const { ok: entryOk, data: entryData } = await sbFetch(env, '/journal_entries', {
    method: 'POST',
    body: JSON.stringify({
      tanggal: tanggal || todayWib(),
      memo: memo || null,
      source_type: source_type || null,
      source_id: source_id || null,
      created_by: created_by || null,
    }),
  });
  if (!entryOk) throw new Error('Gagal insert journal_entry');
  const entry = Array.isArray(entryData) ? entryData[0] : entryData;
  if (!entry?.id) throw new Error('journal_entry id tidak ditemukan setelah insert');

  // Insert lines
  const lineRows = roundedLines.map(l => ({
    journal_entry_id: entry.id,
    coa_id:           l.coa_id || kodeMap[l.coa_kode],
    debit:            l.debit,
    kredit:           l.kredit,
    keterangan:       l.keterangan || null,
    // Dimensi pelaporan untuk baris pendapatan (4-1003/1004/1005). NULL untuk
    // baris lain — lihat migrasi 20260825000000_pendapatan_per_kategori_expand.
    kategori:         l.kategori || null,
  }));

  const { ok: linesOk } = await sbFetch(env, '/journal_lines', {
    method: 'POST',
    body: JSON.stringify(lineRows),
  });
  if (!linesOk) {
    // Header tanpa baris = jurnal hantu yang ikut terhitung di laporan sebagai
    // entry kosong. Lebih baik dibatalkan sekalian.
    await sbFetch(env, `/journal_entries?id=eq.${entry.id}`, { method: 'DELETE' }).catch(() => {});
    throw new Error('Gagal insert journal_lines');
  }

  return entry.id;
}
