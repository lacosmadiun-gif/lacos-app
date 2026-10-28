#!/usr/bin/env bash
# Alat backup di runner GitHub (Ubuntu): 7z, rclone, psql — dari repositori Ubuntu sendiri,
# bukan unduhan biner lepas. Yang sudah terpasang di image runner tidak dipasang ulang.
set -euo pipefail
perlu=()
command -v 7z > /dev/null || perlu+=(p7zip-full)
command -v rclone > /dev/null || perlu+=(rclone)
command -v psql > /dev/null || perlu+=(postgresql-client)
if [ ${#perlu[@]} -gt 0 ]; then
  sudo apt-get update -qq
  sudo apt-get install -y -qq "${perlu[@]}"
fi
7z i | sed -n '2,3p'
rclone version | sed -n '1p'
psql --version
