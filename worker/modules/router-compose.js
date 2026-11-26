import {
  bolehLihatUangOrder, saringOrder, saringItem, saringDaftarDokumen, petakan, saringRespons,
  idSah, statusSah, buangKolomUang, KOLOM_UANG_ORDER, KOLOM_UANG_ITEM, saringDokumen,
} from './order-money.js';

// Body JSON request tulis dibaca dari salinan; kalau ada yang diubah, handler menerima
// request baru dengan body itu (URL, method, header tetap).
async function ubahBodyJson(request, ubah) {
  const body = await request.clone().json().catch(() => null);
  const baru = ubah(body);
  if (baru == null) return request;
  const headers = new Headers(request.headers);
  headers.delete('Content-Length');
  return new Request(request.url, { method: request.method, headers, body: JSON.stringify(baru) });
}

export function composeProtectedRoutes({ path, request, env, origin, user, ctx, handlers, hasPermission, ok, err }) {
  const {
    handleMaterialHistory,
    handleMaterialSuppliers,
    handleMaterials,
    handleSuppliers,
    handleDataDump,
    handleSettings,
    handleTemplates,
    handleProducts,
    handleCustomers,
    handleOrderTimeline,
    handleOrderAttachments,
    handleOrderTrelloCard,
    handleOrderDocuments,
    handleOrderPayments,
    handleOrderItems,
    handleOrders,
    handleTimelineOrders,
    handleAppUsers,
    handleRoles,
    handleStokMutasi,
    handlePembukuan,
    handlePurchases,
    handleHutang,
    handleFinance,
    handleAttendance,
    handleFinishingOptions,
    handleProductVariants,
    handlePortfolio,
    handleArticles,
    handlePdfTemplates,
    handleLeads,
    handleTasks,
    handleAttachmentImage,
    handleTrello,
    handleOrderMaterialAudit,
    handlePush,
    handleLabels,
    handleNotifications,
    handleNotificationRead,
    handleCalcConfigs,
    handleCalcLetterWidth,
    handleHr,
    handlePayroll,
    handleTools,
    handleStockCounts,
    handleSubscriptions,
    handleSubscriptionCharges,
    handleClosingHarian,
  } = handlers;

  // Uang order (nilai, harga item, pembayaran, SPH) hanya untuk pemegang izin penjualan atau
  // keuangan — order-money.js. Rute yang dipanggil klien semua peran disensor, bukan 403.
  // Pemanggil internal CRM (index.js) memakai handler order langsung, tidak lewat sini.
  const bolehUang = bolehLihatUangOrder(user, hasPermission);
  const method = request.method;

  // Id order dirangkai ke query PostgREST tanpa escape (`/orders?id=eq.${id}`): id berisi `&`
  // bisa menyelipkan `select=*,order_payments(*)`. Semua kolom id order bertipe uuid, jadi id
  // lain memang tidak pernah sah (dulu jatuh jadi 500 dari PostgREST).
  const orderSeg = path.match(/^\/orders\/([^/]+)/);
  if (orderSeg && !idSah(orderSeg[1])) return err('Id order tidak valid', 400, origin);

  const hrMatch = path.match(/^\/hr\/(.+)$/);
  if (hrMatch) {
    const sub = hrMatch[1];
    if (sub.startsWith('payroll')) {
      const pSub = sub.replace(/^payroll\/?/, '');
      return handlePayroll(request, env, origin, pSub, user);
    }
    return handleHr(request, env, origin, sub, user);
  }

  const matHistMatch = path.match(/^\/materials\/([^/]+)\/history$/);
  if (matHistMatch) return handleMaterialHistory(request, env, origin, matHistMatch[1]);

  const matSuppMatch = path.match(/^\/materials\/([^/]+)\/suppliers(?:\/([^/]+))?$/);
  if (matSuppMatch) return handleMaterialSuppliers(request, env, origin, matSuppMatch[1], matSuppMatch[2]);

  const matMatch = path.match(/^\/materials(?:\/([^/]+))?$/);
  if (matMatch) return handleMaterials(request, env, origin, matMatch[1]);

  const supMatch = path.match(/^\/suppliers(?:\/([^/]+))?$/);
  if (supMatch) return handleSuppliers(request, env, origin, supMatch[1]);

  const ddMatch = path.match(/^\/data-dump(?:\/([^/]+))?$/);
  if (ddMatch) return handleDataDump(request, env, origin, ddMatch[1]);

  if (path === '/settings') return handleSettings(request, env, origin, user);

  const tmplMatch = path.match(/^\/templates(?:\/([^/]+))?$/);
  if (tmplMatch) return handleTemplates(request, env, origin, tmplMatch[1]);

  if (path === '/calc/letter-width') return handleCalcLetterWidth(request, env, origin);

  const calcCfgMatch = path.match(/^\/calc-configs(?:\/([^/]+))?$/);
  if (calcCfgMatch) return handleCalcConfigs(request, env, origin, calcCfgMatch[1], user);

  const prodMatch = path.match(/^\/products(?:\/([^/]+))?$/);
  if (prodMatch) return handleProducts(request, env, origin, prodMatch[1]);

  const custMatch = path.match(/^\/customers(?:\/([^/]+))?$/);
  if (custMatch) return handleCustomers(request, env, origin, custMatch[1]);

  const auditMatch = path.match(/^\/orders\/([^/]+)\/material-audit(?:\/(mark-ok))?$/);
  if (auditMatch) return handleOrderMaterialAudit(request, env, origin, auditMatch[1], auditMatch[2]);

  const timelineMatch = path.match(/^\/orders\/([^/]+)\/timeline$/);
  if (timelineMatch) return handleOrderTimeline(request, env, origin, timelineMatch[1]);

  const attImageMatch = path.match(/^\/orders\/([^/]+)\/attachments\/([^/]+)\/image$/);
  if (attImageMatch && request.method === 'GET') return handleAttachmentImage(request, env, origin, attImageMatch[1], attImageMatch[2]);

  const attMatch = path.match(/^\/orders\/([^/]+)\/attachments(?:\/([^/]+))?$/);
  if (attMatch) return handleOrderAttachments(request, env, origin, attMatch[1], attMatch[2], user);

  const trelloCardMatch = path.match(/^\/orders\/([^/]+)\/trello-card$/);
  if (trelloCardMatch) return handleOrderTrelloCard(request, env, origin, trelloCardMatch[1]);

  const orderDocMatch = path.match(/^\/orders\/([^/]+)\/documents(?:\/([^/]+))?$/);
  if (orderDocMatch) {
    if (orderDocMatch[2] && !idSah(orderDocMatch[2])) return err('Id dokumen tidak valid', 400, origin);
    if (bolehUang) return handleOrderDocuments(request, env, origin, orderDocMatch[1], orderDocMatch[2], user);
    return (async () => {
      let req = request;
      if (method === 'POST') {
        // SPH = harga penawaran. SPK boleh (produksi mencetaknya), angka uangnya tidak disimpan.
        const body = await request.clone().json().catch(() => null);
        const jenis = String(body?.doc_type || body?.type || 'sph').trim().toLowerCase();
        if (jenis !== 'spk') return err('Membuat SPH butuh izin penjualan', 403, origin);
        req = await ubahBodyJson(request, (b) => ({ ...b, data: saringDokumen({ doc_type: 'spk', data: b.data }).data }));
      }
      return saringRespons(await handleOrderDocuments(req, env, origin, orderDocMatch[1], orderDocMatch[2], user), saringDaftarDokumen);
    })();
  }

  const payMatch = path.match(/^\/orders\/([^/]+)\/payments$/);
  if (payMatch) {
    // Pembayaran seluruhnya uang. POST/DELETE sudah dijaga izin eksak di handlernya.
    if (!bolehUang && method === 'GET') return ok([], origin);
    return handleOrderPayments(request, env, origin, payMatch[1], ctx, user);
  }

  const itemMatch = path.match(/^\/orders\/([^/]+)\/items(?:\/([^/]+))?$/);
  if (itemMatch) {
    if (itemMatch[2] && !idSah(itemMatch[2])) return err('Id item tidak valid', 400, origin);
    if (bolehUang) return handleOrderItems(request, env, origin, itemMatch[1], itemMatch[2]);
    return (async () => {
      const req = method === 'POST' || method === 'PUT' ? await ubahBodyJson(request, (b) => buangKolomUang(b, KOLOM_UANG_ITEM)) : request;
      return saringRespons(await handleOrderItems(req, env, origin, itemMatch[1], itemMatch[2]), (b) => petakan(b, saringItem));
    })();
  }

  const orderMatch = path.match(/^\/orders(?:\/([^/]+))?$/);
  if (orderMatch) {
    // `?status=` mode lama dirangkai tanpa escape juga — hanya nama status yang sah.
    const status = new URL(request.url).searchParams.get('status');
    if (method === 'GET' && status && !statusSah(status)) return err('Status order tidak valid', 400, origin);
    if (bolehUang) return handleOrders(request, env, origin, orderMatch[1], user, ctx);
    return (async () => {
      const req = method === 'POST' || method === 'PUT' ? await ubahBodyJson(request, (b) => buangKolomUang(b, KOLOM_UANG_ORDER)) : request;
      return saringRespons(await handleOrders(req, env, origin, orderMatch[1], user, ctx), (b) => petakan(b, saringOrder));
    })();
  }

  if (path === '/timeline-orders') {
    if (bolehUang) return handleTimelineOrders(request, env, origin, user);
    return (async () => saringRespons(await handleTimelineOrders(request, env, origin, user), (b) => petakan(b, saringOrder)))();
  }

  const appUserMatch = path.match(/^\/users(?:\/([^/]+))?$/);
  if (appUserMatch) return handleAppUsers(request, env, origin, appUserMatch[1], user);

  const rolesMatch = path.match(/^\/roles(?:\/([^/]+))?$/);
  if (rolesMatch) return handleRoles(request, env, origin, rolesMatch[1] || null, user);

  if (path === '/stok-mutasi') return handleStokMutasi(request, env, origin);

  const pbMatch = path.match(/^\/pembukuan(?:\/([^/]+))?$/);
  if (pbMatch) {
    // Mutasi kas = laporan keuangan; menulisnya dijaga izin eksak di handler.
    if (method === 'GET' && !hasPermission(user, 'keuangan')) return err('Butuh izin keuangan untuk membaca mutasi kas', 403, origin);
    return handlePembukuan(request, env, origin, pbMatch[1], user);
  }

  const purchaseMatch = path.match(/^\/purchases(?:\/([^/]+)(?:\/(items|receipts|void)(?:\/([^/]+))?)?)?$/);
  if (purchaseMatch) return handlePurchases(request, env, origin, ['purchases', purchaseMatch[1], purchaseMatch[2], purchaseMatch[3]].filter((v, i) => i === 0 || v != null), ctx, user);

  // Hutang supplier: dibaca Keuangan dan Pengadaan (halaman PO). Peran lain tidak memanggilnya.
  if (/^\/hutang(?:\/|$)/.test(path) && method === 'GET' && !hasPermission(user, 'keuangan') && !hasPermission(user, 'pengadaan')) {
    return err('Butuh izin keuangan atau pengadaan untuk membaca hutang', 403, origin);
  }

  const hutangPayMatch = path.match(/^\/hutang\/([^/]+)\/payments$/);
  if (hutangPayMatch) return handleHutang(request, env, origin, hutangPayMatch[1], 'payments', ctx);

  const hutangMatch = path.match(/^\/hutang(?:\/([^/]+))?$/);
  if (hutangMatch) return handleHutang(request, env, origin, hutangMatch[1] || null, null, ctx);

  const subChargeMatch = path.match(/^\/subscription-charges\/([^/]+)\/(skip|reset)$/);
  if (subChargeMatch) return handleSubscriptionCharges(request, env, origin, subChargeMatch[1], subChargeMatch[2], user);

  const subMatch = path.match(/^\/subscriptions(?:\/([^/]+)(?:\/([^/]+))?)?$/);
  if (subMatch) return handleSubscriptions(request, env, origin, subMatch[1] || null, subMatch[2] || null, user);

  const financeMatch = path.match(/^\/finance\/(.+)$/);
  if (financeMatch) return handleFinance(request, env, origin, financeMatch[1], user);

  const attendanceMatch = path.match(/^\/attendance\/(.+)$/);
  if (attendanceMatch) return handleAttendance(request, env, origin, attendanceMatch[1], user);

  const finishingMatch = path.match(/^\/finishing-options(?:\/([^/]+))?$/);
  if (finishingMatch) return handleFinishingOptions(request, env, origin, finishingMatch[1] || null);

  const variantMatch = path.match(/^\/product-variants(?:\/([^/]+))?$/);
  if (variantMatch) return handleProductVariants(request, env, origin, variantMatch[1] || null);

  const portfolioMatch = path.match(/^\/portfolio(?:\/([^/]+))?$/);
  if (portfolioMatch) return handlePortfolio(request, env, origin, portfolioMatch[1] || null);

  const articlesMatch = path.match(/^\/articles(?:\/([^/]+))?$/);
  if (articlesMatch) return handleArticles(request, env, origin, articlesMatch[1] || null);

  // /pdf-templates/active/:type must be before /pdf-templates/:id
  const pdfTplActivateMatch = path.match(/^\/pdf-templates\/([^/]+)\/activate$/);
  if (pdfTplActivateMatch) return handlePdfTemplates(request, env, origin, `${pdfTplActivateMatch[1]}/activate`);

  const pdfTplActiveMatch = path.match(/^\/pdf-templates\/active\/(.+)$/);
  if (pdfTplActiveMatch) return handlePdfTemplates(request, env, origin, `active/${pdfTplActiveMatch[1]}`);

  const pdfTplMatch = path.match(/^\/pdf-templates(?:\/([^/]+))?$/);
  if (pdfTplMatch) return handlePdfTemplates(request, env, origin, pdfTplMatch[1] || null);

  const leadsMatch = path.match(/^\/leads(?:\/([^/]+))?$/);
  if (leadsMatch) return handleLeads(request, env, origin, leadsMatch[1] || null);

  const trelloMatch = path.match(/^\/trello\/(.+)$/);
  if (trelloMatch) return handleTrello(request, env, origin, trelloMatch[1]);

  const taskSubMatch = path.match(/^\/tasks\/([^/]+)\/(complete|block|unblock)$/);
  if (taskSubMatch) return handleTasks(request, env, origin, taskSubMatch[1], taskSubMatch[2], user, ctx);

  const taskMatch = path.match(/^\/tasks(?:\/([^/]+))?$/);
  if (taskMatch) return handleTasks(request, env, origin, taskMatch[1] || null, null, user, ctx);

  const pushMatch = path.match(/^\/push\/(subscribe|test)$/);
  if (pushMatch) return handlePush(request, env, origin, pushMatch[1], user);

  const notificationsMatch = path.match(/^\/notifications(?:\/([^/]+))?$/);
  if (notificationsMatch) return handleNotifications(request, env, origin, notificationsMatch[1] || null, user);

  const notifReadMatch = path.match(/^\/notifications\/([^/]+)\/read$/);
  if (notifReadMatch) return handleNotificationRead(request, env, origin, notifReadMatch[1], user);

  const orderLabelMatch = path.match(/^\/orders\/([^/]+)\/labels(?:\/([^/]+))?$/);
  if (orderLabelMatch) return handleLabels(request, env, origin, orderLabelMatch[1], orderLabelMatch[2] || null, user);

  const labelMatch = path.match(/^\/labels(?:\/([^/]+))?$/);
  if (labelMatch) return handleLabels(request, env, origin, null, labelMatch[1] || null, user);

  const toolMatch = path.match(/^\/(tools|tool-loans|tool-maintenances)(?:\/([^/]+))?(?:\/([^/]+))?$/);
  if (toolMatch && handleTools) {
    const segments = [toolMatch[1], toolMatch[2], toolMatch[3]].filter(Boolean);
    return handleTools(request, env, origin, segments, user);
  }

  const closingMatch = path.match(/^\/closing-harian(?:\/([^/]+))?$/);
  if (closingMatch && handleClosingHarian) return handleClosingHarian(request, env, origin, closingMatch[1] || null, user, ctx);

  const stockCountMatch = path.match(/^\/stock-counts(?:\/([^/]+))?(?:\/([^/]+))?$/);
  if (stockCountMatch && handleStockCounts) {
    return handleStockCounts(request, env, origin, ['stock-counts', stockCountMatch[1] || null, stockCountMatch[2] || null], user);
  }

  return null;
}
