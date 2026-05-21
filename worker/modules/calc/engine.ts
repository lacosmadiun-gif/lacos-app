// ── Calc Engine — Pure Math Functions ────────────────────────────────────────
// Semua fungsi di sini pure (no side effects, no I/O).
// Digunakan oleh: /public/estimate handler, future pricing utilities.

import type { EstimateInput, EstimateResult, PublicVariant, FinishingOption } from './types.js';

// ── Dimensi & Area ────────────────────────────────────────────────────────────

/**
 * Konversi lebar × tinggi (dalam cm) ke luas dalam m².
 * Hasil dibulatkan ke 4 desimal.
 */
export function calcLuasM2(lebarCm: number, tinggiCm: number): number {
  if (lebarCm <= 0 || tinggiCm <= 0) return 0;
  return Math.round((lebarCm * tinggiCm) / 10000 * 10000) / 10000;
}

/**
 * Konversi lebar × tinggi (dalam cm) ke luas dalam cm².
 */
export function calcLuasCm2(lebarCm: number, tinggiCm: number): number {
  return lebarCm * tinggiCm;
}

// ── Pembulatan ────────────────────────────────────────────────────────────────

/**
 * Bulatkan ke atas ke kelipatan `step` terdekat.
 * Contoh: roundCeil(13_200, 500) → 13_500
 */
export function roundCeil(value: number, step: number): number {
  if (step <= 0) return value;
  return Math.ceil(value / step) * step;
}

/**
 * Bulatkan harga akhir ke kelipatan 500 (ceiling).
 * Digunakan untuk total estimasi dan harga jual produk.
 */
export function roundTo500(value: number): number {
  return roundCeil(value, 500);
}

/**
 * Bulatkan harga jual berdasarkan setting pembulatan:
 * - Jika nilai < 10.000 → bulatkan ke 500
 * - Jika nilai ≥ 10.000 → bulatkan ke `pembulatanSetting`
 */
export function roundHargaJual(raw: number, pembulatanSetting: number): number {
  if (raw < 10_000) return roundCeil(raw, 500);
  return roundCeil(raw, pembulatanSetting || 500);
}

// ── Margin & HPP ──────────────────────────────────────────────────────────────

/**
 * Hitung harga jual dari HPP + margin persen.
 * Contoh: hpp=50_000, marginPct=30 → 50_000 / (1 - 0.30) = 71_428 → ceil ke 500
 */
export function calcHargaJualFromMargin(
  hpp: number,
  marginPct: number,
  pembulatanSetting = 500,
): number {
  if (marginPct >= 100 || marginPct < 0) return roundHargaJual(hpp, pembulatanSetting);
  const raw = hpp / (1 - marginPct / 100);
  return roundHargaJual(raw, pembulatanSetting);
}

/**
 * Hitung margin persen dari HPP dan harga jual.
 * Return 0 jika hargaJual <= hpp.
 */
export function calcMarginPct(hpp: number, hargaJual: number): number {
  if (hargaJual <= hpp || hargaJual <= 0) return 0;
  return ((hargaJual - hpp) / hargaJual) * 100;
}

// ── Estimasi Harga (untuk /public/estimate) ───────────────────────────────────

/**
 * Hitung estimasi harga lengkap dari input user.
 * - base_price  = variant.harga_per_m2 × luas_m2
 * - finishing   = finishing.harga_per_m2 × luas_m2  (0 jika tidak dipilih)
 * - total       = CEIL(subtotal / 500) × 500
 */
export function calcEstimate(
  input: EstimateInput,
  variant: PublicVariant,
  finishing: FinishingOption | null,
): EstimateResult {
  const luas_m2 = calcLuasM2(input.lebar, input.tinggi);
  const base_price = variant.harga_per_m2 * luas_m2;
  const finishing_surcharge = finishing ? finishing.harga_per_m2 * luas_m2 : 0;
  const subtotal = base_price + finishing_surcharge;
  const total = roundTo500(subtotal);

  return {
    luas_m2,
    base_price,
    finishing_surcharge,
    subtotal,
    total,
    breakdown: {
      variant_nama: variant.nama,
      variant_harga_per_m2: variant.harga_per_m2,
      finishing_nama: finishing?.nama ?? null,
      finishing_harga_per_m2: finishing?.harga_per_m2 ?? 0,
    },
  };
}

// ── Validasi Input ────────────────────────────────────────────────────────────

export interface DimensiValidation {
  valid: boolean;
  error?: string;
}

/**
 * Validasi input dimensi dari user.
 * - Harus angka positif
 * - Luas minimal 100 cm² (10×10 cm)
 * - Luas maksimal 100 m² (keamanan)
 */
export function validateDimensi(lebarCm: number, tinggiCm: number): DimensiValidation {
  if (!Number.isFinite(lebarCm) || lebarCm <= 0) return { valid: false, error: 'Lebar tidak valid' };
  if (!Number.isFinite(tinggiCm) || tinggiCm <= 0) return { valid: false, error: 'Tinggi tidak valid' };
  const luas = calcLuasM2(lebarCm, tinggiCm);
  if (luas < 0.01) return { valid: false, error: 'Ukuran terlalu kecil (min. 10×10 cm)' };
  if (luas > 100) return { valid: false, error: 'Ukuran terlalu besar (max. 100 m²)' };
  return { valid: true };
}
