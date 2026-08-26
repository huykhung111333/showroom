import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { PRODUCT_CONFIG_SCHEMA_VERSION, SHOWROOM_CONFIG_SCHEMA_VERSION } from "../src/lib/configSnapshotVersioning.js";

process.env.NODE_ENV = "test";

const [{ default: prisma }, { runConfigSnapshotBackfill }] = await Promise.all([
  import("../src/lib/prisma.js"),
  import("../src/lib/configSnapshotBackfill.js"),
]);

const productIds = [];
const showroomIds = [];

after(async () => {
  await prisma.productDraft.deleteMany({ where: { productId: { in: productIds } } });
  await prisma.productPublishedConfig.deleteMany({ where: { productId: { in: productIds } } });
  await prisma.product.deleteMany({ where: { id: { in: productIds } } });
  await prisma.showroomDraft.deleteMany({ where: { showroomId: { in: showroomIds } } });
  await prisma.showroomPublishedConfig.deleteMany({ where: { showroomId: { in: showroomIds } } });
  await prisma.showroom.deleteMany({ where: { id: { in: showroomIds } } });
  await prisma.$disconnect();
});

// Writes a raw, unversioned configSnapshot directly (bypassing
// productDraftService.js/showroomService.js's write-time stamping), to
// simulate a row that predates configSnapshotVersioning.js — exactly what
// the backfill exists to converge.
async function createLegacyProductDraft(name) {
  const product = await prisma.product.create({ data: { id: randomUUID(), name, modelUrl: "legacy.glb" } });
  productIds.push(product.id);
  const draft = await prisma.productDraft.create({
    data: { id: randomUUID(), productId: product.id, configSnapshot: { name, legacyField: "kept" }, revision: 1 },
  });
  return { product, draft };
}

async function createLegacyShowroomDraft(name) {
  const showroom = await prisma.showroom.create({ data: { name } });
  showroomIds.push(showroom.id);
  const draft = await prisma.showroomDraft.create({
    data: { id: randomUUID(), showroomId: showroom.id, configSnapshot: { name, legacyField: "kept" } },
  });
  return { showroom, draft };
}

async function createV2ShowroomDraft(name) {
  const showroom = await prisma.showroom.create({ data: { name } });
  showroomIds.push(showroom.id);
  const draft = await prisma.showroomDraft.create({
    data: {
      id: randomUUID(),
      showroomId: showroom.id,
      configSnapshot: { name, schemaVersion: 2, lightingConfig: { renderProfile: "studio-v2" } },
    },
  });
  return { showroom, draft };
}

test("write-time stamping: a fresh product draft carries the current schemaVersion without a backfill", async () => {
  const [{ upsertDraft }] = await Promise.all([import("../src/lib/productDraftService.js")]);
  const product = await prisma.product.create({ data: { id: randomUUID(), name: "Fresh Draft Product", modelUrl: "x.glb" } });
  productIds.push(product.id);
  const draft = await upsertDraft(product.id, { name: "Fresh Draft Product" });
  assert.equal(draft.configSnapshot.schemaVersion, PRODUCT_CONFIG_SCHEMA_VERSION);
});

test("write-time stamping: a fresh showroom draft carries the current schemaVersion without a backfill", async () => {
  const [{ createShowroomDraft }] = await Promise.all([import("../src/lib/showroomService.js")]);
  const showroom = await prisma.showroom.create({ data: { name: "Fresh Draft Showroom" } });
  showroomIds.push(showroom.id);
  const draft = await createShowroomDraft(showroom.id, {});
  assert.equal(draft.configSnapshot.schemaVersion, SHOWROOM_CONFIG_SCHEMA_VERSION);
});

test("runConfigSnapshotBackfill: dry-run reports without mutating; apply stamps legacy rows and preserves every field", async () => {
  const { draft: legacyProductDraft } = await createLegacyProductDraft(`${randomUUID()} legacy product`);
  const { draft: legacyShowroomDraft } = await createLegacyShowroomDraft(`${randomUUID()} legacy showroom`);
  const { draft: v2ShowroomDraft } = await createV2ShowroomDraft(`${randomUUID()} v2 showroom`);

  const dry = await runConfigSnapshotBackfill({ client: prisma, dryRun: true });
  assert.ok(dry.ProductDraft.scanned >= 1);
  assert.equal(dry.ProductDraft.migrated, 0);
  assert.ok(dry.ShowroomDraft.scanned >= 1);
  assert.equal(dry.ShowroomDraft.migrated, 0);

  const stillUnversioned = await prisma.productDraft.findUnique({ where: { id: legacyProductDraft.id } });
  assert.equal(stillUnversioned.configSnapshot.schemaVersion, undefined, "dry-run must not mutate anything");

  const applied = await runConfigSnapshotBackfill({ client: prisma, dryRun: false });
  assert.ok(applied.ProductDraft.migrated >= 1);
  assert.ok(applied.ShowroomDraft.migrated >= 1);

  const migratedProductDraft = await prisma.productDraft.findUnique({ where: { id: legacyProductDraft.id } });
  assert.equal(migratedProductDraft.configSnapshot.schemaVersion, PRODUCT_CONFIG_SCHEMA_VERSION);
  assert.equal(migratedProductDraft.configSnapshot.legacyField, "kept", "backfill must not drop existing fields");

  const migratedShowroomDraft = await prisma.showroomDraft.findUnique({ where: { id: legacyShowroomDraft.id } });
  assert.equal(migratedShowroomDraft.configSnapshot.schemaVersion, SHOWROOM_CONFIG_SCHEMA_VERSION);
  assert.equal(migratedShowroomDraft.configSnapshot.legacyField, "kept");
  const migratedV2ShowroomDraft = await prisma.showroomDraft.findUnique({ where: { id: v2ShowroomDraft.id } });
  assert.equal(migratedV2ShowroomDraft.configSnapshot.schemaVersion, SHOWROOM_CONFIG_SCHEMA_VERSION);
  assert.deepEqual(migratedV2ShowroomDraft.configSnapshot.lightingConfig.localLights, []);

  // Idempotent at the table level: a second apply run finds nothing left for
  // these specific rows (they're no longer unversioned).
  const secondPass = await runConfigSnapshotBackfill({ client: prisma, dryRun: false });
  const stillLegacyProduct = await prisma.productDraft.findUnique({ where: { id: legacyProductDraft.id } });
  assert.equal(
    stillLegacyProduct.configSnapshot.schemaVersion,
    PRODUCT_CONFIG_SCHEMA_VERSION,
    "already-migrated row must be unaffected by a second pass",
  );
  void secondPass;
});
