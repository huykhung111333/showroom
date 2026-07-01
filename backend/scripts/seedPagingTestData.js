#!/usr/bin/env node
/**
 * Seed test records for pagination testing on every admin list screen.
 *
 * Records are identifiable by the "[TEST]" prefix in their names.
 * They are placed BELOW real records by using very old timestamps:
 *   - Products / Assets / Audit  → createdAt = 2020-01-01  (screens sort by createdAt desc)
 *   - Showrooms                  → updatedAt = 2020-01-01  (sorted by updatedAt desc, requires raw SQL)
 *   - Environments               → name prefixed "zzz-"    (sorted by name asc — no date needed)
 *
 * Usage:
 *   node scripts/seedPagingTestData.js          # create test records
 *   node scripts/seedPagingTestData.js --clean  # delete all [TEST] records
 */

import "dotenv/config";

const { default: prisma } = await import("../src/lib/prisma.js");

const OLD_DATE = new Date("2020-01-01T00:00:00.000Z");
const COUNT = 25; // enough for 2 pages at page-size 20

const isClean = process.argv.includes("--clean");

// ── helpers ────────────────────────────────────────────────────────────────

function pad(n) {
  return String(n).padStart(3, "0");
}

function productId(n)     { return `test-product-${pad(n)}`; }
function environmentId(n) { return `test-env-${pad(n)}`; }
function assetKey(n)      { return `models/zzz-test-asset-${pad(n)}.glb`; }
function auditRequestId(n){ return `test-data-request-${pad(n)}`; }

// ── clean mode ─────────────────────────────────────────────────────────────

if (isClean) {
  console.log("Deleting all [TEST] records...");

  const [
    products,
    showrooms,
    environments,
    assets,
    auditEvents,
  ] = await Promise.all([
    prisma.product.deleteMany({
      where: { id: { startsWith: "test-product-" } },
    }),
    prisma.showroom.deleteMany({
      where: { name: { startsWith: "[TEST] Showroom" } },
    }),
    prisma.environment.deleteMany({
      where: { id: { startsWith: "test-env-" } },
    }),
    prisma.asset.deleteMany({
      where: { key: { startsWith: "models/zzz-test-asset-" } },
    }),
    prisma.auditEvent.deleteMany({
      where: { requestId: { startsWith: "test-data-request-" } },
    }),
  ]);

  console.log(`Deleted: ${products.count} products, ${showrooms.count} showrooms, ` +
    `${environments.count} environments, ${assets.count} assets, ${auditEvents.count} audit events.`);
  await prisma.$disconnect();
  process.exit(0);
}

// ── seed mode ──────────────────────────────────────────────────────────────

console.log(`Seeding ${COUNT} test records per screen...\n`);

// ── 1. Products ────────────────────────────────────────────────────────────
// Sorted by createdAt desc on server → set createdAt = 2020 so they sink below
// real records (which were created more recently).

const existingProductIds = new Set(
  (await prisma.product.findMany({
    where: { id: { startsWith: "test-product-" } },
    select: { id: true },
  })).map((p) => p.id),
);

let productsCreated = 0;
for (let i = 1; i <= COUNT; i++) {
  const id = productId(i);
  if (existingProductIds.has(id)) continue;
  await prisma.product.create({
    data: {
      id,
      name:      `[TEST] Product ${pad(i)}`,
      modelUrl:  "",
      status:    "DRAFT",
      createdAt: OLD_DATE,
    },
  });
  productsCreated++;
}
console.log(`Products:     ${productsCreated} created  (${COUNT - productsCreated} already existed)`);

// ── 2. Showrooms ───────────────────────────────────────────────────────────
// Sorted by updatedAt desc → must set updatedAt via raw SQL after insert
// (Prisma's @updatedAt cannot be set through the client).
// Status ARCHIVED keeps them out of active workflows.

const existingShowroomNames = new Set(
  (await prisma.showroom.findMany({
    where: { name: { startsWith: "[TEST] Showroom" } },
    select: { name: true },
  })).map((s) => s.name),
);

const newShowroomIds = [];
for (let i = 1; i <= COUNT; i++) {
  const name = `[TEST] Showroom ${pad(i)}`;
  if (existingShowroomNames.has(name)) continue;
  const showroom = await prisma.showroom.create({
    data: { name, status: "ARCHIVED" },
  });
  newShowroomIds.push(showroom.id);
}

