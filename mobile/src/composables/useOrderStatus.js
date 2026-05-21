// Order status config — warna, label, ikon
// Keys harus sama persis dengan nilai kolom `status` di tabel orders (Supabase)
export const STATUS_CONFIG = {
  draft:               { label: 'Draft',           color: 'var(--warn)',   dim: 'var(--warn-dim)',   icon: 'edit_note' },
  confirmed:           { label: 'Dikonfirmasi',    color: 'var(--blue)',   dim: 'var(--blue-dim)',   icon: 'check_circle_outline' },
  design_in_progress:  { label: 'Desain Proses',   color: 'var(--purple)', dim: 'var(--purple-dim)', icon: 'brush' },
  design_review:       { label: 'Review Design',   color: 'var(--purple)', dim: 'var(--purple-dim)', icon: 'rate_review' },
  revision_requested:  { label: 'Revisi',          color: 'var(--orange)', dim: 'var(--orange-dim)', icon: 'replay' },
  design_approved:     { label: 'Design Acc',      color: 'var(--blue)',   dim: 'var(--blue-dim)',   icon: 'thumb_up_alt' },
  ready_for_production:{ label: 'Siap Produksi',   color: 'var(--orange)', dim: 'var(--orange-dim)', icon: 'send' },
  in_production:       { label: 'Produksi',        color: 'var(--orange)', dim: 'var(--orange-dim)', icon: 'precision_manufacturing' },
  production_done:     { label: 'Produksi Selesai',color: 'var(--green)',  dim: 'var(--green-dim)',  icon: 'inventory_2' },
  done:                { label: 'Selesai',         color: 'var(--green)',  dim: 'var(--green-dim)',  icon: 'check_circle' },
  cancelled:           { label: 'Dibatalkan',      color: 'var(--text3)',  dim: 'var(--surface)',    icon: 'cancel' },
};

export const TYPE_CONFIG = {
  design_prod: { label: 'Design + Prod', short: 'D+P' },
  file_prod:   { label: 'File + Prod',   short: 'F+P' },
  retail:      { label: 'Retail',        short: 'RTL' },
  direct:      { label: 'Langsung',      short: 'LGS' },
};

// Statuses yang dianggap "aktif" (sedang dikerjakan)
const AKTIF_STATUSES = [
  'confirmed',
  'design_in_progress',
  'design_review',
  'revision_requested',
  'design_approved',
  'ready_for_production',
  'in_production',
  'production_done',
];

export function getStatus(status) {
  return STATUS_CONFIG[status] ?? { label: status || '—', color: 'var(--text3)', dim: 'var(--surface)', icon: 'help_outline' };
}

export function getType(type) {
  return TYPE_CONFIG[type] ?? { label: type || '—', short: '?' };
}

export function isAktif(status)   { return AKTIF_STATUSES.includes(status); }
export function isDraft(status)   { return status === 'draft'; }
export function isSelesai(status) { return status === 'done'; }
export function isBatal(status)   { return status === 'cancelled'; }

export function filterByGroup(orders, group) {
  if (group === 'semua')   return orders;
  if (group === 'aktif')   return orders.filter(o => isAktif(o.status));
  if (group === 'draft')   return orders.filter(o => isDraft(o.status));
  if (group === 'selesai') return orders.filter(o => isSelesai(o.status));
  if (group === 'batal')   return orders.filter(o => isBatal(o.status));
  return orders;
}

export function formatRupiah(val) {
  if (val === null || val === undefined || val === '') return '—';
  return 'Rp ' + Number(val).toLocaleString('id-ID');
}

export function formatDeadline(dateStr) {
  if (!dateStr) return null;
  const d = new Date(dateStr);
  const now = new Date();
  const diff = Math.ceil((d - now) / 86400000);
  const label = d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
  if (diff < 0)   return { label, urgent: true,  text: `${Math.abs(diff)}h telat` };
  if (diff === 0) return { label, urgent: true,  text: 'Hari ini' };
  if (diff <= 2)  return { label, urgent: true,  text: `${diff}h lagi` };
  return               { label, urgent: false, text: `${diff}h lagi` };
}
