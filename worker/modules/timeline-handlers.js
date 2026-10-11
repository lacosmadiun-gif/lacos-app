import { validateDeps } from './contracts.js';
import { sbFetchAll } from './hr-common.js';

export function createTimelineHandlers({ sbFetch, ok, err, timelineStatuses }) {
  validateDeps('createTimelineHandlers', { sbFetch, ok, err, timelineStatuses }, ['sbFetch', 'ok', 'err', 'timelineStatuses']);
  async function handleOrderTimeline(request, env, origin, orderId) {
    if (request.method !== 'GET') return err('Method tidak diizinkan', 405, origin);
    const { ok: queryOk, data } = await sbFetch(
      env,
      `/order_timeline?order_id=eq.${orderId}&order=created_at.asc`,
    );
    if (!queryOk) return err('Gagal ambil timeline', 500, origin);
    return ok(data, origin);
  }

  async function handleTimelineOrders(request, env, origin) {
    const filter = timelineStatuses.map((s) => `status.eq.${s}`).join(',');
    const { ok: queryOk, data } = await sbFetch(
      env,
      `/orders?or=(${filter})&order=updated_at.desc`,
    );
    if (!queryOk) return err('Gagal ambil orders', 500, origin);

    const orders = Array.isArray(data) ? data : [];
    if (!orders.length) return ok(orders, origin);

    const ids = orders.map((o) => o.id).filter(Boolean);
    const idFilter = ids.join(',');
    const [taskRes, attachmentRes, labelRes, revisionRes, statusRes] = await Promise.all([
      sbFetch(env, `/staff_tasks?entity_type=eq.order&entity_id=in.(${idFilter})&select=entity_id,status`),
      sbFetch(env, `/order_attachments?order_id=in.(${idFilter})&is_deleted=eq.false&select=id,order_id,file_name,mime_type,trello_url,url,created_at,sort_order&order=sort_order.asc,created_at.asc`),
      sbFetch(env, `/order_labels?order_id=in.(${idFilter})&select=order_id,labels(id,text,color)`),
      sbFetch(env, `/order_timeline?order_id=in.(${idFilter})&status_to=eq.revision_requested&catatan=not.is.null&select=order_id,catatan,created_at&order=created_at.desc`),
      // Sejak kapan order berada di status sekarang — penanda "diam N hari" di Timeline.
      // orders.updated_at tidak bisa dipakai: ikut berubah tiap catatan/label/deadline diedit.
      sbFetchAll(sbFetch, env, `/order_timeline?order_id=in.(${idFilter})&status_to=in.(${timelineStatuses.join(',')})&select=order_id,status_to,created_at&order=created_at.desc,id.desc`)
        .catch(() => ({ ok: false })),
    ]);

    const taskCounts = new Map();
    const taskDoneCounts = new Map();
    if (taskRes.ok && Array.isArray(taskRes.data)) {
      for (const task of taskRes.data) {
        if (!task.entity_id) continue;
        taskCounts.set(task.entity_id, (taskCounts.get(task.entity_id) || 0) + 1);
        if (task.status === 'done') taskDoneCounts.set(task.entity_id, (taskDoneCounts.get(task.entity_id) || 0) + 1);
      }
    }

    const orderLabelsMap = new Map();
    if (labelRes.ok && Array.isArray(labelRes.data)) {
      for (const row of labelRes.data) {
        if (!row.order_id || !row.labels) continue;
        if (!orderLabelsMap.has(row.order_id)) orderLabelsMap.set(row.order_id, []);
        orderLabelsMap.get(row.order_id).push(row.labels);
      }
    }

    const attachmentCounts = new Map();
    const attachmentThumbs = new Map();
    if (attachmentRes.ok && Array.isArray(attachmentRes.data)) {
      for (const attachment of attachmentRes.data) {
        if (!attachment.order_id) continue;
        attachmentCounts.set(attachment.order_id, (attachmentCounts.get(attachment.order_id) || 0) + 1);
        const name = String(attachment.file_name || '').toLowerCase();
        const mime = String(attachment.mime_type || '').toLowerCase();
        const isImage = mime.startsWith('image/') || /\.(avif|gif|jpe?g|png|webp)$/i.test(name);
        const hasAnyUrl = attachment.url || attachment.trello_url;
        if (isImage && hasAnyUrl && !attachmentThumbs.has(attachment.order_id)) {
          attachmentThumbs.set(attachment.order_id, {
            id: attachment.id,
            url: attachment.url || null,  // R2 public URL — no auth needed
            file_name: attachment.file_name || 'Lampiran gambar',
          });
        }
      }
    }

    const latestRevisionBriefs = new Map();
    if (revisionRes.ok && Array.isArray(revisionRes.data)) {
      for (const revision of revisionRes.data) {
        if (!revision.order_id || latestRevisionBriefs.has(revision.order_id)) continue;
        latestRevisionBriefs.set(revision.order_id, {
          text: revision.catatan,
          created_at: revision.created_at,
        });
      }
    }

    // Baris riwayat terbaru yang masuk ke status sekarang; tanpa riwayat (order dibuat
    // langsung terkonfirmasi) → created_at. Bacaan gagal → null (penandanya tidak tampil).
    const statusSejak = new Map();
    if (statusRes.ok && !statusRes.truncated) {
      const statusNow = new Map(orders.map((o) => [o.id, o.status]));
      for (const row of statusRes.data) {
        if (!row.order_id || statusSejak.has(row.order_id)) continue;
        if (row.status_to === statusNow.get(row.order_id)) statusSejak.set(row.order_id, row.created_at);
      }
    }
    const sejak = (order) => (statusRes.ok && !statusRes.truncated ? statusSejak.get(order.id) || order.created_at || null : null);

    return ok(orders.map((order) => ({
      ...order,
      task_count: taskCounts.get(order.id) || 0,
      task_done_count: taskDoneCounts.get(order.id) || 0,
      attachment_count: attachmentCounts.get(order.id) || 0,
      attachment_thumb: attachmentThumbs.get(order.id) || null,
      has_catatan: !!(order.catatan && String(order.catatan).trim()),
      labels: orderLabelsMap.get(order.id) || [],
      latest_revision_brief: latestRevisionBriefs.get(order.id) || null,
      status_sejak: sejak(order),
    })), origin);
  }

  return {
    handleOrderTimeline,
    handleTimelineOrders,
  };
}

