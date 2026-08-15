#!/usr/bin/env bash
set -euo pipefail

BACKUP_DIR="/opt/vuhera/backups/postgres"
RETENTION_DAYS="${VUHERA_BACKUP_RETENTION_DAYS:-14}"

if [[ ! "${RETENTION_DAYS}" =~ ^[1-9][0-9]{0,2}$ ]]; then
  echo "VUHERA_BACKUP_RETENTION_DAYS must be between 1 and 999" >&2
  exit 1
fi

find "${BACKUP_DIR}" -xdev -type f \
  \( -name 'showroom-*.dump' -o -name 'showroom-*.dump.sha256' \) \
  -mtime "+${RETENTION_DAYS}" -print -delete
