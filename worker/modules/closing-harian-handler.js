// Closing Harian — tutup kas & rekap harian (menu Closing Harian, 2026-10-10).
//
//   GET  /closing-harian?tanggal=YYYY-MM-DD   rekap hari itu + saldo per akun + closing terakhir
//   POST /closing-harian                      simpan closing — HANYA hari ini (WIB)
//   GET  /closing-harian/riwayat?from&to      per hari: closing terakhir / "tidak di-closing"
//   GET  /closing-harian/pengaturan           jam pengingat + modal laci per akun kas
//   PUT  /closing-harian/pengaturan           ubah jam pengingat / modal laci (Admin)
//
// Keputusan pemilik (10 Okt 2026) — ringkasannya juga di CLAUDE.md "Closing Harian":
// - Saldo seharusnya = saldoKasPerAkun (saldo-kas.js), definisi yang SAMA dengan menu Akun.
// - Closing hanya untuk hari ini: uang yang dihitung adalah uang sekarang. Tanggal lalu
//   hanya dilihat; hari yang terlewat tercakup closing berikutnya (saldonya kumulatif).
// - Selisih KAS dibukukan: kurang → Dr 5-3014 Selisih Kas / Cr kas; lebih → Dr kas /
//   Cr 5-3014. source_type 'selisih_kas', source_id = id closing. Selisih BANK hanya
//   dicatat — penyebabnya (biaya admin, transfer belum dicatat) dicatat sebagai transaksi.
// - Closing ulang = revisi baru (append-only). Saldo sudah memuat jurnal selisih revisi
//   sebelumnya, jadi hanya selisih BARU yang dibukukan.
// - Transaksi sesudah closing tetap boleh; closing ditandai "berubah" (snapshot baris kas
//   hari itu + saldo per akun dibandingkan dengan sekarang).
// - Admin diberi tahu setiap selisih kas yang dibukukan — yang menghitung tidak bisa
//   menghapus kekurangan kas diam-diam.
// Pemilik 29 Okt 2026:
// - Uang kas boleh dihitung per lembar (`pecahan`, kunci PECAHAN_RUPIAH); jumlahnya wajib
//   sama dengan uang dihitung dan ikut tersimpan di akun closing.
// - Modal laci (settings.closing_modal_laci, per akun kas, diatur Admin) = uang kembalian
//   yang tetap di laci. Closing hanya MENAMPILKAN "bisa disetor" (uang dihitung − modal);
//   setoran tetap dicatat sebagai transfer saat uangnya disetor — tidak ada jurnal otomatis.
import { validateDeps } from './contracts.js';
import { createJournalEntry } from './journal-helper.js';
import { sendPushToMany } from './web-push.js';
import { AKUN_GAJI } from './gaji-manual.js';
import { enrichOrdersWithTotals } from './orders-core-handler.js';
import { saldoKasPerAkun } from './saldo-kas.js';
import {
  addDays, asArray, cleanText, closedPeriodMessage, findClosedPeriod, hasExactPerm, isAdmin,
  isIsoDate, isUuid, sbErrorMessage, sbFetchAll, todayWib, wibDayStartUtc, WIB_OFFSET_MS,
} from './hr-common.js';

export const IZIN_CLOSING = 'keuangan:closing_harian';
export const COA_SELISIH_KAS = '5-3014';
export const JAM_PENGINGAT_BAWAAN = '16:30';
const JAM_PENGINGAT_AKHIR = '21:00';
const MODAL_LACI_MAKS = 100_000_000;
const LEMBAR_MAKS = 100_000;

/**
 * Pecahan Rupiah yang dihitung di laci (uang kertas TE 2016/2022 + koin). Kunci & nilai SAMA
 * dengan DAFTAR di frontend/modules/pages/closing-pecahan.js — kunci lain ditolak.
 */
export const PECAHAN_RUPIAH = [
  ['k100000', 100000], ['k50000', 50000], ['k20000', 20000], ['k10000', 10000], ['k5000', 5000],
  ['k2000', 2000], ['k1000', 1000], ['c1000', 1000], ['c500', 500], ['c200', 200], ['c100', 100],
].map(([key, nilai]) => ({ key, nilai, jenis: key[0] === 'k' ? 'kertas' : 'koin' }));
const NILAI_PECAHAN = new Map(PECAHAN_RUPIAH.map((p) => [p.key, p.nilai]));

/**
 * Hitungan per lembar dari klien → { pecahan, total } (hanya yang > 0, urutan PECAHAN_RUPIAH),
 * null kalau tidak dikirim / semuanya nol, atau { error }.
 */
export function bacaPecahan(raw) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== 'object' || Array.isArray(raw)) return { error: 'Rincian pecahan tidak valid' };
  for (const [key, n] of Object.entries(raw)) {
    if (!NILAI_PECAHAN.has(key)) return { error: `Pecahan ${key} tidak dikenal` };
    if (!Number.isInteger(n) || n < 0 || n > LEMBAR_MAKS) return { error: `Jumlah lembar ${key} harus bilangan bulat 0–${LEMBAR_MAKS}` };
  }
  const pecahan = {};
  let total = 0;
  for (const { key, nilai } of PECAHAN_RUPIAH) {
    const n = raw[key] || 0;
    if (!n) continue;
    pecahan[key] = n;
    total += n * nilai;
  }
  return Object.keys(pecahan).length ? { pecahan, total } : null;
}

/** settings.closing_modal_laci → Map account_id → rupiah (> 0). Isi rusak dilewati. */
function petaModalLaci(raw) {
  const m = new Map();
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const [id, v] of Object.entries(raw)) {
      const n = Number(v);
      if (isUuid(id) && Number.isInteger(n) && n > 0 && n <= MODAL_LACI_MAKS) m.set(id, n);
    }
  }
  return m;
}
// Bukan aktivitas harian: tutup buku bulanan, saldo awal akun, dan jurnal selisih closing.
const BUKAN_AKTIVITAS = 'or=(source_type.is.null,source_type.not.in.(closing,opening_balance,selisih_kas))';

