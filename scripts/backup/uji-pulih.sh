#!/usr/bin/env bash
# Uji pulih: backup dipulihkan ke Supabase lokal yang kosong, lalu jumlah baris setiap tabel
# dicocokkan dengan dump (periksa.mjs) dan buku besar harus seimbang. Backup yang belum
# pernah dicoba dipulihkan belum terbukti bisa dipakai.
#
# Hasil ditulis ke <folder-backup>/UJI-PULIH.txt, baris pertama:
#   penuh   semua data (termasuk akun login) pulih dan cocok
#   public  data ERP (skema public) pulih dan cocok; data auth/storage tidak teruji karena
#           tabel Auth/Storage bawaan Supabase lokal berbeda kolom dengan produksi
#           (versi layanan Supabase lokal tertinggal/terdepan dari produksi)
#   gagal   backup ini tidak terbukti bisa dipulihkan
# Keluar 0 untuk penuh/public, 1 untuk gagal.
#
# Pakai: uji-pulih.sh <folder-backup> <workdir-supabase-lokal>
set -uo pipefail
dir=${1:?folder backup}
stack=${2:?workdir}
sini=$(cd "$(dirname "$0")" && pwd)
db=${BACKUP_DB_LOKAL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}
kerja=$(mktemp -d)
trap 'rm -rf "$kerja"' EXIT

cocokkan() {  # $1 = '' atau --hanya-public
  node "$sini/periksa.mjs" sql-hitung "$dir/data.sql" $1 > "$kerja/hitung.sql" &&
    psql -At -F '|' --variable ON_ERROR_STOP=1 -f "$kerja/hitung.sql" "$db" > "$kerja/hasil.txt" &&
    node "$sini/periksa.mjs" bandingkan "$dir/data.sql" "$kerja/hasil.txt" $1
}

hasil=gagal
if bash "$sini/stack-lokal.sh" mulai "$stack" && bash "$sini/pulihkan.sh" "$dir" "$db" && cocokkan ''; then
  hasil=penuh
else
  echo "::warning::Pemulihan penuh gagal — diulang tanpa data auth/storage."
  if bash "$sini/stack-lokal.sh" ulang "$stack" && bash "$sini/pulihkan.sh" "$dir" "$db" --hanya-public && cocokkan --hanya-public; then
    hasil=public
    echo "::warning::Data ERP pulih dan cocok, tapi data auth/storage (akun login) tidak teruji di Supabase lokal."
  fi
fi

{
  echo "$hasil"
  echo "Diuji: $(TZ=Asia/Jakarta date '+%Y-%m-%d %H:%M WIB'), dipulihkan ke Supabase lokal kosong dan dicocokkan per tabel."
} > "$dir/UJI-PULIH.txt"
echo "Uji pulih: $hasil"
[ "$hasil" != gagal ]
