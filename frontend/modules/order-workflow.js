(function attachOrderWorkflow(globalScope) {
  // Baca token status dari app.css → warna order bisa di-theme dari satu tempat.
  // Dibaca dari document.body, BUKAN documentElement: mode terang menimpa token di
  // `body.light`, jadi <html> selalu melaporkan nilai gelap.
  // Selalu kembalikan HEX supaya konkatenasi alpha `${color}NN` di kanban tetap valid.
  // Fallback ke hex lama: aman walau CSS belum siap. `stbg` = warna @ ~13% alpha (0x21/255).
  const stc = (name, fb) => (getComputedStyle(document.body || document.documentElement).getPropertyValue(name).trim() || fb);
  const stbg = (name, fb) => stc(name, fb) + '21';
  // Getter, bukan nilai: warna di-resolve SAAT RENDER sehingga ikut tema aktif.
  // (Nilai yang dihitung saat modul dimuat akan membeku di tema waktu itu.)
  const st = (label, name, fb) => ({
    label,
    get color() { return stc(name, fb); },
    get bg() { return stbg(name, fb); },
  });

  const ORDER_STATUS_META = {
    draft: { label: 'Draft', color: 'var(--text3)', bg: 'color-mix(in srgb, var(--text) 7%, transparent)' },
    negotiation: st('Negosiasi', '--st-nego', '#eab308'),
    confirmed: st('Dikonfirmasi', '--st-blue', '#4fa3e0'),
    design_in_progress: st('Sedang Didesain', '--st-purple', '#a78bfa'),
    design_review: st('Menunggu Approval', '--st-amber', '#f59e0b'),
    revision_requested: st('Revisi', '--st-orange', '#fb923c'),
    design_approved: st('Desain Disetujui', '--st-green', '#34d399'),
    ready_for_production: st('Terkirim ke Produksi', '--st-green2', '#22c55e'),
    in_production: st('Produksi', '--st-amber', '#f59e0b'),
    production_done: st('Produksi Selesai', '--st-blue', '#4fa3e0'),
    handover_pending: st('Menunggu Finalisasi', '--st-teal', '#14b8a6'),
    picked_up: st('Diambil Customer', '--st-emerald', '#10b981'),
    installation_scheduled: st('Jadwal Pemasangan', '--st-sky', '#38bdf8'),
    installation_done: st('Pemasangan Selesai', '--st-green2', '#22c55e'),
    done: st('Selesai', '--st-green', '#34d399'),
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

  // `roleCategory` datang dari roles.kind (DB) via /auth/login|me|refresh — kategori
  // fungsional yang stabil, terpisah dari nama role yang bebas diedit admin.
  const getEffectiveRole = (roleCategory, isAdminLike = false, userRole = '') => {
    if (isAdminLike) return 'admin';
    if (roleCategory) return roleCategory;
    const r = String(userRole || '').toLowerCase();
    const hp = typeof globalScope.hasPermission === 'function' ? globalScope.hasPermission : null;
    if (r.includes('production') || r.includes('produksi') || r.includes('prod') || (hp && hp('timeline_production_actions') && !hp('penjualan'))) {
      return 'production';
    }
    if (r.includes('design') || r.includes('desain') || (hp && hp('timeline_design_actions') && !hp('penjualan'))) {
      return 'design';
    }
    if (r === 'cs' || r === 'customer service' || r === 'finance' || r.includes('penjualan') || (hp && hp('penjualan'))) {
      return 'cs';
    }
    return r || 'cs';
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

