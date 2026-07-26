#!/usr/bin/env node
/**
 * retentionCleanup.js — DATA-003 bounded-batch retention cleanup.
 *
 * Categories (see src/lib/retentionService.js for exact windows/queries):
 *   session            — expired or revoked sessions, past grace period
 *   loginAttempt       — old LoginAttempt rows (lockout only reads the last 15m)
 *   auditEvent         — old AuditEvent rows
 *   accountToken       — used or expired email-verification/password-reset tokens
 *   closedAccount      — anonymized ACC-004 closed CUSTOMER accounts, past grace period
 *   previewJob         — terminal (READY/FAILED) AssetPreviewJob bookkeeping rows
 *   softDeletedRecord  — deletedAt-marked Asset/Product/Showroom rows (currently a
 *                        no-op: nothing in the app sets deletedAt yet)
 *
 * Safety: defaults to dry-run, same pattern as cleanup-assets.js.
 *   --execute --confirm-delete are both required to mutate anything.
 *   --execute additionally requires TARGET_ENVIRONMENT=local|staging|production
 *   and refuses to run against a production-looking DATABASE_URL unless
 *   TARGET_ENVIRONMENT=production AND --allow-production-delete
 *   --confirm-production-delete are also passed.
 *
 * Usage:
 *   node scripts/retentionCleanup.js
 *   TARGET_ENVIRONMENT=local node scripts/retentionCleanup.js --execute --confirm-delete
 *   RETENTION_DAYS_AUDIT_EVENT=730 node scripts/retentionCleanup.js
 */
import "dotenv/config";

const EXECUTE = process.argv.includes("--execute");
const CONFIRM_DELETE = process.argv.includes("--confirm-delete");
const ALLOW_PRODUCTION_DELETE = process.argv.includes("--allow-production-delete");
const CONFIRM_PRODUCTION_DELETE = process.argv.includes("--confirm-production-delete");
const TARGET_ENVIRONMENT = process.env.TARGET_ENVIRONMENT ?? "";
const DATABASE_URL = process.env.DATABASE_URL ?? "";

if (EXECUTE && !CONFIRM_DELETE) {
  throw new Error("--execute requires --confirm-delete");
}
if (EXECUTE) {
  if (!["local", "staging", "production"].includes(TARGET_ENVIRONMENT)) {
    throw new Error("--execute requires explicit TARGET_ENVIRONMENT=local, staging, or production");
  }
  if (!DATABASE_URL) throw new Error("--execute requires DATABASE_URL");
  const databaseUrl = new URL(DATABASE_URL);
  const databaseHost = databaseUrl.hostname;
  const productionLikeDatabase = /onrender\.com|(^|[.-])prod([.-]|$)|production/i.test(
    `${databaseHost}${databaseUrl.pathname}`,
  );
  if (productionLikeDatabase && TARGET_ENVIRONMENT !== "production") {
    throw new Error("DATABASE_URL appears production-like but TARGET_ENVIRONMENT is not production");
  }
  if (TARGET_ENVIRONMENT === "local" && !["localhost", "127.0.0.1", "::1"].includes(databaseHost)) {
    throw new Error("Local cleanup refuses a non-local DATABASE_URL");
  }
  if (
    TARGET_ENVIRONMENT === "production" &&
    (!ALLOW_PRODUCTION_DELETE || !CONFIRM_PRODUCTION_DELETE)
  ) {
    throw new Error("Production cleanup requires --allow-production-delete --confirm-production-delete and explicit operator approval");
  }
}

const [{ default: prisma }, { resolveRetentionDays, runRetentionCleanup }] = await Promise.all([
  import("../src/lib/prisma.js"),
  import("../src/lib/retentionService.js"),
]);

const days = resolveRetentionDays();
const dryRun = !EXECUTE;

console.log(`retentionCleanup — ${new Date().toISOString()}`);
console.log(`  Mode    : ${EXECUTE ? "EXECUTE (deleting)" : "DRY RUN (pass --execute --confirm-delete to delete)"}`);
console.log(`  Windows : ${JSON.stringify(days)}`);
console.log();

const results = await runRetentionCleanup({ client: prisma, dryRun, days });

let totalScanned = 0;
let totalActioned = 0;
for (const [category, result] of Object.entries(results)) {
  if (category === "softDeletedRecord") {
    for (const [subCategory, subResult] of Object.entries(result)) {
      logCategory(`softDeletedRecord.${subCategory}`, subResult);
    }
    continue;
  }
  logCategory(category, result);
}

function logCategory(label, result) {
  const verb = dryRun ? "would delete" : "deleted";
  const skippedCount = result.skippedStillReferenced ?? 0;
  const actioned = dryRun ? result.scanned - skippedCount : result.deleted;
  const skipped = skippedCount > 0 ? `, skipped ${skippedCount} (still referenced)` : "";
  totalScanned += result.scanned;
  totalActioned += actioned;
  console.log(`[${label}] scanned ${result.scanned}, ${verb} ${actioned}${skipped}`);
  if (result.sampleIds.length > 0) console.log(`  sample ids: ${result.sampleIds.join(", ")}`);
}

console.log();
console.log(`--- Total scanned: ${totalScanned}  |  Total ${dryRun ? "would delete" : "deleted"}: ${totalActioned} ---`);
if (dryRun && totalActioned > 0) {
  console.log("    Run with --execute --confirm-delete to apply.");
}

await prisma.$disconnect();
