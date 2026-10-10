import { validateDeps } from './contracts.js';
import { createJournalEntry } from './journal-helper.js';
import { sbFetchAll, hasExactPerm, todayWib, cleanText } from './hr-common.js';
import {
  isAkunGaji, bolehAkunGaji, pembuat, akunGajiDiJurnal, simpanRincianGaji, batalkanJurnalGaji,
  MEMO_GAJI, PESAN_IZIN_GAJI, PESAN_KETERANGAN_GAJI, PESAN_PILIH_KARYAWAN, validasiRincianKaryawan,
} from './gaji-manual.js';

// Resolve COA kode for a kas/bank account (same pattern as other handlers)
async function resolveAccountCoa(sbFetch, env, accountId) {
  if (!accountId) return '1-1101';
  const { data } = await sbFetch(env, `/chart_of_accounts?linked_account_id=eq.${accountId}&select=kode&limit=1`);
  return (Array.isArray(data) && data[0]?.kode) ? data[0].kode : '1-1101';
}

// Fetch kas/bank COA leaf nodes with their linked account ids
async function fetchKasCoaMap(sbFetch, env) {
  const { data } = await sbFetch(env, '/chart_of_accounts?kode=like.1-11*&is_header=eq.false&select=id,kode,linked_account_id&limit=50');
  const rows = Array.isArray(data) ? data.filter(c => c.linked_account_id) : [];
  return {
    coaById:       new Map(rows.map(c => [c.id, c])),
    coaIds:        rows.map(c => c.id),
    accountToCoa:  new Map(rows.map(c => [c.linked_account_id, c])),
  };
}

const SOURCE_BADGE = {
  order_payment: 'Penjualan',
  purchase:      'Pembelian',
  hutang_payment: 'Bayar Hutang',
  subscription:  'Langganan',
  selisih_kas:   'Selisih Kas',
  manual:        'Manual',
};

const SOURCE_KATEGORI = {
  purchase:       'pembelian_bahan_baku',
  hutang_payment: 'bayar_hutang',
  subscription:   'langganan',
};

// Izin tulis eksak (hasExactPerm: 'all', modul 'keuangan', atau kuncinya) —
// sama dengan rute tulis /finance/*.
const IZIN_KAS_MASUK  = ['keuangan:transactions_create', 'keuangan:cash_in'];
const IZIN_KAS_KELUAR = ['keuangan:transactions_create', 'keuangan:cash_out'];

