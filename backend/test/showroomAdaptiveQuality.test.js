import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import {
  buildShowroomQualityManifest,
  preloadSnapshotPlacementResourcesForShowrooms,
  serializePlacement,
} from "../src/lib/showroomService.js";

const originalBaseUrl = process.env.PUBLIC_STORAGE_BASE_URL;
const sourceSha = "a".repeat(64);

afterEach(() => {
  process.env.PUBLIC_STORAGE_BASE_URL = originalBaseUrl;
});

function requestLike() {
  return { protocol: "https", get: () => "showroom.example" };
}

function sourceAsset(overrides = {}) {
  return {
    id: "asset-1",
    key: "models/chair.glb",
    kind: "MODEL",
    status: "READY",
    sizeBytes: BigInt(1000),
    contentSha256: sourceSha,
    visibility: "ORGANIZATION",
    organizationId: "org-1",
    metadata: {
      modelComplexity: { totalTexturePixels: 100_000, maxTextureDimension: 4096, triangles: 3000 },
    },
    derivativeSourceJobs: [
      {
        id: "job-balanced",
        status: "READY",
        tier: "BALANCED",
        recipeVersion: 1,
        sourceFingerprint: sourceSha,
        selectedOutputModelAsset: {
          id: "asset-balanced",
          key: "models/derived/asset-1/balanced-v1.glb",
          kind: "MODEL",
          status: "READY",
          sizeBytes: BigInt(400),
          visibility: "ORGANIZATION",
          organizationId: "org-1",
          derivativeJobId: "job-balanced",
          metadata: {
            derivative: { after: { totalTexturePixels: 25_000, maxTextureDimension: 2048, triangles: 3000 } },
          },
        },
      },
    ],
    ...overrides,
  };
}

test("placement keeps the original URL and adds only valid READY quality variants", () => {
  process.env.PUBLIC_STORAGE_BASE_URL = "https://assets.example";
  const serialized = serializePlacement(requestLike(), {
    id: "placement-1",
    assetId: "asset-1",
    asset: sourceAsset(),
    visible: true,
    displayOrder: 0,
  });

  assert.match(serialized.modelUrl, /\/models\/chair\.glb$/);
  assert.equal(serialized.asset.publicUrl, serialized.modelUrl);
  assert.deepEqual(serialized.asset.qualityVariants.map((variant) => variant.tier), ["BALANCED"]);
  assert.equal(serialized.asset.qualityVariants[0].sizeBytes, 400);
});

test("manifest deduplicates repeated placements and reports missing constrained coverage", () => {
  const asset = sourceAsset();
  const placements = [
    { id: "p1", visible: true, asset },
    { id: "p2", visible: true, asset },
  ];
  const manifest = buildShowroomQualityManifest(placements);

  assert.equal(manifest.schemaVersion, 1);
  assert.equal(manifest.distinctModelAssetCount, 1);
  assert.equal(manifest.placementCount, 2);
  assert.equal(manifest.tiers.HIGH.totalBytes, 1000);
  assert.equal(manifest.tiers.BALANCED.totalBytes, 400);
  assert.equal(manifest.tiers.BALANCED.missingVariantCount, 0);
  assert.equal(manifest.tiers.CONSTRAINED.missingVariantCount, 1);
});

test("variant from another organization is excluded fail-closed", () => {
  const asset = sourceAsset();
  asset.derivativeSourceJobs[0].selectedOutputModelAsset.organizationId = "org-2";
  const serialized = serializePlacement(requestLike(), {
    id: "placement-1",
    assetId: "asset-1",
    asset,
    visible: true,
    displayOrder: 0,
  });
  assert.deepEqual(serialized.asset.qualityVariants, []);
});

test("snapshot placement resources preload once for an entire showroom page", async () => {
  const calls = { assets: 0, products: 0 };
  const client = {
    asset: {
      async findMany({ where }) {
        calls.assets += 1;
        assert.deepEqual(new Set(where.id.in), new Set(["asset-a", "asset-b"]));
        return [{ id: "asset-a" }, { id: "asset-b" }];
      },
    },
    product: {
      async findMany({ where }) {
        calls.products += 1;
        assert.deepEqual(new Set(where.id.in), new Set(["product-a", "product-b"]));
        return [{ id: "product-a" }, { id: "product-b" }];
      },
    },
  };
  const resources = await preloadSnapshotPlacementResourcesForShowrooms([
    {
      draft: { configSnapshot: { placements: [{ assetId: "asset-a", linkedProductId: "product-a" }] } },
      publishedConfig: { configSnapshot: { placements: [{ assetId: "asset-b", linkedProductId: "product-b" }] } },
    },
    {
      draft: { configSnapshot: { placements: [{ assetId: "asset-a", linkedProductId: "product-b" }] } },
      publishedConfig: null,
    },
  ], client);

  assert.deepEqual(calls, { assets: 1, products: 1 });
  assert.equal(resources.assetById.get("asset-a")?.id, "asset-a");
  assert.equal(resources.productById.get("product-b")?.id, "product-b");
});
