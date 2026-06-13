#!/usr/bin/env bash
# verify-restore.sh — Restore a pg_dump into a TEMPORARY database and verify it.
#
# Usage:
#   bash scripts/verify-restore.sh --dump <PATH> --target-url <PG_URL> --confirm-destroy-target <DB_NAME> [--checksum]
#
# This script REFUSES to run against any URL that matches known production patterns.
# To restore to production, do NOT use this script — follow the runbook manually
# with explicit operator approval at each step.
#
# Options:
#   --dump <PATH>          Path to the .dump file created by backup-db.sh
#   --target-url <PG_URL>  Connection URL for the TARGET (staging/temp) database
#   --checksum             Verify SHA-256 checksum before restoring (requires .sha256 file)
#   --confirm-destroy-target <DB_NAME>  Must exactly match the connected target database

set -euo pipefail

DUMP_FILE=""
TARGET_URL=""
VERIFY_CHECKSUM=false
CONFIRMED_DATABASE=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --dump)       DUMP_FILE="$2";    shift 2 ;;
    --target-url) TARGET_URL="$2";  shift 2 ;;
    --checksum)   VERIFY_CHECKSUM=true; shift ;;
    --confirm-destroy-target) CONFIRMED_DATABASE="$2"; shift 2 ;;
    *) echo "Unknown option: $1" >&2; exit 1 ;;
  esac
done

if [[ -z "${DUMP_FILE}" || -z "${TARGET_URL}" ]]; then
  echo "Usage: bash verify-restore.sh --dump <PATH> --target-url <PG_URL> --confirm-destroy-target <DB_NAME> [--checksum]" >&2
  exit 1
fi
if [[ -z "${CONFIRMED_DATABASE}" ]]; then
  echo "ERROR: --confirm-destroy-target <DB_NAME> is required because this drill drops the target public schema." >&2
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

ACTUAL_DATABASE=$(psql "${TARGET_URL}" -Atqc "SELECT current_database();")
if [[ -z "${ACTUAL_DATABASE}" || "${ACTUAL_DATABASE}" != "${CONFIRMED_DATABASE}" ]]; then
  echo "ERROR: Confirmed database name does not exactly match the connected target." >&2
  exit 1
fi
for PATTERN in "${PRODUCTION_PATTERNS[@]}"; do
  if echo "${ACTUAL_DATABASE}" | grep -qi "${PATTERN}"; then
    echo "ERROR: Connected database appears to be PRODUCTION (matched: ${PATTERN})." >&2
    exit 1
  fi
done

if [[ ! -f "${DUMP_FILE}" ]]; then
  echo "ERROR: Dump file not found: ${DUMP_FILE}" >&2
  exit 1
fi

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
BROKEN_PRODUCT_REFS=$(psql "${TARGET_URL}" -t -c "SELECT COUNT(*) FROM \"Product\" p LEFT JOIN \"Asset\" a ON a.id=p.\"modelAssetId\" WHERE p.\"modelAssetId\" IS NOT NULL AND a.id IS NULL;" | tr -d '[:space:]')
BROKEN_ENV_REFS=$(psql "${TARGET_URL}" -t -c "SELECT COUNT(*) FROM \"Environment\" e LEFT JOIN \"Asset\" a ON a.id=e.\"hdrAssetId\" WHERE e.\"hdrAssetId\" IS NOT NULL AND a.id IS NULL;" | tr -d '[:space:]')
AUDIT_TABLE_EXISTS=$(psql "${TARGET_URL}" -Atqc "SELECT to_regclass('\"AuditEvent\"') IS NOT NULL;")

echo "  Products:     ${PRODUCT_COUNT}"
echo "  Assets:       ${ASSET_COUNT}"
echo "  Environments: ${ENV_COUNT}"
echo "  Broken Product asset refs: ${BROKEN_PRODUCT_REFS}"
echo "  Broken Environment asset refs: ${BROKEN_ENV_REFS}"

if [[ "${AUDIT_TABLE_EXISTS}" == "t" ]]; then
  AUDIT_COUNT=$(psql "${TARGET_URL}" -t -c "SELECT COUNT(*) FROM \"AuditEvent\";" | tr -d '[:space:]')
  INVALID_AUDIT_COUNT=$(psql "${TARGET_URL}" -t -c "SELECT COUNT(*) FROM \"AuditEvent\" WHERE action='' OR \"targetType\"='' OR actor='' OR \"requestId\"='' OR \"createdAt\" IS NULL;" | tr -d '[:space:]')
  DUPLICATE_AUDIT_REQUESTS=$(psql "${TARGET_URL}" -t -c "SELECT COUNT(*) FROM (SELECT \"requestId\" FROM \"AuditEvent\" GROUP BY \"requestId\" HAVING COUNT(*) > 1) duplicates;" | tr -d '[:space:]')
  echo "  Audit events: ${AUDIT_COUNT}"
  echo "  Invalid Audit events: ${INVALID_AUDIT_COUNT}"
  echo "  Duplicate Audit request IDs: ${DUPLICATE_AUDIT_REQUESTS}"
  if [[ "${INVALID_AUDIT_COUNT}" -ne 0 || "${DUPLICATE_AUDIT_REQUESTS}" -ne 0 ]]; then
    echo "ERROR: Restored database contains invalid AuditEvent records." >&2
    exit 1
  fi
else
  echo "  Audit events: not present (backup predates AuditEvent migration)"
fi

if [[ "${PRODUCT_COUNT}" -eq 0 ]]; then
  echo "WARNING: Product table is empty — verify this is expected." >&2
fi
if [[ "${BROKEN_PRODUCT_REFS}" -ne 0 || "${BROKEN_ENV_REFS}" -ne 0 ]]; then
  echo "ERROR: Restored database contains broken Asset references." >&2
  exit 1
fi

echo ""
echo "Restore verification passed."
echo "Drill checklist:"
echo "  [ ] Product, Asset, and Environment counts match the source backup."
echo "  [ ] Default environment exists: SELECT id FROM \"Environment\" WHERE \"isDefault\"=true;"
echo "  [ ] READY assets exist: SELECT COUNT(*) FROM \"Asset\" WHERE status='READY';"
echo "  [ ] Application can connect to this database and /api/health returns ok."
echo "  [ ] Document drill date and result in the restore log."
