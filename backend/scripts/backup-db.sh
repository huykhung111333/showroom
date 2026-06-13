#!/usr/bin/env bash
# backup-db.sh — Create a pg_dump of the PostgreSQL database.
#
# Usage:
#   DATABASE_URL="postgresql://..." bash scripts/backup-db.sh [OUTPUT_DIR]
#
# Reads DATABASE_URL from the environment. Never hardcode credentials.
# Output files: <OUTPUT_DIR>/showroom-<TIMESTAMP>.dump + .sha256

set -euo pipefail

TIMESTAMP=$(date -u +"%Y%m%dT%H%M%SZ")
OUTPUT_DIR="${1:-./backups}"
DUMP_FILE="${OUTPUT_DIR}/showroom-${TIMESTAMP}.dump"

if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "ERROR: DATABASE_URL is not set." >&2
  exit 1
fi

mkdir -p "${OUTPUT_DIR}"

echo "Starting backup → ${DUMP_FILE}"
pg_dump \
  --format=custom \
  --compress=9 \
  --no-password \
  "${DATABASE_URL}" \
  --file="${DUMP_FILE}"

# Generate checksum
sha256sum "${DUMP_FILE}" > "${DUMP_FILE}.sha256"
echo "Checksum written → ${DUMP_FILE}.sha256"

SIZE=$(du -sh "${DUMP_FILE}" | cut -f1)
echo "Backup complete. Size: ${SIZE}"
echo ""
echo "Retention guidance:"
echo "  Keep daily backups for 7 days."
echo "  Keep weekly backups for 4 weeks."
echo "  Keep monthly backups for 12 months."
echo "  Store at least one copy off-site (e.g. R2, S3, or another cloud)."