const LABEL_SUMBER = {
  order_payment: 'Pembayaran order',
  purchase: 'Pembelian (PO)',
  hutang_payment: 'Bayar hutang',
  transfer: 'Transfer antar akun',
  manual: 'Kas masuk/keluar',
  subscription: 'Langganan',
  payroll: 'Gaji (payroll)',
  employee_loan: 'Kasbon karyawan',
  selisih_kas: 'Selisih kas (closing)',
  opening_balance: 'Saldo awal akun',
  closing: 'Tutup buku',
  stock_count: 'Opname',
};

const num = (v) => Number(v) || 0;
const rp = (v) => Math.round(num(v));
const fmtRp = (v) => `Rp${Math.abs(rp(v)).toLocaleString('id-ID')}`;
const jamWib = (iso) => (iso ? new Date(Date.parse(iso) + WIB_OFFSET_MS).toISOString().slice(11, 16) : null);
const jamSekarangWib = (ms) => new Date(ms + WIB_OFFSET_MS).toISOString().slice(11, 16);

/** Izin closing: 'all', modul 'keuangan', atau kunci eksak — sama dengan Worker lain. */
export function bolehClosing(user) {
  return hasExactPerm(user, IZIN_CLOSING);
}

/** Penerima pengingat: daftar izin peran (bukan objek user). */
export function penerimaClosing(permissions) {
  const p = Array.isArray(permissions) ? permissions : [];
  return p.includes('all') || p.includes('keuangan') || p.includes(IZIN_CLOSING);
}

/** 'HH:MM' atau 'HH:MM:SS' (kolom time Postgres) → 'HH:MM'; selain itu null. */
export function jamValid(v) {
  const m = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/.exec(String(v ?? '').trim());
  return m ? `${m[1]}:${m[2]}` : null;
}

class ClosingError extends Error {
  constructor(message, status = 500) {
    super(message);
    this.status = status;
  }
}

/** Kunci baris kas untuk pembanding "berubah sesudah closing". */
const kunciBaris = (b) => `${b[0]}|${b[1]}`;

