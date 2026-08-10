(function attachOrderWorkflow(globalScope) {
  // Baca token status dari :root → warna order bisa di-theme dari satu tempat (app.css).
  // Selalu kembalikan HEX supaya konkatenasi alpha `${color}NN` di kanban tetap valid.
  // Fallback ke hex lama: aman walau CSS belum siap. `stbg` = warna @ ~13% alpha (0x21/255).
  const stc = (name, fb) => (getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fb);
  const stbg = (name, fb) => stc(name, fb) + '21';

  const ORDER_STATUS_META = {
    draft: { label: 'Draft', color: 'var(--text3)', bg: 'rgba(255,255,255,.07)' },
    negotiation: { label: 'Negosiasi', color: stc('--st-nego', '#eab308'), bg: stbg('--st-nego', '#eab308') },
    confirmed: { label: 'Dikonfirmasi', color: stc('--st-blue', '#4fa3e0'), bg: stbg('--st-blue', '#4fa3e0') },
    design_in_progress: { label: 'Sedang Didesain', color: stc('--st-purple', '#a78bfa'), bg: stbg('--st-purple', '#a78bfa') },
    design_review: { label: 'Menunggu Approval', color: stc('--st-amber', '#f59e0b'), bg: stbg('--st-amber', '#f59e0b') },
    revision_requested: { label: 'Revisi', color: stc('--st-orange', '#fb923c'), bg: stbg('--st-orange', '#fb923c') },
    design_approved: { label: 'Desain Disetujui', color: stc('--st-green', '#34d399'), bg: stbg('--st-green', '#34d399') },
    ready_for_production: { label: 'Terkirim ke Produksi', color: stc('--st-green2', '#22c55e'), bg: stbg('--st-green2', '#22c55e') },
    in_production: { label: 'Produksi', color: stc('--st-amber', '#f59e0b'), bg: stbg('--st-amber', '#f59e0b') },
    production_done: { label: 'Produksi Selesai', color: stc('--st-blue', '#4fa3e0'), bg: stbg('--st-blue', '#4fa3e0') },
    handover_pending: { label: 'Menunggu Finalisasi', color: stc('--st-teal', '#14b8a6'), bg: stbg('--st-teal', '#14b8a6') },
    picked_up: { label: 'Diambil Customer', color: stc('--st-emerald', '#10b981'), bg: stbg('--st-emerald', '#10b981') },
    installation_scheduled: { label: 'Jadwal Pemasangan', color: stc('--st-sky', '#38bdf8'), bg: stbg('--st-sky', '#38bdf8') },
    installation_done: { label: 'Pemasangan Selesai', color: stc('--st-green2', '#22c55e'), bg: stbg('--st-green2', '#22c55e') },
    done: { label: 'Selesai', color: stc('--st-green', '#34d399'), bg: stbg('--st-green', '#34d399') },
    cancelled: { label: 'Dibatalkan', color: 'var(--accent2)', bg: 'rgba(232,41,58,.13)' },
  };

  const ORDER_NEXT_MAP = {
    cs: {
      draft: { label: 'Konfirmasi Order', next: 'confirmed' },
      negotiation: { label: 'Konfirmasi Order', next: 'confirmed' },
      design_review: { label: 'Setujui Desain', next: 'design_approved' },
      production_done: { label: 'Mulai Finalisasi', next: 'handover_pending' },
      handover_pending: { label: 'Diambil Customer', next: 'picked_up' },
      installation_scheduled: { label: 'Pemasangan Selesai', next: 'installation_done' },
      picked_up: { label: 'Tutup Order', next: 'done' },
      installation_done: { label: 'Tutup Order', next: 'done' },
    },
    cs_direct: {
      draft:                  { label: 'Konfirmasi Order',   next: 'confirmed' },
      negotiation:            { label: 'Konfirmasi Order',   next: 'confirmed' },
      confirmed:              { label: 'Tandai Selesai',     next: 'done' },
      design_review:          { label: 'Setujui Desain',     next: 'design_approved' },
      production_done:        { label: 'Mulai Finalisasi',   next: 'handover_pending' },
      handover_pending:       { label: 'Diambil Customer',   next: 'picked_up' },
      installation_scheduled: { label: 'Pemasangan Selesai', next: 'installation_done' },
      picked_up:              { label: 'Tutup Order',        next: 'done' },
      installation_done:      { label: 'Tutup Order',        next: 'done' },
    },
    design: {
      confirmed: { label: 'Mulai Desain', next: 'design_in_progress' },
      revision_requested: { label: 'Mulai Revisi', next: 'design_in_progress' },
      design_in_progress: { label: 'Selesai Desain', next: 'design_review' },
      design_approved: { label: 'Kirim File ke Produksi', next: 'ready_for_production' },
    },
    production: {
      ready_for_production: { label: 'Mulai Produksi', next: 'in_production' },
      in_production: { label: 'Selesai Produksi', next: 'production_done' },
      installation_scheduled: { label: 'Pemasangan Selesai', next: 'installation_done' },
    },
    admin: {
      draft:                  { label: 'Konfirmasi Order',      next: 'confirmed' },
      negotiation:            { label: 'Konfirmasi Order',      next: 'confirmed' },
      confirmed:              { label: 'Mulai Desain',          next: 'design_in_progress' },
      design_in_progress:     { label: 'Selesai Desain',        next: 'design_review' },
      revision_requested:     { label: 'Mulai Revisi',          next: 'design_in_progress' },
      design_review:          { label: 'Setujui Desain',        next: 'design_approved' },
      design_approved:        { label: 'Kirim File ke Produksi',next: 'ready_for_production' },
      ready_for_production:   { label: 'Mulai Produksi',        next: 'in_production' },
      in_production:          { label: 'Selesai Produksi',      next: 'production_done' },
      production_done:        { label: 'Mulai Finalisasi',      next: 'handover_pending' },
      handover_pending:       { label: 'Diambil Customer',      next: 'picked_up' },
      installation_scheduled: { label: 'Pemasangan Selesai',    next: 'installation_done' },
      picked_up:              { label: 'Tutup Order',           next: 'done' },
      installation_done:      { label: 'Tutup Order',           next: 'done' },
    },
  };

  const getEffectiveRole = (rawRole, isAdminLike = false) => {
    if (isAdminLike) return 'admin';
    const r = String(rawRole || '').toLowerCase();
    if (r === 'admin' || r === 'owner' || r === 'owner_admin') return 'admin';
    if (r.includes('cs') || r.includes('customer') || r.includes('finance')) return 'cs';
    if (r.includes('design')) return 'design';
    if (r.includes('prod')) return 'production';
    return r;
  };

  globalScope.stColor = stc; // dipakai timeline.js / orders-list.js untuk warna status token
  globalScope.AppWorkflow = {
    ...(globalScope.AppWorkflow || {}),
    ORDER_STATUS_META,
    ORDER_NEXT_MAP,
    getEffectiveRole,
    stColor: stc,
  };
})(window);

