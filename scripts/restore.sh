#!/usr/bin/env bash
# Restauración de un respaldo de server/data. Detén el servidor antes de ejecutarlo.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ARCHIVE="${1:-}"
if [ -z "$ARCHIVE" ] || [ ! -f "$ARCHIVE" ]; then
  echo "Uso: ./scripts/restore.sh /ruta/al/updata-backup-YYYYMMDDTHHMMSSZ.tar.gz" >&2
  exit 1
fi
DATA_DIR="$ROOT/server/data"
if [ -d "$DATA_DIR" ]; then
  mv "$DATA_DIR" "$DATA_DIR.bak.$(date -u +%Y%m%dT%H%M%SZ)"
fi
tar -xzf "$ARCHIVE" -C "$ROOT/server"
echo "Respaldo restaurado en $DATA_DIR. Reinicia el servidor."
