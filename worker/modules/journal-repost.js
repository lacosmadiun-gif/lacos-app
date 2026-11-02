/**
 * Pembentuk jurnal yang dipakai bersama oleh handler normal DAN endpoint
 * repost (/finance/repost-missing-journals).
 *
 * KENAPA MODUL INI ADA
 * Jurnal bisa gagal terbentuk tanpa siapa pun tahu: pemanggilannya dibungkus
 * `.catch(e => console.warn(...))` lalu dijalankan lewat ctx.waitUntil(), jadi
 * kegagalan tidak pernah sampai ke user maupun ke response. Pada 18–20 Agustus
 * 2026, 34 jurnal hilang begini ketika UNIQUE(nomor) mulai menolak nomor kembar
 * yang dikarang worker versi lama.
 *
 * Untuk membentuk ulang jurnal yang hilang, logikanya HARUS sama persis dengan
 * saat posting normal — kalau ditulis ulang khusus untuk backfill, angkanya
 * cepat menyimpang dari perilaku asli. Karena itu fungsi di sini adalah satu-
 * satunya implementasi, dan handler normal ikut memanggilnya.
 */
import { createJournalEntry } from './journal-helper.js';
import { sbFetchAll, todayWib } from './hr-common.js';
import { getHppMethod, coaPembelianBahan } from './hpp-method.js';

/**
 * Tanggal jurnal (WIB) dari timestamptz/date. `slice(0, 10)` pada timestamptz
 * memberi tanggal UTC — transaksi pukul 00.00–06.59 WIB jatuh ke kemarin.
 */
