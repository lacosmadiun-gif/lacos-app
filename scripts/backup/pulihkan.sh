#!/usr/bin/env bash
# Pulihkan backup (keluaran dump.sh) ke database KOSONG: Supabase lokal saat uji pulih, atau
# project Supabase baru saat pemulihan darurat (.github/workflows/pulihkan.yml).
#
# Mengikuti panduan resmi Supabase (Backup and Restore using the CLI):
#   - peran + skema + data dalam SATU transaksi: gagal di tengah = tidak ada yang berubah;
#   - trigger dimatikan selama data dimasukkan (session_replication_role = replica), supaya
#     trigger seperti penomoran jurnal tidak menimpa data asli;
#   - riwayat migrasi sesudahnya.
#
# Pakai: pulihkan.sh <folder-backup> <db-url-tujuan> [--hanya-public]
#   --hanya-public  data skema lain (auth, storage) dilewati — lihat uji-pulih.sh
set -euo pipefail
dir=${1:?folder backup}
url=${2:?db-url tujuan}
mode=${3:-}
sini=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

# Peran login CLI milik project asal; memulihkannya ditolak ("permission denied to grant
# role postgres") — bagian troubleshooting panduan yang sama.
grep -v 'cli_login_postgres' "$dir/roles.sql" > "$tmp/roles.sql" || true

data=$dir/data.sql
if [ "$mode" = --hanya-public ]; then
  node "$sini/periksa.mjs" saring-public "$dir/data.sql" > "$tmp/data.sql"
  data=$tmp/data.sql
fi

# --output /dev/null: hasil SELECT di dump (set_config, setval) tidak perlu tampil; error tetap.
psql --quiet --output /dev/null --single-transaction --variable ON_ERROR_STOP=1 \
  --file "$tmp/roles.sql" \
  --file "$dir/schema.sql" \
  --command 'SET session_replication_role = replica' \
  --file "$data" \
  --dbname "$url"

psql --quiet --output /dev/null --single-transaction --variable ON_ERROR_STOP=1 \
  --file "$dir/history_schema.sql" \
  --file "$dir/history_data.sql" \
  --dbname "$url"
