#!/usr/bin/env bash
# verify-restore.sh — Restore a pg_dump into a TEMPORARY database and verify it.
#
# Usage:
#   bash scripts/verify-restore.sh --dump <PATH> --target-url <PG_URL> [--checksum]
#
# This script REFUSES to run against any URL that matches known production patterns.
# To restore to production, do NOT use this script — follow the runbook manually
# with explicit operator approval at each step.
#
# Options:
#   --dump <PATH>          Path to the .dump file created by backup-db.sh
#   --target-url <PG_URL>  Connection URL for the TARGET (staging/temp) database
#   --checksum             Verify SHA-256 checksum before restoring (requires .sha256 file)

set -euo pipefail

DUMP_FILE=""
TARGET_URL=""
VERIFY_CHECKSUM=false

while [[ $# -gt 0 ]]; do
  case "$1" in
    --dump)       DUMP_FILE="$2";    shift 2 ;;
    --target-url) TARGET_URL="$2";  shift 2 ;;
    --checksum)   VERIFY_CHECKSUM=true; shift ;;
    *) echo "Unknown option: $1" >&2; exit 1 ;;
  esac
done

if [[ -z "${DUMP_FILE}" || -z "${TARGET_URL}" ]]; then
  echo "Usage: bash verify-restore.sh --dump <PATH> --target-url <PG_URL> [--checksum]" >&2
  exit 1
fi

if [[ ! -f "${DUMP_FILE}" ]]; then
  echo "ERROR: Dump file not found: ${DUMP_FILE}" >&2
  exit 1
fi

# --- Production safeguard ---
# Refuse to run against any URL pattern associated with known production services.
# Add more patterns if your production DB URL changes.
PRODUCTION_PATTERNS=("onrender.com" "prod" "production" "showroom-api-gzdy")

for PATTERN in "${PRODUCTION_PATTERNS[@]}"; do
  if echo "${TARGET_URL}" | grep -qi "${PATTERN}"; then
    echo "ERROR: --target-url appears to point to a PRODUCTION database (matched: ${PATTERN})." >&2
    echo "This script is for staging/temporary databases only." >&2
    echo "To perform a production restore, follow the manual restore procedure in docs/runbook-backup-restore.md." >&2
    exit 1
  fi
done

# --- Checksum verification ---
if [[ "${VERIFY_CHECKSUM}" == "true" ]]; then
  CHECKSUM_FILE="${DUMP_FILE}.sha256"
  if [[ ! -f "${CHECKSUM_FILE}" ]]; then
    echo "ERROR: Checksum file not found: ${CHECKSUM_FILE}" >&2
    exit 1
  fi
  echo "Verifying checksum..."
  sha256sum --check "${CHECKSUM_FILE}"
  echo "Checksum OK."
fi

echo "Restoring ${DUMP_FILE} → target database..."

# Drop existing schema to allow clean restore
psql "${TARGET_URL}" -c "DROP SCHEMA public CASCADE; CREATE SCHEMA public;" --quiet

pg_restore \
  --no-password \
  --clean \
  --if-exists \
  --no-owner \
  --no-privileges \
  --dbname="${TARGET_URL}" \
  "${DUMP_FILE}"

echo "Restore complete. Running verification queries..."

# Verify core tables exist and have rows
PRODUCT_COUNT=$(psql "${TARGET_URL}" -t -c "SELECT COUNT(*) FROM \"Product\";" | tr -d '[:space:]')
ASSET_COUNT=$(psql "${TARGET_URL}" -t -c "SELECT COUNT(*) FROM \"Asset\";" | tr -d '[:space:]')
ENV_COUNT=$(psql "${TARGET_URL}" -t -c "SELECT COUNT(*) FROM \"Environment\";" | tr -d '[:space:]')

echo "  Products:     ${PRODUCT_COUNT}"
echo "  Assets:       ${ASSET_COUNT}"
echo "  Environments: ${ENV_COUNT}"

if [[ "${PRODUCT_COUNT}" -eq 0 ]]; then
  echo "WARNING: Product table is empty — verify this is expected." >&2
fi

echo ""
echo "Restore verification passed."
echo "Drill checklist:"
echo "  [ ] Product, Asset, and Environment counts match the source backup."
echo "  [ ] Default environment exists: SELECT id FROM \"Environment\" WHERE \"isDefault\"=true;"
echo "  [ ] READY assets exist: SELECT COUNT(*) FROM \"Asset\" WHERE status='READY';"
echo "  [ ] Application can connect to this database and /api/health returns ok."
echo "  [ ] Document drill date and result in the restore log."
