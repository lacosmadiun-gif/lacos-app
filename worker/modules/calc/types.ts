// ── Calc Engine — Type Definitions ───────────────────────────────────────────

/** Satuan dimensi yang didukung */
export type SatuanDim = 'cm' | 'm' | 'mm';

/** Satu baris bahan di dalam produk */
export interface CalcItem {
  nama: string;
  qty: number | string;
  satuan: string;
  mode: 'auto' | 'manual';
  /** Harga beli per satuan (dari material) */
  harga_beli?: number | string | null;
  /** Harga jual per satuan (dari material) */
  harga_jual?: number | string | null;
  /** Margin override per bahan (0–1) */
  margin?: number | null;
  /** Proporsi area yang digunakan (0–1, untuk mode auto) */
  prop_factor?: number | null;
  snap_prop?: number;
  snap_beli?: number;
  snap_qty_beli?: string;
}

/** Hasil kalkulasi satu baris bahan */
export interface CalcRowResult {
  /** Cost proporsional (pakai harga jual material) */
  prop: number;
  /** Cost beli (pakai harga beli material) */
  beli: number;
  /** Qty beli dalam satuan dasar, formatted */
  qtyBeliSat: string;
}

/** Input untuk estimasi harga produk */
export interface EstimateInput {
  product_id: string;
  variant_id: string;
  finishing_id?: string | null;
  /** Lebar dalam cm */
  lebar: number;
  /** Tinggi dalam cm */
  tinggi: number;
}

/** Hasil estimasi harga */
export interface EstimateResult {
  luas_m2: number;
  base_price: number;
  finishing_surcharge: number;
  subtotal: number;
  /** Dibulatkan ke kelipatan 500 terdekat (ceiling) */
  total: number;
  breakdown: {
    variant_nama: string;
    variant_harga_per_m2: number;
    finishing_nama: string | null;
    finishing_harga_per_m2: number;
  };
}

/** Produk yang tampil di katalog publik */
export interface PublicProduct {
  id: string;
  nama: string;
  kategori: string | null;
  satuan: string | null;
  lebar: number | null;
  tinggi: number | null;
  foto_url: string | null;
  pricing_model: 'area' | 'pcs';
  harga_jual: number;
  hpp: number;
  variants: PublicVariant[];
}

/** Variant produk (mis. 1 Sisi, 2 Sisi) */
export interface PublicVariant {
  id: string;
  nama: string;
  harga_per_m2: number;
  active: boolean;
  urutan: number;
}

/** Finishing option (mis. Laminasi Glossy) */
export interface FinishingOption {
  id: string;
  nama: string;
  harga_per_m2: number;
  active: boolean;
  urutan: number;
}
