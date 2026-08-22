import assert from "node:assert/strict";
import test from "node:test";
import {
  normalizeShowroomAdaptiveQuality,
  isShowroomAdaptiveQualityEligible,
  readShowroomQualityPreference,
  resolveShowroomAssetQuality,
  writeShowroomQualityPreference,
} from "../src/quality/showroomAdaptiveQuality.js";

const original = { id: "asset-1", publicUrl: "https://cdn.example/models/chair.glb", sizeBytes: 10_000_000 };

test("normalizes valid additive variants and discards unsafe or malformed entries", () => {
  const showroom = normalizeShowroomAdaptiveQuality({
    placements: [{
      id: "p1",
      asset: {
        ...original,
        qualityVariants: [
          { tier: "BALANCED", assetId: "b1", key: "models/derived/a/b.glb", publicUrl: "https://cdn.example/b.glb", sizeBytes: 4_000_000, recipeVersion: 1 },
          { tier: "CONSTRAINED", assetId: "c1", key: "../secret.glb", publicUrl: "javascript:alert(1)", sizeBytes: -1, recipeVersion: 1 },
        ],
      },
    }],
    qualityManifest: { recipeVersion: 1, tiers: { BALANCED: { completeAssetCount: 1 } } },
  });

  assert.equal(showroom.placements[0].asset.qualityVariants.BALANCED.assetId, "b1");
  assert.equal(showroom.placements[0].asset.qualityVariants.CONSTRAINED, undefined);
  assert.equal(showroom.qualityManifest.activeRecipeVersion, 1);
});

test("legacy payload without adaptive fields remains valid", () => {
  const showroom = { id: "room", placements: [{ id: "p1", asset: original }] };
  assert.deepEqual(normalizeShowroomAdaptiveQuality(showroom), showroom);
});

test("resolver snapshots one tier before mount and never falls upward to a heavier original", () => {
  const showroom = normalizeShowroomAdaptiveQuality({
    placements: [{
      id: "p1",
      asset: {
        ...original,
        qualityVariants: [
          { tier: "CONSTRAINED", assetId: "c1", key: "models/derived/a/c.glb", publicUrl: "https://cdn.example/c.glb", sizeBytes: 1_000_000, recipeVersion: 1 },
        ],
      },
    }],
  });
  const result = resolveShowroomAssetQuality(showroom, { enabled: true, preference: "BALANCED", detectedTier: "high" });

  assert.equal(result.requestedTier, "BALANCED");
  assert.equal(result.actualTier, "CONSTRAINED");
  assert.equal(result.showroom.placements[0].modelUrl, "https://cdn.example/c.glb");
});

test("missing constrained output becomes an explicit placeholder instead of loading HIGH", () => {
  const showroom = { placements: [{ id: "p1", asset: original }] };
  const result = resolveShowroomAssetQuality(showroom, { enabled: true, preference: "CONSTRAINED", detectedTier: "constrained" });

  assert.equal(result.showroom.placements[0].modelUrl, null);
  assert.equal(result.showroom.placements[0].asset.publicUrl, null);
  assert.equal(result.showroom.placements[0].qualityResolution.status, "unavailable");
});

test("AUTO honors save-data and permits original only when it is inside the tier byte budget", () => {
  const small = { placements: [{ id: "p1", asset: { ...original, sizeBytes: 500_000 } }] };
  const result = resolveShowroomAssetQuality(small, {
    enabled: true,
    preference: "AUTO",
    detectedTier: "high",
    network: { saveData: true, effectiveType: "4g" },
  });
  assert.equal(result.requestedTier, "CONSTRAINED");
  assert.equal(result.actualTier, "HIGH");
  assert.equal(result.showroom.placements[0].qualityResolution.status, "budget_fallback");
});

test("a complete derivative manifest caps a powerful device to the content recommendation", () => {
  const showroom = normalizeShowroomAdaptiveQuality({
    placements: [{
      id: "p1",
      asset: {
        ...original,
        qualityVariants: [
          { tier: "BALANCED", assetId: "b1", key: "models/derived/a/b.glb", publicUrl: "https://cdn.example/b.glb", sizeBytes: 4_000_000, recipeVersion: 1 },
          { tier: "CONSTRAINED", assetId: "c1", key: "models/derived/a/c.glb", publicUrl: "https://cdn.example/c.glb", sizeBytes: 1_000_000, recipeVersion: 1 },
        ],
      },
    }],
    qualityManifest: { activeRecipeVersion: 1, contentRecommendation: "CONSTRAINED" },
  });

  const result = resolveShowroomAssetQuality(showroom, {
    enabled: true,
    preference: "HIGH",
    detectedTier: "high",
  });

  assert.equal(result.requestedTier, "CONSTRAINED");
  assert.equal(result.actualTier, "CONSTRAINED");
  assert.equal(result.showroom.placements[0].modelUrl, "https://cdn.example/c.glb");
});

test("disabled rollout preserves original URLs", () => {
  const result = resolveShowroomAssetQuality({ placements: [{ id: "p1", asset: original }] }, { enabled: false, preference: "CONSTRAINED" });
  assert.equal(result.actualTier, "HIGH");
  assert.equal(result.showroom.placements[0].asset.publicUrl, original.publicUrl);
});

test("preference storage is versioned and rejects unknown values", () => {
  const values = new Map();
  const storage = { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  writeShowroomQualityPreference(storage, "BALANCED");
  assert.equal(readShowroomQualityPreference(storage), "BALANCED");
  values.set("showroom.display-quality.v1", "ULTRA");
  assert.equal(readShowroomQualityPreference(storage), "AUTO");
});

test("rollout eligibility requires complete active-recipe coverage for both derivative tiers", () => {
  assert.equal(isShowroomAdaptiveQualityEligible({
    qualityManifest: {
      activeRecipeVersion: 1,
      distinctModelAssetCount: 2,
      tiers: {
        BALANCED: { completeAssetCount: 2, missingVariantCount: 0 },
        CONSTRAINED: { completeAssetCount: 2, missingVariantCount: 0 },
      },
    },
  }), true);
  assert.equal(isShowroomAdaptiveQualityEligible({
    qualityManifest: { activeRecipeVersion: 1, distinctModelAssetCount: 2, tiers: { BALANCED: { completeAssetCount: 1 } } },
  }), false);
});
