// Langganan — pengeluaran berulang (software, cloud, AI).
//
// Skema & alasan desain: supabase/migrations/20261008140852_langganan.sql.
// Ringkasnya: langganan punya tanggal tagih; saat jatuh tempo terbentuk
// TAGIHAN (subscription_charges) berstatus pending. Tagihan baru dijurnal
// ketika dikonfirmasi dengan nominal yang benar-benar terpotong — langganan
// berdolar tidak pernah sama rupiahnya dua bulan berturut-turut.
//
//   GET    /subscriptions                    daftar + tagihan + ringkasan
//   POST   /subscriptions                    tambah
//   PUT    /subscriptions/:id                ubah
//   DELETE /subscriptions/:id                hapus (hanya yang belum pernah dibayar)
//   POST   /subscriptions/:id/pay            bayar tagihan (charge_id) atau catat pembayaran
//   POST   /subscription-charges/:id/skip    lewati tagihan
//   POST   /subscription-charges/:id/reset   batalkan bayar/lewati → kembali menunggu
//
// Jurnal bayar: Dr <coa langganan, default 5-3013> / Cr <kas/bank>, source_type
// 'subscription', source_id = id tagihan. Dibuat SINKRON — kalau jurnal gagal,
// tagihan tidak ditandai lunas (bukan ctx.waitUntil + catch yang diam-diam
// meninggalkan pembayaran tanpa jurnal).
import { validateDeps } from './contracts.js';
import { createJournalEntry } from './journal-helper.js';
import { sendPushToMany } from './web-push.js';
import { isAkunGaji } from './gaji-manual.js';
import {
  asArray, cleanText, closedPeriodMessage, findClosedPeriod, isIsoDate, isUuid,
  resolveCashCoa, sbErrorMessage, sbRpc, toAmount, todayWib,
} from './hr-common.js';

export const SUBSCRIPTION_COA_DEFAULT = '5-3013';
const SIKLUS = ['monthly', 'yearly'];
const MATA_UANG = ['IDR', 'USD'];
const NAMA_BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

/** '2026-10-31' → 'Okt 2026' */
export function periodeLabel(tanggal) {
  const [y, m] = String(tanggal).split('-').map(Number);
  return `${NAMA_BULAN[m - 1] || '?'} ${y}`;
}

/** Biaya per bulan sebuah langganan (tahunan dibagi 12) */
export function biayaPerBulan(s) {
  const n = Number(s?.nominal) || 0;
  return s?.siklus === 'yearly' ? n / 12 : n;
}

/** Siapa saja yang mengurus keuangan: admin dan pemegang izin keuangan. */
export function isFinanceUser(permissions) {
  const perms = Array.isArray(permissions) ? permissions : [];
  return perms.includes('all') || perms.some((p) => p === 'keuangan' || String(p).startsWith('keuangan:'));
}

/**
 * Validasi body tambah/ubah. `partial` = PUT: hanya field yang dikirim yang
 * diperiksa. Mengembalikan { row } atau { error }.
 */
