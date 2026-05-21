(function attachOrderWorkflow(globalScope) {
  const ORDER_STATUS_META = {
    draft: { label: 'Draft', color: 'var(--text3)', bg: 'rgba(255,255,255,.07)' },
    confirmed: { label: 'Dikonfirmasi', color: '#4fa3e0', bg: 'rgba(79,163,224,.13)' },
    design_in_progress: { label: 'Sedang Didesain', color: '#a78bfa', bg: 'rgba(167,139,250,.13)' },
    design_review: { label: 'Menunggu Approval', color: '#f59e0b', bg: 'rgba(245,158,11,.13)' },
    revision_requested: { label: 'Revisi', color: '#fb923c', bg: 'rgba(251,146,60,.13)' },
    design_approved: { label: 'Desain Disetujui', color: '#34d399', bg: 'rgba(52,211,153,.13)' },
    ready_for_production: { label: 'Terkirim ke Produksi', color: '#22c55e', bg: 'rgba(34,197,94,.13)' },
    in_production: { label: 'Produksi', color: '#f59e0b', bg: 'rgba(245,158,11,.13)' },
    production_done: { label: 'Produksi Selesai', color: '#4fa3e0', bg: 'rgba(79,163,224,.13)' },
    done: { label: 'Selesai', color: '#34d399', bg: 'rgba(52,211,153,.13)' },
    cancelled: { label: 'Dibatalkan', color: 'var(--accent2)', bg: 'rgba(232,41,58,.13)' },
  };

  const ORDER_NEXT_MAP = {
    cs: {
      draft: { label: 'Konfirmasi Order', next: 'confirmed' },
      design_review: { label: 'Setujui Desain', next: 'design_approved' },
      production_done: { label: 'Tandai Selesai', next: 'done' },
    },
    cs_direct: {
      draft: { label: 'Konfirmasi Order', next: 'confirmed' },
      confirmed: { label: 'Tandai Selesai', next: 'done' },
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
    },
  };

  globalScope.AppWorkflow = {
    ...(globalScope.AppWorkflow || {}),
    ORDER_STATUS_META,
    ORDER_NEXT_MAP,
  };
})(window);

