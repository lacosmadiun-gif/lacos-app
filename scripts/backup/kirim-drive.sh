#!/usr/bin/env bash
# Kirim satu berkas backup ke Google Drive lewat rclone, lalu rapikan yang lama.
#   <tujuan>/harian/   semua backup, dihapus sesudah 30 hari
#   <tujuan>/bulanan/  backup lolos-uji pertama tiap bulan, dihapus sesudah 365 hari
# Penghapusan hanya jalan sesudah unggahan hari ini berhasil (set -e), dan hanya menyentuh
# berkas lacos-erp-*.7z. Di Google Drive, berkas terhapus masuk Sampah dulu (30 hari).
#
# Pakai: kirim-drive.sh <berkas> <tujuan>   mis. kirim-drive.sh x.7z "gdrive:Backup ERP Lacos"
# Nama berkas wajib: lacos-erp-YYYY-MM-DD-HHMM.7z atau …-HHMM-gagal-uji.7z
set -euo pipefail
berkas=${1:?berkas}
tujuan=${2:?tujuan rclone}
nama=$(basename "$berkas")
bulan=$(sed -nE 's/^lacos-erp-([0-9]{4}-[0-9]{2})-[0-9]{2}-[0-9]{4}(-gagal-uji)?\.7z$/\1/p' <<<"$nama")
[ -n "$bulan" ] || { echo "nama berkas tidak sesuai pola: $nama" >&2; exit 2; }

rclone copyto "$berkas" "$tujuan/harian/$nama"
echo "Terkirim: $tujuan/harian/$nama"

case $nama in
  *-gagal-uji.7z)
    echo "Tidak dijadikan backup bulanan: uji pulihnya gagal."
    ;;
  *)
    sudah=$(rclone lsf "$tujuan/bulanan" --filter '- *-gagal-uji.7z' --filter "+ lacos-erp-$bulan-*.7z" --filter '- *' 2>/dev/null || true)
    if [ -z "$sudah" ]; then
      rclone copyto "$tujuan/harian/$nama" "$tujuan/bulanan/$nama"
      echo "Disimpan juga sebagai backup bulanan $bulan."
    fi
    ;;
esac

rclone delete "$tujuan/harian" --min-age 30d --filter '+ lacos-erp-*.7z' --filter '- *'
rclone delete "$tujuan/bulanan" --min-age 365d --filter '+ lacos-erp-*.7z' --filter '- *'
echo "Isi sekarang:"
rclone lsl "$tujuan"