export function parseSubscriptionBody(body, { partial = false } = {}) {
  const b = body && typeof body === 'object' ? body : {};
  const row = {};
  const has = (k) => Object.prototype.hasOwnProperty.call(b, k);

  if (!partial || has('nama')) {
    const nama = cleanText(b.nama, 100);
    if (!nama) return { error: 'Nama langganan wajib diisi' };
    row.nama = nama;
  }
  if (!partial || has('siklus')) {
    const siklus = b.siklus || 'monthly';
    if (!SIKLUS.includes(siklus)) return { error: 'Siklus harus bulanan atau tahunan' };
    row.siklus = siklus;
  }
  if (!partial || has('next_due')) {
    if (!isIsoDate(b.next_due)) return { error: 'Tanggal tagih berikutnya tidak valid' };
    row.next_due = b.next_due;
    // Tanggal jangkar ikut tanggal yang dipilih, kecuali dikirim eksplisit
    // (mis. jangkar 31 yang sedang jatuh di 30 November).
    row.tanggal_tagih = Number(b.next_due.slice(8, 10));
  }
  if (has('tanggal_tagih') && b.tanggal_tagih != null && b.tanggal_tagih !== '') {
    const t = Number(b.tanggal_tagih);
    if (!Number.isInteger(t) || t < 1 || t > 31) return { error: 'Tanggal tagih harus 1–31' };
    row.tanggal_tagih = t;
  }
  if (!partial || has('nominal')) {
    const nominal = toAmount(b.nominal, { min: 0, allowZero: false });
    if (nominal == null) return { error: 'Perkiraan nominal harus lebih dari 0' };
    row.nominal = Math.round(nominal);
  }
  if (!partial || has('mata_uang')) {
    const mu = b.mata_uang || 'IDR';
    if (!MATA_UANG.includes(mu)) return { error: 'Mata uang harus IDR atau USD' };
    row.mata_uang = mu;
  }
  if (!partial || has('harga_valas') || has('mata_uang')) {
    const valas = toAmount(b.harga_valas, { min: 0, allowZero: false });
    if (b.harga_valas != null && b.harga_valas !== '' && valas == null) return { error: 'Harga dalam dolar tidak valid' };
    row.harga_valas = (row.mata_uang || b.mata_uang) === 'USD' ? valas : null;
  }
  if (!partial || has('account_id')) {
    if (b.account_id && !isUuid(b.account_id)) return { error: 'Akun pembayaran tidak valid' };
    row.account_id = b.account_id || null;
  }
  if (!partial || has('coa_kode')) {
    const kode = cleanText(b.coa_kode, 20) || SUBSCRIPTION_COA_DEFAULT;
    if (!/^5-\d{4}$/.test(kode)) return { error: 'Akun beban harus akun beban (5-xxxx)' };
    row.coa_kode = kode;
  }
  if (has('aktif')) row.aktif = !!b.aktif;
  if (!partial || has('catatan')) row.catatan = cleanText(b.catatan, 500);

  return { row };
}

/**
 * Bentuk tagihan yang jatuh tempo, lalu ingatkan tim keuangan untuk tagihan
 * yang baru jatuh tempo. Dipanggil cron tiap 5 menit. TIDAK PERNAH melempar —
 * cron yang sama juga menjalankan publikasi artikel dan pengingat CRM.
 */
