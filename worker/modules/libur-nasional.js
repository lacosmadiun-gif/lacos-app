/**
 * Libur nasional & cuti bersama per SKB 3 Menteri — satu sumber untuk dialog "Libur nasional"
 * di kalender kerja absensi. Hanya data: yang berlaku di absensi/payroll tetap baris
 * `attendance_calendar` yang dipilih pengelola (cuti bersama tidak wajib untuk swasta).
 *
 * Tahun baru: tambahkan begitu SKB-nya terbit (biasanya September tahun sebelumnya). Tanggal
 * hari raya Islam mengikuti SKB, bukan hitungan sendiri — pemerintah bisa menggesernya.
 */
export const LIBUR_NASIONAL = {
  2026: {
    sumber: 'SKB 3 Menteri No. 1497/2/5 Tahun 2025',
    hari: [
      ['2026-01-01', 'libur', 'Tahun Baru 2026 Masehi'],
      ['2026-01-16', 'libur', 'Isra Mikraj Nabi Muhammad SAW'],
      ['2026-02-16', 'cuti_bersama', 'Cuti bersama Tahun Baru Imlek'],
      ['2026-02-17', 'libur', 'Tahun Baru Imlek 2577 Kongzili'],
      ['2026-03-18', 'cuti_bersama', 'Cuti bersama Hari Suci Nyepi'],
      ['2026-03-19', 'libur', 'Hari Suci Nyepi (Tahun Baru Saka 1948)'],
      ['2026-03-20', 'cuti_bersama', 'Cuti bersama Idulfitri 1447 H'],
      ['2026-03-21', 'libur', 'Idulfitri 1447 H'],
      ['2026-03-22', 'libur', 'Idulfitri 1447 H'],
      ['2026-03-23', 'cuti_bersama', 'Cuti bersama Idulfitri 1447 H'],
      ['2026-03-24', 'cuti_bersama', 'Cuti bersama Idulfitri 1447 H'],
      ['2026-04-03', 'libur', 'Wafat Yesus Kristus'],
      ['2026-04-05', 'libur', 'Kebangkitan Yesus Kristus (Paskah)'],
      ['2026-05-01', 'libur', 'Hari Buruh Internasional'],
      ['2026-05-14', 'libur', 'Kenaikan Yesus Kristus'],
      ['2026-05-15', 'cuti_bersama', 'Cuti bersama Kenaikan Yesus Kristus'],
      ['2026-05-27', 'libur', 'Iduladha 1447 H'],
      ['2026-05-28', 'cuti_bersama', 'Cuti bersama Iduladha 1447 H'],
      ['2026-05-31', 'libur', 'Hari Raya Waisak 2570 BE'],
      ['2026-06-01', 'libur', 'Hari Lahir Pancasila'],
      ['2026-06-16', 'libur', 'Tahun Baru Islam 1448 H'],
      ['2026-08-17', 'libur', 'Hari Proklamasi Kemerdekaan RI'],
      ['2026-08-25', 'libur', 'Maulid Nabi Muhammad SAW'],
      ['2026-12-24', 'cuti_bersama', 'Cuti bersama Hari Raya Natal'],
      ['2026-12-25', 'libur', 'Hari Raya Natal'],
    ],
  },
  2027: {
    sumber: 'SKB 3 Menteri No. 1205/3/2 Tahun 2026',
    hari: [
      ['2027-01-01', 'libur', 'Tahun Baru 2027 Masehi'],
      ['2027-01-05', 'libur', 'Isra Mikraj Nabi Muhammad SAW'],
      ['2027-02-05', 'cuti_bersama', 'Cuti bersama Tahun Baru Imlek'],
      ['2027-02-06', 'libur', 'Tahun Baru Imlek 2578 Kongzili'],
      ['2027-03-08', 'libur', 'Hari Suci Nyepi (Tahun Baru Saka 1949)'],
      ['2027-03-09', 'cuti_bersama', 'Cuti bersama Idulfitri 1448 H'],
      ['2027-03-10', 'libur', 'Idulfitri 1448 H'],
      ['2027-03-11', 'libur', 'Idulfitri 1448 H'],
      ['2027-03-12', 'cuti_bersama', 'Cuti bersama Idulfitri 1448 H'],
      ['2027-03-15', 'cuti_bersama', 'Cuti bersama Idulfitri 1448 H'],
      ['2027-03-25', 'cuti_bersama', 'Cuti bersama Wafat Yesus Kristus'],
      ['2027-03-26', 'libur', 'Wafat Yesus Kristus'],
      ['2027-03-28', 'libur', 'Kebangkitan Yesus Kristus (Paskah)'],
      ['2027-05-01', 'libur', 'Hari Buruh Internasional'],
      ['2027-05-06', 'libur', 'Kenaikan Yesus Kristus'],
      ['2027-05-17', 'libur', 'Iduladha 1448 H'],
      ['2027-05-18', 'cuti_bersama', 'Cuti bersama Iduladha 1448 H'],
      ['2027-05-19', 'cuti_bersama', 'Cuti bersama Hari Raya Waisak'],
      ['2027-05-20', 'libur', 'Hari Raya Waisak 2571 BE'],
      ['2027-06-01', 'libur', 'Hari Lahir Pancasila'],
      ['2027-06-06', 'libur', 'Tahun Baru Islam 1449 H'],
      ['2027-08-15', 'libur', 'Maulid Nabi Muhammad SAW'],
      ['2027-08-17', 'libur', 'Hari Proklamasi Kemerdekaan RI'],
      ['2027-12-24', 'cuti_bersama', 'Cuti bersama Hari Raya Natal'],
      ['2027-12-25', 'libur', 'Hari Raya Natal'],
      ['2027-12-26', 'libur', 'Isra Mikraj Nabi Muhammad SAW'],
    ],
  },
};

/** Daftar libur satu tahun → `{ tahun, sumber, hari: [{tanggal, jenis, nama}] }`, atau null kalau belum ada SKB-nya. */
export function liburNasional(tahun) {
  const data = LIBUR_NASIONAL[Number(tahun)];
  if (!data) return null;
  return {
    tahun: Number(tahun),
    sumber: data.sumber,
    hari: data.hari.map(([tanggal, jenis, nama]) => ({ tanggal, jenis, nama })),
  };
}

export const TAHUN_LIBUR_NASIONAL = Object.keys(LIBUR_NASIONAL).map(Number).sort((a, b) => a - b);
