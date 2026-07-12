import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

import prisma from "../src/lib/prisma.js";
import { computeAssetPurposeTagBackfill } from "../src/lib/assetPurposeTagBackfill.js";

// Regression test: draft/published configSnapshot JSON can reference an
// assetId that was later hard-deleted without the JSON being cleaned up.
// AssetTag.assetId has a real FK, so computing candidates must drop these
// rather than let applyAssetPurposeTagBackfill's createMany fail outright.
test("computeAssetPurposeTagBackfill skips stale assetId references instead of crashing", async () => {
  const suffix = randomUUID().slice(0, 8);
  const productId = `backfill-stale-${suffix}`;
  const modelAsset = await prisma.asset.create({
    data: { key: `models/${productId}.glb`, kind: "MODEL", status: "READY" },
  });
  const liveGalleryAsset = await prisma.asset.create({
    data: { key: `images/${productId}-live.png`, kind: "IMAGE", status: "READY" },
  });
  const staleAssetId = `nonexistent-${randomUUID()}`;

  try {
    await prisma.product.create({
      data: {
        id: productId,
        name: "Backfill Stale Ref Product",
        modelUrl: modelAsset.key,
        modelAssetId: modelAsset.id,
        status: "PUBLISHED",
        publishedAt: new Date(),
      },
    });
    await prisma.productPublishedConfig.create({
      data: {
        productId,
        configSnapshot: {
          gallery: [
            { id: "gallery-1", assetId: liveGalleryAsset.id, title: "Live" },
            { id: "gallery-2", assetId: staleAssetId, title: "Stale, asset already deleted" },
          ],
        },
      },
    });

    const { pairs, skippedMissingAssetIds } = await computeAssetPurposeTagBackfill(prisma);

    assert.ok(
      pairs.some((pair) => pair.assetId === liveGalleryAsset.id && pair.tag === "PRODUCT_GALLERY"),
      "the live asset must still be tagged",
    );
    assert.ok(!pairs.some((pair) => pair.assetId === staleAssetId), "the stale assetId must not appear in candidates");
    assert.ok(skippedMissingAssetIds.includes(staleAssetId), "the stale assetId must be reported as skipped");
  } finally {
    await prisma.productPublishedConfig.deleteMany({ where: { productId } });
    await prisma.product.deleteMany({ where: { id: productId } });
    await prisma.asset.deleteMany({ where: { id: { in: [modelAsset.id, liveGalleryAsset.id] } } });
  }
});