export function createClosingHarianHandler({ sbFetch, ok, err, respond, now = () => Date.now(), push = sendPushToMany }) {
  validateDeps('createClosingHarianHandler', { sbFetch, ok, err, respond }, ['sbFetch', 'ok', 'err', 'respond']);

  const ambilSemua = async (env, path, label) => {
    const r = await sbFetchAll(sbFetch, env, path);
    if (!r.ok) throw new ClosingError(`Gagal memuat ${label}: ${r.error || 'database tidak menjawab'}`, 502);
    if (r.truncated) throw new ClosingError(`Data ${label} melebihi batas baca`, 500);
    return r.data;
  };
  const ambil = async (env, path, label) => {
    const r = await sbFetch(env, path);
    if (!r.ok) throw new ClosingError(sbErrorMessage(r, `Gagal memuat ${label}`), 502);
    return asArray(r.data);
  };
  const inList = (ids) => [...new Set(ids.filter(isUuid))].join(',');

  async function namaPengguna(env, ids) {
    const daftar = inList(ids);
    if (!daftar) return new Map();
    const rows = await ambil(env, `/app_users?id=in.(${daftar})&select=id,nama`, 'pengguna');
    return new Map(rows.map((u) => [u.id, u.nama || null]));
  }

  async function orderDenganNilai(env, ids) {
    const daftar = inList(ids);
    if (!daftar) return [];
    const rows = await ambil(env, `/orders?id=in.(${daftar})&select=id,nomor_order,customer_nama,order_type,status,diskon,diskon_flat`, 'order');
    return enrichOrdersWithTotals(sbFetch, env, rows);
  }

  /**
   * Rekap satu hari + saldo per akun + closing & perubahannya. Bentuk internal: field
   * berawalan _ (snapshot) dibuang publik() sebelum dikirim.
   */
  async function susunLaporan(env, tanggal, nowMs) {
    const hariIni = todayWib(nowMs);
    const mulai = wibDayStartUtc(tanggal);
    const akhir = wibDayStartUtc(addDays(tanggal, 1));

    let akunSaldo;
    const [, jurnal, coas, orderBaruRows, timeline, bayarHari, grs, revisiRows, setelan] = await Promise.all([
      saldoKasPerAkun(sbFetch, env, { sampai: tanggal })
        .then((a) => { akunSaldo = a; })
        .catch((e) => { throw new ClosingError(e.message, 502); }),
      ambilSemua(env, `/journal_entries?tanggal=eq.${tanggal}&select=id,nomor,tanggal,created_at,memo,source_type,source_id,created_by,journal_lines(coa_id,debit,kredit)&order=created_at.asc,id.asc`, 'jurnal'),
      ambil(env, '/chart_of_accounts?select=id,kode,nama,tipe&order=kode.asc&limit=1000', 'COA'),
      ambilSemua(env, `/orders?created_at=gte.${mulai}&created_at=lt.${akhir}&select=id,nomor_order,customer_nama,order_type,status,diskon,diskon_flat,created_at&order=created_at.asc,id.asc`, 'order'),
      ambilSemua(env, `/order_timeline?created_at=gte.${mulai}&created_at=lt.${akhir}&status_to=in.(done,cancelled)&select=order_id,status_from,status_to,created_at&order=created_at.asc,id.asc`, 'riwayat order'),
      ambilSemua(env, `/order_payments?created_at=gte.${mulai}&created_at=lt.${akhir}&select=id,order_id,tipe,nominal,created_at&order=created_at.asc,id.asc`, 'pembayaran'),
      ambilSemua(env, `/goods_receipts?received_date=eq.${tanggal}&select=id,purchase_id,status,created_at&order=created_at.asc,id.asc`, 'penerimaan barang'),
      ambil(env, `/closing_harian?tanggal=eq.${tanggal}&select=id,tanggal,revisi,akun,ringkasan,catatan,closed_by_nama,closed_at&order=revisi.desc&limit=100`, 'closing'),
      ambil(env, '/settings?id=eq.1&select=closing_modal_laci&limit=1', 'modal laci'),
    ]);
    const modalLaci = petaModalLaci(setelan[0]?.closing_modal_laci);

    const coaById = new Map(coas.map((c) => [c.id, c]));
    const akun = akunSaldo.filter((a) => a.tertaut);
    const akunPerCoa = new Map(akun.map((a) => [a.coa_id, a]));
    const kasCoa = new Set(akun.map((a) => a.coa_id));

    // ── Mutasi kas/bank hari itu ────────────────────────────────────────────
    const mutasiPerAkun = new Map(akun.map((a) => [a.id, []]));
    const barisKas = [];       // [je_id, account_id, nominal bersih] — tanpa selisih_kas
    const pembuat = [];
    const kasPerJurnal = new Map(); // je_id → [{ akun, net }]
    for (const je of jurnal) {
      const lines = asArray(je.journal_lines);
      const kasLines = lines.filter((l) => kasCoa.has(l.coa_id));
      if (!kasLines.length) continue;
      const lain = lines.filter((l) => !kasCoa.has(l.coa_id)).map((l) => coaById.get(l.coa_id)).filter(Boolean);
      // Privasi gaji: jurnal yang menyentuh akun gaji/kasbon/hutang gaji tidak menampilkan
      // teks apa pun — untuk siapa berapa ada di HR.
      const gaji = lines.some((l) => AKUN_GAJI.includes(coaById.get(l.coa_id)?.kode));
      const sumber = je.source_type || 'manual';
      const keterangan = gaji
        ? (sumber === 'employee_loan' ? 'Kasbon karyawan — rincian di HR' : 'Gaji karyawan — rincian di HR')
        : (je.memo || '');
      if (je.created_by) pembuat.push(je.created_by);
      const perAkun = [];
      for (const l of kasLines) {
        const a = akunPerCoa.get(l.coa_id);
        const net = num(l.debit) - num(l.kredit);
        perAkun.push({ akun: a, net });
        if (sumber !== 'selisih_kas') barisKas.push([je.id, a.id, rp(net)]);
        const lawan = sumber === 'transfer'
          ? kasLines.filter((x) => x !== l).map((x) => akunPerCoa.get(x.coa_id)?.nama).filter(Boolean)
          : lain.map((c) => `${c.kode} ${c.nama}`);
        mutasiPerAkun.get(a.id).push({
          je_id: je.id,
          nomor: je.nomor || null,
          jam: jamWib(je.created_at),
          sumber,
          sumber_label: LABEL_SUMBER[sumber] || sumber,
          keterangan,
          akun_lawan: lawan.join(', '),
          masuk: rp(l.debit),
          keluar: rp(l.kredit),
          oleh_id: je.created_by || null,
        });
      }
      kasPerJurnal.set(je.id, perAkun);
    }

    // ── Penjualan ───────────────────────────────────────────────────────────
    const orderBaru = await enrichOrdersWithTotals(sbFetch, env, orderBaruRows);
    const perubahan = new Map(); // status_to → order_id pertama kali hari itu
    for (const t of timeline) {
      if (!t.order_id || t.status_from === t.status_to) continue;
      if (!perubahan.has(t.status_to)) perubahan.set(t.status_to, new Map());
      const m = perubahan.get(t.status_to);
      if (!m.has(t.order_id)) m.set(t.order_id, t.created_at);
    }
    const idSelesai = [...(perubahan.get('done')?.keys() || [])];
    const idBatal = [...(perubahan.get('cancelled')?.keys() || [])];

    const jurnalBayar = jurnal.filter((je) => je.source_type === 'order_payment' && isUuid(je.source_id));
    const idBayar = jurnalBayar.map((je) => je.source_id);
    const [bayarRows, orderStatusRows] = await Promise.all([
      inList(idBayar) ? ambil(env, `/order_payments?id=in.(${inList(idBayar)})&select=id,order_id,tipe,nominal`, 'pembayaran') : [],
      orderDenganNilai(env, [...idSelesai, ...idBatal]),
    ]);
    const bayarById = new Map(bayarRows.map((p) => [p.id, p]));
    const orderBayar = await orderDenganNilai(env, bayarRows.map((p) => p.order_id));
    const orderById = new Map([...orderStatusRows, ...orderBayar, ...orderBaru].map((o) => [o.id, o]));
    const ringkasOrder = (o) => ({ id: o.id, nomor: o.nomor_order || null, customer: o.customer_nama || null, nilai: rp(o._total), status: o.status || null });

    const pembayaran = [];
    for (const je of jurnalBayar) {
      const p = bayarById.get(je.source_id);
      const o = p ? orderById.get(p.order_id) : null;
      for (const { akun: a, net } of kasPerJurnal.get(je.id) || []) {
        pembayaran.push({
          je_id: je.id,
          payment_id: je.source_id,
          order_id: p?.order_id || null,
          nomor: o?.nomor_order || null,
          customer: o?.customer_nama || null,
          tipe: p?.tipe || null,
          nominal: rp(net),
          account_id: a.id,
          akun: a.nama,
          tunai: a.tipe === 'kas',
          jam: jamWib(je.created_at),
        });
      }
    }

    // ── Pengadaan ───────────────────────────────────────────────────────────
    const idPoJurnal = [...new Set(jurnal.filter((je) => je.source_type === 'purchase' && isUuid(je.source_id)).map((je) => je.source_id))];
    const idPoTerima = grs.map((g) => g.purchase_id).filter(isUuid);
    const [poJurnalPertama, poRows] = await Promise.all([
      inList(idPoJurnal) ? ambil(env, `/journal_entries?source_type=eq.purchase&source_id=in.(${inList(idPoJurnal)})&select=id,source_id,tanggal,created_at&order=created_at.asc,id.asc&limit=1000`, 'jurnal PO') : [],
      inList([...idPoJurnal, ...idPoTerima]) ? ambil(env, `/purchases?id=in.(${inList([...idPoJurnal, ...idPoTerima])})&select=id,nomor_purchase,tipe,status,total_amount,supplier_id`, 'PO') : [],
    ]);
    const supRows = inList(poRows.map((p) => p.supplier_id))
      ? await ambil(env, `/suppliers?id=in.(${inList(poRows.map((p) => p.supplier_id))})&select=id,nama`, 'supplier')
      : [];
    const supNama = new Map(supRows.map((s) => [s.id, s.nama]));
    const poById = new Map(poRows.map((p) => [p.id, p]));
    const jurnalPertamaPo = new Map();
    for (const j of poJurnalPertama) if (!jurnalPertamaPo.has(j.source_id)) jurnalPertamaPo.set(j.source_id, j);
    const ringkasPo = (id) => {
      const p = poById.get(id) || {};
      return { id, nomor: p.nomor_purchase || null, supplier: supNama.get(p.supplier_id) || null, tipe: p.tipe || null, nilai: rp(p.total_amount), status: p.status || null };
    };
    const poKonfirmasi = [];
    const poBatal = [];
    for (const id of idPoJurnal) {
      const pertama = jurnalPertamaPo.get(id);
      (pertama && String(pertama.tanggal).slice(0, 10) === tanggal ? poKonfirmasi : poBatal).push(ringkasPo(id));
    }
    const barangDiterima = grs.map((g) => ({ id: g.id, ...ringkasPo(g.purchase_id), batal: g.status === 'voided' }));

    // ── Mutasi lain ─────────────────────────────────────────────────────────
    const kasManual = [];
    const transfer = [];
    const bayarHutang = [];
    const totalPerSumber = {};
    for (const je of jurnal) {
      const perAkun = kasPerJurnal.get(je.id);
      if (!perAkun) continue;
      const sumber = je.source_type || 'manual';
      const mutasi = mutasiPerAkun.get(perAkun[0].akun.id).find((m) => m.je_id === je.id);
      if (sumber === 'manual') {
        for (const { akun: a, net } of perAkun) {
          const m = mutasiPerAkun.get(a.id).find((x) => x.je_id === je.id);
          kasManual.push({ je_id: je.id, jam: m.jam, keterangan: m.keterangan, akun: a.nama, akun_lawan: m.akun_lawan, masuk: net > 0 ? rp(net) : 0, keluar: net < 0 ? rp(-net) : 0 });
        }
      } else if (sumber === 'transfer') {
        const keluar = perAkun.find((x) => x.net < 0);
        const masuk = perAkun.find((x) => x.net > 0);
        transfer.push({ je_id: je.id, jam: mutasi.jam, dari: keluar?.akun.nama || null, ke: masuk?.akun.nama || null, nominal: rp(masuk?.net ?? -(keluar?.net || 0)) });
      } else if (sumber === 'hutang_payment') {
        for (const { akun: a, net } of perAkun) bayarHutang.push({ je_id: je.id, jam: mutasi.jam, keterangan: mutasi.keterangan, akun: a.nama, nominal: rp(-net) });
      }
      if (!['manual', 'transfer', 'order_payment'].includes(sumber)) {
        const t = totalPerSumber[sumber] || { label: LABEL_SUMBER[sumber] || sumber, masuk: 0, keluar: 0 };
        for (const { net } of perAkun) { if (net > 0) t.masuk += rp(net); else t.keluar += rp(-net); }
        totalPerSumber[sumber] = t;
      }
    }

    // ── Perlu dicek ─────────────────────────────────────────────────────────
    const perluDicek = [];
    if (bayarHari.length) {
      const ids = inList(bayarHari.map((p) => p.id));
      const berjurnal = new Set((await ambil(env, `/journal_entries?source_type=eq.order_payment&source_id=in.(${ids})&select=source_id&limit=1000`, 'jurnal pembayaran')).map((j) => j.source_id));
      const tanpa = bayarHari.filter((p) => !berjurnal.has(p.id));
      if (tanpa.length) {
        const nomor = await orderDenganNilai(env, tanpa.map((p) => p.order_id));
        const nm = new Map(nomor.map((o) => [o.id, o.nomor_order]));
        perluDicek.push({
          jenis: 'pembayaran_tanpa_jurnal',
          pesan: `${tanpa.length} pembayaran belum punya jurnal (${tanpa.map((p) => `${nm.get(p.order_id) || 'order'} ${fmtRp(p.nominal)}`).join(', ')}) — saldo kas/bank belum memuatnya. Admin: Keuangan → Laporan → posting jurnal yang hilang.`,
        });
      }
    }
    const tunai = pembayaran.filter((p) => p.tunai && p.nominal > 0);
    if (tunai.length) {
      perluDicek.push({
        jenis: 'pembayaran_tunai',
        pesan: `${tunai.length} pembayaran dicatat TUNAI (${fmtRp(tunai.reduce((t, p) => t + p.nominal, 0))}) — pastikan uangnya memang masuk laci, bukan transfer ke rekening.`,
      });
    }
    for (const je of jurnal) {
      if ((je.source_type || 'manual') !== 'manual' || !kasPerJurnal.has(je.id)) continue;
      const tak = asArray(je.journal_lines)
        .filter((l) => num(l.debit) > 0)
        .map((l) => coaById.get(l.coa_id))
        .filter((c) => c && (c.tipe === 'revenue' || c.kode === '5-1001'));
      if (tak.length) {
        const pendapatan = tak.some((c) => c.tipe === 'revenue');
        perluDicek.push({
          jenis: 'akun_tidak_lazim',
          je_id: je.id,
          pesan: `Kas keluar "${je.memo || je.nomor || ''}" dicatat ke ${tak.map((c) => `${c.kode} ${c.nama}`).join(', ')} — ${pendapatan
            ? 'mengurangi pendapatan; refund pelanggan pakai fitur Refund, belanja ke akun beban.'
            : 'HPP sudah dihitung otomatis saat order selesai; belanja bahan lewat PO/Persediaan atau Biaya Material supaya tidak terhitung dua kali.'}`,
        });
      }
    }
    for (const a of akun) {
      if (a.saldo < -0.5) perluDicek.push({ jenis: 'saldo_minus', pesan: `Saldo ${a.nama} di aplikasi minus (${fmtRp(a.saldo)}) — ada uang masuk yang belum dicatat atau pembayaran yang salah akun.` });
    }

    // ── Closing & perubahan sesudahnya ──────────────────────────────────────
    const terakhir = revisiRows[0] || null;
    let berubah = null;
    if (terakhir) {
      const snap = asArray(terakhir.ringkasan?.baris);
      const snapMap = new Map(snap.map((b) => [kunciBaris(b), b]));
      const kiniMap = new Map(barisKas.map((b) => [kunciBaris(b), b]));
      const barisBaru = barisKas.filter((b) => snapMap.get(kunciBaris(b))?.[2] !== b[2]);
      const barisHilang = snap.filter((b) => kiniMap.get(kunciBaris(b))?.[2] !== b[2]);
      const akunBerubah = [];
      for (const s of asArray(terakhir.akun)) {
        const a = akun.find((x) => x.id === s.account_id);
        const dibukukan = s.je_id ? num(s.selisih) : 0;
        const sekarang = a ? rp(a.saldo - dibukukan) : null;
        if (sekarang === null || sekarang !== rp(s.saldo_sistem)) {
          akunBerubah.push({ account_id: s.account_id, nama: s.nama, saldo_saat_closing: rp(s.saldo_sistem), saldo_sekarang: sekarang });
        }
      }
      const ya = barisBaru.length > 0 || barisHilang.length > 0 || akunBerubah.length > 0;
      const semuaMutasi = [...mutasiPerAkun.values()].flat();
      berubah = {
        ya,
        akun: akunBerubah,
        baris_baru: barisBaru.map((b) => semuaMutasi.find((m) => m.je_id === b[0]) || { je_id: b[0] }),
        baris_hilang: barisHilang.map((b) => ({ je_id: b[0], account_id: b[1], nominal: b[2] })),
      };
      if (ya) {
        perluDicek.push({
          jenis: 'berubah_sesudah_closing',
          pesan: `Ada perubahan sesudah closing jam ${jamWib(terakhir.closed_at)}: ${barisBaru.length} transaksi baru/berubah, ${barisHilang.length} dihapus${akunBerubah.length ? `, saldo ${akunBerubah.map((x) => x.nama).join(', ')} bergeser` : ''}.${tanggal === hariIni ? ' Closing ulang supaya tercatat.' : ''}`,
        });
      }
    }

    const nama = await namaPengguna(env, pembuat);
    for (const list of mutasiPerAkun.values()) for (const m of list) m.oleh = nama.get(m.oleh_id) || null;

    const totalOrderBaru = orderBaru.reduce((t, o) => t + rp(o._total), 0);
    return {
      tanggal,
      hari_ini: hariIni,
      bisa_closing: tanggal === hariIni,
      status: !terakhir ? 'belum' : (berubah?.ya ? 'berubah' : 'sudah'),
      akun: akun.map((a) => ({
        account_id: a.id,
        nama: a.nama,
        tipe: a.tipe,
        coa_kode: a.coa_kode,
        saldo_awal: rp(a.saldo_sebelum),
        masuk: rp(a.masuk),
        keluar: rp(a.keluar),
        saldo_sistem: rp(a.saldo),
        modal_laci: a.tipe === 'kas' ? modalLaci.get(a.id) || null : null,
        mutasi: mutasiPerAkun.get(a.id).map(({ oleh_id, ...m }) => m),
      })),
      penjualan: {
        order_baru: { jumlah: orderBaru.length, nilai: totalOrderBaru, daftar: orderBaru.map(ringkasOrder) },
        order_selesai: { jumlah: idSelesai.length, daftar: idSelesai.map((id) => orderById.get(id)).filter(Boolean).map(ringkasOrder) },
        order_batal: { jumlah: idBatal.length, daftar: idBatal.map((id) => orderById.get(id)).filter(Boolean).map(ringkasOrder) },
        pembayaran,
        per_akun: akun.map((a) => ({ account_id: a.id, nama: a.nama, tipe: a.tipe, nominal: pembayaran.filter((p) => p.account_id === a.id).reduce((t, p) => t + p.nominal, 0) })),
      },
      pengadaan: { po_dikonfirmasi: poKonfirmasi, po_dibatalkan: poBatal, barang_diterima: barangDiterima, bayar_hutang: bayarHutang },
      lainnya: { kas_manual: kasManual, transfer, per_sumber: Object.entries(totalPerSumber).map(([sumber, t]) => ({ sumber, ...t })) },
      perlu_dicek: perluDicek,
      closing: terakhir ? ringkasClosing(terakhir) : null,
      revisi: revisiRows.map(ringkasClosing),
      berubah,
      _baris: barisKas,
      _ringkasan: {
        order_baru: orderBaru.length,
        order_baru_nilai: totalOrderBaru,
        order_selesai: idSelesai.length,
        order_batal: idBatal.length,
        pembayaran: pembayaran.length,
        pembayaran_nilai: pembayaran.reduce((t, p) => t + p.nominal, 0),
        po_dikonfirmasi: poKonfirmasi.length,
        barang_diterima: barangDiterima.length,
      },
    };
  }

  function ringkasClosing(r) {
    return {
      id: r.id,
      revisi: r.revisi,
      closed_at: r.closed_at,
      jam: jamWib(r.closed_at),
      closed_by_nama: r.closed_by_nama || null,
      catatan: r.catatan || null,
      akun: asArray(r.akun),
    };
  }

  const publik = (lap) => {
    const { _baris, _ringkasan, ...rest } = lap;
    return rest;
  };

  async function hapusJurnal(env, ids) {
    if (!ids.length) return;
    await sbFetch(env, `/journal_entries?id=in.(${ids.join(',')})`, { method: 'DELETE' }).catch(() => {});
  }

  async function beritahuSelisih(env, { id, tanggal, hasil, user }) {
    const kas = hasil.filter((h) => h.tipe === 'kas' && h.je_id && h.selisih);
    if (!kas.length) return;
    const users = await ambil(env, '/app_users?active=eq.true&select=id,roles(permissions)', 'pengguna');
    const admin = users.filter((u) => asArray(u.roles?.permissions).includes('all') && u.id !== user?.userId).map((u) => u.id);
    if (!admin.length) return;
    const title = 'Selisih kas di closing harian';
    const body = `${tanggal} · ${kas.map((h) => `${h.nama} ${h.selisih < 0 ? 'kurang' : 'lebih'} ${fmtRp(h.selisih)}`).join(', ')} · oleh ${user?.nama || user?.email || 'pengguna'}`;
    const ins = await sbFetch(env, '/notifications', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      // ref_id = tanggal: bell & push membuka Closing Harian di tanggal itu (bukan hari ini).
      body: JSON.stringify(admin.map((uid) => ({ user_id: uid, title, body, type: 'closing_selisih', ref_id: tanggal, read: false }))),
    });
    if (!ins.ok) throw new Error('Gagal menyimpan notifikasi selisih');
    const subs = await ambil(env, `/push_subscriptions?user_id=in.(${admin.join(',')})&select=id,user_id,endpoint,p256dh,auth,app`, 'langganan push');
    if (subs.length) await push(subs, { title, body, tag: `closing-selisih-${id}`, url: `/?closing=${tanggal}` }, env, sbFetch, { app: 'erp' });
  }

  async function simpan(request, env, origin, user, ctx, nowMs) {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') return err('Body request tidak valid', 400, origin);
    const hariIni = todayWib(nowMs);
    if (body.tanggal !== hariIni) {
      return err('Closing hanya bisa untuk hari ini — uang yang dihitung adalah uang sekarang. Hari yang terlewat tercakup closing hari ini.', 422, origin);
    }
    const cp = await findClosedPeriod(sbFetch, env, hariIni);
    if (cp) return err(closedPeriodMessage(cp, 'closing'), 422, origin);

    const lap = await susunLaporan(env, hariIni, nowMs);
    const revisiTerakhir = lap.closing ? lap.closing.revisi : 0;
    if (Number(body.revisi_dasar || 0) !== revisiTerakhir) {
      return err(`Hari ini sudah di-closing lagi (revisi ${revisiTerakhir}) sejak halaman dibuka — angka terbaru dimuat ulang, periksa lalu simpan lagi`, 409, origin);
    }

    const kiriman = new Map(asArray(body.akun).filter((x) => isUuid(x?.account_id)).map((x) => [x.account_id, x]));
    const hasil = [];
    for (const a of lap.akun) {
      const k = kiriman.get(a.account_id);
      const mentah = k?.saldo_fisik;
      const adaFisik = mentah !== null && mentah !== undefined && mentah !== '';
      const fisik = adaFisik ? Number(mentah) : null;
      if (adaFisik && (!Number.isFinite(fisik) || fisik < 0)) return err(`Angka untuk ${a.nama} tidak valid`, 422, origin);
      if (a.tipe === 'kas' && !adaFisik) return err(`Isi uang yang dihitung untuk ${a.nama}`, 422, origin);
      // Hitungan per lembar hanya untuk kas; jumlahnya wajib sama dengan uang dihitung.
      const hitung = a.tipe === 'kas' ? bacaPecahan(k?.pecahan) : null;
      if (hitung?.error) return err(`${a.nama}: ${hitung.error}`, 422, origin);
      if (hitung && hitung.total !== rp(fisik)) {
        return err(`Jumlah pecahan ${a.nama} (${fmtRp(hitung.total)}) tidak sama dengan uang dihitung (${fmtRp(fisik)})`, 422, origin);
      }
      if (!k || rp(k.saldo_sistem) !== a.saldo_sistem) {
        return err(`Saldo ${a.nama} berubah sejak halaman dibuka (${fmtRp(k?.saldo_sistem)} → ${fmtRp(a.saldo_sistem)}) — angka terbaru dimuat ulang, periksa lalu simpan lagi`, 409, origin);
      }
      hasil.push({
        account_id: a.account_id,
        nama: a.nama,
        tipe: a.tipe,
        coa_kode: a.coa_kode,
        saldo_awal: a.saldo_awal,
        masuk: a.masuk,
        keluar: a.keluar,
        saldo_sistem: a.saldo_sistem,
        saldo_fisik: adaFisik ? rp(fisik) : null,
        selisih: adaFisik ? rp(fisik) - a.saldo_sistem : null,
        je_id: null,
        pecahan: hitung?.pecahan || null,
        modal_laci: a.modal_laci,
      });
    }
    const catatan = cleanText(body.catatan, 1000);
    if (hasil.some((h) => h.selisih) && !catatan) {
      return err('Ada selisih — tulis catatan penyebabnya (boleh "belum diketahui")', 422, origin);
    }

    const id = crypto.randomUUID();
    const revisi = revisiTerakhir + 1;
    const dibuat = [];
    try {
      for (const h of hasil) {
        if (h.tipe !== 'kas' || !h.selisih) continue;
        const nilai = Math.abs(h.selisih);
        const kurang = h.selisih < 0;
        h.je_id = await createJournalEntry(sbFetch, env, {
          tanggal: hariIni,
          memo: `Selisih kas ${h.nama} — closing ${hariIni}${revisi > 1 ? ` (revisi ${revisi})` : ''}`,
          source_type: 'selisih_kas',
          source_id: id,
          created_by: isUuid(user?.userId) ? user.userId : null,
          lines: kurang
            ? [{ coa_kode: COA_SELISIH_KAS, debit: nilai, kredit: 0 }, { coa_kode: h.coa_kode, debit: 0, kredit: nilai }]
            : [{ coa_kode: h.coa_kode, debit: nilai, kredit: 0 }, { coa_kode: COA_SELISIH_KAS, debit: 0, kredit: nilai }],
        });
        dibuat.push(h.je_id);
      }
    } catch (e) {
      await hapusJurnal(env, dibuat);
      return err(`Jurnal selisih kas gagal dibuat — closing tidak disimpan: ${e.message}`, 500, origin);
    }

    const ins = await sbFetch(env, '/closing_harian', {
      method: 'POST',
      body: JSON.stringify({
        id,
        tanggal: hariIni,
        revisi,
        akun: hasil,
        ringkasan: { ...lap._ringkasan, baris: lap._baris },
        catatan,
        closed_by: isUuid(user?.userId) ? user.userId : null,
        closed_by_nama: cleanText(user?.nama || user?.email, 100),
      }),
    });
    if (!ins.ok) {
      // Jurnal selisih tidak boleh tertinggal tanpa closing-nya.
      await hapusJurnal(env, dibuat);
      const dobel = ins.status === 409 || ins.data?.code === '23505';
      return err(dobel
        ? 'Closing ini baru saja tersimpan (tekan dua kali, atau orang lain) — angka terbaru dimuat ulang'
        : sbErrorMessage(ins, 'Gagal menyimpan closing'), dobel ? 409 : 500, origin);
    }

    const tugas = beritahuSelisih(env, { id, tanggal: hariIni, hasil, user })
      .catch((e) => console.warn('[closing-harian] notifikasi selisih', e?.message || e));
    if (ctx?.waitUntil) ctx.waitUntil(tugas); else await tugas;

    return respond(publik(await susunLaporan(env, hariIni, nowMs)), 201, origin);
  }

  async function riwayat(env, origin, url, nowMs) {
    const hariIni = todayWib(nowMs);
    const to = isIsoDate(url.searchParams.get('to')) ? url.searchParams.get('to') : hariIni;
    const from = isIsoDate(url.searchParams.get('from')) ? url.searchParams.get('from') : `${to.slice(0, 7)}-01`;
    if (from > to) return err('Rentang tanggal terbalik', 422, origin);
    if (Date.parse(to) - Date.parse(from) > 400 * 86400e3) return err('Rentang riwayat maksimal ±1 tahun', 422, origin);

    const [rows, aktivitas] = await Promise.all([
      ambilSemua(env, `/closing_harian?tanggal=gte.${from}&tanggal=lte.${to}&select=id,tanggal,revisi,akun,catatan,closed_by_nama,closed_at&order=tanggal.desc,revisi.desc`, 'closing'),
      ambilSemua(env, `/journal_entries?tanggal=gte.${from}&tanggal=lte.${to}&${BUKAN_AKTIVITAS}&select=tanggal&order=tanggal.desc,id.asc`, 'jurnal'),
    ]);
    const perHari = new Map();
    for (const r of rows) {
      const t = String(r.tanggal).slice(0, 10);
      if (!perHari.has(t)) perHari.set(t, []);
      perHari.get(t).push(r);
    }
    const hari = [...new Set([...aktivitas.map((j) => String(j.tanggal).slice(0, 10)), ...perHari.keys()])]
      .filter((t) => t <= hariIni)
      .sort((a, b) => b.localeCompare(a));
    const daftar = hari.map((t) => {
      const revs = perHari.get(t) || [];
      const akhir = revs[0];
      if (!akhir) return { tanggal: t, status: 'tidak', revisi: 0 };
      const selisihKas = revs.reduce((tot, r) => tot + asArray(r.akun).filter((a) => a.tipe === 'kas' && a.je_id).reduce((s, a) => s + num(a.selisih), 0), 0);
      const bank = asArray(akhir.akun).filter((a) => a.tipe !== 'kas' && a.selisih !== null && a.selisih !== undefined);
      return {
        tanggal: t,
        status: 'sudah',
        revisi: akhir.revisi,
        jam: jamWib(akhir.closed_at),
        closed_by_nama: akhir.closed_by_nama || null,
        catatan: akhir.catatan || null,
        selisih_kas_dibukukan: rp(selisihKas),
        selisih_bank: bank.map((a) => ({ nama: a.nama, selisih: rp(a.selisih) })),
      };
    });
    return ok({
      from,
      to,
      hari: daftar,
      ringkasan: {
        hari_closing: daftar.filter((d) => d.status === 'sudah').length,
        hari_terlewat: daftar.filter((d) => d.status === 'tidak' && d.tanggal < hariIni).length,
        selisih_kas_dibukukan: daftar.reduce((t, d) => t + (d.selisih_kas_dibukukan || 0), 0),
      },
    }, origin);
  }

  const respPengaturan = (row) => ({
    jam_pengingat: jamValid(row?.closing_reminder_time) || JAM_PENGINGAT_BAWAAN,
    bawaan: JAM_PENGINGAT_BAWAAN,
    modal_laci: Object.fromEntries(petaModalLaci(row?.closing_modal_laci)),
  });

  async function pengaturan(request, env, origin, user) {
    const baca = async () => (await ambil(env, '/settings?id=eq.1&select=closing_reminder_time,closing_modal_laci&limit=1', 'pengaturan'))[0];
    if (request.method === 'GET') return ok(respPengaturan(await baca()), origin);
    if (request.method === 'PUT') {
      if (!isAdmin(user)) return err('Hanya Admin yang bisa mengubah pengaturan closing', 403, origin);
      const body = await request.json().catch(() => ({}));
      const patch = {};
      if (body?.jam_pengingat !== undefined) {
        const jam = jamValid(body.jam_pengingat);
        if (!jam || jam < '06:00' || jam >= JAM_PENGINGAT_AKHIR) {
          return err(`Jam pengingat harus antara 06.00 dan ${JAM_PENGINGAT_AKHIR.replace(':', '.')} (format JJ:MM)`, 422, origin);
        }
        patch.closing_reminder_time = jam;
      }
      // Modal laci: { account_id: rupiah } — 0/null menghapus; akun lain tidak tersentuh.
      if (body?.modal_laci !== undefined) {
        const m = body.modal_laci;
        if (!m || typeof m !== 'object' || Array.isArray(m)) return err('Modal laci tidak valid', 422, origin);
        const ids = Object.keys(m);
        if (!ids.length || ids.some((id) => !isUuid(id))) return err('Akun modal laci tidak valid', 422, origin);
        for (const v of Object.values(m)) {
          const n = v === null || v === '' ? 0 : Number(v);
          if (!Number.isInteger(n) || n < 0 || n > MODAL_LACI_MAKS) return err(`Modal laci harus rupiah bulat 0–${fmtRp(MODAL_LACI_MAKS)}`, 422, origin);
        }
        const akunKas = await ambil(env, `/accounts?id=in.(${ids.join(',')})&select=id,tipe`, 'akun');
        if (akunKas.length !== ids.length || akunKas.some((a) => a.tipe !== 'kas')) {
          return err('Modal laci hanya untuk akun bertipe kas', 422, origin);
        }
        const peta = petaModalLaci((await baca())?.closing_modal_laci);
        for (const [id, v] of Object.entries(m)) {
          const n = v === null || v === '' ? 0 : Number(v);
          if (n > 0) peta.set(id, n); else peta.delete(id);
        }
        patch.closing_modal_laci = Object.fromEntries(peta);
      }
      if (!Object.keys(patch).length) return err('Tidak ada yang diubah — kirim jam_pengingat atau modal_laci', 422, origin);
      const upd = await sbFetch(env, '/settings?id=eq.1', { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(patch) });
      if (!upd.ok) return err(sbErrorMessage(upd, 'Gagal menyimpan pengaturan closing'), 500, origin);
      return ok(respPengaturan(asArray(upd.data)[0] || await baca()), origin);
    }
    return err('Method tidak diizinkan', 405, origin);
  }

  return async function handleClosingHarian(request, env, origin, sub, user, ctx) {
    try {
      if (!bolehClosing(user)) return err('Butuh izin Closing harian (Manajemen User → peran → Keuangan)', 403, origin);
      const nowMs = now();
      const url = new URL(request.url);
      if (!sub) {
        if (request.method === 'GET') {
          const hariIni = todayWib(nowMs);
          const tanggal = url.searchParams.get('tanggal') || hariIni;
          if (!isIsoDate(tanggal)) return err('Tanggal tidak valid', 422, origin);
          if (tanggal > hariIni) return err('Tanggal di masa depan', 422, origin);
          return ok(publik(await susunLaporan(env, tanggal, nowMs)), origin);
        }
        if (request.method === 'POST') return await simpan(request, env, origin, user, ctx, nowMs);
        return err('Method tidak diizinkan', 405, origin);
      }
      if (sub === 'riwayat' && request.method === 'GET') return await riwayat(env, origin, url, nowMs);
      if (sub === 'pengaturan') return await pengaturan(request, env, origin, user);
      return err('Not found', 404, origin);
    } catch (e) {
      if (e instanceof ClosingError) return err(e.message, e.status, origin);
      console.error('[closing-harian]', e);
      return err(e?.message || 'Gagal memproses closing harian', 500, origin);
    }
  };
}

