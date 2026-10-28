#!/usr/bin/env bash
# Konfigurasi rclone "gdrive" dari secret RCLONE_DRIVE_TOKEN = keluaran
#   rclone authorize "drive" "eyJzY29wZSI6ImRyaXZlLmZpbGUifQ"
# di laptop pemilik (lihat docs/BACKUP.md). Argumen kedua = {"scope":"drive.file"}: rclone
# hanya bisa melihat dan mengubah berkas yang ia buat sendiri, bukan isi Drive lainnya.
# Format keluaran lama (JSON) dan baru (base64) sama-sama dibaca token-rclone.mjs.
#
# Isinya diteruskan sebagai env DRIVE_TOKEN, BUKAN RCLONE_DRIVE_TOKEN: rclone membaca env
# RCLONE_<BACKEND>_<OPSI> sebagai pengaturannya sendiri, jadi RCLONE_DRIVE_TOKEN berisi teks
# mentah menimpa token di rclone.conf ("invalid character 'e' looking for beginning of value").
set -euo pipefail
: "${DRIVE_TOKEN:?Secret RCLONE_DRIVE_TOKEN belum diisi — lihat docs/BACKUP.md}"
unset RCLONE_DRIVE_TOKEN
sini=$(cd "$(dirname "$0")" && pwd)
conf=${RCLONE_CONFIG:-$HOME/.config/rclone/rclone.conf}

token=$(node "$sini/token-rclone.mjs")

mkdir -p "$(dirname "$conf")"
umask 077
cat > "$conf" << EOF
[gdrive]
type = drive
scope = drive.file
token = $token
EOF
echo "rclone: remote gdrive siap ($conf)"
