import { validateDeps } from './contracts.js';
import { postOrderPaymentJournal, tanggalWib } from './journal-repost.js';
import { hasExactPerm } from './hr-common.js';

const TIPE_BAYAR = ['dp', 'pelunasan', 'lunas'];

const totalBersih = rows => rows.reduce((s, p) => s + (Number(p.nominal) || 0), 0);
const rupiah = n => `Rp${Math.round(n).toLocaleString('id-ID')}`;

/**
 * Pembayaran & refund order.
 *
 * Refund = uang kembali ke pelanggan. Disimpan sebagai baris `tipe='refund'`
 * bernilai NEGATIF, sehingga semua yang menjumlah `nominal` (total dibayar, sisa
 * tagihan, CRM, P&L per order, pengakuan pendapatan saat done) otomatis bersih.
 * Jurnalnya Dr Uang Muka (2-1001) / Cr kas-bank — bukan mendebit pendapatan
 * seperti koreksi manual dulu: pendapatan baru diakui saat order selesai, dari
 * uang yang benar-benar tersisa.
 *
 * Invarian: total bersih per order tidak pernah < 0. Refund dibatasi uang yang
 * sudah diterima (order selesai: hanya kelebihan bayar yang tersisa di Uang Muka),
 * dan pembayaran tidak bisa dihapus kalau refund-nya jadi melebihi sisa.
 */
