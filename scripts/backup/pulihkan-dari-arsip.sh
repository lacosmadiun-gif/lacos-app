#!/usr/bin/env bash
# Pemulihan darurat dari satu arsip backup (.7z): pastikan tujuan aman, buka arsip, pulihkan,
# lalu cocokkan jumlah baris setiap tabel dengan isi dump. Dipakai .github/workflows/
# pulihkan.yml (arsip dari Google Drive) dan dilatih di job uji-mandiri backup.yml.
#
# Pakai: BACKUP_PASSWORD=… pulihkan-dari-arsip.sh <berkas.7z> <db-url-tujuan>
set -euo pipefail
arsip=${1:?berkas .7z}
url=${2:?db-url tujuan}
: "${BACKUP_PASSWORD:?BACKUP_PASSWORD kosong}"
sini=$(cd "$(dirname "$0")" && pwd)
kerja=$(mktemp -d)
trap 'rm -rf "$kerja"' EXIT

RESTORE_DB_URL=$url bash "$sini/cek-tujuan.sh"

7z x -p"$BACKUP_PASSWORD" -o"$kerja/backup" "$arsip" > /dev/null
[ -f "$kerja/backup/INFO.txt" ] && cat "$kerja/backup/INFO.txt"
node "$sini/periksa.mjs" ringkas "$kerja/backup/data.sql"

bash "$sini/pulihkan.sh" "$kerja/backup" "$url"

node "$sini/periksa.mjs" sql-hitung "$kerja/backup/data.sql" > "$kerja/hitung.sql"
psql -At -F '|' --variable ON_ERROR_STOP=1 -f "$kerja/hitung.sql" "$url" > "$kerja/hasil.txt"
node "$sini/periksa.mjs" bandingkan "$kerja/backup/data.sql" "$kerja/hasil.txt"
echo "Pemulihan selesai dan cocok dengan backup."
