import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";

process.env.NODE_ENV = "test";

const [{ default: prisma }, { backfillAssetUsageProjection, computeAssetUsageRows, reconcileAssetUsageProjection }] = await Promise.all([
  import("../src/lib/prisma.js"),
  import("../src/lib/assetUsageProjection.js"),
]);

const runId = randomUUID().slice(0, 8);
const assetIds = [];
const productIds = [];
const showroomIds = [];
const presetIds = [];

after(async () => {
  await prisma.assetUsage.deleteMany({ where: { assetId: { in: assetIds } } });
  await prisma.productPreset.deleteMany({ where: { id: { in: presetIds } } });
  await prisma.product.deleteMany({ where: { id: { in: productIds } } });
  await prisma.showroom.deleteMany({ where: { id: { in: showroomIds } } });
  await prisma.asset.deleteMany({ where: { id: { in: assetIds } } });
  await prisma.$disconnect();
});

async function createAsset(suffix, kind = "IMAGE") {
  const asset = await prisma.asset.create({ data: { key: `asset-usage-test/${runId}/${suffix}`, kind } });
  assetIds.push(asset.id);
  return asset;
}

test("computeAssetUsageRows finds every reference type DATA-001 requires: relational, gallery, draft-only thumbnail, hotspot media, preset thumbnail — and nothing for an unreferenced asset", async () => {
  const modelAsset = await createAsset("model.glb", "MODEL");
  const galleryAsset = await createAsset("gallery.png");
  const draftThumbnailAsset = await createAsset("draft-thumb.png");
  const hotspotMediaAsset = await createAsset("hotspot.png");
  const presetThumbnailAsset = await createAsset("preset-thumb.png");
  const showroomThumbnailAsset = await createAsset("showroom-thumb.png");
  const unreferencedAsset = await createAsset("unreferenced.png");

  const product = await prisma.product.create({
    data: {
      id: randomUUID(),
      name: `${runId} usage product`,
      modelUrl: modelAsset.key,
      modelAssetId: modelAsset.id,
    },
  });
  productIds.push(product.id);

  await prisma.productPublishedConfig.create({
    data: {
      id: randomUUID(),
      productId: product.id,
      publishedAt: new Date(),
      configSnapshot: {
        gallery: [{ assetId: galleryAsset.id, key: galleryAsset.key }],
        hotspots: [{ id: "h1", action: { media: { assetKey: hotspotMediaAsset.key, type: "image" } } }],
      },
    },
  });
  await prisma.productDraft.create({
    data: {
      id: randomUUID(),
      productId: product.id,
      revision: 1,
      configSnapshot: { thumbnailAssetId: draftThumbnailAsset.id },
    },
  });

  const preset = await prisma.productPreset.create({
    data: { name: `${runId} usage preset`, category: "test", config: {}, thumbnailAssetId: presetThumbnailAsset.id },
  });
  presetIds.push(preset.id);

  const showroom = await prisma.showroom.create({
    data: { name: `${runId} usage showroom`, thumbnailAssetId: showroomThumbnailAsset.id },
  });
  showroomIds.push(showroom.id);

  const rows = await computeAssetUsageRows(prisma);
  const byAsset = (assetId) => rows.filter((row) => row.assetId === assetId);

  assert.deepEqual(byAsset(modelAsset.id).map((r) => r.refType), ["PRODUCT_MODEL"]);
  assert.deepEqual(byAsset(galleryAsset.id).map((r) => r.refType), ["PRODUCT_GALLERY"]);
  assert.deepEqual(byAsset(draftThumbnailAsset.id).map((r) => r.refType), ["PRODUCT_THUMBNAIL"]);
  assert.deepEqual(byAsset(hotspotMediaAsset.id).map((r) => r.refType), ["PRODUCT_HOTSPOT_MEDIA"]);
  assert.deepEqual(byAsset(presetThumbnailAsset.id).map((r) => r.refType), ["PRODUCT_PRESET_THUMBNAIL"]);
  assert.deepEqual(byAsset(showroomThumbnailAsset.id).map((r) => r.refType), ["SHOWROOM_THUMBNAIL"]);
  assert.deepEqual(byAsset(unreferencedAsset.id), []);
});

