#!/usr/bin/env bash
# Kemas folder backup jadi satu .7z terenkripsi (AES-256). -mhe=on ikut menyandikan daftar
# nama berkas di dalamnya. Sesudah dibuat, arsip langsung diuji dibuka dengan kata sandi
# yang sama — arsip rusak atau kata sandi salah ketahuan sekarang, bukan saat darurat.
# Isinya data gaji, KTP, rekening karyawan, dan percakapan CRM: jangan pernah tanpa sandi.
#
# Pakai: BACKUP_PASSWORD=… kemas.sh <folder-backup> <berkas.7z>
# Buka di Windows: 7-Zip → Extract, masukkan kata sandi yang sama.
set -euo pipefail
dir=${1:?folder backup}
keluar=${2:?berkas .7z}
: "${BACKUP_PASSWORD:?BACKUP_PASSWORD kosong — backup tidak boleh tanpa kata sandi}"
keluar=$(cd "$(dirname "$keluar")" && pwd)/$(basename "$keluar")

rm -f "$keluar"
(cd "$dir" && 7z a -t7z -mx=9 -mhe=on -p"$BACKUP_PASSWORD" "$keluar" -- * > /dev/null)
7z t -p"$BACKUP_PASSWORD" "$keluar" > /dev/null
ls -l "$keluar"
