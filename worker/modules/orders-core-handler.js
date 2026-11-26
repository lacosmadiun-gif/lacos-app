import { validateDeps } from './contracts.js';
import { createJournalEntry } from './journal-helper.js';
import { todayWib } from './hr-common.js';
import { tanggalWib } from './journal-repost.js';
import { notifyOrderStatus } from './order-notifications.js';
import { getPpnRate } from './tax-settings-helper.js';
import { normalizeWhatsapp } from './whatsapp-phone.js';
import {
  convertQtyToBase, isJasaUnit, isJasaMaterial, resolveBomRow, bomMaterialCostPerUnit,
} from './bom-cost.js';
import { getHppMethod, isPeriodicOn, tanpaJurnalBahanOrder } from './hpp-method.js';
import {
  aksiStatus, caraSerahBawaan, caraSerahSah, FINALISASI_STATUSES, ORDER_TABS, VALID_TRANSITIONS,
} from './workflow.js';


const PHONE_REQUIRED_MSG = 'Isi nomor WhatsApp pelanggan sebelum order dikonfirmasi.';

// Nomor WA untuk order yang akan dikonfirmasi: dari body, snapshot order, lalu master
// pelanggan. Mengembalikan null kalau tidak ada yang valid. copyToOrder diisi kalau
// nomor hanya ada di master pelanggan (snapshot order perlu diisi).
async function confirmationPhone(sbFetch, env, id, body) {
  if (normalizeWhatsapp(body.customer_telp)) return { copyToOrder: null };
  let customerId = body.customer_id || null;
  if (id) {
    const res = await sbFetch(env, `/orders?id=eq.${id}&select=customer_id,customer_telp`);
    const row = res.ok && Array.isArray(res.data) ? res.data[0] : null;
    if (normalizeWhatsapp(row?.customer_telp)) return { copyToOrder: null };
    if (!('customer_id' in body)) customerId = row?.customer_id || null;
  }
  if (!customerId) return null;
  const cRes = await sbFetch(env, `/customers?id=eq.${customerId}&select=telepon`);
  const telepon = cRes.ok && Array.isArray(cRes.data) ? cRes.data[0]?.telepon : null;
  return normalizeWhatsapp(telepon) ? { copyToOrder: telepon } : null;
}


async function generateOrderNumber(sbFetch, env) {
  const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const prefix = `INV-${today}-`;
  const { data } = await sbFetch(
    env,
    `/orders?nomor_order=like.${prefix}%25&select=nomor_order&order=nomor_order.desc&limit=1`,
  );
  let seq = 1;
  if (Array.isArray(data) && data.length > 0) {
    const last = data[0].nomor_order;
    const n = parseInt(last.split('-').pop(), 10);
    if (!isNaN(n)) seq = n + 1;
  }
  return `${prefix}${String(seq).padStart(3, '0')}`;
}

async function insertTimeline(sbFetch, env, orderId, user, action, statusFrom, statusTo, catatan = null) {
  const base = {
    order_id: orderId,
    user_id: user.userId || null,
    user_nama: user.nama || user.email || 'Unknown',
    action,
    status_from: statusFrom,
    status_to: statusTo,
    catatan,
  };
  const attempts = [
    base,
    { ...base, user_id: null },
    { order_id: orderId, action, status_from: statusFrom, status_to: statusTo, catatan },
  ];
  let lastError = null;
  for (const payload of attempts) {
    const res = await sbFetch(env, '/order_timeline', { method: 'POST', body: JSON.stringify(payload) });
    if (res.ok) return { ok: true };
    lastError = res.data || { message: 'unknown error' };
  }
  return { ok: false, error: lastError };
}

function parsePositiveInt(value, fallback, max) {
  const n = parseInt(value || '', 10);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(n, max);
}

function contentRangeTotal(headers, fallback) {
  const range = headers?.get?.('Content-Range') || '';
  const total = parseInt(String(range).split('/')[1] || '', 10);
  return Number.isFinite(total) ? total : fallback;
}

function cleanSearchTerm(value) {
  return String(value || '').trim().replace(/[*,()]/g, '').slice(0, 80);
}

function ordersStatusFilter(tab) {
  const filters = {
    aktif: 'status=not.in.(done,cancelled)',
    draft: 'status=eq.draft',
    negotiation: 'status=eq.negotiation',
    confirmed: 'status=eq.confirmed',
    design: `status=in.(${ORDER_TABS.design.join(',')})`,
    produksi: `status=in.(${ORDER_TABS.produksi.join(',')})`,
    serah: `status=in.(${ORDER_TABS.serah.join(',')})`,
    done: 'status=eq.done',
    cancelled: 'status=eq.cancelled',
    all: null,
  };
  return filters[tab] ?? filters.aktif;
}

function ordersBaseFilters(url) {
  const parts = [];
  const tipe = url.searchParams.get('tipe') || '';
  const from = url.searchParams.get('from') || '';
  const to = url.searchParams.get('to') || '';
  const search = cleanSearchTerm(url.searchParams.get('search') || '');

  if (tipe) parts.push(`order_type=eq.${encodeURIComponent(tipe)}`);
  if (from) parts.push(`created_at=gte.${encodeURIComponent(from)}`);
  if (to) parts.push(`created_at=lte.${encodeURIComponent(to)}T23:59:59`);
  if (search) {
    const q = encodeURIComponent(search);
    parts.push(`or=(nomor_order.ilike.*${q}*,customer_nama.ilike.*${q}*)`);
  }
  return parts;
}

function ordersSort(url) {
  const allowed = new Set(['created_at', 'updated_at', 'deadline', 'nomor_order']);
  const rawSort = url.searchParams.get('sort') || 'created_at';
  const sortBy = allowed.has(rawSort) ? rawSort : 'created_at';
  const rawDir = String(url.searchParams.get('dir') || 'desc').toLowerCase();
  const sortDir = rawDir === 'asc' ? 'asc' : 'desc';
  return `${sortBy}.${sortDir}`;
}

export async function enrichOrdersWithTotals(sbFetch, env, orders) {
  if (!orders.length) return orders;
  const ids = orders.map((o) => o.id).filter(Boolean);
  if (!ids.length) return orders;
  const idFilter = ids.join(',');
  const [itemsRes, paysRes] = await Promise.all([
    sbFetch(env, `/order_items?order_id=in.(${idFilter})&select=order_id,qty,harga_satuan`),
    sbFetch(env, `/order_payments?order_id=in.(${idFilter})&select=order_id,nominal`),
  ]);
  const totalByOrder = new Map();
  const paidByOrder = new Map();
  if (itemsRes.ok && Array.isArray(itemsRes.data)) {
    for (const item of itemsRes.data) {
      const orderId = item.order_id;
      if (!orderId) continue;
      totalByOrder.set(orderId, (totalByOrder.get(orderId) || 0) + (Number(item.qty) || 0) * (Number(item.harga_satuan) || 0));
    }
  }
  if (paysRes.ok && Array.isArray(paysRes.data)) {
    for (const payment of paysRes.data) {
      const orderId = payment.order_id;
      if (!orderId) continue;
      paidByOrder.set(orderId, (paidByOrder.get(orderId) || 0) + (Number(payment.nominal) || 0));
    }
  }
  return orders.map((order) => {
    const subtotal = totalByOrder.get(order.id) || 0;
    const diskon = Number(order.diskon) || 0;
    const diskonFlat = Number(order.diskon_flat) || 0;
    return {
      ...order,
      _total: diskonFlat > 0 ? Math.max(0, subtotal - diskonFlat) : subtotal * (1 - diskon / 100),
      _paid: paidByOrder.get(order.id) || 0,
    };
  });
}

async function countOrdersByTabs(sbFetch, env, baseFilters) {
  const tabs = ['aktif', 'draft', 'negotiation', 'confirmed', 'design', 'produksi', 'serah', 'done', 'cancelled', 'all'];
  const counts = {};
  await Promise.all(tabs.map(async (tab) => {
    const parts = ['select=id', 'limit=1', ...baseFilters];
    const statusFilter = ordersStatusFilter(tab);
    if (statusFilter) parts.push(statusFilter);
    const res = await sbFetch(env, `/orders?${parts.join('&')}`, {
      headers: { Prefer: 'count=exact' },
    });
    counts[tab] = res.ok ? contentRangeTotal(res.headers, Array.isArray(res.data) ? res.data.length : 0) : 0;
  }));
  return counts;
}