export function createOrderPaymentHandler({ sbFetch, ok, err, respond, hasPermission }) {
  validateDeps('createOrderPaymentHandler', { sbFetch, ok, err, respond }, ['sbFetch', 'ok', 'err', 'respond']);
  // Izin eksak ('all', modul 'penjualan', atau kuncinya). Tanpa hasPermission (tes) tidak diperiksa.
  const izin = (user, key) => (hasPermission ? hasExactPerm(user, key) : true);

  async function periodeTertutup(env, tanggal) {
    const { ok: o, data } = await sbFetch(env,
      `/closed_periods?period_start=lte.${tanggal}&period_end=gte.${tanggal}&select=id&limit=1`);
    if (!o) return null;
    return Array.isArray(data) && data.length > 0;
  }

  /** Saldo Uang Muka (2-1001) milik satu order dari jurnalnya sendiri — kelebihan bayar order selesai. */
  async function saldoUangMuka(env, orderId, paymentIds) {
    const coa = await sbFetch(env, '/chart_of_accounts?kode=eq.2-1001&select=id&limit=1');
    const umId = Array.isArray(coa.data) ? coa.data[0]?.id : null;
    if (!coa.ok || !umId) return null;
    const ids = [orderId, ...paymentIds].join(',');
    const res = await sbFetch(env,
      `/journal_entries?source_id=in.(${ids})&source_type=in.(order_payment,order_done,order_ppn,order_pph)` +
      `&select=id,journal_lines!inner(debit,kredit)&journal_lines.coa_id=eq.${umId}`);
    if (!res.ok || !Array.isArray(res.data)) return null;
    let saldo = 0;
    for (const je of res.data) {
      for (const l of je.journal_lines || []) saldo += (Number(l.kredit) || 0) - (Number(l.debit) || 0);
    }
    return saldo;
  }

  async function catatRefund(request, env, origin, orderId, user, body) {
    if (!izin(user, 'penjualan:refund')) return err('Butuh izin Refund untuk mengembalikan uang pelanggan', 403, origin);
    const nominal = Math.round(Number(body.nominal) || 0);
    if (!(nominal > 0)) return err('Nominal refund harus lebih dari 0.', 422, origin);
    const accountId = body.account_id || null;
    if (!accountId) return err('Pilih akun kas/bank asal uang refund.', 422, origin);

    const [orderRes, paysRes] = await Promise.all([
      sbFetch(env, `/orders?id=eq.${orderId}&select=id,nomor_order,status`),
      sbFetch(env, `/order_payments?order_id=eq.${orderId}&select=id,nominal`),
    ]);
    if (!orderRes.ok || !paysRes.ok) return err('Gagal memuat order', 502, origin);
    const order = Array.isArray(orderRes.data) ? orderRes.data[0] : null;
    if (!order) return err('Order tidak ditemukan', 404, origin);
    const pays = Array.isArray(paysRes.data) ? paysRes.data : [];
    const diterima = totalBersih(pays);

    let batas = diterima;
    let alasan = `Refund melebihi uang yang sudah diterima (${rupiah(Math.max(0, diterima))}).`;
    if (order.status === 'done') {
      // Pendapatan sudah diakui dari uang muka; yang masih bisa dikembalikan hanya
      // kelebihan bayar yang tersisa di Uang Muka order ini.
      const sisaUm = await saldoUangMuka(env, orderId, pays.map(p => p.id));
      if (sisaUm === null) return err('Gagal membaca saldo uang muka order', 502, origin);
      batas = Math.min(batas, sisaUm);
      alasan = `Order sudah selesai — yang bisa direfund hanya kelebihan bayar (${rupiah(Math.max(0, batas))}).`;
    }
    if (nominal > Math.round(batas)) return err(alasan, 422, origin);

    const { ok: saveOk, data, status } = await sbFetch(env, '/order_payments', {
      method: 'POST',
      body: JSON.stringify({
        order_id: orderId,
        tipe: 'refund',
        nominal: -nominal,
        catatan: body.catatan ? String(body.catatan).slice(0, 500) : null,
      }),
    });
    if (!saveOk) {
      const belumSiap = data?.code === '23514';
      return err(belumSiap
        ? 'Database belum mendukung refund (migrasi order_payments_refund belum dijalankan).'
        : 'Gagal mencatat refund', belumSiap ? 503 : (status || 500), origin);
    }
    const saved = Array.isArray(data) ? data[0] : data;
    const batalkan = () => sbFetch(env, `/order_payments?id=eq.${saved.id}`, { method: 'DELETE' }).catch(() => null);

    // Dua refund bersamaan bisa sama-sama lolos cek di atas — periksa ulang sesudah tersimpan.
    const ulang = await sbFetch(env, `/order_payments?order_id=eq.${orderId}&select=nominal`);
    if (!ulang.ok || totalBersih(Array.isArray(ulang.data) ? ulang.data : []) < 0) {
      await batalkan();
      return err('Refund dibatalkan — total pembayaran order ini jadi negatif. Muat ulang lalu coba lagi.', 409, origin);
    }

    // Jurnal sinkron: refund tanpa jurnal = uang keluar yang tidak tercatat di kas.
    try {
      await postOrderPaymentJournal(sbFetch, env, { payment: saved, order, accountId, createdBy: user?.userId || null });
    } catch (e) {
      await batalkan();
      return err(`Refund dibatalkan — jurnalnya gagal dibuat: ${e.message}`, 500, origin);
    }
    return respond(saved, 201, origin);
  }

  return async function handleOrderPayments(request, env, origin, orderId, ctx, user) {
    const method = request.method;
    if (method === 'GET') {
      const { ok: queryOk, data } = await sbFetch(env, `/order_payments?order_id=eq.${orderId}&order=created_at.asc`);
      if (!queryOk) return err('Gagal ambil pembayaran', 500, origin);
      return ok(data, origin);
    }

    if (method === 'POST') {
      const body = await request.json().catch(() => null);
      if (!body || typeof body !== 'object') return err('Body request tidak valid', 400, origin);
      if (body.tipe === 'refund') return catatRefund(request, env, origin, orderId, user, body);
      if (!TIPE_BAYAR.includes(body.tipe)) return err('Tipe pembayaran harus dp, pelunasan, lunas, atau refund.', 422, origin);
      if (!izin(user, 'penjualan:payments')) return err('Butuh izin input pembayaran', 403, origin);
      if (!body.nominal || Number(body.nominal) <= 0) {
        return err('Nominal pembayaran harus lebih dari 0.', 422, origin);
      }
      const accountId = body.account_id ?? null;

      const [orderRes, itemsRes, existingDpRes] = await Promise.all([
        sbFetch(env, `/orders?id=eq.${orderId}&select=nomor_order,order_type,status`),
        sbFetch(env, `/order_items?order_id=eq.${orderId}&select=id`),
        body.tipe === 'dp'
          ? sbFetch(env, `/order_payments?order_id=eq.${orderId}&tipe=eq.dp&select=id`)
          : Promise.resolve({ data: [] }),
      ]);
      const order = orderRes.ok && Array.isArray(orderRes.data) ? orderRes.data[0] : null;
      if (!order) return err('Order tidak ditemukan', 404, origin);
      if (!itemsRes.ok) return err('Gagal validasi item order', 500, origin);
      if (!Array.isArray(itemsRes.data) || itemsRes.data.length === 0) {
        return err('Order harus memiliki item sebelum pembayaran dicatat.', 422, origin);
      }

      // Kolom yang boleh diisi klien saja — order_id dari URL, nomor DP dari server.
      const row = {
        order_id: orderId,
        tipe: body.tipe,
        nominal: Number(body.nominal),
        catatan: body.catatan ? String(body.catatan).slice(0, 500) : null,
      };
      // Hitung nomor urut DP (hanya untuk tipe 'dp')
      if (body.tipe === 'dp') row.nomor_seq = (Array.isArray(existingDpRes.data) ? existingDpRes.data.length : 0) + 1;

      const { ok: saveOk, data } = await sbFetch(env, '/order_payments', {
        method: 'POST',
        body: JSON.stringify(row),
      });
      if (!saveOk) return err('Gagal catat pembayaran', 500, origin);
      const saved = Array.isArray(data) ? data[0] : data;

      // Jurnalnya dibentuk di journal-repost.js supaya posting normal dan
      // endpoint repost memakai satu implementasi yang sama persis.
      const journalTask = postOrderPaymentJournal(sbFetch, env, { payment: saved, order, accountId, createdBy: user?.userId || null })
        .catch(e => console.warn('[journal] order_payment gagal:', e.message));
      if (ctx?.waitUntil) ctx.waitUntil(journalTask); else await journalTask;

      return respond(saved, 201, origin);
    }

    if (method === 'DELETE') {
      const url = new URL(request.url);
      const payId = url.searchParams.get('id');
      if (!payId) return err('ID pembayaran wajib', 400, origin);

      const [payRes, orderRes, allRes] = await Promise.all([
        sbFetch(env, `/order_payments?id=eq.${payId}&order_id=eq.${orderId}&select=id,tipe,nominal,tanggal,created_at`),
        sbFetch(env, `/orders?id=eq.${orderId}&select=status`),
        sbFetch(env, `/order_payments?order_id=eq.${orderId}&select=id,nominal`),
      ]);
      if (!payRes.ok || !orderRes.ok || !allRes.ok) return err('Gagal memuat pembayaran', 502, origin);
      const pay = Array.isArray(payRes.data) ? payRes.data[0] : null;
      if (!pay) return err('Pembayaran tidak ditemukan di order ini', 404, origin);
      const isRefund = pay.tipe === 'refund' || Number(pay.nominal) < 0;
      if (!izin(user, isRefund ? 'penjualan:refund' : 'penjualan:payments')) {
        return err(isRefund ? 'Butuh izin Refund untuk membatalkan refund' : 'Butuh izin input pembayaran', 403, origin);
      }

      const status = Array.isArray(orderRes.data) ? orderRes.data[0]?.status : null;
      // Order selesai sudah mengakui pendapatan dari pembayaran ini. Menghapusnya
      // meninggalkan jurnal pendapatan yang memakai Uang Muka yang tidak ada lagi.
      if (status === 'done' && !isRefund) {
        return err('Order sudah selesai — pembayarannya tidak bisa dihapus. Pakai Refund untuk mengembalikan uang pelanggan.', 422, origin);
      }
      const tanggal = tanggalWib(pay.tanggal || pay.created_at);
      const tertutup = await periodeTertutup(env, tanggal);
      if (tertutup === null) return err('Gagal memeriksa periode tutup buku — coba lagi', 503, origin);
      if (tertutup) return err(`Pembayaran tanggal ${tanggal} ada di periode yang sudah ditutup — tidak bisa dihapus.`, 422, origin);
      if (!isRefund) {
        const sisa = totalBersih((Array.isArray(allRes.data) ? allRes.data : []).filter(p => p.id !== payId));
        if (sisa < 0) return err('Hapus refund-nya dulu — tanpa pembayaran ini, refund melebihi uang yang diterima.', 422, origin);
      }

      // Jurnal dihapus lebih dulu dan WAJIB berhasil: pembayaran yang hilang dengan
      // jurnal tertinggal = kas yang tercatat tanpa sumber.
      const { ok: jeDel } = await sbFetch(env, `/journal_entries?source_type=eq.order_payment&source_id=eq.${payId}`, { method: 'DELETE' });
      if (!jeDel) return err('Gagal menghapus jurnal pembayaran — pembayaran tidak dihapus', 500, origin);

      const { ok: delOk } = await sbFetch(env, `/order_payments?id=eq.${payId}&order_id=eq.${orderId}`, { method: 'DELETE' });
      if (!delOk) return err('Jurnal pembayaran terhapus tapi pembayarannya gagal dihapus — hapus sekali lagi', 500, origin);
      return ok({ ok: true }, origin);
    }

    return err('Method tidak diizinkan', 405, origin);
  };
}
