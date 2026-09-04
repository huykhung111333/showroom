#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="/opt/vuhera"
RELEASE_DIR="${1:-$(readlink -f "${ROOT_DIR}/current")}"
ENV_FILE="${2:-${ROOT_DIR}/shared/.env.production}"
RELEASE_TAG="${RELEASE_TAG:-$(basename "${RELEASE_DIR}")}"
RESTORE_DB="showroom_restore_verify_$$"

export RELEASE_TAG
export VUHERA_ENV_FILE="${ENV_FILE}"
COMPOSE=(docker compose --env-file "${ENV_FILE}" -f "${RELEASE_DIR}/compose.production.yaml")
BACKUP_FILE="$(find "${ROOT_DIR}/backups/postgres" -maxdepth 1 -type f -name 'showroom-*.dump' -printf '%T@ %p\n' | sort -n | tail -n 1 | cut -d' ' -f2-)"

if [[ -z "${BACKUP_FILE}" ]] || [[ ! -f "${BACKUP_FILE}.sha256" ]]; then
  echo "No checksummed PostgreSQL backup is available" >&2
  exit 1
fi

sha256sum --check --status "${BACKUP_FILE}.sha256"

cleanup() {
  "${COMPOSE[@]}" exec -T postgres sh -c \
    'exec dropdb --if-exists --username="$POSTGRES_USER" "$1"' sh "${RESTORE_DB}" >/dev/null
}
trap cleanup EXIT

"${COMPOSE[@]}" exec -T postgres sh -c \
  'exec createdb --username="$POSTGRES_USER" "$1"' sh "${RESTORE_DB}"
"${COMPOSE[@]}" exec -T postgres sh -c \
  'exec pg_restore --exit-on-error --no-owner --no-privileges --username="$POSTGRES_USER" --dbname="$1"' sh "${RESTORE_DB}" \
  < "${BACKUP_FILE}"

table_count="$("${COMPOSE[@]}" exec -T postgres sh -c \
  'exec psql --tuples-only --no-align --username="$POSTGRES_USER" --dbname="$1" --command="SELECT count(*) FROM pg_catalog.pg_tables WHERE schemaname = '\''public'\'';"' sh "${RESTORE_DB}")"
if [[ ! "${table_count}" =~ ^[1-9][0-9]*$ ]]; then
  echo "Restored backup contains no public tables" >&2
  exit 1
fi

echo "Backup restore verification passed (${table_count} public tables)"
