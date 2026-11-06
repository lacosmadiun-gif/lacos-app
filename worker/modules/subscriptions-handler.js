// Langganan — pengeluaran berulang (software, cloud, AI) dan cicilan (leasing kendaraan).
//
// Skema & alasan desain: supabase/migrations/20261008140852_langganan.sql dan
// 20261029062940_cicilan_aset_tetap.sql (jenis 'cicilan').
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
//
// Cicilan: angsuran bukan beban. Jurnalnya Dr <hutang, 2-2003> pokok + Dr <coa_kode =
// akun bunga, 5-7004> bunga / Cr kas. Sisa pokok = pokok_awal − Σ pokok tagihan lunas;
// pecahan bawaan mengikuti anuitas (bunga efektif dari sisa pokok, angsuran, dan jumlah
// angsuran tersisa) dan boleh diganti angka dari bukti bayar leasing.
import { validateDeps } from './contracts.js';
import { createJournalEntry } from './journal-helper.js';
import { sendPushToMany } from './web-push.js';
import { isAkunGaji } from './gaji-manual.js';
import {
  asArray, cleanText, closedPeriodMessage, findClosedPeriod, isIsoDate, isUuid,
  resolveCashCoa, sbErrorMessage, sbRpc, toAmount, todayWib,
} from './hr-common.js';

export const SUBSCRIPTION_COA_DEFAULT = '5-3013';
export const CICILAN_HUTANG_DEFAULT = '2-2003';
export const CICILAN_BUNGA_DEFAULT = '5-7004';
const SIKLUS = ['monthly', 'yearly'];
// Selain IDR = valas: harga_valas hanya catatan, jurnal tetap rupiah yang terpotong saat bayar.
const MATA_UANG = ['IDR', 'USD', 'EUR'];
const JENIS = ['biaya', 'cicilan'];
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

/** Tanggal tagih sesudah `dari` — sama dengan fungsi DB subscription_next_due. */
export function nextDue(dari, tanggal, siklus = 'monthly') {
  const [y, m] = String(dari).split('-').map(Number);
  const idx = y * 12 + (m - 1) + (siklus === 'yearly' ? 12 : 1);
  const ny = Math.floor(idx / 12);
  const nm = (idx % 12) + 1;
  const akhir = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return `${ny}-${String(nm).padStart(2, '0')}-${String(Math.min(Number(tanggal) || 1, akhir)).padStart(2, '0')}`;
}

/** Jumlah tanggal tagih dari `dari` sampai `berakhir` (keduanya ikut). */
export function jumlahTagihan(dari, berakhir, tanggal, siklus = 'monthly') {
  let n = 0;
  for (let d = dari; d && berakhir && d <= berakhir && n < 600; d = nextDue(d, tanggal, siklus)) n++;
  return n;
}

/**
 * Bunga efektif per bulan r dari anuitas: sisa = angsuran × (1 − (1+r)^−n) / r.
 * 0 kalau angsuran × n tidak melebihi sisa (tanpa bunga, atau angkanya tidak cukup).
 */
