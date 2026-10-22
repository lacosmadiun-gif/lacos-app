// Shared workflow constants for worker routes and filters.
// Keeping this in a standalone module is the first step toward per-domain modules.
export const TIMELINE_ACTIVE_STATUSES = [
  'confirmed',
  'design_in_progress',
  'design_review',
  'revision_requested',
  'design_approved',
  'ready_for_production',
  'ready_for_assembly',
  'in_production',
  'production_done',
  'handover_pending',
  'picked_up',
  'installation_scheduled',
  'installation_done',
];

// Status tahap Finalisasi (kolom "Finalisasi" Timeline, tab "Finalisasi" Penjualan).
// production_done = barang jadi, menunggu diambil/dipasang — satu-satunya status di tahap
// ini yang benar-benar ditunggu (data Agt–Okt 2026: ±21 jam). Status sesudahnya selalu
// diklik beruntun dalam 2 menit oleh CS, jadi Finalisasi kini cukup satu langkah ke `done`
// dengan `cara_serah` (lihat CARA_SERAH). Status lama tetap sah untuk order yang sudah
// berada di sana dan untuk klien lama.
export const FINALISASI_STATUSES = [
  'production_done',
  'handover_pending',
  'picked_up',
  'installation_scheduled',
  'installation_done',
];

// Tahap produksi dikerjakan dua tim (keputusan pemilik, 2026-10-22): operator mesin
// (cetak/cutting) lalu tim fabrikasi (rakit/finishing). Dulu satu status "Sedang Diproduksi"
// menampung keduanya — kartunya tidak bisa bilang apakah cutting sudah beres, dan 39% "Mulai"
// & "Selesai Produksi" ditekan berselang < 2 menit (Agt–Okt 2026).
//   ready_for_production = antre cetak/cutting (nama lama dipertahankan: riwayat, CRM, Trello)
//   ready_for_assembly   = siap dirakit: cutting selesai, atau dikirim desain tanpa cutting
//   in_production        = sedang dirakit/finishing
// Cutting cukup "antre → selesai" (tanpa status "sedang dicutting"). Pekerjaan yang cuma
// cetak/cutting (jasa cutting, gravir, stiker) langsung production_done tanpa lewat rakit.
// ready_for_production → in_production tetap sah untuk klien lama ("Mulai Produksi").
//
// Transisi status order yang sah (PUT /orders/:id). Order direct boleh confirmed → done
// langsung (penjualan di toko) — dicek terpisah di handler karena butuh order_type.
export const VALID_TRANSITIONS = {
  draft: ['negotiation', 'confirmed', 'cancelled'],
  negotiation: ['confirmed', 'cancelled'],
  confirmed: ['design_in_progress', 'cancelled'],
  design_in_progress: ['design_review', 'cancelled'],
  design_review: ['design_approved', 'revision_requested', 'cancelled'],
  revision_requested: ['design_in_progress', 'cancelled'],
  design_approved: ['ready_for_production', 'ready_for_assembly', 'cancelled'],
  ready_for_production: ['ready_for_assembly', 'production_done', 'in_production', 'cancelled'],
  ready_for_assembly: ['in_production', 'production_done', 'cancelled'],
  in_production: ['production_done', 'cancelled'],
  production_done: ['done', 'installation_scheduled', 'handover_pending'],
  handover_pending: ['done', 'installation_scheduled', 'picked_up'],
  picked_up: ['done'],
  installation_scheduled: ['done', 'installation_done'],
  installation_done: ['done'],
  done: [],
  cancelled: [],
};

// Cara order diserahkan saat diselesaikan dari tahap Finalisasi — tercatat di riwayat.
export const CARA_SERAH = {
  diambil: 'diambil pelanggan',
  dipasang: 'dipasang',
};

/** Nilai cara_serah yang sah — hanya kunci CARA_SERAH sendiri (bukan 'constructor' dsb.). */
export function caraSerahSah(cara) {
  return typeof cara === 'string' && Object.hasOwn(CARA_SERAH, cara);
}

// Cara serah yang tersirat dari status lama (jalur bertahap); null = wajib dipilih.
export function caraSerahBawaan(statusLama) {
  if (statusLama === 'picked_up') return 'diambil';
  if (statusLama === 'installation_scheduled' || statusLama === 'installation_done') return 'dipasang';
  return null;
}

export const STATUS_ACTIONS = {
  'draft→negotiation': 'Order masuk tahap negosiasi',
  'negotiation→confirmed': 'Negosiasi selesai, order dikonfirmasi',
  'draft→confirmed': 'Order dikonfirmasi',
  'confirmed→design_in_progress': 'Desain dimulai',
  'design_in_progress→design_review': 'Desain selesai, menunggu approval',
  'design_review→design_approved': 'Desain disetujui customer',
  'design_review→revision_requested': 'Revisi diminta',
  'revision_requested→design_in_progress': 'Revisi dimulai',
  'design_approved→ready_for_production': 'File dikirim ke cetak/cutting',
  'design_approved→ready_for_assembly': 'File dikirim langsung ke rakit (tanpa cetak/cutting)',
  'ready_for_production→ready_for_assembly': 'Cetak/cutting selesai, lanjut rakit',
  'ready_for_production→production_done': 'Cetak/cutting selesai, tanpa rakit',
  'ready_for_production→in_production': 'Mulai produksi',
  'ready_for_assembly→in_production': 'Mulai dirakit',
  'ready_for_assembly→production_done': 'Rakit selesai',
  'in_production→production_done': 'Produksi selesai',
  'production_done→handover_pending': 'Produk siap serah terima',
  'production_done→installation_scheduled': 'Pemasangan dijadwalkan',
  'handover_pending→picked_up': 'Produk diambil customer',
  'handover_pending→installation_scheduled': 'Pemasangan dijadwalkan',
  'installation_scheduled→installation_done': 'Pemasangan selesai',
  'picked_up→done': 'Order selesai',
  'installation_done→done': 'Order selesai',
  'confirmed→done': 'Order direct selesai',
};

/** Teks riwayat untuk satu perpindahan status; selesai dari Finalisasi menyebut cara serah. */
export function aksiStatus(dari, ke, caraSerah = null) {
  if (ke === 'done' && caraSerahSah(caraSerah)) return `Order selesai — ${CARA_SERAH[caraSerah]}`;
  return STATUS_ACTIONS[`${dari || 'unknown'}→${ke}`] || `Status berubah: ${dari || 'unknown'} → ${ke}`;
}

// Status per tab daftar order (Penjualan) yang bukan satu status tunggal.
// production_done ada di tab Finalisasi (serah), sama dengan kolom Timeline.
export const ORDER_TABS = {
  design: ['design_in_progress', 'design_review', 'revision_requested', 'design_approved'],
  produksi: ['ready_for_production', 'ready_for_assembly', 'in_production'],
  serah: FINALISASI_STATUSES,
};
