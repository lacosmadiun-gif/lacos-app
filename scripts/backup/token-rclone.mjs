#!/usr/bin/env node
// Baca token Google Drive dari keluaran `rclone authorize "drive" …` (secret RCLONE_DRIVE_TOKEN,
// diteruskan sebagai env DRIVE_TOKEN — lihat rclone-drive.sh)
// lalu cetak JSON token-nya — baris `token = …` di rclone.conf (rclone-drive.sh).
//
// Dua format, tergantung versi rclone di laptop pemilik:
//   lama  {"access_token":"…","token_type":"Bearer","refresh_token":"…","expiry":"…"}
//   baru  base64 (tanpa padding) dari {"token":"{\"access_token\":…}"} — configmap rclone
// Tempelan boleh masih memuat "Paste the following … --->" / "<---End paste" dan patahan baris
// dari jendela PowerShell; semua spasi dibuang (nilai token tidak pernah berisi spasi).
import { pathToFileURL } from 'node:url';

export function bacaTokenRclone(teks) {
  let s = String(teks || '').replace(/\s+/g, '');
  const awal = s.indexOf('--->');
  const akhir = s.indexOf('<---');
  if (awal >= 0 && akhir > awal) s = s.slice(awal + 4, akhir);
  if (!s) throw new Error('kosong');

  let obj = null;
  if (s.includes('{')) {
    obj = coba(() => JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1)));
    if (!obj) throw new Error('teks berisi "{" tapi bukan JSON utuh — salin ulang seluruh barisnya');
  } else {
    const isi = coba(() => Buffer.from(s, 'base64').toString('utf8'));
    obj = isi && isi.trim().startsWith('{') ? coba(() => JSON.parse(isi)) : null;
    if (!obj) throw new Error('bukan JSON dan bukan kode base64 keluaran rclone authorize');
  }
  // Format baru membungkus token sebagai string JSON di kunci "token".
  if (typeof obj.token === 'string') {
    const dalam = coba(() => JSON.parse(obj.token));
    if (!dalam) throw new Error('kunci "token" ada tapi isinya bukan JSON');
    obj = dalam;
  }
  if (!obj || typeof obj.refresh_token !== 'string' || !obj.refresh_token) {
    throw new Error(`tidak ada refresh_token (kunci yang terbaca: ${Object.keys(obj || {}).join(', ') || '-'})`);
  }
  return obj;
}

function coba(f) {
  try { return f(); } catch { return null; }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  try {
    process.stdout.write(JSON.stringify(bacaTokenRclone(process.env.DRIVE_TOKEN)));
  } catch (e) {
    console.error(`RCLONE_DRIVE_TOKEN tidak terbaca: ${e.message}. Salin ulang baris di antara "--->" dan "<---End paste" dari rclone authorize (docs/BACKUP.md).`);
    process.exitCode = 1;
  }
}