export function bungaEfektif(sisa, angsuran, n) {
  if (!(sisa > 0) || !(angsuran > 0) || !(n > 0) || angsuran * n <= sisa) return 0;
  const pv = (r) => angsuran * (1 - (1 + r) ** -n) / r;
  let lo = 1e-12;
  let hi = 1;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (pv(mid) > sisa) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Pecah satu angsuran: bunga = sisa × r (dibulatkan); angsuran terakhir melunasi sisa pokok. */
export function pecahAngsuran(sisa, r, nominal, terakhir = false) {
  const bungaNormal = terakhir ? 0 : Math.min(Math.round(sisa * r), nominal);
  const pokok = Math.max(0, Math.min(nominal - bungaNormal, sisa));
  return { pokok, bunga: nominal - pokok };
}

/**
 * Keadaan sebuah cicilan dari tagihannya: sisa pokok, angsuran tersisa (yang menunggu +
 * yang belum jatuh tempo s/d `berakhir`), bunga efektif, dan saran pokok/bunga per tagihan
 * yang menunggu — urut jatuh tempo, tiap saran mengandaikan yang sebelumnya dibayar sesuai saran.
 */
export function statusCicilan(sub, charges) {
  const milik = (charges || []).filter((c) => c.subscription_id === sub.id);
  const dibayar = milik.filter((c) => c.status === 'paid').reduce((t, c) => t + (Number(c.pokok) || 0), 0);
  const sisa = Math.max(0, Math.round((Number(sub.pokok_awal) || 0) - dibayar));
  const pending = milik.filter((c) => c.status === 'pending')
    .sort((a, b) => String(a.jatuh_tempo).localeCompare(String(b.jatuh_tempo)));
  const akanDatang = sub.aktif !== false && sub.berakhir
    ? jumlahTagihan(sub.next_due, sub.berakhir, sub.tanggal_tagih, 'monthly') : 0;
  const n = pending.length + akanDatang;
  const angsuran = Math.round(Number(sub.nominal) || 0);
  const r = bungaEfektif(sisa, angsuran, n);
  const saran = new Map();
  let s = sisa;
  pending.forEach((c, i) => {
    const p = pecahAngsuran(s, r, angsuran, i === n - 1);
    saran.set(c.id, p);
    s -= p.pokok;
  });
  return { sisa_pokok: sisa, angsuran_tersisa: n, bunga_bulanan: r, selesai: sisa === 0 || n === 0, saran };
}

/**
 * Sisa pokok & jumlah angsuran harus masuk akal: angsuran × jumlahnya ≥ sisa pokok, dan
 * masih ada angsuran kalau sisa pokok belum nol. `sub` = baris lengkap sesudah perubahan.
 */
export function cekCicilan(sub, charges = []) {
  if (sub.jenis !== 'cicilan') return null;
  if (sub.siklus !== 'monthly') return 'Cicilan harus bulanan';
  if (sub.mata_uang && sub.mata_uang !== 'IDR') return 'Cicilan harus dalam rupiah';
  if (!sub.hutang_coa_kode) return 'Akun hutang wajib diisi';
  if (!(Number(sub.pokok_awal) > 0)) return 'Sisa pokok hutang wajib diisi';
  if (!sub.berakhir) return 'Angsuran terakhir wajib diisi';
  // Dinonaktifkan (mis. dilunasi di luar aplikasi): jadwal & angkanya tidak lagi diperiksa.
  if (sub.aktif === false) return null;
  if (sub.berakhir < sub.next_due) return 'Angsuran terakhir tidak boleh sebelum tagihan berikutnya';
  const st = statusCicilan(sub, charges);
  if (st.sisa_pokok > 0 && st.angsuran_tersisa === 0) return 'Tidak ada angsuran tersisa padahal sisa pokok belum lunas — periksa tanggal angsuran terakhir';
  const total = Math.round(Number(sub.nominal) || 0) * st.angsuran_tersisa;
  if (total < st.sisa_pokok) {
    return `Angsuran Rp${Math.round(Number(sub.nominal)).toLocaleString('id-ID')} × ${st.angsuran_tersisa} kali = Rp${total.toLocaleString('id-ID')}, lebih kecil dari sisa pokok Rp${st.sisa_pokok.toLocaleString('id-ID')} — periksa angkanya`;
  }
  return null;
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

  if (!partial || has('jenis')) {
    const jenis = b.jenis || 'biaya';
    if (!JENIS.includes(jenis)) return { error: 'Jenis harus biaya rutin atau cicilan' };
    row.jenis = jenis;
  }
  const cicilan = (row.jenis || b.jenis) === 'cicilan';

  if (!partial || has('nama')) {
    const nama = cleanText(b.nama, 100);
    if (!nama) return { error: 'Nama langganan wajib diisi' };
    row.nama = nama;
  }
  if (!partial || has('siklus')) {
    const siklus = b.siklus || 'monthly';
    if (!SIKLUS.includes(siklus)) return { error: 'Siklus harus bulanan atau tahunan' };
    if (cicilan && siklus !== 'monthly') return { error: 'Cicilan harus bulanan' };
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
    if (!MATA_UANG.includes(mu)) return { error: 'Mata uang harus IDR, USD, atau EUR' };
    if (cicilan && mu !== 'IDR') return { error: 'Cicilan harus dalam rupiah' };
    row.mata_uang = mu;
  }
  if (!partial || has('harga_valas') || has('mata_uang')) {
    const valas = toAmount(b.harga_valas, { min: 0, allowZero: false });
    if (b.harga_valas != null && b.harga_valas !== '' && valas == null) return { error: 'Harga dalam mata uang asing tidak valid' };
    const mu = row.mata_uang || b.mata_uang || 'IDR';
    row.harga_valas = mu !== 'IDR' ? valas : null;
  }
  if (!partial || has('account_id')) {
    if (b.account_id && !isUuid(b.account_id)) return { error: 'Akun pembayaran tidak valid' };
    row.account_id = b.account_id || null;
  }
  if (!partial || has('coa_kode')) {
    const kode = cleanText(b.coa_kode, 20) || (cicilan ? CICILAN_BUNGA_DEFAULT : SUBSCRIPTION_COA_DEFAULT);
    if (!/^5-\d{4}$/.test(kode)) return { error: cicilan ? 'Akun bunga harus akun beban (5-xxxx)' : 'Akun beban harus akun beban (5-xxxx)' };
    row.coa_kode = kode;
  }
  if (!partial || has('berakhir')) {
    if (b.berakhir == null || b.berakhir === '') row.berakhir = null;
    else if (!isIsoDate(b.berakhir)) return { error: 'Tanggal angsuran terakhir tidak valid' };
    else row.berakhir = b.berakhir;
  }
  if (cicilan) {
    if (!partial || has('hutang_coa_kode')) {
      const kode = cleanText(b.hutang_coa_kode, 20) || CICILAN_HUTANG_DEFAULT;
      if (!/^2-\d{4}$/.test(kode)) return { error: 'Akun hutang harus akun liabilitas (2-xxxx)' };
      row.hutang_coa_kode = kode;
    }
    if (!partial || has('pokok_awal')) {
      const pokok = toAmount(b.pokok_awal, { min: 0, allowZero: false });
      if (pokok == null) return { error: 'Sisa pokok hutang harus lebih dari 0' };
      row.pokok_awal = Math.round(pokok);
    }
  } else if (row.jenis === 'biaya') {
    // Pindah dari cicilan ke biaya rutin: kolom cicilan dikosongkan.
    row.hutang_coa_kode = null;
    row.pokok_awal = null;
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
      const harga = s.mata_uang && s.mata_uang !== 'IDR' && s.harga_valas
        ? `${s.mata_uang} ${Number(s.harga_valas)}`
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
    if (row.hutang_coa_kode) {
      if (isAkunGaji(row.hutang_coa_kode)) return 'Akun gaji tidak bisa dipakai untuk cicilan';
      const { data } = await sbFetch(env, `/chart_of_accounts?kode=eq.${encodeURIComponent(row.hutang_coa_kode)}&select=tipe,is_header&limit=1`);
      const coa = asArray(data)[0];
      if (!coa || coa.tipe !== 'liability' || coa.is_header) return 'Akun hutang tidak ditemukan atau bukan akun liabilitas';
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
    const charges = asArray(chargesRes.data);
    // Cicilan: sisa pokok & saran pokok/bunga dihitung di sini, satu rumus dengan bayar.
    const saran = new Map();
    const subs = asArray(subsRes.data).map((s) => {
      if (s.jenis !== 'cicilan') return s;
      const { saran: per, ...st } = statusCicilan(s, charges);
      per.forEach((v, k) => saran.set(k, v));
      return { ...s, cicilan: st };
    });
    const aktif = subs.filter((s) => s.aktif);
    const pending = charges.filter((c) => c.status === 'pending');
    const cicilanJalan = aktif.filter((s) => s.cicilan && !s.cicilan.selesai);
    return ok({
      hari_ini: hariIni,
      subscriptions: subs,
      charges: charges.map((c) => (saran.has(c.id) ? { ...c, saran: saran.get(c.id) } : c)),
      ringkasan: {
        aktif: aktif.length,
        per_bulan: Math.round(aktif.filter((s) => s.jenis !== 'cicilan').reduce((t, s) => t + biayaPerBulan(s), 0)),
        cicilan_per_bulan: Math.round(cicilanJalan.reduce((t, s) => t + (Number(s.nominal) || 0), 0)),
        sisa_hutang: Math.round(subs.reduce((t, s) => t + (s.cicilan?.sisa_pokok || 0), 0)),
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

    // Cicilan: pecah jadi pokok (mengurangi hutang) + bunga (beban). Bawaan dari anuitas;
    // `bunga` dari bukti bayar leasing (termasuk denda) boleh menggantinya.
    let pecahan = null;
    if (sub.jenis === 'cicilan') {
      const semua = await sbFetch(env, `/subscription_charges?subscription_id=eq.${id}&select=id,subscription_id,status,pokok,jatuh_tempo&order=jatuh_tempo.asc&limit=1000`);
      if (!semua.ok) return err('Gagal memuat tagihan cicilan', 500, origin);
      const st = statusCicilan(sub, asArray(semua.data));
      const total = Math.round(nominal);
      if (body.bunga != null && body.bunga !== '') {
        const bunga = toAmount(body.bunga, { min: 0, allowZero: true });
        if (bunga == null || bunga > total) return err('Bunga harus antara 0 dan nominal yang dibayar', 400, origin);
        pecahan = { pokok: total - Math.round(bunga), bunga: Math.round(bunga) };
      } else {
        pecahan = st.saran.get(charge.id) && Math.round(Number(sub.nominal)) === total
          ? st.saran.get(charge.id)
          : pecahAngsuran(st.sisa_pokok, st.bunga_bulanan, total, st.angsuran_tersisa <= 1);
      }
      if (pecahan.pokok > st.sisa_pokok) {
        return err(`Pokok Rp${pecahan.pokok.toLocaleString('id-ID')} melebihi sisa hutang Rp${st.sisa_pokok.toLocaleString('id-ID')} — sisanya isi sebagai bunga/denda`, 422, origin);
      }
    }

    const accountId = body.account_id || sub.account_id;
    const nominalJurnal = pecahan ? pecahan.pokok + pecahan.bunga : nominal;
    let jeId;
    try {
      jeId = await createJournalEntry(sbFetch, env, {
        tanggal,
        memo: `${pecahan ? 'Cicilan' : 'Langganan'} ${sub.nama} — ${periodeLabel(charge.jatuh_tempo)}`,
        source_type: 'subscription',
        source_id: charge.id,
        created_by: isUuid(user?.userId) ? user.userId : null,
        lines: pecahan
          ? [
            pecahan.pokok > 0 && { coa_kode: sub.hutang_coa_kode, debit: pecahan.pokok, kredit: 0, keterangan: 'Pokok' },
            pecahan.bunga > 0 && { coa_kode: sub.coa_kode || CICILAN_BUNGA_DEFAULT, debit: pecahan.bunga, kredit: 0, keterangan: 'Bunga' },
            { coa_kode: kasCoa, debit: 0, kredit: nominalJurnal },
          ].filter(Boolean)
          : [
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
        nominal: Math.round(nominalJurnal),
        ...(pecahan ? { pokok: pecahan.pokok, bunga: pecahan.bunga } : {}),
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
        status: 'pending', nominal: null, pokok: null, bunga: null, tanggal_bayar: null, account_id: null,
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
        const refErr = await validateRefs(env, parsed.row) || cekCicilan(parsed.row);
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
        { jenis: existing.jenis || 'biaya', mata_uang: existing.mata_uang, harga_valas: existing.harga_valas, ...body },
        { partial: true },
      );
      if (parsed.error) return err(parsed.error, 400, origin);
      let refErr = await validateRefs(env, parsed.row);
      const akhir = { ...existing, ...parsed.row };
      if (!refErr && akhir.jenis === 'cicilan') {
        const ch = await sbFetch(env, `/subscription_charges?subscription_id=eq.${id}&select=id,subscription_id,status,pokok,jatuh_tempo&limit=1000`);
        if (!ch.ok) return err('Gagal memuat tagihan cicilan', 500, origin);
        refErr = cekCicilan(akhir, asArray(ch.data));
      }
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