export async function runSubscriptionReminders({ sbFetch, env, now = new Date(), push = sendPushToMany }) {
  const result = { generated: 0, notified: 0, errors: [] };
  const hariIni = todayWib(now.getTime());
  try {
    result.generated = Number(await sbRpc(sbFetch, env, 'subscription_generate_due', { p_hari_ini: hariIni })) || 0;
  } catch (e) {
    result.errors.push(`generate: ${e?.message || e}`);
    console.warn('[langganan] generate', e?.message || e);
  }

  // Pengingat hanya di jam kerja (08.00–20.59 WIB) — tagihan terbentuk tengah
  // malam, notifikasinya menunggu pagi. Tagihan lebih dari 3 hari lalu tidak
  // diingatkan: itu tagihan susulan yang sengaja dibuat (tanggal mulai di masa
  // lalu), bukan yang baru jatuh tempo.
  const jamWib = new Date(now.getTime() + 7 * 3600e3).getUTCHours();
  if (jamWib < 8 || jamWib > 20) return result;

  try {
    const get = async (path) => {
      const r = await sbFetch(env, path);
      if (!r.ok) throw new Error(sbErrorMessage(r, 'Gagal memuat data'));
      return asArray(r.data);
    };
    const dari = new Date(Date.parse(`${hariIni}T00:00:00Z`) - 3 * 86400e3).toISOString().slice(0, 10);
    const due = await get(`/subscription_charges?status=eq.pending&jatuh_tempo=gte.${dari}&jatuh_tempo=lte.${hariIni}&select=id,jatuh_tempo,subscriptions(nama,nominal,mata_uang,harga_valas)&order=jatuh_tempo.asc&limit=100`);
    if (!due.length) return result;
    const ids = due.map((c) => `"${c.id}"`).join(',');
    const sudah = new Set((await get(`/notifications?type=eq.subscription_due&ref_id=in.(${ids})&select=ref_id`)).map((n) => n.ref_id));
    const baru = due.filter((c) => !sudah.has(c.id));
    if (!baru.length) return result;

    const users = await get('/app_users?active=eq.true&select=id,roles(permissions)');
    const penerima = users.filter((u) => isFinanceUser(u.roles?.permissions)).map((u) => u.id);
    if (!penerima.length) return result;
    const subs = await get(`/push_subscriptions?user_id=in.(${penerima.join(',')})&select=id,user_id,endpoint,p256dh,auth,app`);

    for (const c of baru) {
      const s = c.subscriptions || {};
      const harga = s.mata_uang === 'USD' && s.harga_valas
        ? `USD ${Number(s.harga_valas)}`
        : `± Rp${Math.round(Number(s.nominal) || 0).toLocaleString('id-ID')}`;
      const title = 'Tagihan langganan jatuh tempo';
      const body = `${s.nama || 'Langganan'} · ${harga} · ${periodeLabel(c.jatuh_tempo)}`;
      const ins = await sbFetch(env, '/notifications', {
        method: 'POST',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify(penerima.map((uid) => ({ user_id: uid, title, body, type: 'subscription_due', ref_id: c.id, read: false }))),
      });
      if (!ins.ok) throw new Error('Gagal menyimpan notifikasi');
      if (subs.length) await push(subs, { title, body, tag: `langganan-${c.id}`, url: '/?keuangan=langganan' }, env, sbFetch, { app: 'erp' }).catch(() => {});
      result.notified++;
    }
  } catch (e) {
    result.errors.push(`notify: ${e?.message || e}`);
    console.warn('[langganan] notify', e?.message || e);
  }
  return result;
}

