#!/usr/bin/env bash
set -euo pipefail

umask 077

ROOT_DIR="/opt/vuhera"
RELEASE_DIR="${1:-$(readlink -f "${ROOT_DIR}/current")}"
ENV_FILE="${2:-${ROOT_DIR}/shared/.env.production}"
RELEASE_TAG="${RELEASE_TAG:-$(basename "${RELEASE_DIR}")}"
BACKUP_DIR="${ROOT_DIR}/backups/postgres"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
BACKUP_FILE="${BACKUP_DIR}/showroom-${TIMESTAMP}-${RELEASE_TAG}.dump"

mkdir -p "${BACKUP_DIR}"
chmod 700 "${BACKUP_DIR}"

export RELEASE_TAG
export VUHERA_ENV_FILE="${ENV_FILE}"
COMPOSE=(docker compose --env-file "${ENV_FILE}" -f "${RELEASE_DIR}/compose.production.yaml")

"${COMPOSE[@]}" exec -T postgres sh -c \
  'exec pg_dump --format=custom --compress=9 --no-owner --no-privileges --username="$POSTGRES_USER" "$POSTGRES_DB"' \
  > "${BACKUP_FILE}"
chmod 600 "${BACKUP_FILE}"
sha256sum "${BACKUP_FILE}" > "${BACKUP_FILE}.sha256"
chmod 600 "${BACKUP_FILE}.sha256"

echo "Database backup created: ${BACKUP_FILE}"
