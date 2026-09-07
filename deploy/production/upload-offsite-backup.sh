#!/usr/bin/env bash
set -euo pipefail

umask 077
ROOT_DIR="/opt/vuhera"
RELEASE_DIR="${1:-$(readlink -f "${ROOT_DIR}/current")}"
CONFIG_FILE="${OFFSITE_BACKUP_CONFIG:-${ROOT_DIR}/ops-p0/offsite-backup.env}"
RECIPIENT_CERT="${OFFSITE_BACKUP_RECIPIENT_CERT:-${ROOT_DIR}/ops-p0/offsite-backup-recipient.pem}"
BACKUP_FILE="$(find "${ROOT_DIR}/backups/postgres" -maxdepth 1 -type f -name 'showroom-*.dump' -printf '%T@ %p\n' | sort -n | tail -n 1 | cut -d' ' -f2-)"

[[ -f "${CONFIG_FILE}" && -f "${RECIPIENT_CERT}" && -n "${BACKUP_FILE}" && -f "${BACKUP_FILE}.sha256" ]] || { echo "offsite backup prerequisites are missing" >&2; exit 1; }
source_sha256="$(cut -d' ' -f1 "${BACKUP_FILE}.sha256")"
[[ "${source_sha256}" =~ ^[a-f0-9]{64}$ ]] || { echo "local backup checksum is invalid" >&2; exit 1; }
actual_sha256="$(sha256sum "${BACKUP_FILE}" | cut -d' ' -f1)"
[[ "${actual_sha256}" == "${source_sha256}" ]] || { echo "local backup checksum mismatch" >&2; exit 1; }
ARCHIVE_DIR="${ROOT_DIR}/backups/offsite-encrypted"
EVIDENCE_DIR="${ROOT_DIR}/evidence/offsite-backup"
archive="${ARCHIVE_DIR}/$(basename "${BACKUP_FILE}").cms"
mkdir -p "${ARCHIVE_DIR}" "${EVIDENCE_DIR}"
chmod 700 "${ARCHIVE_DIR}" "${EVIDENCE_DIR}"

openssl cms -encrypt -binary -outform DER -aes-256-cbc -recip "${RECIPIENT_CERT}" -in "${BACKUP_FILE}" -out "${archive}"
chmod 600 "${archive}"
weekly=()
[[ "$(date -u +%u)" == "7" ]] && weekly+=(--weekly)
retention=()
[[ "${OFFSITE_BACKUP_APPLY_RETENTION:-false}" == "true" ]] && retention+=(--apply-retention)
set -a
source "${CONFIG_FILE}"
set +a
python3 "${RELEASE_DIR}/deploy/production/offsite-backup-r2.py" \
  --archive "${archive}" --source-sha256 "${source_sha256}" \
  --manifest "${EVIDENCE_DIR}/retention-$(date -u +%Y%m%dT%H%M%SZ).json" "${weekly[@]}" "${retention[@]}"