test("backfillAssetUsageProjection: dry-run inserts nothing; apply is idempotent (second pass inserts 0)", async () => {
  const asset = await createAsset("backfill.glb", "MODEL");
  const product = await prisma.product.create({
    data: { id: randomUUID(), name: `${runId} backfill product`, modelUrl: asset.key, modelAssetId: asset.id },
  });
  productIds.push(product.id);

  const dry = await backfillAssetUsageProjection({ client: prisma, dryRun: true });
  assert.equal(dry.inserted, 0);
  assert.equal(await prisma.assetUsage.count({ where: { assetId: asset.id } }), 0);

  const applied = await backfillAssetUsageProjection({ client: prisma, dryRun: false });
  assert.ok(applied.inserted >= 1);
  const stored = await prisma.assetUsage.findMany({ where: { assetId: asset.id } });
  assert.equal(stored.length, 1);
  assert.equal(stored[0].refType, "PRODUCT_MODEL");
  assert.equal(stored[0].refId, product.id);

  const secondPass = await backfillAssetUsageProjection({ client: prisma, dryRun: false });
  assert.equal(
    (await prisma.assetUsage.findMany({ where: { assetId: asset.id } })).length,
    1,
    "a second backfill pass must not create a duplicate row",
  );
  void secondPass;
});

test("reconcileAssetUsageProjection reports missing and stale rows without mutating unless repair:true", async () => {
  const staleAsset = await createAsset("stale.glb", "MODEL");
  const missingAsset = await createAsset("missing.glb", "MODEL");

  const staleProduct = await prisma.product.create({
    data: { id: randomUUID(), name: `${runId} stale-source product`, modelUrl: staleAsset.key, modelAssetId: staleAsset.id },
  });
  productIds.push(staleProduct.id);
  await backfillAssetUsageProjection({ client: prisma, dryRun: false });

  // Remove the live reference without touching the projection — this is
  // exactly the drift reconciliation exists to detect (e.g. the product
  // was later deleted or edited to drop the reference).
  await prisma.product.delete({ where: { id: staleProduct.id } });
  productIds.splice(productIds.indexOf(staleProduct.id), 1);

  // Create a brand new live reference that has never been backfilled.
  const missingProduct = await prisma.product.create({
    data: { id: randomUUID(), name: `${runId} missing-source product`, modelUrl: missingAsset.key, modelAssetId: missingAsset.id },
  });
  productIds.push(missingProduct.id);

  const report = await reconcileAssetUsageProjection({ client: prisma, repair: false });
  assert.ok(report.stale.some((row) => row.assetId === staleAsset.id && row.refType === "PRODUCT_MODEL"));
  assert.ok(report.missing.some((row) => row.assetId === missingAsset.id && row.refType === "PRODUCT_MODEL"));
  // Read-only: neither side of the drift is mutated yet.
  assert.equal(await prisma.assetUsage.count({ where: { assetId: staleAsset.id } }), 1);
  assert.equal(await prisma.assetUsage.count({ where: { assetId: missingAsset.id } }), 0);

  const repaired = await reconcileAssetUsageProjection({ client: prisma, repair: true });
  assert.ok(repaired.repaired);
  assert.equal(await prisma.assetUsage.count({ where: { assetId: staleAsset.id } }), 0, "stale row must be removed after repair");
  assert.equal(await prisma.assetUsage.count({ where: { assetId: missingAsset.id } }), 1, "missing row must be inserted after repair");

  const clean = await reconcileAssetUsageProjection({ client: prisma, repair: false });
  assert.equal(clean.stale.filter((row) => row.assetId === staleAsset.id).length, 0);
  assert.equal(clean.missing.filter((row) => row.assetId === missingAsset.id).length, 0);
});
