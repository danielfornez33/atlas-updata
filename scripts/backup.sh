#!/usr/bin/env bash
# Respaldo de Updata: archivos locales (server/data) y PostgreSQL si está configurado.
# Uso: ./scripts/backup.sh [directorio_destino]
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
echo "Respaldo de archivos creado: $ARCHIVE"

DB_URL="${DATABASE_URL:-}"
if [ -z "$DB_URL" ] && [ -f "$ROOT/server/.env" ]; then
  DB_URL="$(grep -E '^[[:space:]]*DATABASE_URL=' "$ROOT/server/.env" | tail -n 1 | cut -d= -f2- | sed -e 's/^["'"'"']//' -e 's/["'"'"']$//' || true)"
fi
if [ -n "$DB_URL" ]; then
  if command -v pg_dump >/dev/null 2>&1; then
    PG_DUMP="$DEST/updata-pg-$STAMP.dump"
    if pg_dump "$DB_URL" --format=custom --no-owner --no-privileges --file="$PG_DUMP"; then
      echo "Respaldo de PostgreSQL creado: $PG_DUMP"
      echo "Restaura con: ./scripts/restore.sh $ARCHIVE $PG_DUMP"
    else
      rm -f "$PG_DUMP"
      echo "Error al respaldar PostgreSQL. El servidor debe estar disponible." >&2
      exit 1
    fi
  else
    echo "Aviso: DATABASE_URL configurado pero pg_dump no está instalado; no se respaldó PostgreSQL." >&2
    echo "Restaura con: ./scripts/restore.sh $ARCHIVE"
  fi
else
  echo "PostgreSQL no configurado (DATABASE_URL); solo se respaldaron archivos locales."
  echo "Restaura con: ./scripts/restore.sh $ARCHIVE"
fi
