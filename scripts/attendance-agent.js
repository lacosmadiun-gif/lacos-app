/**
 * LACOS ERP — agent absensi Node.js: DIHENTIKAN (audit HR 10 Okt 2026).
 *
 * Pembaca protokol ZK buatan sendiri di file ini menebak ukuran record (14 atau 40 byte) dari
 * isi byte-nya dan tidak menangani format mesin lain (8/16 byte, data yang dikirim bertahap).
 * Tap bisa terbaca dengan PIN atau jam yang salah TANPA error — dan tap yang salah masuk ke
 * potongan gaji. Pakai agent Python (pustaka pyzk), yang men-decode semua format record:
 *
 *   pip install pyzk requests
 *   python scripts/attendance-agent.py 192.168.1.10
 *
 * Variabel lingkungannya sama (AGENT_SECRET, DEVICE_SN, SERVER_URL, ...) — lihat header
 * scripts/attendance-agent.py. Panduan lengkap: menu Absensi → tab Device di ERP.
 */
console.error([
  'Agent absensi Node.js sudah dihentikan — tidak bisa membaca semua format data mesin.',
  'Pakai agent Python:',
  '  pip install pyzk requests',
  '  python scripts/attendance-agent.py <IP mesin>',
  '(variabel AGENT_SECRET, DEVICE_SN, SERVER_URL sama seperti sebelumnya)',
].join('\n'));
process.exit(1);
