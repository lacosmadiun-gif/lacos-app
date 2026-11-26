// Izin per rute untuk data yang dulu cukup "sudah login" (audit 26 Nov 2026, PR 2).
//
// Akun mana pun — Desainer, Produksi — bisa mengonfirmasi PO tunai, membayar/menghapus pembayaran
// hutang (keduanya menjurnal kas keluar), menerima barang, mengubah stok & harga bahan, menghapus
// order beserta jurnalnya, mengubah harga katalog publik, template invoice, dan data alat.
//
// Tulis memakai izin EKSAK (hasExactPerm: `all`, modul utuh, atau kuncinya) — bukan hasPermission
// Worker yang meloloskan kunci induk ke anak (pemegang `keuangan:view` dianggap boleh
// `keuangan:cash_out`). Baca (`baca`) memakai hasPermission: kunci `:view` cukup untuk melihat.
// Peran per 26 Nov 2026 yang memakai rute ini lolos tanpa perubahan: CS memegang modul pengadaan,
// supplier, database, produk, pelanggan, penjualan, keuangan; Produksi & Cetak modul database;
// Desainer `timeline:material_audit` + kunci calc; Marketing `marketing:leads_manage`, `media:upload`.
import { hasExactPerm } from './hr-common.js';

const KAS_KELUAR = ['keuangan:cash_out', 'keuangan:transactions_create'];
const bodyJson = (request) => request.clone().json().catch(() => null);

// Tiap aturan: pola path → fungsi yang mengembalikan
//   { perlu: [kunci…] }   salah satu kunci eksak wajib dipegang,
//   { baca: [modul…] }    salah satu modul (hierarkis, kunci anak cukup),
//   null                  tidak dijaga di sini.
const ATURAN = [
  // Pembelian: buat/ubah draft/terima barang = create; konfirmasi, batal PO, batal penerimaan = approve.
  // PO tunai juga butuh izin kas keluar — dicek di purchase-handler (tipe PO baru diketahui di sana).
  [/^\/purchases(?:\/|$)/, async ({ method, path, request }) => {
    if (method === 'GET') return { baca: ['pengadaan', 'keuangan'] };
    if (/\/void$/.test(path) || (method === 'DELETE' && /\/receipts\/[^/]+$/.test(path))) return { perlu: ['pengadaan:approve'] };
    if (method === 'PUT' && /^\/purchases\/[^/]+$/.test(path) && (await bodyJson(request))?.status === 'confirmed') {
      return { perlu: ['pengadaan:approve'] };
    }
    return { perlu: ['pengadaan:create'] };
  }],
  // Bayar & hapus pembayaran hutang = uang keluar dari kas (Dr 2-1002 / Cr kas), sama dengan Kas Keluar.
  [/^\/hutang\/[^/]+\/payments$/, ({ method }) => method === 'GET' ? null : { perlu: KAS_KELUAR }],
  [/^\/stok-mutasi$/, ({ method }) => method === 'GET' ? { baca: ['database', 'produk', 'keuangan'] } : { perlu: ['database:stock_adjust'] }],
  [/^\/materials\/[^/]+\/suppliers(?:\/|$)/, ({ method }) => method === 'GET' ? null : { perlu: ['database:edit', 'supplier:prices'] }],
  [/^\/materials(?:\/[^/]+)?$/, ({ method }) => method === 'GET' ? null : { perlu: [method === 'POST' ? 'database:create' : 'database:edit'] }],
  [/^\/suppliers(?:\/|$)/, ({ method }) => method === 'GET' ? null : { perlu: ['supplier:manage'] }],
  // Jenis bahan (data_dump) diatur di halaman Database.
  [/^\/data-dump(?:\/|$)/, ({ method }) => method === 'GET' ? null : { perlu: ['database:edit'] }],
  // Template kalkulator: modul calc tidak punya kunci tulis tersendiri.
  [/^\/templates(?:\/|$)/, ({ method }) => method === 'GET' ? null : { baca: ['calc'] }],
  [/^\/products(?:\/|$)/, ({ method }) => method === 'GET' ? null
    : { perlu: method === 'POST' ? ['produk:create'] : method === 'DELETE' ? ['produk:delete'] : ['produk:edit', 'katalog:edit_price'] }],
  [/^\/(product-variants|finishing-options)(?:\/|$)/, ({ method }) => method === 'GET' ? null : { perlu: ['katalog:edit_price', 'produk:edit'] }],
  // Pelanggan baru/diubah dari modal order (penjualan) atau halaman Pelanggan.
  [/^\/customers(?:\/|$)/, ({ method }) => method === 'GET' ? null
    : { perlu: method === 'DELETE' ? ['pelanggan:manage'] : ['pelanggan:manage', 'penjualan:create', 'penjualan:edit'] }],
  [/^\/leads(?:\/|$)/, ({ method }) => method === 'GET' ? { baca: ['marketing'] } : { perlu: ['marketing:leads_manage'] }],
  // Template invoice/SPH/SPK (memuat rekening bank yang dicetak). Membaca template aktif tetap login.
  [/^\/pdf-templates(?:\/|$)/, ({ method }) => method === 'GET' ? null : { perlu: ['settings:print_format'] }],
  // Halaman Alat hanya untuk izin `tools` — baca juga (riwayat peminjaman memuat karyawan).
  [/^\/(tools|tool-loans|tool-maintenances)(?:\/|$)/, () => ({ perlu: ['tools'] })],
  [/^\/orders\/[^/]+\/material-audit(?:\/|$)/, ({ method }) => method === 'GET' ? null : { perlu: ['timeline:material_audit'] }],
  // Hapus order: hanya draft/penawaran/batal tanpa pembayaran — aturannya di orders-core-handler.
  [/^\/orders\/[^/]+$/, async ({ method, request }) => {
    if (method === 'DELETE') return { perlu: ['penjualan:delete'] };
    // Jurnal ulang order selesai: dulu terbuka untuk siapa pun yang login.
    if (method === 'PUT' && (await bodyJson(request))?.repost_journals === true) return { perlu: ['keuangan:journal_manage'] };
    return null;
  }],
  // Langganan & cicilan: bayar/batal/lewati menjurnal kas — dulu cukup kunci keuangan apa pun.
  [/^\/(subscriptions|subscription-charges)(?:\/|$)/, ({ method }) => method === 'GET' ? null : { perlu: KAS_KELUAR }],
];

/** null = boleh; selain itu { status, error } untuk dijawab. */
export async function periksaIzinTulis({ path, request, user, hasPermission }) {
  const method = request.method;
  for (const [pola, aturan] of ATURAN) {
    if (!pola.test(path)) continue;
    const syarat = await aturan({ method, path, request });
    if (!syarat) return null;
    if (syarat.perlu && !syarat.perlu.some((k) => hasExactPerm(user, k))) {
      return { status: 403, error: `Akses ditolak — butuh izin ${syarat.perlu.join(' atau ')}` };
    }
    if (syarat.baca && !syarat.baca.some((m) => hasPermission(user, m))) {
      return { status: 403, error: `Akses ditolak — butuh izin ${syarat.baca.join(' atau ')}` };
    }
    return null;
  }
  return null;
}
