#!/usr/bin/env node
/**
 * cleanup-assets.js — Identify and remove orphaned, stale, or broken assets.
 *
 * Categories:
 *   PENDING (stale)    — uploads that never completed, older than --pending-ttl hours
 *   INVALID / MISSING  — validation failures not referenced by any Product or Environment
 *   READY (orphaned)   — unreferenced READY assets; only with --include-ready
 *
 * Safety:
 *   - Defaults to dry-run. Deletion requires --execute --confirm-delete.
 *   - Never deletes assets that are referenced by a Product (modelAsset) or
 *     Environment (hdrAsset) — even in --execute mode.
 *   - Skips READY assets in canonical production key prefixes unless
 *     --include-canonical is also passed.
 *
 * Usage:
 *   node scripts/cleanup-assets.js
 *   TARGET_ENVIRONMENT=local node scripts/cleanup-assets.js --execute --confirm-delete
 *   TARGET_ENVIRONMENT=staging node scripts/cleanup-assets.js --include-ready --execute --confirm-delete
 *   node scripts/cleanup-assets.js --pending-ttl 48
 *
 * Environment:
 *   DATABASE_URL — required (Prisma picks it up automatically)
 */

const EXECUTE        = process.argv.includes("--execute");
const INCLUDE_READY  = process.argv.includes("--include-ready");
const INCLUDE_CANON  = process.argv.includes("--include-canonical");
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

const ttlArgIdx = process.argv.indexOf("--pending-ttl");
const PENDING_TTL_HOURS = ttlArgIdx >= 0
  ? (Number(process.argv[ttlArgIdx + 1]) || 24)
  : 24;

// Keys under these prefixes are treated as production-canonical and are
// protected even when --include-ready is set (unless --include-canonical).
const CANONICAL_PREFIXES = [
  "public/products/",
  "environments/",
  "models/",
];

function isCanonical(key) {
  return CANONICAL_PREFIXES.some((p) => key.startsWith(p));
}

// Mirrors every onDelete: Restrict relation from Asset in schema.prisma
// (modelProducts, hdrEnvironments, showroomPlacements, showroomTemplates) —
// deleting an asset still referenced by any of these fails at the DB level,
// so this must stay in sync with the schema's Restrict set.
function isReferenced(asset) {
  return asset.modelProducts.length > 0
    || asset.hdrEnvironments.length > 0
    || asset.showroomPlacements.length > 0
    || asset.showroomTemplates.length > 0;
}

const [{ default: prisma }, { storageProvider }] = await Promise.all([
  import("../src/lib/prisma.js"),
  import("../src/lib/storageProvider.js"),
]);

console.log(`cleanup-assets — ${new Date().toISOString()}`);
console.log(`  Mode           : ${EXECUTE ? "EXECUTE (deleting)" : "DRY RUN (pass --execute --confirm-delete to delete)"}`);
console.log(`  PENDING TTL    : ${PENDING_TTL_HOURS}h`);
console.log(`  Include READY  : ${INCLUDE_READY}`);
console.log(`  Include canonical: ${INCLUDE_CANON}`);
console.log();

let totalDeleted = 0;
let totalSkipped = 0;
let totalWouldDelete = 0;

async function processAsset(asset, reason) {
  if (EXECUTE) {
    try {
      await storageProvider.deleteObject(asset.key);
    } catch {
      // Object may already be gone from storage; continue with DB cleanup
    }
    await prisma.asset.delete({ where: { id: asset.id } });
    totalDeleted++;
    console.log(`  [deleted]   ${asset.key}  (${reason})`);
  } else {
    totalWouldDelete++;
    console.log(`  [would-del] ${asset.key}  (${reason})`);
  }
}

// ── 1. Stale PENDING uploads ──────────────────────────────────────────────────

const pendingCutoff = new Date(Date.now() - PENDING_TTL_HOURS * 3_600_000);
const stalePending = await prisma.asset.findMany({
  where: { status: "PENDING", createdAt: { lt: pendingCutoff } },
  include: {
    modelProducts: { select: { id: true } },
    hdrEnvironments: { select: { id: true } },
    showroomPlacements: { select: { id: true } },
    showroomTemplates: { select: { id: true } },
  },
  orderBy: { createdAt: "asc" },
});

console.log(`[stale PENDING >  ${PENDING_TTL_HOURS}h]  ${stalePending.length} found`);
for (const asset of stalePending) {
  if (isReferenced(asset)) {
    totalSkipped++;
    console.log(`  [skip-ref]  ${asset.key}`);
    continue;
  }
  await processAsset(asset, `PENDING >${PENDING_TTL_HOURS}h`);
}

// ── 2. Unreferenced INVALID / MISSING ────────────────────────────────────────

const brokenAssets = await prisma.asset.findMany({
  where: { status: { in: ["INVALID", "MISSING"] } },
  include: {
    modelProducts: { select: { id: true } },
    hdrEnvironments: { select: { id: true } },
    showroomPlacements: { select: { id: true } },
    showroomTemplates: { select: { id: true } },
  },
  orderBy: { updatedAt: "asc" },
});

console.log(`\n[INVALID / MISSING]  ${brokenAssets.length} found`);
for (const asset of brokenAssets) {
  if (isReferenced(asset)) {
    totalSkipped++;
    console.log(`  [skip-ref]  ${asset.key}  (${asset.status}, referenced — cannot delete)`);
    continue;
  }
  await processAsset(asset, asset.status);
}

// ── 3. Orphaned READY (opt-in) ────────────────────────────────────────────────

if (INCLUDE_READY) {
  const readyAssets = await prisma.asset.findMany({
    where: { status: "READY" },
    include: {
      modelProducts: { select: { id: true } },
      hdrEnvironments: { select: { id: true } },
      showroomPlacements: { select: { id: true } },
      showroomTemplates: { select: { id: true } },
    },
    orderBy: { updatedAt: "asc" },
  });

  const orphaned = readyAssets.filter((a) => !isReferenced(a));

  console.log(`\n[orphaned READY]  ${orphaned.length} of ${readyAssets.length} READY assets unreferenced`);
  for (const asset of orphaned) {
    if (!INCLUDE_CANON && isCanonical(asset.key)) {
      totalSkipped++;
      console.log(`  [skip-canon] ${asset.key}`);
      continue;
    }
    await processAsset(asset, "READY but unreferenced");
  }
} else {
  console.log("\n[orphaned READY]  skipped (pass --include-ready to include)");
}

// ── Summary ───────────────────────────────────────────────────────────────────

console.log();
if (EXECUTE) {
  console.log(`--- Deleted: ${totalDeleted}  |  Skipped (referenced): ${totalSkipped} ---`);
} else {
  console.log(`--- Would delete: ${totalWouldDelete}  |  Skipped (referenced): ${totalSkipped} ---`);
  if (totalWouldDelete > 0) {
    console.log("    Run with --execute --confirm-delete to apply.");
  }
}

await prisma.$disconnect();
