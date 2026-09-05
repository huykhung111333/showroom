#!/usr/bin/env bash
set -euo pipefail

umask 077
ROOT_DIR="/opt/vuhera"
RELEASE_DIR="${RELEASE_DIR:-$(readlink -f "${ROOT_DIR}/current")}"
ENV_FILE="${VUHERA_ENV_FILE:-${ROOT_DIR}/shared/.env.production}"
PRIVATE_KEY="${OFFSITE_BACKUP_PRIVATE_KEY:-${ROOT_DIR}/ops-p0/offsite-backup-private.pem}"
RECIPIENT_CERT="${OFFSITE_BACKUP_RECIPIENT_CERT:-${ROOT_DIR}/ops-p0/offsite-backup-recipient.pem}"
ARCHIVE_FILE="${1:?usage: verify-offsite-backup-restore.sh /path/to/encrypted.dump.cms}"
RESTORED_FILE="$(mktemp "${ROOT_DIR}/backups/postgres/offsite-restore-XXXXXX.dump")"
RESTORE_DB="showroom_offsite_restore_verify_$$"
export RELEASE_TAG="${RELEASE_TAG:-$(basename "${RELEASE_DIR}")}"
COMPOSE=(docker compose --env-file "${ENV_FILE}" -f "${RELEASE_DIR}/compose.production.yaml")
cleanup() {
  rm -f "${RESTORED_FILE}"
  "${COMPOSE[@]}" exec -T postgres sh -c 'exec dropdb --if-exists --username="$POSTGRES_USER" "$1"' sh "${RESTORE_DB}" >/dev/null
}
trap cleanup EXIT
[[ -f "${PRIVATE_KEY}" && -f "${RECIPIENT_CERT}" && -f "${ARCHIVE_FILE}" ]] || { echo "private key, recipient certificate, or encrypted archive missing" >&2; exit 1; }
openssl cms -decrypt -binary -inform DER -recip "${RECIPIENT_CERT}" -inkey "${PRIVATE_KEY}" -in "${ARCHIVE_FILE}" -out "${RESTORED_FILE}"
"${COMPOSE[@]}" exec -T postgres sh -c 'exec createdb --username="$POSTGRES_USER" "$1"' sh "${RESTORE_DB}"
"${COMPOSE[@]}" exec -T postgres sh -c 'exec pg_restore --exit-on-error --no-owner --no-privileges --username="$POSTGRES_USER" --dbname="$1"' sh "${RESTORE_DB}" < "${RESTORED_FILE}"
table_count="$("${COMPOSE[@]}" exec -T postgres sh -c 'exec psql --tuples-only --no-align --username="$POSTGRES_USER" --dbname="$1" --command="SELECT count(*) FROM pg_catalog.pg_tables WHERE schemaname = '\''public'\'';"' sh "${RESTORE_DB}")"
[[ "${table_count}" =~ ^[1-9][0-9]*$ ]] || { echo "restored offsite backup contains no public tables" >&2; exit 1; }
echo "Offsite encrypted backup decrypt and restore verification passed (${table_count} public tables)"