/**
 * Pengingat closing: sejak jam pengingat (bawaan 16.30) sampai 21.00 WIB, sekali per hari,
 * hanya kalau hari ini ada aktivitas dan belum di-closing. Dipanggil cron tiap 5 menit.
 * TIDAK PERNAH melempar — cron yang sama juga menjalankan artikel, CRM, dan langganan.
 */
export async function runClosingReminders({ sbFetch, env, now = new Date(), push = sendPushToMany }) {
  const result = { notified: 0, skipped: null, errors: [] };
  try {
    const ms = now.getTime();
    const jam = jamSekarangWib(ms);
    if (jam < '06:00' || jam >= JAM_PENGINGAT_AKHIR) { result.skipped = 'di luar jam'; return result; }
    const get = async (path) => {
      const r = await sbFetch(env, path);
      if (!r.ok) throw new Error(sbErrorMessage(r, 'Gagal memuat data'));
      return asArray(r.data);
    };
    const set = await get('/settings?id=eq.1&select=closing_reminder_time&limit=1');
    const jamPengingat = jamValid(set[0]?.closing_reminder_time) || JAM_PENGINGAT_BAWAAN;
    if (jam < jamPengingat) { result.skipped = 'belum jamnya'; return result; }

    const hariIni = todayWib(ms);
    if ((await get(`/closing_harian?tanggal=eq.${hariIni}&select=id&limit=1`)).length) { result.skipped = 'sudah closing'; return result; }
    if ((await get(`/notifications?type=eq.closing_harian&ref_id=eq.${hariIni}&select=id&limit=1`)).length) { result.skipped = 'sudah diingatkan'; return result; }
    const [jurnal, order] = await Promise.all([
      get(`/journal_entries?tanggal=eq.${hariIni}&${BUKAN_AKTIVITAS}&select=id&limit=1`),
      get(`/orders?created_at=gte.${wibDayStartUtc(hariIni)}&created_at=lt.${wibDayStartUtc(addDays(hariIni, 1))}&select=id&limit=1`),
    ]);
    if (!jurnal.length && !order.length) { result.skipped = 'tanpa aktivitas'; return result; }

    const users = await get('/app_users?active=eq.true&select=id,roles(permissions)');
    const penerima = users.filter((u) => penerimaClosing(u.roles?.permissions)).map((u) => u.id);
    if (!penerima.length) { result.skipped = 'tanpa penerima'; return result; }
    // Judul sengaja tanpa kata pemicu ikon bell (selesai/desain/revisi/produksi/jadwal).
    const title = 'Closing kas hari ini';
    const body = 'Hari ini belum di-closing — hitung uang kas lalu cocokkan di menu Closing Harian.';
    const ins = await sbFetch(env, '/notifications', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify(penerima.map((uid) => ({ user_id: uid, title, body, type: 'closing_harian', ref_id: hariIni, read: false }))),
    });
    if (!ins.ok) throw new Error('Gagal menyimpan notifikasi');
    const subs = await get(`/push_subscriptions?user_id=in.(${penerima.join(',')})&select=id,user_id,endpoint,p256dh,auth,app`);
    if (subs.length) await push(subs, { title, body, tag: `closing-${hariIni}`, url: `/?closing=${hariIni}` }, env, sbFetch, { app: 'erp' }).catch(() => {});
    result.notified = penerima.length;
  } catch (e) {
    result.errors.push(e?.message || String(e));
    console.warn('[closing-harian] pengingat', e?.message || e);
  }
  return result;
}
