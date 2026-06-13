# Backup & Restore Runbook

Last audited: 2026-06-13

---

## Overview

The system's persistent state lives in two places:

| Store | Contents | Backup owner |
|---|---|---|
| PostgreSQL (Render) | All relational data: Products, Assets, Environments, Hotspots, TourSteps, colors, materials | Render managed backups + manual pg_dump |
| Cloudflare R2 | Binary asset objects (GLB models, HDR files) | R2 is not replaced by this process — it is durable by design but should be periodically audited |

**The database is the authoritative source of truth.** R2 objects are addressed by their key stored in the `Asset` table. A database restore without matching R2 objects will produce MISSING assets, not broken products (the frontend degrades gracefully on 404).

---

## 1. Database Backup

### Automatic backups (Render)

Render managed PostgreSQL takes automatic daily backups. Verify in the Render dashboard:
- Your PostgreSQL database → Backups tab
- Confirm backups are enabled and the latest backup timestamp is recent

**Action required:** Confirm the backup retention period meets your requirements (Render free tier retains 1 day; paid plans retain longer). Consider upgrading the plan or supplementing with manual pg_dump exports.

### Manual backup with pg_dump

Use `backend/scripts/backup-db.sh` on a machine with PostgreSQL client tools installed:

```bash
# Read DATABASE_URL from environment — never paste it inline
export DATABASE_URL="postgresql://..."   # from Render dashboard

bash backend/scripts/backup-db.sh ./backups
```

Output:
- `./backups/showroom-<TIMESTAMP>.dump` — custom-format pg_dump (compressed)
- `./backups/showroom-<TIMESTAMP>.dump.sha256` — SHA-256 checksum

**Store copies off-site.** Options: upload to a separate R2 bucket, an S3-compatible store, or another cloud. Do not rely solely on a single cloud provider's built-in backup.

### Retention guidance

| Retention | Recommendation |
|---|---|
| Daily | Keep 7 most recent daily dumps |
| Weekly | Keep 4 most recent weekly dumps |
| Monthly | Keep 12 most recent monthly dumps |
| Off-site | At least 1 copy in a separate region/provider |

---

## 2. Verify Restore (Staging / Temporary Database)

Use `backend/scripts/verify-restore.sh` to verify a dump restores cleanly into a staging or temporary database.

**This script refuses to run against production URLs** (patterns: `onrender.com`, `prod`, `production`, `showroom-api-gzdy`).

```bash
# Restore into a local or staging database
bash backend/scripts/verify-restore.sh \
  --dump ./backups/showroom-20260613T120000Z.dump \
  --target-url "postgresql://postgres:postgres@localhost:5432/showroom_restore_test" \
  --confirm-destroy-target showroom_restore_test \
  --checksum
```

The script:
1. Verifies the SHA-256 checksum (if `--checksum` flag is used)
2. Drops and recreates the target schema
3. Restores with `pg_restore`
4. Counts Products, Assets, and Environments
5. Verifies Product/Environment Asset references are not broken
6. If `AuditEvent` exists, verifies its count, required fields, and unique request IDs
7. Prints a drill checklist

### Restore drill checklist

Run a restore drill at minimum quarterly. Record the results.

- [ ] Verify dump file checksum matches `.sha256` file
- [ ] Restore completes without `pg_restore` errors
- [ ] Product count matches expected production count
- [ ] Asset count matches expected production count
- [ ] Default environment exists (`SELECT * FROM "Environment" WHERE "isDefault"=true`)
- [ ] READY asset count matches (`SELECT COUNT(*) FROM "Asset" WHERE status='READY'`)
- [ ] Start backend pointing at restored database and verify `/api/health` returns 200
- [ ] Document drill date, operator, dump file used, and result

---

## 3. Production Restore (Emergency Only)

**This is an emergency-only procedure. Get explicit approval from at least one other operator before proceeding. Production restores cause data loss for all changes made after the backup.**

Do not use the automated scripts for production restore. Follow these steps manually:

### Prerequisites
- A verified backup dump (run verify-restore first if time permits)
- Maintenance mode or traffic cutover to stop writes during restore
- Two operators present (one executes, one verifies)

### Steps

1. **Stop writes to production:**
   - In Render, set a maintenance page or pause the backend service
   - Confirm no Admin UI sessions are active

2. **Create a final backup of current production state** (even if corrupted — for forensics):
   ```bash
   export DATABASE_URL="<PRODUCTION_URL>"
   bash backend/scripts/backup-db.sh ./backups/pre-restore
   ```

3. **Restore from the verified dump:**
   ```bash
   # Using psql directly — NOT the verify-restore script
   psql "${DATABASE_URL}" -c "DROP SCHEMA public CASCADE; CREATE SCHEMA public;"
   pg_restore \
     --no-password --clean --if-exists --no-owner --no-privileges \
     --dbname="${DATABASE_URL}" \
     ./backups/showroom-<TIMESTAMP>.dump
   ```

4. **Run Prisma migrations** (ensure the restore is at the expected schema version):
   ```bash
   cd backend
   DATABASE_URL="<PRODUCTION_URL>" npx prisma migrate deploy
   ```

5. **Verify:**
   ```bash
   curl -s https://showroom-api-gzdy.onrender.com/api/health
   # Expect: { "success": true }
   ```

6. **Re-enable traffic** — remove maintenance mode or restart the backend service.

7. **Post-incident:**
   - Record the incident, root cause, backup used, and data loss window
   - Validate that R2 asset objects still match `Asset` table records
   - Run `POST /api/admin/assets/validate-all` to revalidate asset statuses

---

## 4. R2 Asset Audit

R2 objects are durable by design and do not require a separate backup procedure. However, periodically verify that the `Asset` table and R2 bucket are in sync:

```bash
# Run from backend/ with appropriate env vars
node scripts/verifyR2Assets.js
```

This checks each READY asset in the database against R2 and reports MISSING objects.

If objects are missing, do NOT delete the Asset record immediately — investigate whether the object was accidentally deleted or if the key was changed.
