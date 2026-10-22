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
    // Produksi dua tim (2026-10-22): antre cetak/cutting → siap dirakit → sedang dirakit.
    ready_for_production: st('Antri Cetak/Cutting', '--st-sky', '#38bdf8'),
    ready_for_assembly: st('Siap Dirakit', '--st-orange', '#fb923c'),
    in_production: st('Sedang Dirakit', '--st-amber', '#f59e0b'),
    production_done: st('Produksi Selesai', '--st-blue', '#4fa3e0'),
    handover_pending: st('Menunggu Finalisasi', '--st-teal', '#14b8a6'),
    picked_up: st('Diambil Customer', '--st-emerald', '#10b981'),
    installation_scheduled: st('Jadwal Pemasangan', '--st-sky', '#38bdf8'),
    installation_done: st('Pemasangan Selesai', '--st-green2', '#22c55e'),
    done: st('Selesai', '--st-green', '#34d399'),
    cancelled: { label: 'Dibatalkan', color: 'var(--accent2)', bg: 'rgba(232,41,58,.13)' },
  };

  // Tahap Finalisasi = satu langkah ke `done` lewat sheet Selesaikan (orders-finalisasi.js):
  // klik Finalisasi bertahap (siap diserahkan → diambil → selesai) selalu beruntun dalam
  // 2 menit oleh CS (data Agt–Okt 2026). Status bertahap lama tetap diselesaikan dari sini.
  const SELESAIKAN = { label: 'Selesaikan', next: 'done', finalisasi: true };

  // Tahap produksi dua tim (keputusan pemilik, 2026-10-22). `alt` = pilihan kedua: tombol
  // kecil di kartu Timeline & tombol kedua di modal order.
  //   Desain   : kirim ke antrean cetak/cutting, atau langsung ke rakit (order tanpa cutting).
  //   Mesin    : cukup "antre → selesai" — lanjut ke rakit, atau selesai tanpa rakit (jasa
  //              cutting, gravir, stiker). Tidak ada status "sedang dicutting".
  //   Fabrikasi: mulai rakit → rakit selesai; yang tak perlu "mulai" bisa langsung selesai.
  const KIRIM_FILE = { label: 'Kirim ke Cetak/Cutting', next: 'ready_for_production', alt: { label: 'Langsung ke Rakit', next: 'ready_for_assembly' } };
  const CUTTING_SELESAI = { label: 'Cetak/Cutting Selesai', next: 'ready_for_assembly', alt: { label: 'Selesai, tanpa Rakit', next: 'production_done' } };
  const MULAI_RAKIT = { label: 'Mulai Rakit', next: 'in_production', alt: { label: 'Rakit Selesai', next: 'production_done' } };
  const RAKIT_SELESAI = { label: 'Rakit Selesai', next: 'production_done' };

  const ORDER_NEXT_MAP = {
    cs: {
      draft: { label: 'Konfirmasi Order', next: 'confirmed' },
      negotiation: { label: 'Konfirmasi Order', next: 'confirmed' },
      design_review: { label: 'Setujui Desain', next: 'design_approved' },
      production_done: { ...SELESAIKAN },
      handover_pending: { ...SELESAIKAN },
      installation_scheduled: { ...SELESAIKAN },
      picked_up: { ...SELESAIKAN },
      installation_done: { ...SELESAIKAN },
    },
    cs_direct: {
      draft:                  { label: 'Konfirmasi Order',   next: 'confirmed' },
      negotiation:            { label: 'Konfirmasi Order',   next: 'confirmed' },
      confirmed:              { label: 'Tandai Selesai',     next: 'done' },
      design_review:          { label: 'Setujui Desain',     next: 'design_approved' },
      production_done:        { ...SELESAIKAN },
      handover_pending:       { ...SELESAIKAN },
      installation_scheduled: { ...SELESAIKAN },
      picked_up:              { ...SELESAIKAN },
      installation_done:      { ...SELESAIKAN },
    },
    design: {
      confirmed: { label: 'Mulai Desain', next: 'design_in_progress' },
      revision_requested: { label: 'Mulai Revisi', next: 'design_in_progress' },
      design_in_progress: { label: 'Selesai Desain', next: 'design_review' },
      design_approved: { ...KIRIM_FILE },
    },
    // Operator mesin cetak/cutting (roles.kind = 'cutting').
    cutting: {
      ready_for_production: { ...CUTTING_SELESAI },
    },
    // Tim produksi/fabrikasi. Tetap bisa menandai cetak/cutting selesai: sebelum akun operator
    // dipindah ke peran Cetak & Cutting, akun produksi yang ada tidak boleh kehilangan tombol.
    production: {
      ready_for_production: { ...CUTTING_SELESAI },
      ready_for_assembly: { ...MULAI_RAKIT },
      in_production: { ...RAKIT_SELESAI },
      installation_scheduled: { label: 'Pemasangan Selesai', next: 'installation_done' },
    },
    admin: {
      draft:                  { label: 'Konfirmasi Order',      next: 'confirmed' },
      negotiation:            { label: 'Konfirmasi Order',      next: 'confirmed' },
      confirmed:              { label: 'Mulai Desain',          next: 'design_in_progress' },
      design_in_progress:     { label: 'Selesai Desain',        next: 'design_review' },
      revision_requested:     { label: 'Mulai Revisi',          next: 'design_in_progress' },
      design_review:          { label: 'Setujui Desain',        next: 'design_approved' },
      design_approved:        { ...KIRIM_FILE },
      ready_for_production:   { ...CUTTING_SELESAI },
      ready_for_assembly:     { ...MULAI_RAKIT },
      in_production:          { ...RAKIT_SELESAI },
      production_done:        { ...SELESAIKAN },
      handover_pending:       { ...SELESAIKAN },
      installation_scheduled: { ...SELESAIKAN },
      picked_up:              { ...SELESAIKAN },
      installation_done:      { ...SELESAIKAN },
    },
  };

  // `roleCategory` datang dari roles.kind (DB) via /auth/login|me|refresh — kategori
  // fungsional yang stabil, terpisah dari nama role yang bebas diedit admin.
  const getEffectiveRole = (roleCategory, isAdminLike = false, userRole = '') => {
    if (isAdminLike) return 'admin';
    if (roleCategory) return roleCategory;
    const r = String(userRole || '').toLowerCase();
    const hp = typeof globalScope.hasPermission === 'function' ? globalScope.hasPermission : null;
    if (r.includes('cutting') || r.includes('cetak')) return 'cutting';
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

  const isAdminLike = (userRole = '') => {
    const r = String(userRole || '').toLowerCase();
    const hp = typeof globalScope.hasPermission === 'function' ? globalScope.hasPermission : null;
    return r === 'admin' || r === 'owner' || r === 'owner_admin' || !!(hp && hp('all'));
  };

  // Aksi status berikutnya untuk pengguna ini — kartu Timeline, seret kartu, modal order.
  // CS order direct punya peta sendiri (penjualan langsung: Dikonfirmasi → Selesai).
  const nextAction = (o, { roleCategory = null, userRole = '' } = {}) => {
    if (!o) return null;
    const admin = isAdminLike(userRole);
    const eff = getEffectiveRole(roleCategory, admin, userRole);
    const key = eff === 'cs' && o.order_type === 'direct' ? 'cs_direct' : eff;
    const map = ORDER_NEXT_MAP[key] || ORDER_NEXT_MAP[eff] || (admin ? ORDER_NEXT_MAP.admin : {});
    return map[o.status] || null;
  };

  // ── Tenggat — SATU aturan untuk Timeline, Penjualan, Dashboard ─────────────
  // Deadline dengan jam: telat begitu jamnya lewat. Tanpa jam: berlaku sampai 23.59 hari
  // itu. Dulu tiap halaman menghitung sendiri (sebagian mengabaikan jam, sebagian membaca
  // tanggal sebagai UTC), dan daftar Penjualan menimpa hitungan Dashboard dengan
  // hitungan satu halaman saja.
  const jatuhTempo = (o) => {
    if (!o?.deadline) return null;
    const d = new Date(String(o.deadline).slice(0, 10) + 'T00:00:00');
    if (Number.isNaN(d.getTime())) return null;
    const jam = String(o.deadline_time || '').slice(0, 5);
    if (jam) {
      const [h, m] = jam.split(':').map(Number);
      d.setHours(h || 0, m || 0, 0, 0);
    } else {
      d.setHours(23, 59, 59, 999);
    }
    return d;
  };
  const isOrderOverdue = (o, now = new Date()) => {
    if (!o || o.status === 'done' || o.status === 'cancelled') return false;
    const jt = jatuhTempo(o);
    return !!jt && jt < now;
  };

  // Order tidak berpindah status selama ≥ STALE_DAYS hari → "Diam N hari" di Timeline.
  // `status_sejak` dari GET /timeline-orders (riwayat terakhir yang masuk ke status itu).
  const STALE_DAYS = 14;
  const penandaOrder = (o, now = new Date()) => {
    const telat = isOrderOverdue(o, now);
    const sejak = o?.status_sejak ? new Date(o.status_sejak) : null;
    const hari = sejak && !Number.isNaN(sejak.getTime())
      ? Math.max(0, Math.floor((now - sejak) / 86400000))
      : null;
    const aktif = !!o && o.status !== 'done' && o.status !== 'cancelled';
    return { telat, diam: aktif && hari != null && hari >= STALE_DAYS, hari };
  };

  // Tagihan order — satu rumus untuk modal order dan sheet Selesaikan. Dibulatkan ke
  // rupiah penuh tiap langkah supaya sisa desimal (harga satuan hasil hitung P×L) tidak
  // merembes ke form pembayaran. discMode = mode diskon yang sedang dipakai modal
  // ('flat' | 'pct'); tanpa itu: flat kalau order punya diskon nominal.
  const hitungTagihan = ({ order, items, pays, ppnRate, discMode }) => {
    const o = order || {};
    const sub = Math.round((items || []).reduce((a, it) => a + it.qty * it.harga_satuan, 0));
    const discPct = o.diskon || 0;
    const discFlat = Number(o.diskon_flat) || 0;
    const mode = discMode || (discFlat > 0 ? 'flat' : 'pct');
    const discNom = mode === 'flat' ? Math.round(Math.min(discFlat, sub)) : Math.round(sub * discPct / 100);
    const dpp = sub - discNom;
    const taxPpn = !!(o.tax_ppn);
    const taxPph = !!(o.tax_pph);
    const ppnAmount = taxPpn ? Math.round(dpp * ppnRate) : 0;
    const pphAmount = taxPph ? Math.round(dpp * 0.02) : 0;
    const total = dpp + ppnAmount - pphAmount;
    const paid = (pays || []).reduce((a, p) => a + (Number(p.nominal) || 0), 0);
    const sisa = Math.round(total - paid);
    const pct = total > 0 ? Math.round(paid / total * 100) : 0;
    return { sub, discPct, discFlat, discMode: mode, discNom, dpp, taxPpn, taxPph, ppnAmount, pphAmount, total, paid, sisa, pct };
  };

  // Cara order diserahkan saat diselesaikan — dicatat Worker di riwayat (workflow.js).
  const CARA_SERAH = { diambil: 'Diambil pelanggan', dipasang: 'Sudah dipasang' };

  globalScope.stColor = stc; // dipakai timeline.js / orders-list.js untuk warna status token
  globalScope.AppWorkflow = {
    ...(globalScope.AppWorkflow || {}),
    ORDER_STATUS_META,
    ORDER_NEXT_MAP,
    getEffectiveRole,
    isAdminLike,
    nextAction,
    jatuhTempo,
    isOrderOverdue,
    STALE_DAYS,
    penandaOrder,
    hitungTagihan,
    CARA_SERAH,
    stColor: stc,
  };
})(window);

