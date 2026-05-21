(function attachTimelineRender(globalScope) {
  function renderTabs({ tabs, activeFilter }) {
    return (tabs || [])
      .map(
        (t) =>
          `<button class="btn btn-sm ${activeFilter === t.key ? 'btn-acc' : 'btn-ghost'}" onclick="setTlFilter('${t.key}')">${t.label}</button>`,
      )
      .join('');
  }

  function renderList({
    list,
    roleMap,
    statusMap,
    esc,
  }) {
    return (list || [])
      .map((o) => {
        const st = statusMap[o.status] || statusMap.draft;
        const nxt = roleMap[o.status];
        const typeLabel = o.order_type === 'file_check' ? '📎 Cek File' : '🎨 Desain';
        const revBadge = o.revision_count > 0
          ? `<span style="font-size:10px;padding:1px 6px;border-radius:8px;background:rgba(251,146,60,.15);color:#fb923c;margin-left:6px">Revisi ${o.revision_count}×</span>`
          : '';
        return `<div class="card stagger" style="margin-bottom:10px;cursor:pointer" onclick="openOrdFromTimeline('${o.id}')">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px">
            <div>
              <div style="font-weight:700;font-size:13px">${esc(o.nomor_order)}${revBadge}</div>
              <div style="font-size:12px;color:var(--text2);margin-top:2px">${esc(o.customer_nama || 'Walk-in')}</div>
              <div style="font-size:10px;color:var(--text3);margin-top:4px">${typeLabel} · ${new Date(o.updated_at || o.created_at).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' })}</div>
            </div>
            <div style="display:flex;flex-direction:column;align-items:flex-end;gap:6px">
              <span style="font-size:10px;font-weight:700;padding:2px 10px;border-radius:20px;color:${st.color};background:${st.bg}">${st.label}</span>
              ${nxt ? `<button class="btn btn-acc btn-sm" style="font-size:11px" onclick="event.stopPropagation();tlQuickAction('${o.id}','${nxt.next}')">${nxt.label}</button>` : ''}
            </div>
          </div>
        </div>`;
      })
      .join('');
  }

  globalScope.AppTimelineRender = {
    ...(globalScope.AppTimelineRender || {}),
    renderTabs,
    renderList,
  };
})(window);

