/**
 * createJournalEntry — insert a balanced double-entry journal record.
 * Uses sbFetch (PostgREST) to match the worker's existing pattern.
 *
 * @param {Function} sbFetch  Worker's sbFetch(env, path, opts?)
 * @param {object}   env      Worker env (SUPABASE_URL, SUPABASE_KEY)
 * @param {object}   opts
 * @param {string}   opts.tanggal      ISO date 'YYYY-MM-DD'
 * @param {string}   opts.memo
 * @param {string}   opts.source_type  'order_payment'|'purchase'|'hutang_payment'|'transfer'|'manual'
 * @param {string}   [opts.source_id]
 * @param {string}   [opts.created_by] auth.users uuid
 * @param {Array}    opts.lines  [{coa_kode?, coa_id?, debit, kredit, keterangan?}]
 * @returns {Promise<string>} journal_entry id
 */
export async function createJournalEntry(sbFetch, env, { tanggal, memo, source_type, source_id, created_by, lines }) {
  if (!lines || lines.length < 2) {
    throw new Error('Journal entry butuh minimal 2 baris');
  }

  const totalDebit  = lines.reduce((s, l) => s + (Number(l.debit)  || 0), 0);
  const totalKredit = lines.reduce((s, l) => s + (Number(l.kredit) || 0), 0);

  if (Math.abs(totalDebit - totalKredit) > 0.001) {
    throw new Error(`Journal tidak balance: debit ${totalDebit} != kredit ${totalKredit}`);
  }

  // Resolve coa_kode → coa_id jika ada
  const kodes = lines.filter(l => l.coa_kode && !l.coa_id).map(l => l.coa_kode);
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

  // Auto-generate nomor: JE-YYYYMM-NNN
  const ym = (tanggal || new Date().toISOString().slice(0, 7)).slice(0, 7).replace('-', '');
  const { data: existing } = await sbFetch(env, `/journal_entries?nomor=like.JE-${ym}-*&select=id`);
  const seq = String(((Array.isArray(existing) ? existing.length : 0)) + 1).padStart(3, '0');
  const nomor = `JE-${ym}-${seq}`;

  // Insert header
  const { ok: entryOk, data: entryData } = await sbFetch(env, '/journal_entries', {
    method: 'POST',
    body: JSON.stringify({
      nomor,
      tanggal: tanggal || new Date().toISOString().slice(0, 10),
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
  const lineRows = lines.map(l => ({
    journal_entry_id: entry.id,
    coa_id:           l.coa_id || kodeMap[l.coa_kode],
    debit:            Number(l.debit)  || 0,
    kredit:           Number(l.kredit) || 0,
    keterangan:       l.keterangan || null,
  }));

  const { ok: linesOk } = await sbFetch(env, '/journal_lines', {
    method: 'POST',
    body: JSON.stringify(lineRows),
  });
  if (!linesOk) throw new Error('Gagal insert journal_lines');

  return entry.id;
}