export function createOrdersCoreHandler({
  sbFetch,
  ok,
  err,
  respond,
  syncTrelloByOrderStatus,
  trelloRenameCard,
  trelloDeleteCard,
  ensureTrelloCard,
}) {
  validateDeps(
    'createOrdersCoreHandler',
    { sbFetch, ok, err, respond, syncTrelloByOrderStatus, trelloRenameCard, trelloDeleteCard },
    ['sbFetch', 'ok', 'err', 'respond', 'syncTrelloByOrderStatus', 'trelloRenameCard', 'trelloDeleteCard'],
  );
  return async function handleOrders(request, env, origin, id, user, ctx) {
    const method = request.method;

    if (method === 'GET' && !id) {
      const url = new URL(request.url);
      const status = url.searchParams.get('status');
      const pagedMode = ['page', 'limit', 'tab', 'tipe', 'search', 'sort', 'dir', 'from', 'to'].some((key) => url.searchParams.has(key));
      if (pagedMode) {
        const page = parsePositiveInt(url.searchParams.get('page'), 1, 100000);
        const limit = parsePositiveInt(url.searchParams.get('limit'), 25, 2000);
        const offset = (page - 1) * limit;
        const tab = url.searchParams.get('tab') || 'aktif';
        const baseFilters = ordersBaseFilters(url);
        const statusFilter = ordersStatusFilter(tab);
        const parts = [
          'select=*',
          `order=${ordersSort(url)}`,
          `limit=${limit}`,
          `offset=${offset}`,
          ...baseFilters,
        ];
        if (statusFilter) parts.push(statusFilter);
        // Hitungan per tab tidak bergantung pada baris halaman ini — diminta bersamaan, bukan
        // sesudah baris & totalnya selesai (dulu tiga tahap berurutan ke database). Baris
        // dimulai lebih dulu: Worker hanya membuka 6 koneksi sekaligus, sisanya mengantre.
        const dataP = sbFetch(env, `/orders?${parts.join('&')}`, {
          headers: { Prefer: 'count=exact' },
        });
        const includeCounts = url.searchParams.get('counts') !== '0';
        const countsP = includeCounts ? countOrdersByTabs(sbFetch, env, baseFilters) : null;
        const dataRes = await dataP;
        if (!dataRes.ok) {
          countsP?.catch(() => {});
          return err('Gagal ambil data', 500, origin);
        }
        const rows = await enrichOrdersWithTotals(sbFetch, env, Array.isArray(dataRes.data) ? dataRes.data : []);
        const total = contentRangeTotal(dataRes.headers, rows.length);
        const counts = countsP ? await countsP : null;
        return ok({ data: rows, total, page, limit, counts }, origin);
      }

      let q = '/orders?order=created_at.desc';
      if (status) q += `&status=eq.${status}`;
      const { ok: queryOk, data } = await sbFetch(env, q);
      if (!queryOk) return err('Gagal ambil data', 500, origin);
      return ok(data, origin);
    }
    if (method === 'GET' && id) {
      const { ok: queryOk, data } = await sbFetch(env, `/orders?id=eq.${id}`);
      if (!queryOk) return err('Gagal ambil order', 500, origin);
      return ok(Array.isArray(data) ? data[0] : data, origin);
    }
    if (method === 'POST') {
      const body = await request.json();
      // Order yang langsung lahir di luar tahap penawaran tunduk pada aturan yang sama
      // dengan konfirmasi di PUT: wajib nomor WhatsApp pelanggan.
      if (body.status && !['draft', 'negotiation', 'cancelled'].includes(body.status)
        && !(await confirmationPhone(sbFetch, env, null, body))) {
        return err(PHONE_REQUIRED_MSG, 422, origin);
      }
      body.nomor_order = await generateOrderNumber(sbFetch, env);
      body.updated_at = new Date().toISOString();
      const { ok: saveOk, data } = await sbFetch(env, '/orders', { method: 'POST', body: JSON.stringify(body) });
      if (!saveOk) return err(`Gagal buat order: ${JSON.stringify(data)}`, 500, origin);
      return respond(Array.isArray(data) ? data[0] : data, 201, origin);
    }
    if (method === 'PUT' && id) {
      const body = await request.json();
      const newStatus = body.status;
      const catatanTimeline = String(body.catatan_timeline || '').trim() || null;
      delete body.catatan_timeline;
      // Cara serah (diambil/dipasang) saat order diselesaikan dari Finalisasi — dicatat di
      // riwayat, bukan kolom tabel: wajib dibuang dari body sebelum PATCH ke PostgREST.
      const caraSerahKirim = body.cara_serah == null || body.cara_serah === '' ? null : String(body.cara_serah);
      delete body.cara_serah;
      if (caraSerahKirim && !caraSerahSah(caraSerahKirim)) return err('Cara serah tidak dikenal — pilih diambil atau dipasang', 422, origin);
      if (newStatus === 'revision_requested' && !catatanTimeline) {
        return err('Brief revisi wajib diisi sebelum mengirim revisi ke designer.', 422, origin);
      }
      // Flag maintenance: paksa blok pengakuan order-done jalan lagi untuk order
      // yang SUDAH done tapi jurnalnya tidak pernah terbentuk. Bukan kolom tabel,
      // jadi harus dibuang dari payload sebelum diteruskan ke PostgREST.
      const repostJournals = body.repost_journals === true;
      delete body.repost_journals;

      let oldStatus = null;
      let oldOrderType = null;
      let oldCustomerNama = null;
      let oldTrelloCardId = null;
      let oldNomorOrder = null;
      // repostJournals wajib ikut memicu snapshot: tanpa newStatus di body,
      // oldStatus tidak pernah diambil dan gerbang order-done di bawah menilai
      // status = null, sehingga request balas 200 tanpa membuat jurnal apa pun.
      const needOldSnapshot = !!newStatus || repostJournals || typeof body.customer_nama !== 'undefined' || typeof body.catatan !== 'undefined';
      if (needOldSnapshot) {
        const oldStatusRes = await sbFetch(env, `/orders?id=eq.${id}&select=status,order_type,nomor_order,customer_nama,trello_card_id`);
        const oldOrder = oldStatusRes.ok && Array.isArray(oldStatusRes.data) ? oldStatusRes.data[0] : null;
        oldStatus = oldOrder?.status || null;
        oldOrderType = oldOrder?.order_type || null;
        oldCustomerNama = oldOrder?.customer_nama || null;
        oldTrelloCardId = oldOrder?.trello_card_id || null;
        oldNomorOrder = oldOrder?.nomor_order || null;

        if (newStatus === 'revision_requested') {
          const revRes = await sbFetch(env, `/orders?id=eq.${id}&select=revision_count`);
          const revOrder = revRes.ok && Array.isArray(revRes.data) ? revRes.data[0] : null;
          body.revision_count = (Number(revOrder?.revision_count) || 0) + 1;
        }
        // Aturan "wajib foto dokumentasi sebelum produksi selesai" dihapus (keputusan pemilik,
        // 2026-10-22). Pemeriksaannya menghitung lampiran apa saja — file desain ikut — jadi
        // tidak pernah menahan: hanya 18 dari 279 order selesai produksi (Agt–Okt) yang
        // punya foto dari akun produksi. Foto tetap bisa diunggah lewat Lampiran.
      }

      // Repost jurnal order yang selesai di periode tertutup ditolak: jurnalnya dikunci — atau
      // sudah DIARSIP (buku baru 1 Nov 2026). Tanpa ini, pendapatan order lama dijurnal ulang
      // bertanggal hari ini karena jurnal aslinya tidak lagi ada di journal_entries.
      if (repostJournals && oldStatus === 'done' && (!newStatus || newStatus === 'done')) {
        const { data: tlD, ok: tlOk } = await sbFetch(env, `/order_timeline?order_id=eq.${id}&status_to=eq.done&select=created_at&order=created_at.desc&limit=1`);
        if (!tlOk) return err('Gagal membaca riwayat order — coba lagi', 503, origin);
        const selesai = Array.isArray(tlD) && tlD[0] ? tanggalWib(tlD[0].created_at) : null;
        if (selesai) {
          const { data: cpD, ok: cpOk } = await sbFetch(env, `/closed_periods?period_start=lte.${selesai}&period_end=gte.${selesai}&select=period_start,period_end&limit=1`);
          if (!cpOk) return err('Gagal memeriksa periode tutup buku — coba lagi', 503, origin);
          if (Array.isArray(cpD) && cpD[0]) {
            return err(`Order ini selesai ${selesai}, di periode ${cpD[0].period_start} s/d ${cpD[0].period_end} yang sudah ditutup — jurnalnya tidak dibentuk ulang (jurnal sebelum 1 Nov 2026 ada di arsip database).`, 422, origin);
          }
        }
      }

      // 1.1 Status transition guard
      if (newStatus && oldStatus && oldStatus !== newStatus) {
        const allowed = VALID_TRANSITIONS[oldStatus] ?? [];
        const directDone = oldStatus === 'confirmed' && newStatus === 'done' && oldOrderType === 'direct';
        if (!allowed.includes(newStatus) && !directDone) {
          return err(`Transisi status tidak valid: ${oldStatus} → ${newStatus}`, 422, origin);
        }
      }

      // Selesai dari Finalisasi: cara serah tercatat di riwayat. Dari "siap diserahkan" wajib
      // dipilih; dari jalur bertahap lama (diambil / jadwal & selesai pasang) tersirat.
      let caraSerah = null;
      if (newStatus === 'done' && oldStatus !== 'done' && FINALISASI_STATUSES.includes(oldStatus)) {
        caraSerah = caraSerahKirim || caraSerahBawaan(oldStatus);
        if (!caraSerah) return err('Pilih cara serah: diambil pelanggan atau dipasang', 422, origin);
      }

      // Pre-confirmed: wajib ada minimal 1 item
      if (newStatus === 'confirmed' && (oldStatus === 'draft' || oldStatus === 'negotiation')) {
        const { data: chkItems } = await sbFetch(env, `/order_items?order_id=eq.${id}&select=id&limit=1`);
        if (!Array.isArray(chkItems) || chkItems.length === 0) {
          return err('Order harus memiliki minimal 1 item sebelum dikonfirmasi.', 422, origin);
        }
        // Wajib nomor WhatsApp: CRM mengunci kontak per nomor WA, dan tanpa nomor
        // order ini tidak tersambung ke pelanggan mana pun. Nomor di master pelanggan
        // cukup — disalin ke snapshot order supaya SPK/invoice ikut menampilkannya.
        const phone = await confirmationPhone(sbFetch, env, id, body);
        if (!phone) return err(PHONE_REQUIRED_MSG, 422, origin);
        if (phone.copyToOrder) body.customer_telp = phone.copyToOrder;
      }

      // 1.4 Pre-cancel: cek stok sudah keluar
      if (newStatus === 'cancelled') {
        const { data: mutD } = await sbFetch(env, `/stok_mutasi?ref_id=eq.${id}&select=id&limit=1`);
        if (Array.isArray(mutD) && mutD.length > 0) {
          return err('Order tidak bisa dibatalkan karena stok material sudah dipotong. Hubungi admin untuk koreksi manual.', 422, origin);
        }
      }

      async function collectOrderStockNeeds(orderId) {
        const { data: itemsD } = await sbFetch(env, `/order_items?order_id=eq.${orderId}`);
        const items = Array.isArray(itemsD) ? itemsD : [];
        if (!items.length) return [];

        const { data: matsD } = await sbFetch(env, '/materials?select=id,nama,jenis,unit,stok_qty,vol_1,unit_1,vol_2,unit_2&limit=2000');
        const materials = Array.isArray(matsD) ? matsD : [];
        const matById = new Map(materials.map(m => [m.id, m]));
        const needs = new Map();
        const addNeed = (mat, qtyBase) => {
          if (!mat || qtyBase <= 0) return;
          // Jasa tidak punya stok fisik — skip
          if (isJasaMaterial(mat)) return;
          const current = needs.get(mat.id);
          if (current) current.qtyBase += qtyBase;
          else needs.set(mat.id, { mat, qtyBase });
        };

        for (const item of items.filter(it => it.tipe === 'material')) {
          // Skip jasa dari satuan order item itu sendiri
          if (isJasaUnit(item.satuan)) continue;
          const mat = matById.get(item.ref_id || item.material_id);
          if (!mat) continue;
          addNeed(mat, convertQtyToBase(Number(item.qty) || 0, item.satuan, mat));
        }

        const productIds = [...new Set(items.filter(it => it.tipe === 'produk').map(it => it.ref_id).filter(Boolean))];
        if (productIds.length) {
          const { data: productsD } = await sbFetch(env, `/products?id=in.(${productIds.join(',')})&select=id,nama,items`);
          const products = new Map((Array.isArray(productsD) ? productsD : []).map(p => [p.id, p]));
          for (const item of items.filter(it => it.tipe === 'produk')) {
            const product = products.get(item.ref_id);
            const bom = Array.isArray(product?.items) ? product.items : [];
            const multiplier = Number(item.qty) || 1;
            for (const row of bom) {
              // Lookup bahan resep yang SAMA dengan jurnal HPP di bawah (bom-cost.js).
              const { mat, jasa } = resolveBomRow(row, matById);
              if (jasa || !mat) continue;
              addNeed(mat, convertQtyToBase((Number(row.qty) || 0) * multiplier, row.satuan, mat));
            }
          }
        }

        return [...needs.values()];
      }

      // 1.45 Klaim transisi status secara atomik — SEBELUM efek samping apa pun.
      // Tap/klik ganda pada tombol status (koneksi lambat, tombol belum terkunci) pernah
      // mengirim 2–3 PUT yang tiba bersamaan: semuanya membaca status lama yang sama, lolos
      // validasi, lalu masing-masing menulis riwayat, notifikasi, push, dan memotong stok
      // (INV-20260827-002, 12 Sep 2026: mutasi stok tercatat dua kali). PATCH bersyarat
      // `status=eq.<lama>` hanya berhasil untuk satu request; sisanya berhenti di sini.
      // 1.44 Order selesai = jurnal pendapatan/HPP bertanggal hari ini (WIB). Periode
      // terkunci ditolak SEBELUM klaim status & potong stok — dulu cek ini berjalan
      // sesudahnya, jadi order yang ditolak tertinggal 'done' tanpa jurnal sama sekali.
      // Gagal-tertutup: kalau tidak bisa memastikan periodenya terbuka, jangan selesaikan.
      if (newStatus === 'done' && oldStatus !== 'done') {
        const hariIni = todayWib();
        const cpRes = await sbFetch(env,
          `/closed_periods?period_start=lte.${hariIni}&period_end=gte.${hariIni}&select=id,period_start,period_end&limit=1`);
        if (!cpRes.ok) return err('Gagal memeriksa periode tutup buku — coba lagi', 503, origin);
        const cp = Array.isArray(cpRes.data) ? cpRes.data[0] : null;
        if (cp) {
          return err(
            `Periode ${cp.period_start} s/d ${cp.period_end} sudah ditutup — tidak bisa selesaikan order dalam periode terkunci. Buka kembali periode dulu dari menu Tutup Buku.`,
            422,
            origin,
          );
        }
      }

      // 1.46 Potong stok bahan SEKALI per order: saat produksi selesai, atau saat order direct
      // diselesaikan langsung dari "Dikonfirmasi" (penjualan di toko, tanpa produksi). Dulu
      // `done` order direct SELALU memotong lagi, padahal order direct yang lewat produksi
      // sudah dipotong di production_done — 79 potongan ganda Agt–Okt 2026 (dikoreksi migrasi
      // …_koreksi_potong_stok_ganda). Penjaga sebelum klaim juga menutup potong ulang saat
      // request diulang sesudah PATCH body gagal (stok sudah terpotong, status dikembalikan).
      const potongStok = (newStatus === 'production_done' && !!oldStatus && oldStatus !== 'production_done')
        || (newStatus === 'done' && oldStatus === 'confirmed');
      let sudahDipotong = false;
      if (potongStok) {
        const cekMutasi = await sbFetch(env, `/stok_mutasi?ref_id=eq.${id}&tipe=eq.penjualan&select=id&limit=1`);
        if (!cekMutasi.ok) return err('Gagal memeriksa mutasi stok order — coba lagi', 503, origin);
        sudahDipotong = Array.isArray(cekMutasi.data) && cekMutasi.data.length > 0;
      }

      let statusClaimed = false;
      if (newStatus && oldStatus && oldStatus !== newStatus) {
        const claim = await sbFetch(env, `/orders?id=eq.${id}&status=eq.${encodeURIComponent(oldStatus)}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: newStatus, updated_at: new Date().toISOString() }),
        });
        if (!claim.ok) return err('Gagal update order', 500, origin);
        if (!Array.isArray(claim.data) || !claim.data.length) {
          const { data: curD } = await sbFetch(env, `/orders?id=eq.${id}`);
          const cur = Array.isArray(curD) ? curD[0] : null;
          // Request kembar dari klik yang sama: tujuan sudah tercapai → idempoten, tanpa efek samping.
          if (cur?.status === newStatus) return ok({ ...cur, duplicate: true }, origin);
          return err(`Status order sudah berubah menjadi ${cur?.status || 'tidak diketahui'}. Muat ulang lalu coba lagi.`, 409, origin);
        }
        statusClaimed = true;
      }
      // Gagal sesudah klaim → kembalikan status, hanya kalau masih status hasil klaim ini.
      const revertStatusClaim = async () => {
        if (!statusClaimed) return;
        await sbFetch(env, `/orders?id=eq.${id}&status=eq.${encodeURIComponent(newStatus)}`, {
          method: 'PATCH',
          headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({ status: oldStatus }),
        }).catch(() => null);
      };
      const revertOnThrow = async (e) => { await revertStatusClaim(); throw e; };

      const willDeductStock = statusClaimed && potongStok && !sudahDipotong;
      const stockNeeds = willDeductStock ? await collectOrderStockNeeds(id).catch(revertOnThrow) : [];

      // 1.5 Deduct stock SEBELUM patch status agar rollback bisa dilakukan jika gagal
      // Stok boleh minus — dicatat sebagai hutang material yang perlu diselesaikan
      // via audit koreksi (Sebab A: BOM meleset) atau pencatatan beli susulan (Sebab B: lupa input).
      const warnings = [];
      if (potongStok && sudahDipotong) warnings.push('Stok bahan order ini sudah pernah dipotong — tidak dipotong lagi');
      const deductErrors = []; // error teknis saat deduct — pisah dari info warnings
      const willGoNegative = stockNeeds.filter(n => (Number(n.mat.stok_qty) || 0) - n.qtyBase < 0);
      if (willGoNegative.length) {
        const names = willGoNegative.map(n => n.mat.nama || n.mat.id);
        const preview = names.slice(0, 3).join(', ');
        const more = names.length > 3 ? ` +${names.length - 3} lainnya` : '';
        warnings.push(`Stok negatif setelah produksi (${willGoNegative.length} item): ${preview}${more} — perlu audit material atau pencatatan penerimaan susulan`);
      }
      if (stockNeeds.length) {
        // deductStockNeeds push ke deductErrors (bukan warnings) jika gagal teknis
        async function deductStockNeedsGuarded(needs, label) {
          const applied = [];
          async function rollback() {
            for (const entry of applied.reverse()) {
              await sbFetch(env, `/materials?id=eq.${entry.matId}`, {
                method: 'PATCH',
                body: JSON.stringify({ stok_qty: entry.stokLama, updated_at: new Date().toISOString() }),
              }).catch(() => {});
              if (entry.mutasiId) {
                await sbFetch(env, `/stok_mutasi?id=eq.${entry.mutasiId}`, { method: 'DELETE' }).catch(() => {});
              }
            }
          }
          for (const need of needs) {
            const matId = need.mat.id;
            const stokLama = Number(need.mat.stok_qty) || 0;
            const stokBaru = stokLama - need.qtyBase;
            const nowIso = new Date().toISOString();
            const patchStock = await sbFetch(env, `/materials?id=eq.${matId}`, {
              method: 'PATCH',
              body: JSON.stringify({ stok_qty: stokBaru, updated_at: nowIso }),
            });
            if (!patchStock.ok) {
              deductErrors.push(`Stok ${need.mat.nama || matId} gagal diupdate`);
              await rollback();
              return;
            }
            const mutRes = await sbFetch(env, '/stok_mutasi', {
              method: 'POST',
              body: JSON.stringify({
                material_id: matId,
                tipe: 'penjualan',
                qty_delta: -need.qtyBase,
                keterangan: `Order ${label}`,
                ref_id: id,
                stok_qty_baru: stokBaru,
              }),
            });
            if (!mutRes.ok) {
              await sbFetch(env, `/materials?id=eq.${matId}`, {
                method: 'PATCH',
                body: JSON.stringify({ stok_qty: stokLama, updated_at: new Date().toISOString() }),
              }).catch(() => {});
              deductErrors.push(`Mutasi stok ${need.mat.nama || matId} gagal dicatat`);
              await rollback();
              return;
            }
            const mutasi = Array.isArray(mutRes.data) ? mutRes.data[0] : mutRes.data;
            applied.push({ matId, stokLama, mutasiId: mutasi?.id || null });
          }
        }
        await deductStockNeedsGuarded(stockNeeds, oldNomorOrder || id).catch(revertOnThrow);
        if (deductErrors.length > 0) {
          await revertStatusClaim();
          return err(`Gagal memotong stok material: ${deductErrors.join('; ')}`, 500, origin);
        }
      }

      body.updated_at = new Date().toISOString();
      let patchRes = await sbFetch(env, `/orders?id=eq.${id}`, { method: 'PATCH', body: JSON.stringify(body) }).catch(revertOnThrow);
      if (!patchRes.ok && newStatus === 'revision_requested' && 'revision_count' in body) {
        const retryBody = { ...body };
        delete retryBody.revision_count;
        patchRes = await sbFetch(env, `/orders?id=eq.${id}`, { method: 'PATCH', body: JSON.stringify(retryBody) });
      }
      if (!patchRes.ok) {
        await revertStatusClaim();
        return err('Gagal update order', 500, origin);
      }
      const updated = Array.isArray(patchRes.data) ? patchRes.data[0] : patchRes.data;

      // Nomor WA yang diketik di order ikut mengisi master pelanggan yang masih kosong
      // (tidak pernah menimpa nomor yang sudah ada). CRM membaca nomor dari master.
      const typedPhone = normalizeWhatsapp(body.customer_telp);
      if (typedPhone && updated?.customer_id) {
        const wb = await sbFetch(env, `/customers?id=eq.${updated.customer_id}&or=(telepon.is.null,telepon.eq.)`, {
          method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ telepon: typedPhone }),
        }).catch(() => null);
        if (wb && !wb.ok) console.warn('[orders] tulis balik nomor pelanggan gagal', id);
      }

      if (newStatus && oldStatus !== newStatus && user) {
        const fromStatus = oldStatus || null;
        const action = aksiStatus(fromStatus, newStatus, caraSerah);
        const tl = await insertTimeline(sbFetch, env, id, user, action, fromStatus, newStatus, catatanTimeline);
        if (!tl.ok) warnings.push('Riwayat status gagal dicatat');
      }

      // ── Pengakuan akuntansi saat order done (accrual basis) ──
      // Semua jurnal dijalankan via ctx.waitUntil agar tidak di-kill Cloudflare.
      // 1. Revenue: Dr 2-1001 (uang muka diterima) + Dr 1-1200 (piutang sisa) / Cr 4-100x (DPP penuh)
      // 2. COGS:    Dr 5-1001 HPP / Cr 1-1300 Persediaan (dari resep) — HANYA metode perpetual;
      //             metode periodik menjurnal HPP bahan dari opname (post_stock_count)
      // 3. Pajak:   PPN Keluaran & PPh 23 dipungut (jika order PKP)
      // Blok ini juga jalan saat repostJournals: idempotency check di dalamnya
      // (cek JE existing per jenis) yang mencegah jurnal dobel, sehingga logika
      // DPP/HPP/pajak tidak perlu ditulis ulang di endpoint repost.
      if ((newStatus === 'done' && oldStatus !== 'done') || (repostJournals && (newStatus || oldStatus) === 'done')) {
        // `order_type` (direct vs design_prod) adalah tag alur kerja operasional (perlu
        // tahap design+produksi atau tidak) — BUKAN penanda segmen pendapatan.
        //
        // Segmentasi pendapatan sekarang datang dari ISI order, bukan dari order_type:
        // lihat `revenueSplit` di bawah, yang memecah DPP ke 4-1003 Produk /
        // 4-1004 Bahan / 4-1005 Jasa dengan kategori produk sebagai dimensi.
        //
        // revenueCoa tinggal jadi JARING PENGAMAN: dipakai hanya kalau order tidak
        // punya satu pun baris item bernilai, supaya pendapatannya tidak menguap.
        // 4-1001/4-1002 tetap hidup di COA karena memegang jurnal sebelum 25 Agt 2026.
        const revenueCoa = '4-1001';
        const nomorDone = oldNomorOrder || updated?.nomor_order || id;
        // Tanggal WIB: dengan UTC, order yang selesai pukul 00.00–06.59 WIB terjurnal kemarin.
        // Periode tertutup sudah dicek sebelum klaim status (1.44).
        const todayDone = todayWib();

        // Ambil item (untuk DPP + HPP) dan total pembayaran yang sudah diterima.
        // Data ini di-fetch di sini (sebelum response) sehingga COGS warnings bisa
        // dikembalikan ke frontend dalam response yang sama.
        const [itemsRes, paysRes, matsRes, prodsRes, hppMethod, potongRes] = await Promise.all([
          sbFetch(env, `/order_items?order_id=eq.${id}&select=ref_id,material_id,qty,satuan,harga_satuan,hpp,tipe,nama`),
          sbFetch(env, `/order_payments?order_id=eq.${id}&select=nominal`),
          // jenis+unit WAJIB ikut: isJasaMaterial() membacanya untuk mengeluarkan
          // jasa dari COGS. Tanpa keduanya guard cuma jalan lewat satuan order item,
          // dan jasa bersatuan lbr/cm¹ lolos jadi HPP lagi. nama: resep produk lama
          // tanpa mat_id dicocokkan lewat nama (resolveBomRow).
          sbFetch(env, '/materials?select=id,nama,jenis,unit,harga_beli,avg_cost,vol_1,unit_1,vol_2,unit_2&limit=2000'),
          // Fetch product master — is_service/service_type for routing, items (BOM) for
          // material-only HPP, kategori untuk dimensi pendapatan per kategori
          sbFetch(env, '/products?select=id,is_service,service_type,items,kategori&limit=2000'),
          getHppMethod(sbFetch, env),
          // Kapan bahan order ini dipotong dari stok (production_done) — tanggal HPP anggaran
          sbFetch(env, `/stok_mutasi?ref_id=eq.${id}&tipe=eq.penjualan&select=created_at&order=created_at.asc&limit=1`),
        ]);
        // Metode periodik: HPP bahan dijurnal dari opname akhir bulan, bukan per order.
        const hppPeriodik = isPeriodicOn(hppMethod, todayDone);
        // Periodik atau bahan = beban saat dibeli: tidak ada jurnal HPP per order.
        const tanpaHppOrder = tanpaJurnalBahanOrder(hppMethod, todayDone);
        const itemsDone = Array.isArray(itemsRes.data) ? itemsRes.data : [];
        const paysDone  = Array.isArray(paysRes.data)  ? paysRes.data  : [];
        const matById   = new Map((Array.isArray(matsRes.data) ? matsRes.data : []).map(m => [m.id, m]));
        // prodById: ref_id on order_items of tipe='produk' matches products.id
        const prodById  = new Map((Array.isArray(prodsRes.data) ? prodsRes.data : []).map(p => [p.id, p]));

        const subDone = itemsDone.reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.harga_satuan) || 0), 0);
        const diskonFlatDone = Number(updated?.diskon_flat) || 0;
        const dppDone = diskonFlatDone > 0 ? Math.max(0, subDone - diskonFlatDone) : subDone * (1 - (Number(updated?.diskon) || 0) / 100);
        // Bersih (refund bernilai negatif). Tidak pernah < 0 — POST refund & hapus pembayaran
        // menjaganya; clamp di sini supaya jurnal pendapatan tidak pernah timpang.
        const sumPaid = Math.max(0, paysDone.reduce((s, p) => s + (Number(p.nominal) || 0), 0));

        // ── 2. COGS computation (eager, before response, so warnings surface to frontend) ──
        // Mixed jasa model: items are routed into 3 buckets:
        //   A) tipe='material'                        → Dr 5-1001 HPP / Cr 1-1300 Persediaan
        //   B) tipe='produk', is_service=true, 'vendor' → Dr 5-2004 Biaya Jasa Vendor / Cr 2-1002 Hutang Usaha
        //   C) tipe='produk', is_service=true, 'in-house' → NO journal (cost is already in payroll 5-2001)
        //   D) tipe='produk', is_service=false (regular product) → Dr 5-1001 HPP / Cr 1-1300 Persediaan
        //
        // HPP per item: order_items.hpp adalah biaya PER-UNIT (per base unit untuk
        // material berdimensi), bukan total. Konversi qty mengikuti logika modal order.
        //
        // C3 — Re-snapshot: untuk material, gunakan harga_beli LIVE saat order done
        //   agar COGS akurat untuk order long-running yang materialnya sudah berubah harga.
        //   Jika harga berubah sejak add-time, tambah warning ke response (audit trail).
        //
        // C1+C2 — Fallback + warning: item dengan hpp=0 tidak lagi di-skip diam-diam.
        //   - material: fallback ke harga_beli live (sama dengan re-snapshot di atas)
        //   - produk: catat warning — COGS tidak bisa dihitung, profit menjadi inflated.
        //   Logika ini selaras dengan fallback di finance/engine.ts buildOrderPL (C2).
        let hppRounded = 0;
        let vendorJasaRounded = 0;
        {
          const cogsWarnings = [];
          let materialHppTotal = 0;
          let vendorJasaTotal  = 0;

          for (const it of itemsDone) {
            const qty = Number(it.qty) || 0;
            if (qty <= 0) continue;

            if (it.tipe === 'material') {
              // Bucket A: physical material → 5-1001 HPP / 1-1300 Persediaan
              const mat = matById.get(it.ref_id || it.material_id);
              // Jasa in-house (gravir, cutting, fabrikasi, bending, pasang) tersimpan
              // di `materials` tapi BUKAN barang: tidak ada persediaan yang keluar.
              // Membebankannya sebagai HPP membuat laba jasa hilang DAN mengkredit
              // 1-1300 untuk barang yang tidak pernah ada. Biayanya sudah tercakup
              // di payroll (5-2001/5-4001), sama seperti Bucket C untuk produk.
              if ((mat && isJasaMaterial(mat)) || isJasaUnit(it.satuan)) continue;
              if (!mat) {
                const frozenPerUnit = Number(it.hpp) || 0;
                if (frozenPerUnit <= 0) {
                  cogsWarnings.push(`Item "${it.nama || it.ref_id}" (material): HPP 0, material tidak ditemukan — COGS tidak dihitung`);
                  continue;
                }
                materialHppTotal += qty * frozenPerUnit;
                continue;
              }
              const avgCostVal = Number(mat.avg_cost) || 0;
              const hargaBeli  = Number(mat.harga_beli) || 0;
              // COGS pakai avg_cost (rata-rata tertimbang harga beli AKTUAL dari GR di Pengadaan)
              // dulu — bukan harga_beli (acuan quoting Calculator, sengaja bisa beda dari harga riil).
              // Fallback ke harga_beli kalau material belum pernah di-GR sejak fitur ini ada.
              const liveCost   = avgCostVal || hargaBeli;
              const frozenHpp  = Number(it.hpp) || 0;
              // Re-snapshot (C3): gunakan live cost, bukan hpp yang dibekukan saat item ditambah
              const perUnit = liveCost || frozenHpp;
              if (perUnit <= 0) {
                cogsWarnings.push(`Item "${it.nama || it.ref_id}" (material): HPP 0 dan harga material juga 0 — COGS tidak dihitung`);
                continue;
              }
              if (frozenHpp > 0 && liveCost > 0 && Math.abs(liveCost - frozenHpp) > 0.01) {
                const sumber = avgCostVal ? 'rata-rata pembelian aktual' : 'harga acuan';
                cogsWarnings.push(`Material "${it.nama || it.ref_id}": HPP di-update dari ${frozenHpp} → ${liveCost} (re-snapshot saat selesai, sumber: ${sumber})`);
              }
              if (frozenHpp <= 0 && liveCost > 0) {
                cogsWarnings.push(`Item "${it.nama || it.ref_id}": HPP saat tambah item = 0, menggunakan harga material saat ini (${liveCost})`);
              }
              materialHppTotal += convertQtyToBase(qty, it.satuan, mat) * perUnit;
              continue;
            }

            // tipe='produk' (atau tipe lain) — route by service type
            const prodMaster = prodById.get(it.ref_id);
            if (prodMaster?.is_service === true) {
              if (prodMaster.service_type === 'in-house') {
                // Bucket C: in-house jasa — NO journal (cost in payroll 5-2001)
                // Revenue is still included (order value), just no COGS entry here.
                continue;
              }
              if (prodMaster.service_type === 'vendor') {
                // Bucket B: vendor borongan → 5-2004 Biaya Jasa Vendor / 2-1002 Hutang Usaha
                // Use harga_satuan as the per-order cost for vendor jasa
                // (vendor's actual invoice amount matches the order line value)
                const jasaCost = qty * (Number(it.harga_satuan) || 0);
                if (jasaCost > 0) {
                  vendorJasaTotal += jasaCost;
                } else {
                  cogsWarnings.push(`Item "${it.nama || it.ref_id}" (jasa vendor): harga 0 — biaya vendor tidak dijurnal`);
                }
                continue;
              }
            }

            // Bucket D: regular product (is_service=false or not found in prodById)
            // Opsi B: gunakan HPP material-only dari BOM — komponen jasa in-house tidak masuk
            // COGS karena sudah tercakup di payroll bulanan (bukan per-order cash outflow).
            // Resep yang isinya jasa semua → HPP bahan memang 0, bukan alasan fallback.
            {
              const bom = Array.isArray(prodMaster?.items) ? prodMaster.items : [];
              const { cost: bomPerUnit, materialRows, fallbackRows } = bomMaterialCostPerUnit(bom, matById);
              if (bom.length && (bomPerUnit > 0 || materialRows === 0)) {
                materialHppTotal += qty * bomPerUnit;
                if (fallbackRows) {
                  cogsWarnings.push(`Item "${it.nama || it.ref_id}" (produk): ${fallbackRows} bahan resep tidak ada di master atau belum punya harga — memakai biaya kalkulator saat produk disimpan`);
                }
              } else {
                // Fallback: produk tanpa resep, atau tidak satu pun bahan resepnya berharga
                const perUnit = Number(it.hpp) || 0;
                if (perUnit <= 0) {
                  const subAmt = qty * (Number(it.harga_satuan) || 0);
                  if (subAmt > 0) {
                    cogsWarnings.push(`Item "${it.nama || it.ref_id}" (produk): tidak ada BOM material dan HPP = 0 — COGS tidak dihitung`);
                  }
                  continue;
                }
                cogsWarnings.push(`Item "${it.nama || it.ref_id}" (produk): BOM material kosong, fallback ke HPP aggregate (mungkin include jasa)`);
                materialHppTotal += qty * perUnit;
              }
            }
          }

          // Di mode periodik peringatan akurasi HPP per order tidak relevan lagi —
          // biaya aktual datang dari opname.
          if (!tanpaHppOrder) cogsWarnings.forEach(w => warnings.push(w));
          hppRounded        = Math.round(materialHppTotal);
          vendorJasaRounded = Math.round(vendorJasaTotal);
        }

        // ── HPP resep disimpan sebagai ANGGARAN (kedua mode) ──────────────────
        // Pembanding biaya bahan aktual dari opname (rasio bahan). Tanggalnya =
        // saat bahan dipotong dari stok, bukan saat selesai, supaya rasio
        // membandingkan bulan yang sama. Gagal simpan tidak membatalkan order:
        // kolomnya baru ada setelah migrasi 20261008160000.
        {
          const tglPotong = Array.isArray(potongRes?.data) && potongRes.data[0]?.created_at
            ? String(potongRes.data[0].created_at).slice(0, 10)
            : todayDone;
          const { ok: anggaranOk } = await sbFetch(env, `/orders?id=eq.${id}`, {
            method: 'PATCH',
            body: JSON.stringify({ hpp_anggaran: hppRounded, hpp_anggaran_tanggal: tglPotong }),
          });
          if (!anggaranOk && hppPeriodik) warnings.push('HPP anggaran order gagal disimpan — order ini tidak masuk rasio bahan');
        }

        // ── Pemecahan pendapatan per bucket + kategori ────────────────────────
        // Dulu pendapatan diakui satu baris ke 4-1001 sejumlah DPP penuh, jadi
        // tidak mungkin tahu berapa yang datang dari neon box vs jasa cutting.
        // Sekarang dipecah tiga bucket, dengan kategori produk sebagai dimensi
        // di baris jurnal (bukan COA sendiri-sendiri — kategori baru cukup diisi
        // di master produk, tanpa migrasi).
        //
        //   4-1003 Penjualan Produk  — tipe='produk', kategori dari master
        //   4-1004 Penjualan Bahan   — material fisik
        //   4-1005 Pendapatan Jasa   — material berjenis Jasa / bersatuan jasa
        //
        // Diskon dialokasikan proporsional terhadap nilai kotor tiap baris. Sisa
        // pembulatan TIDAK dikoreksi di sini — roundLinesToRupiah() di
        // journal-helper melempar selisihnya ke baris terbesar, sehingga total
        // kredit dijamin persis sama dengan dppDone.
        const revenueSplit = [];
        {
          const perBucket = new Map(); // "coa\u0000kategori" → nominal
          // Dibagi atas baris bernilai positif saja (baris ≤ 0 dilewati di bawah),
          // supaya jumlah alokasi persis dppDone. roundLinesToRupiah hanya menyerap
          // sisa pembulatan — item bernilai negatif tidak boleh mengandalkannya.
          const brutoPositif = itemsDone.reduce((s, it) => {
            const b = (Number(it.qty) || 0) * (Number(it.harga_satuan) || 0);
            return b > 0 ? s + b : s;
          }, 0);
          const rasio = brutoPositif > 0 ? dppDone / brutoPositif : 0;

          for (const it of itemsDone) {
            const bruto = (Number(it.qty) || 0) * (Number(it.harga_satuan) || 0);
            if (bruto <= 0) continue;

            let coa = '4-1003';
            let kategori = null;
            if (it.tipe === 'material') {
              const mat = matById.get(it.ref_id || it.material_id);
              const jasa = (mat && isJasaMaterial(mat)) || isJasaUnit(it.satuan);
              coa = jasa ? '4-1005' : '4-1004';
            } else {
              // Produk tanpa kategori tetap diakui — masuk "Belum Dikategorikan"
              // supaya total pendapatan tidak pernah bocor hanya karena master
              // produknya belum dirapikan.
              kategori = prodById.get(it.ref_id)?.kategori || 'Belum Dikategorikan';
            }

            const key = `${coa}\u0000${kategori ?? ''}`;
            perBucket.set(key, (perBucket.get(key) || 0) + bruto * rasio);
          }

          for (const [key, nominal] of perBucket) {
            const [coa_kode, kategori] = key.split('\u0000');
            revenueSplit.push({ coa_kode, kategori: kategori || null, nominal });
          }
          revenueSplit.sort((a, b) => b.nominal - a.nominal);
        }

        // ── Sisi lawan untuk jurnal pajak ────────────────────────────────────
        // PPN dan PPh TIDAK menyentuh akun pendapatan.
        //
        // `dppDone` adalah DPP (nilai order sebelum pajak); PPN dipungut DI ATAS
        // itu. Jadi pendapatan tetap diakui penuh sebesar DPP, dan PPN adalah uang
        // titipan yang jadi kewajiban ke negara — bukan pengurang pendapatan.
        //
        // Versi lama menghitung ppnAmt = dppDone * rate (model harga BELUM termasuk
        // pajak) tapi menjurnalnya dengan MENDEBIT pendapatan (model harga SUDAH
        // termasuk pajak). Dua model tercampur: pendapatan jadi kurang persis
        // sebesar PPN, dan sisi kasnya tidak pernah ketemu. Tidak pernah ketahuan
        // karena belum ada satu pun order PKP yang selesai.
        //
        // Yang benar, kewajiban customer = DPP + PPN, dilunasi sebagian lewat
        // potongan PPh 23. Keduanya menggeser Uang Muka / Piutang, bukan pendapatan:
        //
        //   PPN:  Dr 2-1001/1-1200   Cr 2-1003 PPN Keluaran
        //   PPh:  Dr 1-1400          Cr 2-1001/1-1200
        //
        // Bukti bahwa DPP itu belum termasuk pajak: order SJU INV-20260805-003,
        // DPP 2.531.100, dibayar 2.758.899 = DPP + PPN 11% - PPh 2%.
        //
        // Kelebihan bayar di atas DPP duduk di Uang Muka, jadi PPN diambil dari sana
        // dulu; sisanya menambah Piutang. PPh mengurangi tagihan yang masih terbuka
        // lebih dulu, baru Uang Muka.
        const kelebihanUangMuka = Math.max(0, sumPaid - dppDone);
        // Tagihan yang masih terbuka SESUDAH PPN dijurnal = DPP + PPN − dibayar. Dulu
        // PPN tidak ikut, sehingga order PPN+PPh yang dibayar DPP+PPN−PPh mengkredit
        // PPh ke Uang Muka: Uang Muka & Piutang sama-sama tersisa sebesar PPh.
        const piutangTerbuka = (ppnAmt) => Math.max(0, dppDone + ppnAmt - sumPaid);

        const sisiLawanPpn = (nominal) => {
          const dariUangMuka = Math.min(nominal, kelebihanUangMuka);
          const dariPiutang  = nominal - dariUangMuka;
          const lines = [];
          if (dariUangMuka > 0) lines.push({ coa_kode: '2-1001', debit: dariUangMuka, kredit: 0 });
          if (dariPiutang  > 0) lines.push({ coa_kode: '1-1200', debit: dariPiutang,  kredit: 0 });
          return lines;
        };

        const sisiLawanPph = (nominal, ppnAmt) => {
          const kePiutang  = Math.min(nominal, piutangTerbuka(ppnAmt));
          const keUangMuka = nominal - kePiutang;
          const lines = [];
          if (kePiutang  > 0) lines.push({ coa_kode: '1-1200', debit: 0, kredit: kePiutang  });
          if (keUangMuka > 0) lines.push({ coa_kode: '2-1001', debit: 0, kredit: keUangMuka });
          return lines;
        };

        // ── Journal writes: fire via waitUntil (tidak blok response) ──
        const recognizeTask = (async () => {
          // ── 1. Pengakuan pendapatan (full DPP, accrual) ──
          // Cek jurnal PENDAPATAN-nya, bukan sembarang order_done: jurnal HPP juga
          // order_done, dan kalau hanya HPP yang terbentuk, repost dulu melewatkan
          // pendapatannya selamanya.
          const { data: existingJe } = await sbFetch(env, `/journal_entries?source_type=eq.order_done&source_id=eq.${id}&memo=like.Pengakuan%20Pendapatan*&select=id&limit=1`);
          if ((!Array.isArray(existingJe) || existingJe.length === 0) && dppDone > 0) {
            // Uang muka yang sudah diterima dipakai untuk menutup pendapatan;
            // sisanya jadi Piutang Usaha (revenue diakui penuh saat selesai).
            const uangMuka = Math.min(sumPaid, dppDone);
            const piutang = dppDone - uangMuka;
            const revLines = [];
            if (uangMuka > 0) revLines.push({ coa_kode: '2-1001', debit: uangMuka, kredit: 0 });
            if (piutang > 0)  revLines.push({ coa_kode: '1-1200', debit: piutang,  kredit: 0 });
            // Satu baris kredit per bucket+kategori, bukan satu baris 4-1001
            // sejumlah DPP penuh. Total kredit tetap dppDone — sisa pembulatan
            // alokasi diserap roundLinesToRupiah() di journal-helper.
            if (revenueSplit.length) {
              for (const r of revenueSplit) {
                revLines.push({
                  coa_kode:   r.coa_kode,
                  debit:      0,
                  kredit:     r.nominal,
                  kategori:   r.kategori,
                  keterangan: r.kategori || null,
                });
              }
            } else {
              // Order tanpa baris item bernilai (mis. DPP dari pembulatan saja):
              // jangan sampai pendapatan hilang, jatuhkan ke akun lama.
              revLines.push({ coa_kode: revenueCoa, debit: 0, kredit: dppDone });
            }
            await createJournalEntry(sbFetch, env, {
              tanggal: todayDone,
              memo: `Pengakuan Pendapatan — ${nomorDone}`,
              source_type: 'order_done',
              source_id: id,
              created_by: user?.userId || null,
              lines: revLines,
            }).catch(e => console.warn('[journal] order_done revenue gagal:', e.message));
          }

          // ── 2a. COGS / Perpetual Inventory: Dr 5-1001 HPP / Cr 1-1300 Persediaan ──
          // hppRounded = material items only (re-snapshot + fallback logic above).
          // In-house jasa items are excluded (their cost lives in monthly payroll 5-2001).
          const { data: existingCogs } = await sbFetch(env, `/journal_entries?source_type=eq.order_done&source_id=eq.${id}&memo=like.HPP*&select=id&limit=1`);
          // Mode periodik: tidak ada jurnal HPP per order — lihat post_stock_count. Mode beban:
          // bahannya sudah jadi beban (5-1002) saat dibeli.
          if (!tanpaHppOrder && (!Array.isArray(existingCogs) || existingCogs.length === 0) && hppRounded > 0) {
            await createJournalEntry(sbFetch, env, {
              tanggal: todayDone,
              memo: `HPP Penjualan — ${nomorDone}`,
              source_type: 'order_done',
              source_id: id,
              created_by: user?.userId || null,
              lines: [
                { coa_kode: '5-1001', debit: hppRounded, kredit: 0 },
                { coa_kode: '1-1300', debit: 0, kredit: hppRounded },
              ],
            }).catch(e => console.warn('[journal] order_done COGS gagal:', e.message));
          }

          // ── 2b. Vendor jasa cost: Dr 5-2004 Biaya Jasa Vendor / Cr 2-1002 Hutang Usaha ──
          // vendorJasaRounded = sum of vendor-borongan service items.
          // When the vendor invoice arrives, AP clears 2-1002 → 1-1102 via account transfer.
          const { data: existingVendorJasa } = await sbFetch(env, `/journal_entries?source_type=eq.order_vendor_jasa&source_id=eq.${id}&select=id&limit=1`);
          if ((!Array.isArray(existingVendorJasa) || existingVendorJasa.length === 0) && vendorJasaRounded > 0) {
            await createJournalEntry(sbFetch, env, {
              tanggal: todayDone,
              memo: `Biaya Jasa Vendor — ${nomorDone}`,
              source_type: 'order_vendor_jasa',
              source_id: id,
              created_by: user?.userId || null,
              lines: [
                { coa_kode: '5-2004', debit: vendorJasaRounded, kredit: 0 },
                { coa_kode: '2-1002', debit: 0, kredit: vendorJasaRounded },
              ],
            }).catch(e => console.warn('[journal] order_vendor_jasa gagal:', e.message));
          }

          // ── 3. Jurnal pajak: PPN Keluaran + PPh 23 (jika order PKP) ──
          const taxPpnDone = !!(updated?.tax_ppn);
          const taxPphDone = !!(updated?.tax_pph);
          if ((taxPpnDone || taxPphDone) && dppDone > 0) {
            const ppnRate = taxPpnDone ? await getPpnRate(sbFetch, env) : 0;
            const ppnAmt = taxPpnDone ? Math.round(dppDone * ppnRate) : 0;
            if (taxPpnDone) {
              const ppnPct = Math.round(ppnRate * 100);
              const { data: exPpn } = await sbFetch(env, `/journal_entries?source_type=eq.order_ppn&source_id=eq.${id}&select=id&limit=1`);
              if ((!Array.isArray(exPpn) || exPpn.length === 0) && ppnAmt > 0) {
                await createJournalEntry(sbFetch, env, {
                  tanggal: todayDone, memo: `PPN ${ppnPct}% — ${nomorDone}`, source_type: 'order_ppn', source_id: id,
                  created_by: user?.userId || null,
                  lines: [...sisiLawanPpn(ppnAmt), { coa_kode: '2-1003', debit: 0, kredit: ppnAmt }],
                }).catch(e => console.warn('[journal] order_ppn gagal:', e.message));
              }
            }
            if (taxPphDone) {
              const pphAmt = Math.round(dppDone * 0.02);
              const { data: exPph } = await sbFetch(env, `/journal_entries?source_type=eq.order_pph&source_id=eq.${id}&select=id&limit=1`);
              if ((!Array.isArray(exPph) || exPph.length === 0) && pphAmt > 0) {
                await createJournalEntry(sbFetch, env, {
                  tanggal: todayDone, memo: `PPh 23 2% — ${nomorDone}`, source_type: 'order_pph', source_id: id,
                  created_by: user?.userId || null,
                  lines: [{ coa_kode: '1-1400', debit: pphAmt, kredit: 0 }, ...sisiLawanPph(pphAmt, ppnAmt)],
                }).catch(e => console.warn('[journal] order_pph gagal:', e.message));
              }
            }
          }
        })().catch(e => console.warn('[journal] order done recognition gagal:', e.message));
        if (ctx?.waitUntil) ctx.waitUntil(recognizeTask); else await recognizeTask;
      }

      if (newStatus && oldStatus !== newStatus) {
        // Saat pertama kali negotiation ATAU confirmed: auto-create Trello card jika belum ada.
        // Negotiation duluan karena card harus sudah ada dari awal fase nego, bukan nunggu confirmed
        // (order direct yang skip negotiation tetap kebentuk kartu pas confirmed seperti biasa).
        if ((newStatus === 'negotiation' || newStatus === 'confirmed') && !oldTrelloCardId && ensureTrelloCard) {
          const cardTask = ensureTrelloCard(env, { ...updated, id })
            .then(res => console.log('[trello] ensureTrelloCard', id, JSON.stringify(res)))
            .catch(e => console.warn('[trello] ensureTrelloCard gagal', id, e.message));
          if (ctx?.waitUntil) ctx.waitUntil(cardTask);
        }
        const syncTask = syncTrelloByOrderStatus(env, updated, newStatus)
          .then(res => console.log('[trello] syncTrelloByOrderStatus', id, newStatus, 'cardId=', updated?.trello_card_id || oldTrelloCardId, JSON.stringify(res)))
          .catch(e => console.warn('[trello] syncTrelloByOrderStatus gagal', id, newStatus, e.message));
        if (ctx?.waitUntil) ctx.waitUntil(syncTask);
      }

      if (typeof body.customer_nama !== 'undefined') {
        const nowName = updated?.customer_nama || null;
        const beforeName = oldCustomerNama || null;
        const cardId = updated?.trello_card_id || oldTrelloCardId || null;
        if (cardId && nowName !== beforeName) {
          const renameTask = trelloRenameCard(env, cardId, updated).catch(() => {});
          if (ctx?.waitUntil) ctx.waitUntil(renameTask);
        }
      }

      if (typeof body.catatan !== 'undefined') {
        const cardId = updated?.trello_card_id || oldTrelloCardId || null;
        if (cardId) {
          const descTask = (async () => {
            const key = env.TRELLO_API_KEY;
            const token = env.TRELLO_API_TOKEN;
            if (!key || !token) return;
            const url = `https://api.trello.com/1/cards/${cardId}?key=${encodeURIComponent(key)}&token=${encodeURIComponent(token)}`;
            await fetch(url, {
              method: 'PUT',
              headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
              body: new URLSearchParams({ desc: body.catatan || '' }),
            });
          })().catch(() => {});
          if (ctx?.waitUntil) ctx.waitUntil(descTask);
        }
      }

      // Push + in-app notification ke user yang relevan saat status berubah
      if (newStatus && oldStatus !== newStatus) {
        const notifTask = notifyOrderStatus({ sbFetch, env, orderId: id, order: updated, newStatus })
          .catch(e => console.warn('[notif] trigger error:', e.message));
        if (ctx?.waitUntil) ctx.waitUntil(notifTask);
      }

      // Broadcast ke Supabase Realtime agar semua klien langsung refresh timeline.
      // Dikirim saat status berubah ATAU field yang tampil di board/modal berubah
      // (catatan/deskripsi, customer, deadline) — `change` membedakan keduanya
      // supaya klien tidak salah menampilkan notifikasi status.
      const bcStatusChanged = !!newStatus && oldStatus !== newStatus;
      const bcFieldsChanged = ['catatan', 'customer_nama', 'deadline', 'deadline_time']
        .some(k => typeof body[k] !== 'undefined');
      if (bcStatusChanged || bcFieldsChanged) {
        const broadcastTask = fetch(`${env.SUPABASE_URL}/realtime/v1/api/broadcast`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'apikey': env.SUPABASE_KEY,
            'Authorization': `Bearer ${env.SUPABASE_KEY}`,
          },
          body: JSON.stringify({
            messages: [{
              topic: 'orders-board',
              event: 'order_changed',
              payload: {
                order_id: id,
                status: newStatus || updated?.status || oldStatus || null,
                nomor_order: updated?.nomor_order || id,
                changed_by: user?.userId || null,
                change: bcStatusChanged ? 'status' : 'fields',
              },
            }],
          }),
        }).then(r => { if (!r.ok) r.text().then(t => console.warn('[realtime] broadcast HTTP', r.status, t)); })
          .catch(e => console.warn('[realtime] broadcast gagal:', e.message));
        if (ctx?.waitUntil) ctx.waitUntil(broadcastTask);
      }

      return ok({ ...updated, warnings }, origin);
    }
    if (method === 'DELETE' && id) {
      // Hanya order yang belum menyentuh buku: draft/penawaran/batal, tanpa pembayaran, tanpa potong
      // stok (audit 26 Nov 2026). Dulu order SELESAI pun bisa dihapus — jurnal pendapatan, PPN, dan
      // pembayarannya ikut terhapus, termasuk di periode tutup buku. Order selesai dikoreksi lewat
      // Refund/jurnal; order berpembayaran dibatalkan (refund dulu), tidak dihapus. Gagal membaca
      // salah satu penjaga = ditolak, bukan diloloskan.
      const oldRes = await sbFetch(env, `/orders?id=eq.${id}&select=trello_card_id,status`);
      if (!oldRes.ok) return err('Gagal membaca order — coba lagi', 503, origin);
      const oldOrder = Array.isArray(oldRes.data) ? oldRes.data[0] : null;
      if (!oldOrder) return err('Order tidak ditemukan', 404, origin);
      if (!['draft', 'negotiation', 'cancelled'].includes(oldOrder.status)) {
        return err(oldOrder.status === 'done'
          ? 'Order selesai tidak bisa dihapus: pendapatan & pembayarannya sudah dijurnal. Koreksi lewat Refund atau jurnal.'
          : 'Hanya order draft, penawaran, atau batal yang bisa dihapus. Batalkan order dulu.', 422, origin);
      }
      const trelloCardId = oldOrder.trello_card_id || null;
      const [mutCheck, payCheck] = await Promise.all([
        sbFetch(env, `/stok_mutasi?ref_id=eq.${id}&select=id&limit=1`),
        sbFetch(env, `/order_payments?order_id=eq.${id}&select=id&limit=1`),
      ]);
      if (!mutCheck.ok || !payCheck.ok) return err('Gagal memeriksa stok/pembayaran order — coba lagi', 503, origin);
      if (Array.isArray(mutCheck.data) && mutCheck.data.length > 0) {
        return err('Order tidak bisa dihapus karena stok material sudah dipotong. Hubungi admin untuk koreksi manual.', 422, origin);
      }
      if (Array.isArray(payCheck.data) && payCheck.data.length > 0) {
        return err('Order ini punya riwayat pembayaran (jurnal kas). Biarkan berstatus batal — jangan dihapus.', 422, origin);
      }
      // Jurnal order-level (order_done, order_ppn, order_pph, order_vendor_jasa) — tidak ada untuk
      // order yang belum selesai; dihapus untuk jaga-jaga data lama.
      await sbFetch(env,
        `/journal_entries?source_id=eq.${id}&source_type=in.(order_done,order_ppn,order_pph,order_vendor_jasa)`,
        { method: 'DELETE' },
      ).catch(() => {});
      // Hapus legacy inflow/outflow
      await sbFetch(env, `/inflow?ref_id=eq.${id}`, { method: 'DELETE' }).catch(() => {});
      await sbFetch(env, `/outflow?ref_id=eq.${id}`, { method: 'DELETE' }).catch(() => {});
      const { ok: delOk } = await sbFetch(env, `/orders?id=eq.${id}`, { method: 'DELETE' });
      if (!delOk) return err('Gagal hapus order', 500, origin);
      if (trelloCardId) {
        const delTask = trelloDeleteCard(env, trelloCardId).catch(() => {});
        if (ctx?.waitUntil) ctx.waitUntil(delTask);
      }
      return ok({ ok: true }, origin);
    }

    return err('Method tidak diizinkan', 405, origin);
  };
}
