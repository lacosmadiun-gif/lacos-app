(function attachOrderRender(globalScope) {
  function renderSummaryRows({ sub, discPct, discNom, total, idr }) {
    return `
      <div class="od-sum-row"><span style="color:var(--text3)">Subtotal</span><span>${idr(sub)}</span></div>
      <div class="od-sum-row" style="align-items:center"><span style="color:var(--text3)">Diskon</span><span style="display:flex;align-items:center;gap:6px;flex-wrap:nowrap"><input type="number" min="0" max="100" value="${discPct}" class="inp spn" id="ord-disc-input" style="width:64px;padding:4px 8px;font-size:12px;box-sizing:border-box"><span style="white-space:nowrap;color:var(--text3);font-size:12px">% = ${idr(discNom)}</span></span></div>
      <div class="od-sum-row total"><span>Total</span><span>${idr(total)}</span></div>
    `;
  }

  globalScope.AppOrderRender = {
    ...(globalScope.AppOrderRender || {}),
    renderSummaryRows,
  };
})(window);

