#!/usr/bin/env bash
# Sudah ada backup lolos-uji untuk satu tanggal (WIB) di <tujuan>/harian?
# Dipakai jadwal cadangan backup.yml. GitHub menunda — dan saat sibuk MEMBUANG — jadwal cron;
# run yang dibuang tidak merah dan tidak mengirim email, jadi hari itu diam-diam tanpa backup
# (29 Okt 2026: jadwal '0 19 * * *' tidak jalan sama sekali). Jadwal kedua hanya membuat
# backup kalau yang pertama tidak menghasilkan berkas. Berkas -gagal-uji tidak dihitung.
#
# Pakai: sudah-ada.sh <tujuan> [YYYY-MM-DD]
#   ada   → cetak nama berkasnya, exit 0
#   belum → exit 1 (juga kalau Drive tidak terbaca: lebih baik backup dobel daripada tidak ada)
set -euo pipefail
tujuan=${1:?tujuan rclone}
tanggal=${2:-$(TZ=Asia/Jakarta date +%Y-%m-%d)}
ada=$(rclone lsf "$tujuan/harian" --filter '- *-gagal-uji.7z' --filter "+ lacos-erp-$tanggal-*.7z" --filter '- *' 2>/dev/null || true)
[ -n "$ada" ] || exit 1
echo "$ada"
