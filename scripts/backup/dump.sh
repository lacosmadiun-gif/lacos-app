#!/usr/bin/env bash
# Dump database Supabase jadi lima berkas SQL — cara backup resmi Supabase untuk paket Free
# (docs "Backup and Restore using the CLI"):
#   roles.sql            peran database buatan sendiri
#   schema.sql           tabel, fungsi, trigger, CHECK, RLS skema public
#   data.sql             isi semua tabel (blok COPY), termasuk akun login auth.users
#   history_schema.sql   riwayat migrasi (supabase_migrations) — supaya sesudah dipulihkan
#   history_data.sql     alat migrasi tahu migrasi mana yang sudah jalan
#
# Pakai: dump.sh <db-url> <folder-keluar>
# Butuh Supabase CLI + Docker: CLI menjalankan pg_dump di dalam image Postgres Supabase dan
# menyaring skema internal Supabase (pg_dump mentah membuat pemulihan gagal izin).
set -euo pipefail
url=${1:?db-url}
keluar=${2:?folder keluar}
supabase=${SUPABASE:-supabase}

mkdir -p "$keluar"
"$supabase" db dump --db-url "$url" -f "$keluar/roles.sql" --role-only
"$supabase" db dump --db-url "$url" -f "$keluar/schema.sql"
"$supabase" db dump --db-url "$url" -f "$keluar/data.sql" --use-copy --data-only \
  -x storage.buckets_vectors -x storage.vector_indexes
"$supabase" db dump --db-url "$url" -f "$keluar/history_schema.sql" --schema supabase_migrations
"$supabase" db dump --db-url "$url" -f "$keluar/history_data.sql" --use-copy --data-only --schema supabase_migrations

for f in roles history_schema history_data; do
  [ -f "$keluar/$f.sql" ] || { echo "::error::$f.sql tidak terbentuk — dump gagal" >&2; exit 1; }
done
for f in schema data; do
  [ -s "$keluar/$f.sql" ] || { echo "::error::$f.sql kosong — dump gagal" >&2; exit 1; }
done
grep -q '^COPY ' "$keluar/data.sql" || { echo "::error::data.sql tanpa satu blok COPY pun" >&2; exit 1; }