if (newShowroomIds.length > 0) {
  // updatedAt is @updatedAt — bypass Prisma client with raw SQL
  await prisma.$executeRaw`
    UPDATE "Showroom"
    SET   "updatedAt" = ${OLD_DATE}
    WHERE id = ANY(${newShowroomIds}::text[])
  `;
}
const showroomsSkipped = COUNT - newShowroomIds.length;
console.log(`Showrooms:    ${newShowroomIds.length} created  (${showroomsSkipped} already existed)`);

// ── 3. Environments ────────────────────────────────────────────────────────
// Sorted by name asc (after isDefault desc) → "zzz-" prefix sinks them to
// the bottom without any date manipulation.
// Status DRAFT keeps them out of the default PUBLIC filter.

const existingEnvIds = new Set(
  (await prisma.environment.findMany({
    where: { id: { startsWith: "test-env-" } },
    select: { id: true },
  })).map((e) => e.id),
);

let envsCreated = 0;
for (let i = 1; i <= COUNT; i++) {
  const id = environmentId(i);
  if (existingEnvIds.has(id)) continue;
  await prisma.environment.create({
    data: {
      id,
      name:   `zzz [TEST] Environment ${pad(i)}`,
      hdrUrl: `hdr/zzz-test-env-${pad(i)}.hdr`,
      status: "DRAFT",
    },
  });
  envsCreated++;
}
console.log(`Environments: ${envsCreated} created  (${COUNT - envsCreated} already existed)`);

// ── 4. Assets ──────────────────────────────────────────────────────────────
// Default order = server createdAt desc → set createdAt = 2020.
// Key prefix "models/zzz-..." also sinks them alphabetically in any name sort.
// Status MISSING (no real file) makes it obvious these are test records.

const existingAssetKeys = new Set(
  (await prisma.asset.findMany({
    where: { key: { startsWith: "models/zzz-test-asset-" } },
    select: { key: true },
  })).map((a) => a.key),
);

let assetsCreated = 0;
for (let i = 1; i <= COUNT; i++) {
  const key = assetKey(i);
  if (existingAssetKeys.has(key)) continue;
  await prisma.asset.create({
    data: {
      key,
      kind:      "MODEL",
      status:    "MISSING",
      metadata:  { name: `[TEST] Asset ${pad(i)}` },
      createdAt: OLD_DATE,
    },
  });
  assetsCreated++;
}
console.log(`Assets:       ${assetsCreated} created  (${COUNT - assetsCreated} already existed)`);

// ── 5. Audit Log ───────────────────────────────────────────────────────────
// Sorted by createdAt desc → set createdAt = 2020 so test events sink to the
// bottom behind all real events.
// Use COUNT * 2 = 50 records so that even with the default page of 100 the
// test records don't crowd out real events at the top.

const AUDIT_COUNT = COUNT * 2; // 50 events
const existingRequestIds = new Set(
  (await prisma.auditEvent.findMany({
    where: { requestId: { startsWith: "test-data-request-" } },
    select: { requestId: true },
  })).map((e) => e.requestId),
);

const SAMPLE_ACTIONS = [
  "upload.create", "upload.complete", "asset.delete", "product.publish",
  "product.archive", "showroom.save", "showroom.publish", "environment.default-change",
];

let auditCreated = 0;
for (let i = 1; i <= AUDIT_COUNT; i++) {
  const requestId = auditRequestId(i);
  if (existingRequestIds.has(requestId)) continue;
  const action = SAMPLE_ACTIONS[i % SAMPLE_ACTIONS.length];
  const targetType = action.startsWith("product") ? "Product"
    : action.startsWith("asset") || action.startsWith("upload") ? "Asset"
    : action.startsWith("showroom") ? "Showroom"
    : "Environment";
  await prisma.auditEvent.create({
    data: {
      action,
      targetType,
      targetId:  `test-target-${pad(i)}`,
      actor:     "test-data-seed-script",
      success:   true,
      requestId,
      metadata:  { note: "[TEST] seeded for pagination testing" },
      createdAt: OLD_DATE,
    },
  });
  auditCreated++;
}
console.log(`Audit events: ${auditCreated} created  (${AUDIT_COUNT - auditCreated} already existed)`);

// ── summary ────────────────────────────────────────────────────────────────

console.log(`
Done. Records are identifiable by:
  • Products     → id starts with "test-product-",  status DRAFT
  • Showrooms    → name starts with "[TEST] Showroom", status ARCHIVED
  • Environments → id starts with "test-env-", name starts with "zzz [TEST]", status DRAFT
  • Assets       → key starts with "models/zzz-test-asset-", status MISSING
  • Audit events → actor = "test-data-seed-script"

To remove all test data:
  node scripts/seedPagingTestData.js --clean
`);

await prisma.$disconnect();
