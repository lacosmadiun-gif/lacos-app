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

/** COA kas/bank yang tertaut ke sebuah akun. Default 1-1101 (Kas Kecil). */
export async function resolveAccountCoa(sbFetch, env, accountId) {
  if (!accountId) return '1-1101';
  const { data } = await sbFetch(env, `/chart_of_accounts?linked_account_id=eq.${accountId}&select=kode&limit=1`);
  return (Array.isArray(data) && data[0]?.kode) ? data[0].kode : '1-1101';
}

/**
 * Jurnal pembayaran order — accrual basis.
 * - Order BELUM done: pendapatan belum diakui → masuk Uang Muka (2-1001).
 * - Order SUDAH done: pendapatan & piutang sudah diakui saat selesai →
 *   pelunasan menutup Piutang Usaha (1-1200).
 */
export async function postOrderPaymentJournal(sbFetch, env, { payment, order, accountId, createdBy = null }) {
  const tipeLabel = payment.tipe === 'dp' && payment.nomor_seq
    ? `DP #${payment.nomor_seq}`
    : payment.tipe
      ? payment.tipe.charAt(0).toUpperCase() + payment.tipe.slice(1)
      : 'Pembayaran';
  const memo = `${tipeLabel} - ${order?.nomor_order || `Order ${payment.order_id}`}`;
  const tanggal = (payment.tanggal || payment.created_at || new Date().toISOString()).slice(0, 10);
  const lawanCoa = order?.status === 'done' ? '1-1200' : '2-1001';
  const kasCoa = await resolveAccountCoa(sbFetch, env, accountId);

  return createJournalEntry(sbFetch, env, {
    tanggal,
    memo,
    source_type: 'order_payment',
    source_id: payment.id,
    created_by: createdBy,
    lines: [
      { coa_kode: kasCoa,   debit: Number(payment.nominal), kredit: 0, keterangan: memo },
      { coa_kode: lawanCoa, debit: 0, kredit: Number(payment.nominal), keterangan: memo },
    ],
  });
}

/**
 * Jurnal pembelian (perpetual inventory): material masuk sebagai ASET (1-1300),
 * bukan beban — beban baru diakui lewat HPP saat order selesai.
 * - cash   : Cr kas/bank
 * - credit : Cr Hutang Usaha (2-1002)
 */
export async function postPurchaseJournal(sbFetch, env, { purchase, totalAmount, supplierNama, accountId, tanggal, createdBy = null }) {
  const tgl = (tanggal || purchase.created_at || new Date().toISOString()).slice(0, 10);
  const lawanCoa = purchase.tipe === 'credit'
    ? '2-1002'
    : await resolveAccountCoa(sbFetch, env, accountId);

  const kategori = purchase.kategori || 'bahan_baku';
  let debitCoa = '1-1300';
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
  const res = await sbFetch(env, path);
  if (!res.ok || !Array.isArray(res.data)) {
    throw new Error(`Gagal ambil ${label}: ${JSON.stringify(res.data)}`);
  }
  return res.data;
}

/**
 * Cari transaksi operasional yang belum punya jurnal.
 *
 * Order dengan nilai 0 sengaja dilewati: tidak ada yang perlu dijurnal, dan
 * memang tidak pernah dibuatkan jurnal sejak awal.
 */
export async function findMissingJournals(sbFetch, env) {
  const [payRes, purRes, trfRes, ordRes, jeRes] = await Promise.all([
    fetchList(sbFetch, env, '/order_payments?select=id,order_id,tanggal,created_at,nominal,tipe,nomor_seq&limit=5000', 'order_payments'),
    fetchList(sbFetch, env, '/purchases?status=neq.draft&select=id,tipe,status,total_amount,supplier_id,created_at,nomor_purchase&limit=2000', 'purchases'),
    fetchList(sbFetch, env, '/account_transfers?select=id,from_account_id,to_account_id,nominal,tanggal,keterangan&limit=2000', 'account_transfers'),
    fetchList(sbFetch, env, '/orders?status=eq.done&select=id,nomor_order,order_type,status,updated_at&limit=5000', 'orders'),
    fetchList(sbFetch, env, '/journal_entries?select=id,source_type,source_id,journal_lines(id)&limit=20000', 'journal_entries'),
  ]).then(r => r.map(data => ({ data })));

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

  // Header tanpa baris dilaporkan terpisah supaya bisa dibersihkan.
  const jurnalHantu = jeRows
    .filter(j => asArr(j.journal_lines).length === 0)
    .map(j => ({ id: j.id, source_type: j.source_type, source_id: j.source_id }));

  // Order bernilai 0 tidak dijurnal — cek nilainya dari item.
  const doneOrders = asArr(ordRes.data).filter(o => belum('order_done', o.id));
  let orderDone = [];
  if (doneOrders.length) {
    const ids = doneOrders.map(o => o.id).join(',');
    const { data: items } = await sbFetch(env, `/order_items?order_id=in.(${ids})&select=order_id,qty,harga_satuan&limit=20000`);
    const nilai = new Map();
    for (const it of asArr(items)) {
      nilai.set(it.order_id, (nilai.get(it.order_id) || 0) + (Number(it.qty) || 0) * (Number(it.harga_satuan) || 0));
    }
    orderDone = doneOrders
      .map(o => ({ ...o, nilai: nilai.get(o.id) || 0 }))
      .filter(o => o.nilai > 0);
  }

  return {
    jurnal_hantu: jurnalHantu,
    order_payment: asArr(payRes.data).filter(p => belum('order_payment', p.id)),
    purchase:      asArr(purRes.data).filter(p => belum('purchase', p.id)),
    transfer:      asArr(trfRes.data).filter(t => belum('transfer', t.id)),
    order_done:    orderDone,
  };
}
