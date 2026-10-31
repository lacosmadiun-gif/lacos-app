/**
 * Aturan kasbon (keputusan pemilik 31 Okt 2026) — dipakai pencairan kasbon (hr-handler) dan
 * GET /hr/loans/plafon (form kasbon).
 *
 *   - Plafon kasbon = settings.kasbonPlafonPct (bawaan 50) % gaji SATU periode bayar: karyawan
 *     mingguan = gaji seminggu, bulanan = gaji sebulan. Angkanya sama dengan batas potongan per
 *     gajian (maxDeductionPct), jadi kasbon setinggi plafon lunas di gajian berikutnya selama
 *     periode itu dikerjakan penuh.
 *   - Kasbon baru ditolak selama masih ada kasbon yang belum lunas — dulu karyawan mingguan
 *     mencicil lalu kasbon lagi tiap minggu, sisanya menumpuk.
 *   - Admin ('all') boleh melewati keduanya dengan alasan (hr-handler, tercatat di hr_audit_log).
 *
 * Gaji satu periode = gaji pokok + tunjangan tetap untuk periode PENUH — tanpa lembur, tunjangan
 * absensi, dan potongan (angkanya harus bisa dihitung sebelum periodenya terjadi). Nominal di
 * profil adalah angka BULANAN, kecuali tarif harian: mingguan = tarif × hari kerja seminggu,
 * bulanan = tarif × hari kerja sebulan (hari kerja seminggu × 52/12, 6 → 26).
 */
import { dailyRateOf } from './payroll-compute.js';

const MINGGU_PER_BULAN = 52 / 12;

const formatIdr = (n) => `Rp${Math.round(Number(n) || 0).toLocaleString('id-ID')}`;

/** Persen plafon dari setelan (1–100, bawaan 50) */
export function persenPlafon(settings) {
  const n = Math.round(Number(settings?.kasbonPlafonPct));
  return Number.isFinite(n) && n >= 1 && n <= 100 ? n : 50;
}

/** Gaji satu periode bayar penuh (rupiah, dibulatkan ke bawah) */
export function gajiSatuPeriode(emp, settings) {
  const mingguan = (emp?.pay_cycle || 'monthly') === 'weekly';
  const hariSeminggu = Math.min(7, Math.max(1, Math.round(Number(settings?.workdaysPerWeek) || 6)));
  const harian = dailyRateOf(emp);
  const bulanan = Math.max(0, Number(emp?.basic_salary) || 0);
  const tunjangan = Math.max(0, Number(emp?.allowance) || 0);
  const pokok = harian > 0
    ? harian * (mingguan ? hariSeminggu : Math.round(hariSeminggu * MINGGU_PER_BULAN))
    : (mingguan ? bulanan / MINGGU_PER_BULAN : bulanan);
  const tunj = mingguan ? tunjangan / MINGGU_PER_BULAN : tunjangan;
  return Math.floor(pokok + tunj);
}

/** { plafon, pct, siklus } untuk satu karyawan */
export function plafonKasbon(emp, settings) {
  const pct = persenPlafon(settings);
  return {
    plafon: Math.floor(gajiSatuPeriode(emp, settings) * pct / 100),
    pct,
    siklus: (emp?.pay_cycle || 'monthly') === 'weekly' ? 'weekly' : 'monthly',
  };
}

/**
 * Pelanggaran aturan untuk kasbon baru.
 * @param {object} p
 * @param {object} p.emp       profil (pay_cycle, basic_salary, allowance, daily_rate)
 * @param {object} p.settings  parameter payroll (kasbonPlafonPct, workdaysPerWeek)
 * @param {number|null} p.amount  nominal kasbon baru; null = hanya status (form)
 * @param {Array} p.aktif      kasbon berstatus active milik karyawan itu
 */
export function cekKasbonBaru({ emp, settings, amount = null, aktif = [] }) {
  const { plafon, pct, siklus } = plafonKasbon(emp, settings);
  const belumLunas = aktif.filter(l => (Number(l.remaining_amount) || 0) > 0);
  const sisa = belumLunas.reduce((s, l) => s + (Number(l.remaining_amount) || 0), 0);
  const periode = siklus === 'weekly' ? 'seminggu' : 'sebulan';
  const pelanggaran = [];
  if (belumLunas.length) {
    pelanggaran.push({
      kode: 'belum_lunas',
      pesan: `Kasbon sebelumnya belum lunas (sisa ${formatIdr(sisa)}) — kasbon baru bisa dicairkan sesudah lunas (potong gaji atau Pelunasan)`,
    });
  }
  if (plafon <= 0) {
    pelanggaran.push({ kode: 'gaji_kosong', pesan: 'Gaji karyawan ini belum diisi di profil — plafon kasbon tidak bisa dihitung' });
  } else if (amount !== null && amount > plafon) {
    pelanggaran.push({ kode: 'plafon', pesan: `Melebihi plafon kasbon ${formatIdr(plafon)} (${pct}% gaji ${periode})` });
  }
  return { plafon, pct, siklus, sisa_aktif: sisa, kasbon_aktif: belumLunas.length, pelanggaran };
}

/**
 * Cara potong kasbon dari body form → kolom employee_loans.
 *   potongan: 'lunas' (bawaan) → monthly_deduction = total, potongan_per_gajian = NULL
 *   potongan: 'cicil' + potongan_per_gajian → nominal per payroll (mingguan: per minggu)
 *   tanpa `potongan` tapi ada monthly_deduction (form lama) → cicilan bulanan seperti dulu
 * @returns {{ monthly_deduction: number, potongan_per_gajian: number|null } | { error: string }}
 */
export function caraPotong(body, total, toAmount) {
  const cara = body?.potongan;
  if (cara === undefined || cara === null || cara === '') {
    const lama = body?.monthly_deduction;
    if (lama === undefined || lama === null || lama === '') return { monthly_deduction: Math.round(total), potongan_per_gajian: null };
    const v = toAmount(lama, { allowZero: false });
    if (v === null) return { error: 'Cicilan per bulan harus lebih dari nol' };
    if (v > total) return { error: 'Cicilan per bulan tidak boleh melebihi total kasbon' };
    return { monthly_deduction: Math.round(v), potongan_per_gajian: null };
  }
  if (cara === 'lunas') return { monthly_deduction: Math.round(total), potongan_per_gajian: null };
  if (cara !== 'cicil') return { error: 'Cara potong kasbon tidak dikenal' };
  const v = toAmount(body?.potongan_per_gajian, { allowZero: false });
  if (v === null) return { error: 'Potongan per gajian harus lebih dari nol' };
  if (v > total) return { error: 'Potongan per gajian tidak boleh melebihi total kasbon' };
  // monthly_deduction ikut diisi (kolom NOT NULL); payroll membaca potongan_per_gajian lebih dulu.
  return { monthly_deduction: Math.round(v), potongan_per_gajian: Math.round(v) };
}
