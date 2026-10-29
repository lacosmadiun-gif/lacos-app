#!/usr/bin/env bash
# Pengaman pemulihan darurat (.github/workflows/pulihkan.yml): tujuan WAJIB project Supabase
# yang berbeda dari produksi dan masih kosong (skema public tanpa satu tabel pun). Memulihkan
# ke database yang sudah berisi akan bertabrakan — dan ke produksi berarti menimpa data hidup.
set -euo pipefail
: "${RESTORE_DB_URL:?Secret RESTORE_DB_URL belum diisi — connection string project Supabase BARU}"

# Ref project dari connection string: user "postgres.<ref>" (session pooler) atau host
# "db.<ref>.supabase.co" (koneksi langsung). Tidak terbaca → kosong; cek "harus kosong" di
# bawah tetap menjaga.
ref() {
  node -e '
    let m = null;
    try {
      const u = new URL(process.argv[1]);
      m = decodeURIComponent(u.username).match(/^[^.]+\.([a-z0-9]+)$/) || u.hostname.match(/^db\.([a-z0-9]+)\.supabase\.co$/);
    } catch {}
    process.stdout.write(m ? m[1] : "");
  ' "$1"
}

tujuan=$(ref "$RESTORE_DB_URL")
if [ -n "${SUPABASE_DB_URL:-}" ] && [ -n "$tujuan" ] && [ "$tujuan" = "$(ref "$SUPABASE_DB_URL")" ]; then
  echo "::error::RESTORE_DB_URL menunjuk project produksi ($tujuan). Pulihkan hanya ke project BARU." >&2
  exit 1
fi

tabel=$(psql -At --variable ON_ERROR_STOP=1 -c "select count(*) from pg_tables where schemaname = 'public'" "$RESTORE_DB_URL")
if [ "$tabel" != 0 ]; then
  echo "::error::Database tujuan sudah berisi $tabel tabel di skema public — pemulihan hanya ke project baru yang kosong." >&2
  exit 1
fi
echo "Tujuan aman: project ${tujuan:-(ref tidak terbaca)} masih kosong."
