/**
 * LACOS ERP — agent absensi Node.js: DIHENTIKAN (audit HR 10 Okt 2026).
 *
 * Pembaca protokol ZK buatan sendiri di file ini menebak ukuran record (14 atau 40 byte) dari
 * isi byte-nya dan tidak menangani format mesin lain (8/16 byte, data yang dikirim bertahap).
 * Tap bisa terbaca dengan PIN atau jam yang salah TANPA error — dan tap yang salah masuk ke
 * potongan gaji. Pakai agent Python (pustaka pyzk), yang men-decode semua format record:
 *
 *   irm https://app.lacosindonesia.com/agent/pasang-agent-absensi.ps1 | iex   (PowerShell)
 *
 * Variabel lingkungannya sama (AGENT_SECRET, DEVICE_SN, SERVER_URL, ...) — lihat header
 * frontend/agent/attendance-agent.py. Panduan lengkap: menu Absensi → tab Device di ERP.
 */
console.error([
  'Agent absensi Node.js sudah dihentikan — tidak bisa membaca semua format data mesin.',
  'Pakai agent Python — di PowerShell PC kantor:',
  '  irm https://app.lacosindonesia.com/agent/pasang-agent-absensi.ps1 | iex',
  '(variabel AGENT_SECRET, DEVICE_SN, SERVER_URL sama seperti sebelumnya)',
].join('\n'));
process.exit(1);
