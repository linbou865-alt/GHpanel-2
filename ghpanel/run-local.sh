#!/usr/bin/env bash
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js belum terpasang. Unduh di https://nodejs.org lalu jalankan lagi."
  exit 1
fi
exec node scripts/local.mjs "$@"
