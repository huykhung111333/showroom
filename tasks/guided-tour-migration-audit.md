# Guided Tour Migration Audit

Last updated: 2026-07-12.

## Command

The audit is read-only and requires an explicit target:

```powershell
cd backend
npm run tour:migration:audit -- --environment local
npm run tour:migration:audit -- --environment staging
```

Production additionally requires an explicit read acknowledgement:

```powershell
npm run tour:migration:audit -- --environment production --allow-production-read
```

The report contains product IDs, snapshot source, counts, technical IDs, and
blocker codes only. It intentionally does not emit titles, descriptions, rich
content, asset URLs, or complete config snapshots.

## Local result

Executed 2026-07-12 against the configured local database:

| Metric | Count |
| --- | ---: |
| Snapshots | 16 |
| Class A | 0 |
| Class B | 0 |
| Class C | 2 |
| Class D | 0 |
| Class E | 14 |
| Hotspot tour-step references | 0 |
| Dangling hotspot tour-step references | 0 |

Both class-C snapshots belong to product
`eea5ae19-055d-4f61-8dee-1daec9c6ee60` (draft and published). Each contains
one camera-only step and no hotspot. Automatic migration is therefore blocked
for this product until the operator creates a real hotspot or explicitly
approves discarding the step.

Staging and production have not been audited from this workspace. Their counts
must not be inferred from the local result.

## Backup and restore gate

Before applying any future migration:

1. Run `backend/scripts/backup-db.sh` with the target environment's
   `DATABASE_URL`; retain the timestamped dump outside the deployment runtime.
2. Record the current published config snapshot/version for every selected
   product.
3. Restore the dump into a disposable database using
   `backend/scripts/verify-restore.sh` and verify the expected products,
   `ProductDraft`, `ProductPublishedConfig`, `Hotspot`, and `TourStep` rows.
4. Run this audit against the restored database and reconcile its summary with
   the pre-backup report.
5. Do not run an apply command unless the restore drill and reconciliation both
   pass.

Phase 0 remains at its human-review checkpoint until the local findings and the
required target-environment audit are approved.
