// DATA-003: explicit, bounded-batch retention cleanup for the six record
// categories called out in tasks/production-readiness-spec.md — expired
// sessions, login attempts, audit events, preview jobs/outputs (job
// bookkeeping rows; orphaned preview *assets* are handled separately by
// previewCleanupQuery.js), temporary uploads/captures (already handled by
// avatarService.js's processProfileMediaCleanupBatch — not duplicated
// here), and soft-deleted records.
//
// Each category runs a single bounded batch per call (`take: limit`, never
// an unbounded DELETE) and reports { scanned, deleted, sampleIds } so a
// caller can log dry-run results and metrics before ever mutating data.
// Draining a large backlog means invoking the category repeatedly (e.g. via
// a scheduled job), matching the existing processProfileMediaCleanupBatch
// convention rather than looping unboundedly inside one call.

export const RETENTION_BATCH_LIMIT = 500;

// Retention windows are a deliberate, documented policy choice (see
// tasks/plan.md Phase 6, X5) — not derived from any technical constraint —
// and are overridable per-category via RETENTION_DAYS_<CATEGORY> env vars
// for ops to tune without a code change.
export const DEFAULT_RETENTION_DAYS = Object.freeze({
  session: 30,
  loginAttempt: 90,
  auditEvent: 365,
  accountToken: 30,
  closedAccount: 90,
  softDeletedRecord: 30,
  previewJob: 30,
  assetValidationRun: 30,
});

export function resolveRetentionDays(env = process.env) {
  const resolved = {};
  for (const [category, fallback] of Object.entries(DEFAULT_RETENTION_DAYS)) {
    const envKey = `RETENTION_DAYS_${category.replace(/([A-Z])/g, "_$1").toUpperCase()}`;
    const raw = env[envKey];
    const parsed = raw === undefined ? NaN : Number.parseInt(raw, 10);
    resolved[category] = Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
  }
  return resolved;
}

function cutoffDate(now, days) {
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
}

async function boundedDeleteMany(client, model, where, orderBy, limit, dryRun) {
  const rows = await client[model].findMany({ where, select: { id: true }, orderBy, take: limit });
  const sampleIds = rows.slice(0, 5).map((row) => row.id);
  if (rows.length === 0 || dryRun) {
    return { scanned: rows.length, deleted: 0, sampleIds };
  }
  const result = await client[model].deleteMany({ where: { id: { in: rows.map((row) => row.id) } } });
  return { scanned: rows.length, deleted: result.count, sampleIds };
}

export async function cleanupExpiredSessions({ client, now, days, limit, dryRun }) {
  const cutoff = cutoffDate(now, days);
  const where = {
    OR: [
      { revokedAt: { not: null, lt: cutoff } },
      { revokedAt: null, expiresAt: { lt: cutoff } },
    ],
  };
  return boundedDeleteMany(client, "session", where, [{ expiresAt: "asc" }, { id: "asc" }], limit, dryRun);
}

export async function cleanupStaleLoginAttempts({ client, now, days, limit, dryRun }) {
  const where = { createdAt: { lt: cutoffDate(now, days) } };
  return boundedDeleteMany(client, "loginAttempt", where, [{ createdAt: "asc" }, { id: "asc" }], limit, dryRun);
}

export async function cleanupStaleAuditEvents({ client, now, days, limit, dryRun }) {
  const where = { createdAt: { lt: cutoffDate(now, days) } };
  return boundedDeleteMany(client, "auditEvent", where, [{ createdAt: "asc" }, { id: "asc" }], limit, dryRun);
}

export async function cleanupStaleAccountTokens({ client, now, days, limit, dryRun }) {
  const cutoff = cutoffDate(now, days);
  const where = {
    OR: [
      { usedAt: { not: null, lt: cutoff } },
      { expiresAt: { lt: cutoff } },
    ],
  };
  return boundedDeleteMany(client, "accountToken", where, [{ expiresAt: "asc" }, { id: "asc" }], limit, dryRun);
}

// Hard-deletes the anonymized User row left behind by ACC-004 account
// closure (accountLifecycleService.js), after a grace period. Scoped tight
// on purpose: `accountType: CUSTOMER` + the exact `@closed.invalid`
// anonymization pattern, so this can never match a STAFF account an admin
// merely disabled. `updatedAt` is used as the closure timestamp — there is
// no dedicated `closedAt` column, and closure is the only thing that
// touches a DISABLED+`@closed.invalid` row again after creation. Every
// FK this cascades through (Session, AccountToken, UserProfile,
// ProfileAvatarUpload, favorites, view history, org membership, system
// roles) is `onDelete: Cascade`; AuditEvent keeps its own point-in-time
// actor snapshot columns rather than a live FK, so the audit trail is
// unaffected (see accountLifecycleService.js).
export async function cleanupClosedAccounts({ client, now, days, limit, dryRun }) {
  const where = {
    accountType: "CUSTOMER",
    status: "DISABLED",
    email: { endsWith: "@closed.invalid" },
    updatedAt: { lt: cutoffDate(now, days) },
  };
  return boundedDeleteMany(client, "user", where, [{ updatedAt: "asc" }, { id: "asc" }], limit, dryRun);
}

