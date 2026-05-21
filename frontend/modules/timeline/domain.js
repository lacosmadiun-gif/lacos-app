(function attachTimelineDomain(globalScope) {
  function sortByUpdatedDesc(orders) {
    return [...(orders || [])].sort(
      (a, b) => new Date(b.updated_at || b.created_at || 0) - new Date(a.updated_at || a.created_at || 0),
    );
  }

  function filterTimelineOrders(orders, filterKey) {
    if (filterKey === 'all') return orders;
    return (orders || []).filter((o) => o.status === filterKey);
  }

  function canMoveToDone(order, items, pays) {
    const sub = (items || []).reduce(
      (a, it) => a + (Number(it.qty) || 0) * (Number(it.harga_satuan) || 0),
      0,
    );
    const discPct = Number(order?.diskon) || 0;
    const total = sub * (1 - discPct / 100);
    const paid = (pays || []).reduce((a, p) => a + (Number(p.nominal) || 0), 0);
    return { ok: paid >= total, paid, total };
  }

  async function fetchTimelineOrders(apiFn) {
    try {
      const raw = (await apiFn('GET', '/timeline-orders')) || [];
      return sortByUpdatedDesc(raw);
    } catch {
      return [];
    }
  }

  globalScope.AppTimeline = {
    ...(globalScope.AppTimeline || {}),
    filterTimelineOrders,
    fetchTimelineOrders,
    sortByUpdatedDesc,
    canMoveToDone,
  };
})(window);

