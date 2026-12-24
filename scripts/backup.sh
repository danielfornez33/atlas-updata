#!/usr/bin/env bash
# Respaldo local de los datos de Updata (server/data). Uso: ./scripts/backup.sh [directorio_destino]
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DATA_DIR="$ROOT/server/data"
DEST="${1:-$ROOT/backups}"
mkdir -p "$DEST"
if [ ! -d "$DATA_DIR" ]; then
  echo "No existe $DATA_DIR" >&2
  exit 1
fi
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
ARCHIVE="$DEST/updata-backup-$STAMP.tar.gz"
tar -czf "$ARCHIVE" -C "$ROOT/server" data
echo "Respaldo creado: $ARCHIVE"
echo "Restaura con: ./scripts/restore.sh $ARCHIVE"
