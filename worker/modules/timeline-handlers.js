import { validateDeps } from './contracts.js';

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
    const [taskRes, attachmentRes] = await Promise.all([
      sbFetch(env, `/staff_tasks?entity_type=eq.order&entity_id=in.(${idFilter})&select=entity_id,status`),
      sbFetch(env, `/order_attachments?order_id=in.(${idFilter})&is_deleted=eq.false&select=id,order_id,file_name,mime_type,trello_url,url,created_at&order=created_at.desc`),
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

    return ok(orders.map((order) => ({
      ...order,
      task_count: taskCounts.get(order.id) || 0,
      task_done_count: taskDoneCounts.get(order.id) || 0,
      attachment_count: attachmentCounts.get(order.id) || 0,
      attachment_thumb: attachmentThumbs.get(order.id) || null,
      has_catatan: !!(order.catatan && String(order.catatan).trim()),
    })), origin);
  }

  return {
    handleOrderTimeline,
    handleTimelineOrders,
  };
}

