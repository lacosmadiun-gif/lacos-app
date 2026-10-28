#!/usr/bin/env bash
# Supabase lokal yang masih kosong, untuk uji pulih (Supabase CLI + Docker).
#   stack-lokal.sh mulai <workdir>      init (sekali) lalu start
#   stack-lokal.sh ulang <workdir>      buang isinya (volume) lalu start lagi — kosong lagi
#   stack-lokal.sh berhenti <workdir>   stop dan buang isinya
# Database: postgresql://postgres:postgres@127.0.0.1:54322/postgres
#
# Auth dan Storage ikut dinyalakan: tabel auth.* dan storage.* dibuat oleh layanan itu
# sendiri saat start, dan data akun login dipulihkan ke tabel tersebut. Layanan lain
# (Studio, Realtime, Edge Functions, log) tidak dibutuhkan.
set -euo pipefail
aksi=${1:?mulai|ulang|berhenti}
dir=${2:?workdir}
supabase=${SUPABASE:-supabase}
lewati=studio,imgproxy,edge-runtime,logflare,vector,realtime

mulai() { "$supabase" start --workdir "$dir" -x "$lewati"; }
berhenti() { "$supabase" stop --workdir "$dir" --no-backup; }

case $aksi in
  mulai)
    mkdir -p "$dir"
    [ -f "$dir/supabase/config.toml" ] || (cd "$dir" && "$supabase" init < /dev/null)
    mulai
    ;;
  ulang) berhenti; mulai ;;
  berhenti) berhenti ;;
  *) echo "aksi tidak dikenal: $aksi" >&2; exit 2 ;;
esac