// Terminal-state (READY/FAILED) AssetPreviewJob bookkeeping rows, aged out.
// Never touches the referenced output Asset — a completed job's output is
// typically still in active use as a thumbnail, and orphaned preview
// *assets* are already cleaned up separately, independent of age, by
// previewCleanupQuery.js's runPreviewCleanup.
export async function cleanupStalePreviewJobs({ client, now, days, limit, dryRun }) {
  const where = {
    status: { in: ["READY", "FAILED"] },
    completedAt: { not: null, lt: cutoffDate(now, days) },
  };
  return boundedDeleteMany(client, "assetPreviewJob", where, [{ completedAt: "asc" }, { id: "asc" }], limit, dryRun);
}

// Validation runs retain a bounded, resumable proof for operators without
// becoming a new source of permanent bookkeeping growth. Results cascade with
// the parent run. Never delete PENDING/RUNNING work, even if it is old.
export async function cleanupStaleAssetValidationRuns({ client, now, days, limit, dryRun }) {
  const where = {
    status: "COMPLETED",
    completedAt: { not: null, lt: cutoffDate(now, days) },
  };
  return boundedDeleteMany(
    client,
    "assetValidationRun",
    where,
    [{ completedAt: "asc" }, { id: "asc" }],
    limit,
    dryRun,
  );
}

// Hard-deletes soft-deleted (`deletedAt` set) Asset/Product/Showroom rows
// past their grace period. Nothing in the current codebase sets
// `deletedAt` yet (it exists only as a read-side filter — see
// authz.js/middleware/authz.js), so this is a no-op today; it exists so a
// future soft-delete write path has a working, tested hard-delete
// counterpart from day one instead of accumulating forever. Assets get an
// extra defense-in-depth reference check (mirrors cleanup-assets.js)
// before hard-delete, in case something is soft-deleted while still
// referenced elsewhere.
export async function cleanupSoftDeletedRecords({ client, now, days, limit, dryRun }) {
  const cutoff = cutoffDate(now, days);
  const [assets, products, showrooms] = await Promise.all([
    cleanupSoftDeletedAssets(client, cutoff, limit, dryRun),
    boundedDeleteMany(client, "product", { deletedAt: { not: null, lt: cutoff } }, [{ deletedAt: "asc" }, { id: "asc" }], limit, dryRun),
    boundedDeleteMany(client, "showroom", { deletedAt: { not: null, lt: cutoff } }, [{ deletedAt: "asc" }, { id: "asc" }], limit, dryRun),
  ]);
  return { assets, products, showrooms };
}

async function cleanupSoftDeletedAssets(client, cutoff, limit, dryRun) {
  const rows = await client.asset.findMany({
    where: { deletedAt: { not: null, lt: cutoff } },
    select: {
      id: true,
      modelProducts: { select: { id: true } },
      productThumbnails: { select: { id: true } },
      hdrEnvironments: { select: { id: true } },
      showroomThumbnails: { select: { id: true } },
      showroomTemplates: { select: { id: true } },
      showroomTemplateThumbnails: { select: { id: true } },
      showroomPlacements: { select: { id: true } },
      previewSourceJobs: { select: { id: true } },
      previewOutputJobs: { select: { id: true } },
    },
    orderBy: [{ deletedAt: "asc" }, { id: "asc" }],
    take: limit,
  });
  const deletable = rows.filter((asset) => [
    asset.modelProducts,
    asset.productThumbnails,
    asset.hdrEnvironments,
    asset.showroomThumbnails,
    asset.showroomTemplates,
    asset.showroomTemplateThumbnails,
    asset.showroomPlacements,
    asset.previewSourceJobs,
    asset.previewOutputJobs,
  ].every((relation) => relation.length === 0));
  const sampleIds = deletable.slice(0, 5).map((row) => row.id);
  const skipped = rows.length - deletable.length;
  if (deletable.length === 0 || dryRun) {
    return { scanned: rows.length, deleted: 0, skippedStillReferenced: skipped, sampleIds };
  }
  const result = await client.asset.deleteMany({ where: { id: { in: deletable.map((row) => row.id) } } });
  return { scanned: rows.length, deleted: result.count, skippedStillReferenced: skipped, sampleIds };
}

const CATEGORY_RUNNERS = {
  session: cleanupExpiredSessions,
  loginAttempt: cleanupStaleLoginAttempts,
  auditEvent: cleanupStaleAuditEvents,
  accountToken: cleanupStaleAccountTokens,
  closedAccount: cleanupClosedAccounts,
  previewJob: cleanupStalePreviewJobs,
  assetValidationRun: cleanupStaleAssetValidationRuns,
  softDeletedRecord: cleanupSoftDeletedRecords,
};

export async function runRetentionCleanup({
  client,
  now = new Date(),
  days = DEFAULT_RETENTION_DAYS,
  limit = RETENTION_BATCH_LIMIT,
  dryRun = true,
}) {
  const results = {};
  for (const [category, runner] of Object.entries(CATEGORY_RUNNERS)) {
    results[category] = await runner({ client, now, days: days[category], limit, dryRun });
  }
  return results;
}