export function createSubscriptionsHandler({ sbFetch, ok, err, respond, hasPermission }) {
  validateDeps('createSubscriptionsHandler', { sbFetch, ok, err, respond, hasPermission },
    ['sbFetch', 'ok', 'err', 'respond', 'hasPermission']);

  async function loadSubscription(env, id) {
    const { ok: o, data } = await sbFetch(env, `/subscriptions?id=eq.${id}&select=*&limit=1`);
    return o ? asArray(data)[0] || null : null;
  }

  async function validateRefs(env, row) {
    if (row.coa_kode) {
      // Gaji/kasbon hanya lewat jalur yang dijaga izin payroll (gaji-manual.js).
      if (isAkunGaji(row.coa_kode)) return 'Akun gaji tidak bisa dipakai untuk langganan — catat gaji lewat Kas Keluar oleh pemegang izin payroll';
      const { data } = await sbFetch(env, `/chart_of_accounts?kode=eq.${encodeURIComponent(row.coa_kode)}&select=tipe,is_header&limit=1`);
      const coa = asArray(data)[0];
      if (!coa || coa.tipe !== 'expense' || coa.is_header) return 'Akun beban tidak ditemukan atau bukan akun beban';
    }
    if (row.account_id) {
      const { data } = await sbFetch(env, `/accounts?id=eq.${row.account_id}&select=id&limit=1`);
      if (!asArray(data).length) return 'Akun pembayaran tidak ditemukan';
    }
    return null;
  }

  async function list(env, origin) {
    const hariIni = todayWib();
    // Halaman yang dibuka tidak menunggu cron: tagihan yang jatuh tempo hari ini
    // langsung terlihat. Gagal membentuk tagihan tidak menggagalkan daftar.
    try { await sbRpc(sbFetch, env, 'subscription_generate_due', { p_hari_ini: hariIni }); } catch (e) {
      console.warn('[langganan] generate', e?.message || e);
    }
    const [subsRes, chargesRes] = await Promise.all([
      sbFetch(env, '/subscriptions?select=*&order=aktif.desc,next_due.asc,nama.asc&limit=500'),
      sbFetch(env, '/subscription_charges?select=*&order=jatuh_tempo.desc,created_at.desc&limit=2000'),
    ]);
    if (!subsRes.ok || !chargesRes.ok) return err('Gagal memuat langganan', 500, origin);
    const subs = asArray(subsRes.data);
    const charges = asArray(chargesRes.data);
    const aktif = subs.filter((s) => s.aktif);
    const pending = charges.filter((c) => c.status === 'pending');
    return ok({
      hari_ini: hariIni,
      subscriptions: subs,
      charges,
      ringkasan: {
        aktif: aktif.length,
        per_bulan: Math.round(aktif.reduce((t, s) => t + biayaPerBulan(s), 0)),
        menunggu: pending.length,
        menunggu_nominal: Math.round(pending.reduce((t, c) => {
          const s = subs.find((x) => x.id === c.subscription_id);
          return t + (Number(s?.nominal) || 0);
        }, 0)),
      },
    }, origin);
  }

  async function pay(request, env, origin, id, user) {
    const body = await request.json().catch(() => ({}));
    const nominal = toAmount(body.nominal, { min: 0, allowZero: false });
    if (nominal == null) return err('Nominal yang dibayar harus lebih dari 0', 400, origin);
    const tanggal = body.tanggal || todayWib();
    if (!isIsoDate(tanggal)) return err('Tanggal bayar tidak valid', 400, origin);
    if (tanggal > todayWib()) return err('Tanggal bayar tidak boleh di masa depan', 400, origin);
    if (body.charge_id && !isUuid(body.charge_id)) return err('Tagihan tidak valid', 400, origin);

    const sub = await loadSubscription(env, id);
    if (!sub) return err('Langganan tidak ditemukan', 404, origin);

    const cp = await findClosedPeriod(sbFetch, env, tanggal);
    if (cp) return err(closedPeriodMessage(cp, 'mencatat pembayaran'), 422, origin);

    let kasCoa;
    try { kasCoa = await resolveCashCoa(sbFetch, env, body.account_id || sub.account_id); } catch (e) {
      return err(e.message, 400, origin);
    }

    // Tagihan yang dibayar: yang dipilih, atau tagihan baru bertanggal hari bayar
    // (pembayaran di luar jadwal, mis. bulan lalu yang belum tercatat).
    let charge;
    if (body.charge_id) {
      const { data } = await sbFetch(env, `/subscription_charges?id=eq.${body.charge_id}&subscription_id=eq.${id}&select=*&limit=1`);
      charge = asArray(data)[0];
      if (!charge) return err('Tagihan tidak ditemukan', 404, origin);
    } else {
      const ins = await sbFetch(env, '/subscription_charges?on_conflict=subscription_id,jatuh_tempo', {
        method: 'POST',
        headers: { Prefer: 'return=representation,resolution=ignore-duplicates' },
        body: JSON.stringify({ subscription_id: id, jatuh_tempo: tanggal }),
      });
      if (!ins.ok) return err(sbErrorMessage(ins, 'Gagal membuat tagihan'), 500, origin);
      charge = asArray(ins.data)[0];
      if (!charge) {
        const { data } = await sbFetch(env, `/subscription_charges?subscription_id=eq.${id}&jatuh_tempo=eq.${tanggal}&select=*&limit=1`);
        charge = asArray(data)[0];
      }
      if (!charge) return err('Gagal membuat tagihan', 500, origin);
    }
    if (charge.status === 'paid') return err('Tagihan ini sudah dibayar', 409, origin);

    const accountId = body.account_id || sub.account_id;
    let jeId;
    try {
      jeId = await createJournalEntry(sbFetch, env, {
        tanggal,
        memo: `Langganan ${sub.nama} — ${periodeLabel(charge.jatuh_tempo)}`,
        source_type: 'subscription',
        source_id: charge.id,
        created_by: isUuid(user?.userId) ? user.userId : null,
        lines: [
          { coa_kode: sub.coa_kode || SUBSCRIPTION_COA_DEFAULT, debit: nominal, kredit: 0 },
          { coa_kode: kasCoa, debit: 0, kredit: nominal },
        ],
      });
    } catch (e) {
      return err(`Jurnal gagal dibuat — pembayaran tidak dicatat: ${e.message}`, 500, origin);
    }

    // Tandai lunas hanya kalau tagihannya masih belum dibayar. Dua orang menekan
    // "Bayar" bersamaan → satu menang, jurnal yang kalah dihapus lagi.
    const upd = await sbFetch(env, `/subscription_charges?id=eq.${charge.id}&status=in.(pending,skipped)`, {
      method: 'PATCH',
      body: JSON.stringify({
        status: 'paid',
        nominal: Math.round(nominal),
        tanggal_bayar: tanggal,
        account_id: accountId,
        journal_entry_id: jeId,
        catatan: cleanText(body.catatan, 500),
        dibayar_oleh: isUuid(user?.userId) ? user.userId : null,
        updated_at: new Date().toISOString(),
      }),
    });
    const saved = upd.ok ? asArray(upd.data)[0] : null;
    if (!saved) {
      await sbFetch(env, `/journal_entries?id=eq.${jeId}`, { method: 'DELETE' }).catch(() => {});
      return err(upd.ok ? 'Tagihan ini sudah diproses' : sbErrorMessage(upd, 'Gagal menyimpan pembayaran'), upd.ok ? 409 : 500, origin);
    }
    return respond(saved, 201, origin);
  }

  async function chargeAction(env, origin, id, action) {
    const { data } = await sbFetch(env, `/subscription_charges?id=eq.${id}&select=*&limit=1`);
    const charge = asArray(data)[0];
    if (!charge) return err('Tagihan tidak ditemukan', 404, origin);

    if (action === 'skip') {
      if (charge.status !== 'pending') return err('Hanya tagihan yang menunggu yang bisa dilewati', 409, origin);
      const upd = await sbFetch(env, `/subscription_charges?id=eq.${id}&status=eq.pending`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'skipped', updated_at: new Date().toISOString() }),
      });
      const saved = upd.ok ? asArray(upd.data)[0] : null;
      return saved ? ok(saved, origin) : err('Tagihan ini sudah diproses', 409, origin);
    }

    // reset: batalkan bayar / lewati
    if (charge.status === 'pending') return ok(charge, origin);
    if (charge.status === 'paid') {
      const cp = await findClosedPeriod(sbFetch, env, charge.tanggal_bayar);
      if (cp) return err(closedPeriodMessage(cp, 'membatalkan pembayaran'), 422, origin);
      if (charge.journal_entry_id) {
        const del = await sbFetch(env, `/journal_entries?id=eq.${charge.journal_entry_id}&source_type=eq.subscription`, { method: 'DELETE' });
        if (!del.ok) return err('Gagal menghapus jurnal pembayaran — tagihan tidak diubah', 500, origin);
      }
    }
    const upd = await sbFetch(env, `/subscription_charges?id=eq.${id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        status: 'pending', nominal: null, tanggal_bayar: null, account_id: null,
        journal_entry_id: null, dibayar_oleh: null, updated_at: new Date().toISOString(),
      }),
    });
    const saved = upd.ok ? asArray(upd.data)[0] : null;
    return saved ? ok(saved, origin) : err(sbErrorMessage(upd, 'Gagal mengubah tagihan'), 500, origin);
  }

  async function handleSubscriptions(request, env, origin, id, sub, user) {
    const method = request.method;
    if (!hasPermission(user, 'keuangan')) return err('Forbidden — butuh izin Keuangan', 403, origin);

    if (!id) {
      if (method === 'GET') return list(env, origin);
      if (method === 'POST') {
        const parsed = parseSubscriptionBody(await request.json().catch(() => ({})));
        if (parsed.error) return err(parsed.error, 400, origin);
        const refErr = await validateRefs(env, parsed.row);
        if (refErr) return err(refErr, 400, origin);
        const res = await sbFetch(env, '/subscriptions', {
          method: 'POST',
          body: JSON.stringify({ ...parsed.row, created_by: isUuid(user?.userId) ? user.userId : null }),
        });
        if (!res.ok) return err(sbErrorMessage(res, 'Gagal menyimpan langganan'), 500, origin);
        return respond(asArray(res.data)[0], 201, origin);
      }
      return err('Method tidak diizinkan', 405, origin);
    }

    if (!isUuid(id)) return err('Langganan tidak ditemukan', 404, origin);

    if (sub === 'pay') {
      if (method !== 'POST') return err('Method tidak diizinkan', 405, origin);
      return pay(request, env, origin, id, user);
    }
    if (sub) return err('Not found', 404, origin);

    if (method === 'PUT' || method === 'PATCH') {
      const existing = await loadSubscription(env, id);
      if (!existing) return err('Langganan tidak ditemukan', 404, origin);
      const body = await request.json().catch(() => ({}));
      // Mata uang & harga dolar saling bergantung: PUT yang hanya mengubah
      // nominal tidak boleh menghapus harga dolar yang sudah tersimpan.
      const parsed = parseSubscriptionBody(
        { mata_uang: existing.mata_uang, harga_valas: existing.harga_valas, ...body },
        { partial: true },
      );
      if (parsed.error) return err(parsed.error, 400, origin);
      const refErr = await validateRefs(env, parsed.row);
      if (refErr) return err(refErr, 400, origin);
      const res = await sbFetch(env, `/subscriptions?id=eq.${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ ...parsed.row, updated_at: new Date().toISOString() }),
      });
      if (!res.ok) return err(sbErrorMessage(res, 'Gagal menyimpan langganan'), 500, origin);
      return ok(asArray(res.data)[0], origin);
    }

    if (method === 'DELETE') {
      const { data: paid } = await sbFetch(env, `/subscription_charges?subscription_id=eq.${id}&status=eq.paid&select=id&limit=1`);
      if (asArray(paid).length) {
        return err('Langganan ini sudah punya pembayaran tercatat — nonaktifkan saja supaya riwayat & jurnalnya tetap utuh', 409, origin);
      }
      const delCharges = await sbFetch(env, `/subscription_charges?subscription_id=eq.${id}`, { method: 'DELETE' });
      if (!delCharges.ok) return err('Gagal menghapus tagihan langganan', 500, origin);
      const del = await sbFetch(env, `/subscriptions?id=eq.${id}`, { method: 'DELETE' });
      if (!del.ok) return err(sbErrorMessage(del, 'Gagal menghapus langganan'), 500, origin);
      return ok({ ok: true }, origin);
    }

    return err('Method tidak diizinkan', 405, origin);
  }

  async function handleSubscriptionCharges(request, env, origin, id, action, user) {
    if (!hasPermission(user, 'keuangan')) return err('Forbidden — butuh izin Keuangan', 403, origin);
    if (request.method !== 'POST') return err('Method tidak diizinkan', 405, origin);
    if (!isUuid(id) || !['skip', 'reset'].includes(action)) return err('Not found', 404, origin);
    return chargeAction(env, origin, id, action);
  }

  return { handleSubscriptions, handleSubscriptionCharges };
}