export function createPembukuanHandler({ sbFetch, ok, err, respond, hasPermission }) {
  validateDeps('createPembukuanHandler', { sbFetch, ok, err, respond }, ['sbFetch', 'ok', 'err', 'respond']);
  // Tanpa hasPermission (tes) izin tidak diperiksa.
  const bolehTulis = (user, keys) => (hasPermission ? keys.some(k => hasExactPerm(user, k)) : true);
  const periodeTertutup = async (env, tanggal) => {
    const { ok: o, data } = await sbFetch(env, `/closed_periods?period_start=lte.${tanggal}&period_end=gte.${tanggal}&select=id&limit=1`);
    if (!o) return null;
    return Array.isArray(data) && data.length > 0;
  };
  return async function handlePembukuan(request, env, origin, id, user) {
    const method = request.method;
    const url    = new URL(request.url);
    const tipe   = url.searchParams.get('tipe');

    // ── GET /pembukuan ─────────────────────────────────────────────────────────
    if (method === 'GET') {
      // limit=all → semua baris periode (Mutasi Kas & ekspornya); tanpa limit tetap 500 untuk
      // pemanggil lama. Dulu daftar Mutasi Kas diam-diam hanya berisi 500 baris terbaru.
      const limitParam = url.searchParams.get('limit');
      const limitAngka = parseInt(limitParam || '500', 10);
      const limit = limitParam === 'all' ? Infinity : (Number.isFinite(limitAngka) && limitAngka > 0 ? limitAngka : 500);
      const from   = url.searchParams.get('from');
      const to     = url.searchParams.get('to');
      const srcFilter = url.searchParams.get('source_type'); // optional filter
      const sortDir = url.searchParams.get('sort') === 'asc' ? 'asc' : 'desc';

      // 1. Fetch kas/bank COA map
      const { coaById, coaIds } = await fetchKasCoaMap(sbFetch, env);
      if (!coaIds.length) return ok([], origin);

      // 2. Jurnal yang menyentuh kas/bank (kecuali transfer), barisnya disematkan.
      // Dulu: header dibatasi limit=2000 (dipotong PostgREST di 1000), lalu baris
      // diambil lewat journal_lines?journal_entry_id=in.(<sampai 1000 id>) — URL
      // ±37 KB yang bisa ditolak server, dan kegagalannya tidak dicek sehingga
      // daftar Mutasi Kas tampil kosong tanpa error.
      let jeQ = `/journal_entries?or=(source_type.is.null,source_type.neq.transfer)&order=tanggal.${sortDir},created_at.${sortDir},id.asc`;
      if (from && to) jeQ += `&tanggal=gte.${from}&tanggal=lte.${to}T23:59:59`;
      if (srcFilter)  jeQ += `&source_type=eq.${srcFilter}`;
      jeQ += `&select=id,tanggal,memo,source_type,source_id,created_at,journal_lines!inner(coa_id,debit,kredit)&journal_lines.coa_id=in.(${coaIds.join(',')})`;
      const jeRes = await sbFetchAll(sbFetch, env, jeQ);
      if (!jeRes.ok) return err(jeRes.error || 'Gagal memuat mutasi kas', 502, origin);
      const jes = jeRes.data;
      if (!jes.length) return ok([], origin);

      const jeMap = new Map(jes.map(j => [j.id, j]));

      // 3. Baris yang menyentuh kas/bank (sudah tersaring oleh sematan di atas)
      const lines = jes.flatMap(j => (j.journal_lines || []).map(l => ({ ...l, journal_entry_id: j.id })));

      // 4. Batch-fetch order_id for order_payment source_ids (gotcha: source_id = payment_id, not order_id)
      const opSourceIds = jes
        .filter(j => j.source_type === 'order_payment' && j.source_id)
        .map(j => j.source_id);
      const paymentToOrder = new Map();
      if (opSourceIds.length) {
        // Dicicil supaya daftar id tidak membuat URL terlalu panjang.
        for (let i = 0; i < opSourceIds.length; i += 150) {
          const { data: pays } = await sbFetch(env, `/order_payments?id=in.(${opSourceIds.slice(i, i + 150).join(',')})&select=id,order_id`);
          if (Array.isArray(pays)) pays.forEach(p => paymentToOrder.set(p.id, p.order_id));
        }
      }

      // 5. Build response rows (one row per kas line)
      const rows = [];
      for (const l of lines) {
        const je  = jeMap.get(l.journal_entry_id);
        if (!je) continue;
        const coa = coaById.get(l.coa_id);
        if (!coa) continue;

        const debit  = Number(l.debit)  || 0;
        const kredit = Number(l.kredit) || 0;
        if (debit === 0 && kredit === 0) continue;

        const rowTipe   = debit > 0 ? 'inflow' : 'outflow';
        const nominal   = debit > 0 ? debit : kredit;
        const account_id = coa.linked_account_id;

        // ref_id: for order_payment resolve to order_id; others use source_id directly
        const ref_id = je.source_type === 'order_payment'
          ? (paymentToOrder.get(je.source_id) || je.source_id)
          : je.source_id;

        // filter by tipe if requested
        if (tipe && tipe !== rowTipe) continue;

        rows.push({
          id:          je.id,
          tanggal:     je.tanggal,
          created_at:  je.created_at,
          keterangan:  je.memo,
          tipe:        rowTipe,
          nominal,
          account_id,
          ref_id,
          source_type: je.source_type,
          kategori:    SOURCE_KATEGORI[je.source_type] || null,
        });
      }

      const dateKey = row => String(row.tanggal || row.created_at || '').slice(0, 10);
      const timeMs = row => row.created_at
        ? new Date(row.created_at).getTime()
        : new Date(`${dateKey(row) || '1970-01-01'}T00:00:00`).getTime();
      rows.sort((a, b) => {
        const dateCmp = dateKey(a).localeCompare(dateKey(b));
        const timeCmp = timeMs(a) - timeMs(b);
        const cmp = dateCmp || timeCmp || String(a.id || '').localeCompare(String(b.id || ''));
        return sortDir === 'asc' ? cmp : -cmp;
      });
      return ok(rows.slice(0, limit), origin);
    }

    // ── POST /pembukuan ────────────────────────────────────────────────────────
    if (method === 'POST') {
      const body     = await request.json().catch(() => null);
      if (!body || typeof body !== 'object') return err('Body request tidak valid', 400, origin);
      const tipeBody = body.tipe || tipe;
      if (!['inflow', 'outflow'].includes(tipeBody)) return err('Tipe wajib: inflow / outflow', 400, origin);
      if (!bolehTulis(user, tipeBody === 'inflow' ? IZIN_KAS_MASUK : IZIN_KAS_KELUAR)) {
        return err(`Butuh izin input kas ${tipeBody === 'inflow' ? 'masuk' : 'keluar'}`, 403, origin);
      }
      const contraCoa = String(body.coa_kode || '').trim() || (tipeBody === 'inflow' ? '4-9001' : '5-3004');
      // Gaji/kasbon/hutang gaji: hanya pemegang izin payroll, dan teks aslinya
      // (biasanya nama penerima) disimpan di HR, bukan di memo jurnal — gaji-manual.js.
      const gaji = isAkunGaji(contraCoa);
      if (gaji && hasPermission && !bolehAkunGaji(user)) return err(PESAN_IZIN_GAJI, 403, origin);

      // Dibulatkan seperti baris jurnalnya — rincian HR dan jurnal harus sama persis.
      const nominal    = Math.round(Number(body.nominal) || 0);
      if (!(nominal > 0)) return err('Nominal wajib lebih dari 0', 422, origin);
      const ketGaji    = gaji ? cleanText(body.keterangan, 1000) : null;
      // Penerima wajib dipilih dari profil karyawan (keputusan pemilik 10 Okt 2026) — keterangan
      // jadi catatan periode. Kecuali ditandai belum punya profil: nama tetap diketik di keterangan.
      let perKaryawan = null;
      if (gaji) {
        const daftar = Array.isArray(body.karyawan) ? body.karyawan : [];
        if (daftar.length) {
          const v = await validasiRincianKaryawan(sbFetch, env, daftar, nominal);
          if (v.error) return err(v.error, v.status || 422, origin);
          perKaryawan = v.rows;
        } else if (body.tanpa_profil === true) {
          if (!ketGaji) return err(PESAN_KETERANGAN_GAJI, 422, origin);
        } else {
          return err(PESAN_PILIH_KARYAWAN, 422, origin);
        }
      }
      const keterangan = gaji
        ? MEMO_GAJI
        : (body.keterangan || (tipeBody === 'inflow' ? 'Penerimaan kas manual' : 'Pengeluaran kas manual'));
      // Tanggal WIB: dengan UTC, input pukul 00.00–06.59 WIB tercatat kemarin.
      const tanggal    = body.tanggal ? String(body.tanggal).slice(0, 10) : todayWib();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggal)) return err('tanggal wajib format YYYY-MM-DD', 400, origin);
      const tertutup = await periodeTertutup(env, tanggal);
      if (tertutup === null) return err('Gagal memeriksa periode tutup buku — coba lagi', 503, origin);
      if (tertutup) return err('Tanggal ini ada di periode yang sudah ditutup', 422, origin);

      const kasKode   = await resolveAccountCoa(sbFetch, env, body.account_id || null);
      const lines     = tipeBody === 'inflow'
        ? [{ coa_kode: kasKode,   debit: nominal, kredit: 0 }, { coa_kode: contraCoa, debit: 0, kredit: nominal }]
        : [{ coa_kode: contraCoa, debit: nominal, kredit: 0 }, { coa_kode: kasKode,   debit: 0, kredit: nominal }];

      let jeId;
      try {
        jeId = await createJournalEntry(sbFetch, env, {
          tanggal,
          memo: keterangan,
          source_type: 'manual',
          source_id: null,
          created_by: user?.userId || null,
          lines,
        });
      } catch (e) {
        return err(e.message || 'Gagal mencatat kas', 500, origin);
      }

      if (gaji) {
        const dasar = {
          je_id:      jeId,
          tanggal,
          coa_kode:   contraCoa,
          kas_kode:   kasKode,
          keterangan: ketGaji,
          sumber:     tipeBody === 'outflow' ? 'kas_keluar' : 'kas_masuk',
          created_by: pembuat(user),
        };
        const tanda = tipeBody === 'outflow' ? 1 : -1;
        // Satu jurnal, satu baris rincian per karyawan (semua baris berkunci sama — bulk insert).
        const baris = perKaryawan
          ? perKaryawan.map(k => ({ ...dasar, employee_id: k.employee_id, nominal: tanda * k.nominal }))
          : [{ ...dasar, nominal: tanda * nominal }];
        try {
          await simpanRincianGaji(sbFetch, env, baris);
        } catch (e) {
          return err(await batalkanJurnalGaji(sbFetch, env, jeId, e.message), 500, origin);
        }
      }

      return respond({
        id:          jeId,
        tanggal,
        keterangan,
        tipe:        tipeBody,
        nominal,
        account_id:  body.account_id || null,
        ref_id:      null,
        source_type: 'manual',
        kategori:    null,
        ...(gaji ? { rincian_hr: true } : {}),
      }, 201, origin);
    }

    // ── DELETE /pembukuan/:id ──────────────────────────────────────────────────
    if (method === 'DELETE' && id) {
      if (!bolehTulis(user, ['keuangan:transactions_create', 'keuangan:cash_in', 'keuangan:cash_out'])) {
        return err('Butuh izin input kas untuk menghapus', 403, origin);
      }
      const { data: jeRows } = await sbFetch(env, `/journal_entries?id=eq.${id}&select=id,source_type,tanggal`);
      const je = Array.isArray(jeRows) ? jeRows[0] : null;
      if (!je) return err('Entry tidak ditemukan', 404, origin);
      if (je.source_type !== 'manual') return err('Entry linked ke sumber – hapus dari sumbernya', 400, origin);
      // Jurnal gaji/kasbon: rinciannya di HR ikut terhapus (FK CASCADE), jadi
      // penghapusnya harus pemegang izin payroll juga.
      const akunGaji = await akunGajiDiJurnal(sbFetch, env, id);
      if (akunGaji === null) return err('Gagal memeriksa akun jurnal — coba lagi', 503, origin);
      if (akunGaji.length && hasPermission && !bolehAkunGaji(user)) return err(PESAN_IZIN_GAJI, 403, origin);
      const tertutup = await periodeTertutup(env, String(je.tanggal).slice(0, 10));
      if (tertutup === null) return err('Gagal memeriksa periode tutup buku — coba lagi', 503, origin);
      if (tertutup) return err('Entry ini ada di periode yang sudah ditutup — tidak bisa dihapus', 422, origin);

      const { ok: delOk } = await sbFetch(env, `/journal_entries?id=eq.${id}`, { method: 'DELETE' });
      if (!delOk) return err('Gagal hapus', 500, origin);
      return ok({ ok: true }, origin);
    }

    return err('Method tidak diizinkan', 405, origin);
  };
}
