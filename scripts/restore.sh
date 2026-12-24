#!/usr/bin/env bash
# Restauración de un respaldo de Updata. Detén el servidor antes de ejecutarlo.
# Uso: ./scripts/restore.sh /ruta/updata-backup-YYYYMMDDTHHMMSSZ.tar.gz [/ruta/updata-pg-YYYYMMDDTHHMMSSZ.dump]
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ARCHIVE="${1:-}"
PG_DUMP="${2:-}"
if [ -z "$ARCHIVE" ] || [ ! -f "$ARCHIVE" ]; then
  echo "Uso: ./scripts/restore.sh /ruta/al/updata-backup-YYYYMMDDTHHMMSSZ.tar.gz [/ruta/al/updata-pg-YYYYMMDDTHHMMSSZ.dump]" >&2
  exit 1
fi
DATA_DIR="$ROOT/server/data"
if [ -d "$DATA_DIR" ]; then
  mv "$DATA_DIR" "$DATA_DIR.bak.$(date -u +%Y%m%dT%H%M%SZ)"
fi
tar -xzf "$ARCHIVE" -C "$ROOT/server"
echo "Respaldo de archivos restaurado en $DATA_DIR."

if [ -n "$PG_DUMP" ]; then
  if [ ! -f "$PG_DUMP" ]; then
    echo "No existe el respaldo de PostgreSQL: $PG_DUMP" >&2
    exit 1
  fi
  DB_URL="${DATABASE_URL:-}"
  if [ -z "$DB_URL" ] && [ -f "$ROOT/server/.env" ]; then
    DB_URL="$(grep -E '^[[:space:]]*DATABASE_URL=' "$ROOT/server/.env" | tail -n 1 | cut -d= -f2- | sed -e 's/^["'"'"']//' -e 's/["'"'"']$//' || true)"
  fi
  if [ -z "$DB_URL" ]; then
    echo "Falta DATABASE_URL para restaurar PostgreSQL." >&2
    exit 1
  fi
  if ! command -v pg_restore >/dev/null 2>&1; then
    echo "pg_restore no está instalado; no se pudo restaurar PostgreSQL." >&2
    exit 1
  fi
  pg_restore "$PG_DUMP" --clean --if-exists --no-owner --no-privileges --dbname="$DB_URL"
  echo "Respaldo de PostgreSQL restaurado."
fi
echo "Reinicia el servidor."
