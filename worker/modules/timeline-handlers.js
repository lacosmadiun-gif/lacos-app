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
    return ok(data, origin);
  }

  return {
    handleOrderTimeline,
    handleTimelineOrders,
  };
}

