/**
 * Resep (BOM) produk → bahan & biayanya. SATU implementasi untuk potong stok dan
 * jurnal HPP (orders-core-handler.js) serta laporan per order (finance/engine.ts).
 *
 * KENAPA MODUL INI ADA
 * Tiga salinan logika ini dulu hidup terpisah dan menyimpang. Potong stok mencari
 * bahan resep lewat `mat_id`; jurnal HPP dan laporan lewat `material_id || ref_id`
 * — dua field yang tidak pernah ditulis kalkulator. Lookup-nya selalu gagal, HPP
 * jatuh ke `order_items.hpp` agregat yang memuat jasa, dan jasa in-house ikut
 * dibebankan ke 5-1001 sekaligus mengkredit 1-1300 (±Rp 13 jt, Agt–Okt 2026),
 * padahal biayanya sudah ada di payroll. Lihat docs/HPP_PERIODIK_PLAN.md §2.2 (B1).
 */

const JASA_UNITS = new Set(['jasa', 'job', 'ls', 'mnt']);

export function normalizeUnit(unit) {
  return String(unit || '').replace(/Â/g, '').trim().toLowerCase();
}

export const isJasaUnit = (u) => JASA_UNITS.has(normalizeUnit(u));

// Jasa hidup di tabel `materials` dengan jenis='Jasa' (huruf besar di DB —
// perbandingan HARUS case-insensitive). Satuan saja tidak cukup: ada jasa
// bersatuan lbr / cm¹ / mtr² yang lolos whitelist satuan.
export const isJasaMaterial = (mat) =>
  String(mat?.jenis || '').trim().toLowerCase() === 'jasa' || isJasaUnit(mat?.unit);

export function convertQtyToBase(qtyDisplay, satuan, mat) {
  let qtyBase = Number(qtyDisplay) || 0;
  const unit = normalizeUnit(satuan);
  // Satuan = satuan dasar material → tanpa konversi, sama seperti kalkulator
  // (calcRowCosts: `r.satuan === mat.u` dicek pertama). Ada material yang unit_1-nya
  // sama dengan satuan dasarnya (mis. mtr¹ dengan unit_1 mtr¹ × 100); tanpa cek ini
  // qty-nya ikut dibagi 100.
  if (unit && unit === normalizeUnit(mat.unit)) return qtyBase;
  if (unit && mat.unit_1 && unit === normalizeUnit(mat.unit_1) && mat.vol_1) {
    qtyBase /= Number(mat.vol_1);
  } else if (unit && mat.unit_2 && unit === normalizeUnit(mat.unit_2) && mat.vol_2) {
    qtyBase /= Number(mat.vol_2);
  }
  return qtyBase;
}

// Indeks nama per peta material, dibangun sekali per peta (laporan memanggil
// resolveBomRow untuk ratusan order dengan peta yang sama).
const nameIndexes = new WeakMap();
function nameIndex(matById) {
  let index = nameIndexes.get(matById);
  if (!index) {
    index = new Map([...matById.values()].map(m => [(m.nama || '').toLowerCase(), m]));
    nameIndexes.set(matById, index);
  }
  return index;
}

/**
 * Cari material satu baris resep. `mat_id` adalah field yang ditulis kalkulator;
 * `material_id`/`ref_id` dipertahankan untuk data lama. Baris tanpa `mat_id`
 * (produk lama) dicocokkan lewat nama — kalkulator sendiri juga begitu.
 *
 * @param {object} row       baris `products.items`
 * @param {Map}    matById   id → material (butuh `nama`, `jenis`, `unit` untuk fallback & cek jasa)
 * @returns {{ mat: object|null, jasa: boolean }}
 */
export function resolveBomRow(row, matById) {
  const mat = matById.get(row?.mat_id || row?.material_id || row?.ref_id)
    || nameIndex(matById).get((row?.nama || '').toLowerCase())
    || null;
  const jasa = row?.item_type === 'jasa'
    || row?.tipe === 'jasa_vendor'
    || isJasaUnit(row?.satuan)
    || (mat ? isJasaMaterial(mat) : false);
  return { mat, jasa };
}

/**
 * HPP bahan untuk SATU unit produk menurut resepnya. Jasa tidak dihitung.
 *
 * Harga per baris: `avg_cost` (rata-rata harga beli aktual dari GR) → `harga_beli`
 * → `snap_prop` (biaya baris versi kalkulator saat produk disimpan). `snap_prop`
 * dipakai untuk baris yang materialnya tidak ada di master (nama sudah diganti)
 * dan untuk baris kalkulator khusus (`calc_channel_letter`, `calc_neonbox`,
 * `calc_box`) yang memang tidak menunjuk satu material.
 *
 * @returns {{ cost: number, materialRows: number, fallbackRows: number }}
 *   materialRows — baris non-jasa. 0 artinya resepnya jasa semua, HPP bahan
 *   memang 0. fallbackRows — baris biasa yang terpaksa memakai `snap_prop`
 *   (baris `calc_*` tidak dihitung: bagi mereka itu memang sumbernya).
 */
export function bomMaterialCostPerUnit(bom, matById) {
  let cost = 0;
  let materialRows = 0;
  let fallbackRows = 0;
  for (const row of Array.isArray(bom) ? bom : []) {
    const { mat, jasa } = resolveBomRow(row, matById);
    if (jasa) continue;
    materialRows++;
    const harga = mat ? (Number(mat.avg_cost) || Number(mat.harga_beli) || 0) : 0;
    if (harga > 0) {
      cost += convertQtyToBase(Number(row.qty) || 0, row.satuan, mat) * harga;
      continue;
    }
    const snap = Number(row.snap_prop) || 0;
    if (snap > 0) {
      cost += snap;
      if (!String(row.tipe || '').startsWith('calc_')) fallbackRows++;
    }
  }
  return { cost, materialRows, fallbackRows };
}
