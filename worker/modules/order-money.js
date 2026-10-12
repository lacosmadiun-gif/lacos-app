// Uang order — nilai order, harga item, pembayaran, dan SPH — hanya untuk pemegang izin
// penjualan atau keuangan (Admin lewat 'all'). Desainer, Produksi, dan Marketing tetap
// menerima order lengkap (nama, status, deadline, telepon, item, qty, ukuran) tanpa angkanya.
//
// Sampai 11 Okt 2026 uang hanya disembunyikan di layar: respons API-nya memuat semuanya
// untuk siapa pun yang login. Penegaknya kini router-compose.js. Rute yang dipanggil klien
// SEMUA peran disensor (200), bukan ditolak, supaya tab lama yang belum dimuat ulang tidak
// memunculkan toast error. Tabel-tabelnya tidak bisa dibaca langsung dengan kunci anon
// (policy hanya service_role), jadi Worker satu-satunya pintu.
//
// Fungsi murni — dipakai juga frontend/tools/erp-harness.mjs untuk mock per pengguna.

import { VALID_TRANSITIONS } from './workflow.js';

export const KOLOM_UANG_ORDER = ['_total', '_paid', 'diskon', 'diskon_flat', 'dpp_nominal', 'hpp_anggaran', 'hpp_anggaran_tanggal'];
export const KOLOM_UANG_ITEM = ['harga_satuan', 'hpp', 'h'];

// Isi `data` SPK (snapshot buildOrderPdfData di order-documents.js) yang berupa uang.
// `status` di sini status BAYAR (Lunas/DP/Belum Bayar), bukan status order. Yang dipakai
// produksi — spesifikasi item, kebutuhan_material, catatan_produksi — tetap utuh.
const KOLOM_UANG_SPK = [
  'subtotal', 'diskon_pct', 'diskon_nom', 'diskon_label', 'dpp', 'ppn_amount', 'pph_amount',
  'total', 'dp', 'sisa', 'sisa_bayar', 'has_dp', 'has_sisa', 'is_lunas', 'status',
  'terbilang_total', 'payments', 'summary_rows',
];
const KOLOM_UANG_SPK_ITEM = ['harga', 'harga_satuan', 'subtotal'];

const STATUS_ORDER = new Set(Object.keys(VALID_TRANSITIONS));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Cek modul bawaan (`all`, modulnya, atau kunci `modul:*`) — tidak ada semantik izin baru. */
export function bolehLihatUangOrder(user, hasPermission) {
  return hasPermission(user, 'penjualan') || hasPermission(user, 'keuangan');
}

export const idSah = (id) => UUID.test(String(id || ''));
export const statusSah = (status) => STATUS_ORDER.has(String(status || ''));

function tanpa(obj, kolom) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return obj;
  const hasil = { ...obj };
  for (const k of kolom) delete hasil[k];
  return hasil;
}

export const saringOrder = (order) => tanpa(order, KOLOM_UANG_ORDER);
export const saringItem = (item) => tanpa(item, KOLOM_UANG_ITEM);

/** Satu dokumen order → versi tanpa uang, atau null kalau seluruhnya uang (SPH, jenis lain). */
export function saringDokumen(doc) {
  if (!doc || typeof doc !== 'object' || doc.doc_type !== 'spk') return null;
  const data = doc.data && typeof doc.data === 'object' && !Array.isArray(doc.data) ? tanpa(doc.data, KOLOM_UANG_SPK) : doc.data;
  if (data && Array.isArray(data.items)) data.items = data.items.map((it) => tanpa(it, KOLOM_UANG_SPK_ITEM));
  return { ...doc, data };
}

/** Bentuk respons orders: array (lama), `{ data: [...] }` (paged), atau satu objek. */
export function petakan(body, fn) {
  if (Array.isArray(body)) return body.map(fn);
  if (body && typeof body === 'object' && Array.isArray(body.data)) return { ...body, data: body.data.map(fn) };
  return fn(body);
}

export const saringDaftarDokumen = (body) => (Array.isArray(body) ? body.map(saringDokumen).filter(Boolean) : saringDokumen(body));

/** Kolom uang di body tulis dari pengguna tanpa izin uang dibuang (klien tersensor tidak
 *  boleh bisa mengirim balik nol ke harga/diskon). Mengembalikan null kalau tidak ada yang dibuang. */
export function buangKolomUang(body, kolom) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  if (!kolom.some((k) => Object.prototype.hasOwnProperty.call(body, k))) return null;
  return tanpa(body, kolom);
}

/** Ubah body JSON sebuah Response; status & header (CORS) dipertahankan. Bukan JSON → apa adanya. */
export async function saringRespons(res, ubah) {
  if (!res || !(res.headers?.get('Content-Type') || '').includes('application/json')) return res;
  let body;
  try {
    body = await res.clone().json();
  } catch {
    return res;
  }
  const headers = new Headers(res.headers);
  headers.delete('Content-Length');
  return new Response(JSON.stringify(ubah(body)), { status: res.status, headers });
}