export function tanggalWib(value) {
  if (!value) return todayWib();
  const s = String(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? todayWib(ms) : todayWib();
}

/** COA kas/bank yang tertaut ke sebuah akun. Default 1-1101 (Kas Kecil). */
export async function resolveAccountCoa(sbFetch, env, accountId) {
  if (!accountId) return '1-1101';
  const { data } = await sbFetch(env, `/chart_of_accounts?linked_account_id=eq.${accountId}&select=kode&limit=1`);
  return (Array.isArray(data) && data[0]?.kode) ? data[0].kode : '1-1101';
}

/**
 * Jurnal pembayaran order — accrual basis.
 * - Order BELUM done saat pembayaran: pendapatan belum diakui → Uang Muka (2-1001).
 * - Order SUDAH done saat pembayaran: pendapatan & piutang sudah diakui → pelunasan
 *   menutup Piutang Usaha (1-1200).
 * - Refund (nominal negatif): uang kembali ke pelanggan → Dr Uang Muka / Cr kas-bank.
 *   Refund order yang sudah selesai hanya untuk kelebihan bayar, yang memang tetap
 *   tinggal di Uang Muka (orders-core: kelebihanUangMuka).
 *
 * "Saat pembayaran" penting untuk repost: pemanggil repost mengirim `order.done_at`
 * (dari order_timeline). Tanpa itu dipakai status sekarang — benar untuk posting
 * normal (pembayaran baru dicatat sekarang), salah untuk pembayaran lama.
 */
export async function postOrderPaymentJournal(sbFetch, env, { payment, order, accountId, createdBy = null }) {
  const nominal = Number(payment.nominal) || 0;
  const refund = payment.tipe === 'refund' || nominal < 0;
  const jumlah = Math.abs(nominal);
  if (!jumlah) throw new Error('Nominal pembayaran 0 — tidak ada yang dijurnal');

  const tipeLabel = payment.tipe === 'dp' && payment.nomor_seq
    ? `DP #${payment.nomor_seq}`
    : payment.tipe
      ? payment.tipe.charAt(0).toUpperCase() + payment.tipe.slice(1)
      : 'Pembayaran';
  const memo = `${tipeLabel} - ${order?.nomor_order || `Order ${payment.order_id}`}`;
  const waktuBayar = payment.tanggal || payment.created_at || null;
  const tanggal = tanggalWib(waktuBayar);
  const sudahDone = order?.done_at
    ? Boolean(waktuBayar) && Date.parse(waktuBayar) >= Date.parse(order.done_at)
    : order?.status === 'done';
  const lawanCoa = !refund && sudahDone ? '1-1200' : '2-1001';
  const kasCoa = await resolveAccountCoa(sbFetch, env, accountId);

  return createJournalEntry(sbFetch, env, {
    tanggal,
    memo,
    source_type: 'order_payment',
    source_id: payment.id,
    created_by: createdBy,
    lines: refund
      ? [
          { coa_kode: lawanCoa, debit: jumlah, kredit: 0, keterangan: memo },
          { coa_kode: kasCoa,   debit: 0, kredit: jumlah, keterangan: memo },
        ]
      : [
          { coa_kode: kasCoa,   debit: jumlah, kredit: 0, keterangan: memo },
          { coa_kode: lawanCoa, debit: 0, kredit: jumlah, keterangan: memo },
        ],
  });
}

/**
 * Jurnal pembelian. Bahan baku: perpetual/periodik → ASET (1-1300), beban baru diakui lewat
 * HPP/opname; metode beban (buku baru 1 Nov 2026) → langsung 5-1002 Biaya Material.
 * - cash   : Cr kas/bank
 * - credit : Cr Hutang Usaha (2-1002)
 */
export async function postPurchaseJournal(sbFetch, env, { purchase, totalAmount, supplierNama, accountId, tanggal, createdBy = null }) {
  const tgl = tanggalWib(tanggal || purchase.created_at);
  const lawanCoa = purchase.tipe === 'credit'
    ? '2-1002'
    : await resolveAccountCoa(sbFetch, env, accountId);

  const kategori = purchase.kategori || 'bahan_baku';
  let debitCoa = coaPembelianBahan(await getHppMethod(sbFetch, env), tgl);
  let kategoriLabel = 'Bahan Baku';

  if (kategori === 'bahan_penolong') {
    debitCoa = '5-2003';
    kategoriLabel = 'Bahan Penolong & Kimia';
  } else if (kategori === 'subkon') {
    debitCoa = '5-2004';
    kategoriLabel = 'Cetak Vendor / Subkon';
  } else if (kategori === 'perlengkapan') {
    debitCoa = '5-3003';
    kategoriLabel = 'Perlengkapan';
  }

  const memo = purchase.tipe === 'credit'
    ? `Pembelian Kredit (${kategoriLabel}) – ${supplierNama}`
    : `Pembelian ${kategoriLabel} – ${supplierNama}`;

  return createJournalEntry(sbFetch, env, {
    tanggal: tgl,
    memo,
    source_type: 'purchase',
    source_id: purchase.id,
    created_by: createdBy,
    lines: [
      { coa_kode: debitCoa, debit: totalAmount, kredit: 0 },
      { coa_kode: lawanCoa, debit: 0, kredit: totalAmount },
    ],
  });
}

/**
 * Jurnal transfer antar kas/bank: debit akun tujuan, kredit akun asal.
 *
 * COA di-resolve lewat `linked_account_id`. Kalau akunnya belum punya COA,
 * fungsi ini MENOLAK, bukan diam-diam jatuh ke 1-1101/1-1102 seperti versi
 * lama — memasukkan uang ke akun yang salah lebih berbahaya daripada gagal
 * terang-terangan.
 */
export async function postTransferJournal(sbFetch, env, { transferId, fromAccountId, toAccountId, nominal, tanggal, keterangan, createdBy = null }) {
  const [fromRes, toRes] = await Promise.all([
    sbFetch(env, `/chart_of_accounts?linked_account_id=eq.${fromAccountId}&select=kode,nama&limit=1`),
    sbFetch(env, `/chart_of_accounts?linked_account_id=eq.${toAccountId}&select=kode,nama&limit=1`),
  ]);
  const fromCoa = Array.isArray(fromRes.data) ? fromRes.data[0] : null;
  const toCoa   = Array.isArray(toRes.data)   ? toRes.data[0]   : null;
  if (!fromCoa) throw new Error('Akun asal belum punya COA terkait — hubungkan dulu dari tab COA');
  if (!toCoa)   throw new Error('Akun tujuan belum punya COA terkait — hubungkan dulu dari tab COA');

  return createJournalEntry(sbFetch, env, {
    tanggal,
    memo: keterangan || `Transfer ${fromCoa.nama} → ${toCoa.nama}`,
    source_type: 'transfer',
    source_id: transferId,
    created_by: createdBy,
    lines: [
      { coa_kode: toCoa.kode,   debit: nominal, kredit: 0, keterangan: `Masuk dari ${fromCoa.nama}` },
      { coa_kode: fromCoa.kode, debit: 0, kredit: nominal, keterangan: `Keluar ke ${toCoa.nama}` },
    ],
  });
}

const asArr = v => (Array.isArray(v) ? v : []);

/**
 * Ambil daftar dan GAGALKAN kalau responsnya bukan array.
 *
 * Versi pertama fungsi ini memakai `asArr()` langsung pada hasil sbFetch, jadi
 * ketika select menyebut kolom yang tidak ada (`account_id` — ternyata tidak
 * pernah disimpan di order_payments/purchases), PostgREST membalas 400 dan
 * hasilnya berubah jadi array kosong. Endpoint melaporkan "0 jurnal hilang"
 * padahal ada 19. Kegagalan yang menyamar jadi 'tidak ada apa-apa' persis
 * seperti inilah yang membuat 34 jurnal hilang tanpa ketahuan.
 */
async function fetchList(sbFetch, env, path, label) {
  // Dipaging: PostgREST memotong di max_rows (1000) berapa pun `limit`-nya. Daftar
  // jurnal yang terpotong membuat jurnal ke-1001 dan seterusnya terlihat "hilang",
  // lalu repost membentuknya LAGI — jurnal ganda.
  const res = await sbFetchAll(sbFetch, env, path);
  if (!res.ok) throw new Error(`Gagal ambil ${label}: ${res.error}`);
  if (res.truncated) throw new Error(`Daftar ${label} melebihi batas baca`);
  return res.data;
}

/**
 * Cari transaksi operasional yang belum punya jurnal.
 *
 * Order dengan nilai 0 sengaja dilewati: tidak ada yang perlu dijurnal, dan
 * memang tidak pernah dibuatkan jurnal sejak awal.
 */
export async function findMissingJournals(sbFetch, env) {
  const [payRes, purRes, trfRes, ordRes, jeRes, cpRes, doneRes] = await Promise.all([
    fetchList(sbFetch, env, '/order_payments?select=id,order_id,tanggal,created_at,nominal,tipe,nomor_seq&order=id.asc', 'order_payments'),
    fetchList(sbFetch, env, '/purchases?status=neq.draft&select=id,tipe,status,total_amount,supplier_id,created_at,nomor_purchase&order=id.asc', 'purchases'),
    fetchList(sbFetch, env, '/account_transfers?select=id,from_account_id,to_account_id,nominal,tanggal,keterangan&order=id.asc', 'account_transfers'),
    fetchList(sbFetch, env, '/orders?status=eq.done&select=id,nomor_order,order_type,status,updated_at&order=id.asc', 'orders'),
    fetchList(sbFetch, env, '/journal_entries?select=id,source_type,source_id,journal_lines(id)&order=id.asc', 'journal_entries'),
    fetchList(sbFetch, env, '/closed_periods?select=period_start,period_end&order=period_start.asc', 'closed_periods'),
    fetchList(sbFetch, env, '/order_timeline?status_to=eq.done&select=order_id,created_at&order=created_at.asc,id.asc', 'order_timeline'),
  ]).then(r => r.map(data => ({ data })));

  // Transaksi bertanggal di periode tertutup tidak dicari: jurnalnya sudah dikunci — atau sudah
  // DIARSIP (buku baru 1 Nov 2026: jurnal sebelum itu dipindah ke *_arsip_20261101). Tanpa
  // penjaga ini, seluruh transaksi lama terlihat "belum dijurnal" dan repost menjurnalnya lagi.
  const tutup = asArr(cpRes.data);
  const diTutup = (tgl) => !!tgl && tutup.some(c => tgl >= String(c.period_start) && tgl <= String(c.period_end));
  const tglSelesai = new Map();
  for (const t of asArr(doneRes.data)) tglSelesai.set(t.order_id, tanggalWib(t.created_at)); // terakhir menang

  // Jurnal HANYA dianggap ada kalau punya baris. Header tanpa baris tidak
  // memindahkan apa pun di buku besar, tapi cukup untuk membuat pengecekan
  // "sudah berjurnal?" menjawab ya — sehingga transaksinya tidak pernah
  // di-repost dan uangnya hilang dari laporan tanpa jejak. Ini terjadi ketika
  // insert baris gagal (batas subrequest Workers) dan rollback header-nya ikut
  // gagal karena rollback itu sendiri butuh subrequest.
  const jeRows = asArr(jeRes.data);
  const posted = new Set(
    jeRows
      .filter(j => j.source_id && asArr(j.journal_lines).length > 0)
      .map(j => `${j.source_type}:${j.source_id}`),
  );
  const belum = (tipe, id) => !posted.has(`${tipe}:${id}`);
  const tglBayar = (p) => String(p.tanggal || '').slice(0, 10) || tanggalWib(p.created_at);

  // Header tanpa baris dilaporkan terpisah supaya bisa dibersihkan.
  const jurnalHantu = jeRows
    .filter(j => asArr(j.journal_lines).length === 0)
    .map(j => ({ id: j.id, source_type: j.source_type, source_id: j.source_id }));

  // Order bernilai 0 tidak dijurnal — cek nilainya dari item.
  const doneOrders = asArr(ordRes.data)
    .filter(o => belum('order_done', o.id) && !diTutup(tglSelesai.get(o.id) || tanggalWib(o.updated_at)));
  let orderDone = [];
  if (doneOrders.length) {
    const ids = doneOrders.map(o => o.id).join(',');
    const items = await fetchList(sbFetch, env, `/order_items?order_id=in.(${ids})&select=id,order_id,qty,harga_satuan&order=id.asc`, 'order_items');
    const nilai = new Map();
    for (const it of items) {
      nilai.set(it.order_id, (nilai.get(it.order_id) || 0) + (Number(it.qty) || 0) * (Number(it.harga_satuan) || 0));
    }
    orderDone = doneOrders
      .map(o => ({ ...o, nilai: nilai.get(o.id) || 0 }))
      .filter(o => o.nilai > 0);
  }

  return {
    jurnal_hantu: jurnalHantu,
    order_payment: asArr(payRes.data).filter(p => belum('order_payment', p.id) && !diTutup(tglBayar(p))),
    purchase:      asArr(purRes.data).filter(p => belum('purchase', p.id) && !diTutup(tanggalWib(p.created_at))),
    transfer:      asArr(trfRes.data).filter(t => belum('transfer', t.id) && !diTutup(String(t.tanggal || '').slice(0, 10))),
    order_done:    orderDone,
  };
}
