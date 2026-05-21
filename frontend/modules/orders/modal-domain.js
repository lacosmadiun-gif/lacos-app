(function attachOrderModalDomain(globalScope) {
  function computeOrderTotals(items, order) {
    const sub = (items || []).reduce((a, it) => a + (it.qty * it.harga_satuan), 0);
    const discPct = Number(order?.diskon) || 0;
    const discNom = (sub * discPct) / 100;
    const total = sub - discNom;
    return { sub, discPct, discNom, total };
  }

  function computePaidAndRemaining(pays, total) {
    const paid = (pays || []).reduce((a, p) => a + (Number(p.nominal) || 0), 0);
    const sisa = total - paid;
    return { paid, sisa };
  }

  function getOrderModalFlags({ ordSnapshot, ordModalSource, userRole }) {
    const isTimelineSnapshot = ordModalSource === 'timeline';
    return {
      isTimelineSnapshot,
      lockOrdEdits: ordSnapshot || isTimelineSnapshot || userRole !== 'cs',
      allowStatusAction: !ordSnapshot || isTimelineSnapshot,
      canManageAttachment: ['cs', 'design', 'production'].includes(userRole) && ordModalSource !== 'pembukuan',
    };
  }

  globalScope.AppOrders = {
    ...(globalScope.AppOrders || {}),
    computeOrderTotals,
    computePaidAndRemaining,
    getOrderModalFlags,
  };
})(window);

