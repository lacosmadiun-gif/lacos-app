#!/usr/bin/env bash
# Konfigurasi rclone "gdrive" dari secret RCLONE_DRIVE_TOKEN = keluaran
#   rclone authorize "drive" "eyJzY29wZSI6ImRyaXZlLmZpbGUifQ"
# di laptop pemilik (lihat docs/BACKUP.md). Argumen kedua = {"scope":"drive.file"}: rclone
# hanya bisa melihat dan mengubah berkas yang ia buat sendiri, bukan isi Drive lainnya.
# Teks tempelan boleh masih berisi "Paste the following … --->" — JSON-nya diambil sendiri.
set -euo pipefail
: "${RCLONE_DRIVE_TOKEN:?Secret RCLONE_DRIVE_TOKEN belum diisi — lihat docs/BACKUP.md}"
conf=${RCLONE_CONFIG:-$HOME/.config/rclone/rclone.conf}

token=$(node -e '
  const t = process.env.RCLONE_DRIVE_TOKEN;
  const json = t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1);
  let o;
  try { o = JSON.parse(json); } catch { o = null; }
  if (!o || !o.refresh_token) {
    console.error("RCLONE_DRIVE_TOKEN bukan token rclone (tidak ada refresh_token) — salin seluruh baris JSON dari rclone authorize.");
    process.exit(1);
  }
  process.stdout.write(JSON.stringify(o));
')

mkdir -p "$(dirname "$conf")"
umask 077
cat > "$conf" << EOF
[gdrive]
type = drive
scope = drive.file
token = $token
EOF
echo "rclone: remote gdrive siap ($conf)"
