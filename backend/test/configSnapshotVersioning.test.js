import assert from "node:assert/strict";
import test from "node:test";
import {
  normalizeProductConfigSnapshot,
  normalizeShowroomConfigSnapshot,
  prepareShowroomConfigSnapshotForWrite,
  PRODUCT_CONFIG_SCHEMA_VERSION,
  resolveShowroomConfigWriteSchemaVersion,
  SHOWROOM_CONFIG_SCHEMA_VERSION,
} from "../src/lib/configSnapshotVersioning.js";

for (const [label, normalize, currentVersion] of [
  ["product", normalizeProductConfigSnapshot, PRODUCT_CONFIG_SCHEMA_VERSION],
  ["showroom", normalizeShowroomConfigSnapshot, SHOWROOM_CONFIG_SCHEMA_VERSION],
]) {
  test(`${label}: a legacy snapshot with no schemaVersion is stamped to the current version, losing no fields`, () => {
    const legacy = { name: "Old", gallery: [{ key: "a.png" }], hotspots: [{ id: "h1" }] };
    const result = normalize(legacy);
    assert.equal(result.schemaVersion, currentVersion);
    for (const [key, value] of Object.entries(legacy)) {
      assert.deepEqual(result[key], value, `field "${key}" must survive normalization unchanged`);
    }
  });

  test(`${label}: normalizing is idempotent — normalize(normalize(x)) === normalize(x)`, () => {
    const legacy = { name: "Old", nested: { a: 1, b: [1, 2, 3] } };
    const once = normalize(legacy);
    const twice = normalize(once);
    assert.deepEqual(twice, once);
  });

  test(`${label}: an already-current snapshot passes through with identical content`, () => {
    const current = { name: "Current", schemaVersion: currentVersion, colors: [{ id: "c1" }] };
    const result = normalize(current);
    assert.deepEqual(result, current);
  });

  test(`${label}: a snapshot from a newer-than-current version is never downgraded`, () => {
    const future = { name: "From the future", schemaVersion: currentVersion + 5 };
    const result = normalize(future);
    assert.equal(result.schemaVersion, currentVersion + 5);
    assert.equal(result.name, "From the future");
  });

  test(`${label}: a non-integer schemaVersion is treated as legacy (version 0), not thrown`, () => {
    const corrupt = { name: "Corrupt", schemaVersion: "not-a-number" };
    const result = normalize(corrupt);
    assert.equal(result.schemaVersion, currentVersion);
    assert.equal(result.name, "Corrupt");
  });

  test(`${label}: a non-object or null input normalizes to an empty, versioned snapshot instead of throwing`, () => {
    for (const input of [null, undefined, "not-an-object", 42]) {
      const result = normalize(input);
      assert.equal(result.schemaVersion, currentVersion);
    }
  });
}

test("showroom: v1 snapshots opt into the legacy lighting profile without losing lighting fields", () => {
  const snapshot = {
    schemaVersion: 1,
    name: "Legacy room",
    lightingConfig: {
      ambientIntensity: 0.72,
      ceilingLights: [{ id: "light-1", type: "panel" }],
    },
  };

  const result = normalizeShowroomConfigSnapshot(snapshot);

  assert.equal(result.schemaVersion, SHOWROOM_CONFIG_SCHEMA_VERSION);
  assert.equal(result.lightingConfig.renderProfile, "legacy-v1");
  assert.equal(result.lightingConfig.ambientIntensity, 0.72);
  assert.deepEqual(result.lightingConfig.ceilingLights, snapshot.lightingConfig.ceilingLights);
});

test("product: v1 snapshots upgrade to a safe Studio lighting contract", () => {
  const result = normalizeProductConfigSnapshot({
    schemaVersion: 1,
    name: "Legacy product",
    lightingConfig: {
      ambientIntensity: 0.8,
      dirIntensity: 1.2,
      hdrPublicUrl: "https://assets.example/studio.hdr",
    },
  });

  assert.equal(result.schemaVersion, PRODUCT_CONFIG_SCHEMA_VERSION);
  assert.deepEqual(result.lightingConfig, {
    presentation: "studio",
    ambientIntensity: 0.8,
    dirIntensity: 1.2,
    fillIntensity: 0.36,
    shadowEnabled: true,
    sun: { azimuthDegrees: 175, elevationDegrees: 24 },
  });
});

test("product: v2 Daylight snapshots upgrade to the safe window-facing defaults", () => {
  const result = normalizeProductConfigSnapshot({
    schemaVersion: 2,
    lightingConfig: {
      presentation: "daylight",
      sun: { azimuthDegrees: 180, elevationDegrees: 45 },
    },
  });

  assert.equal(result.schemaVersion, PRODUCT_CONFIG_SCHEMA_VERSION);
  assert.deepEqual(result.lightingConfig.sun, { azimuthDegrees: 175, elevationDegrees: 24 });
});

test("product: v7 snapshots gain the legacy background contract", () => {
  const result = normalizeProductConfigSnapshot({ schemaVersion: 7, name: "Existing product" });

  assert.equal(result.schemaVersion, PRODUCT_CONFIG_SCHEMA_VERSION);
  assert.deepEqual(result.backgroundConfig, { mode: "legacy" });
});

test("product: v8 solid background removes the retired floor synchronization marker", () => {
  const result = normalizeProductConfigSnapshot({
    schemaVersion: 8,
    backgroundConfig: { mode: "solid", color: "#ABC", syncFloor: true, hdrPublicUrl: "https://assets.example/env.hdr" },
  });

  assert.deepEqual(result.backgroundConfig, { mode: "solid", color: "#abc" });
  assert.equal(result.backgroundConfig.hdrPublicUrl, undefined);
});

test("product: v3 Daylight Orbit snapshots remain unroomed after room-skin retirement", () => {
  const result = normalizeProductConfigSnapshot({
    schemaVersion: 3,
    viewMode: "orbit",
    lightingConfig: { presentation: "daylight" },
  });

  assert.equal(result.schemaVersion, PRODUCT_CONFIG_SCHEMA_VERSION);
  assert.equal("roomSkinId" in result, false);
});

test("product: v3 Studio snapshots retain their current no-room appearance", () => {
  const result = normalizeProductConfigSnapshot({
    schemaVersion: 3,
    viewMode: "orbit",
    lightingConfig: { presentation: "studio" },
  });

  assert.equal(result.schemaVersion, PRODUCT_CONFIG_SCHEMA_VERSION);
  assert.equal("roomSkinId" in result, false);
});

test("product: an explicit null room skin removes a former Daylight presentation skin", () => {
  const result = normalizeProductConfigSnapshot({
    schemaVersion: PRODUCT_CONFIG_SCHEMA_VERSION,
    viewMode: "orbit",
    lightingConfig: { presentation: "studio" },
    roomSkinId: null,
  });

  assert.equal("roomSkinId" in result, false);
});

test("showroom: writes keep placement identity but omit resolved runtime URLs", () => {
  const result = prepareShowroomConfigSnapshotForWrite({
    placements: [{
      id: "chair-placement",
      assetId: "model-chair",
      asset: { id: "model-chair", publicUrl: "https://assets.example/models/chair.glb" },
      modelUrl: "https://assets.example/models/chair.glb",
      position: [0, 0, 0],
    }],
    thumbnailAssetId: "thumbnail-chair",
    thumbnailUrl: "https://assets.example/images/chair.png",
    environmentConfig: {
      id: "studio",
      hdrPublicUrl: "https://assets.example/hdr/studio.hdr",
    },
  });

  assert.deepEqual(result.placements, [{
    id: "chair-placement",
    assetId: "model-chair",
    position: [0, 0, 0],
  }]);
  assert.equal(result.thumbnailUrl, undefined);
  assert.equal(result.environmentConfig.hdrPublicUrl, undefined);
});

test("showroom: v1 snapshots keep an explicit render profile", () => {
  const result = normalizeShowroomConfigSnapshot({
    schemaVersion: 1,
    lightingConfig: { renderProfile: "studio-v2", exposure: 0.9 },
  });

  assert.equal(result.schemaVersion, SHOWROOM_CONFIG_SCHEMA_VERSION);
  assert.equal(result.lightingConfig.renderProfile, "studio-v2");
  assert.equal(result.lightingConfig.exposure, 0.9);
});

test("showroom: a v1 snapshot without lightingConfig is explicitly legacy", () => {
  const result = normalizeShowroomConfigSnapshot({ schemaVersion: 1, name: "Old room" });

  assert.equal(result.lightingConfig.renderProfile, "legacy-v1");
});

test("showroom: v2 snapshots gain behavior-preserving cinematic-lighting defaults", () => {
  const snapshot = {
    schemaVersion: 2,
    lightingConfig: {
      renderProfile: "studio-v2",
      dirIntensity: 1.25,
      ceilingLights: [{ id: "panel-1", type: "panel" }],
    },
  };

  const result = normalizeShowroomConfigSnapshot(snapshot);

  assert.equal(result.schemaVersion, SHOWROOM_CONFIG_SCHEMA_VERSION);
  assert.equal(result.lightingConfig.dirIntensity, 1.25);
  assert.deepEqual(result.lightingConfig.ceilingLights, snapshot.lightingConfig.ceilingLights);
  assert.equal(result.lightingConfig.transparentShadowMode, "legacy");
  assert.deepEqual(result.lightingConfig.dirTarget, [0, 0, 0]);
  assert.equal(result.lightingConfig.dirShadowIntensity, 1);
  assert.equal(result.lightingConfig.dirShadowBlurSamples, 8);
  assert.deepEqual(result.lightingConfig.localLights, []);
  assert.deepEqual(result.lightingConfig.postProcessing, {
    enabled: false,
    ambientOcclusion: {
      enabled: false,
      intensity: 1,
    },
    bloom: {
      enabled: false,
      strength: 0.3,
      radius: 0.2,
      threshold: 1,
    },
  });
});

test("showroom: v2 snapshots preserve explicit cinematic-lighting values", () => {
  const postProcessing = {
    enabled: true,
    ambientOcclusion: { enabled: true, intensity: 0.75 },
    bloom: { enabled: true, strength: 0.45, radius: 0.35, threshold: 0.9 },
  };
  const result = normalizeShowroomConfigSnapshot({
    schemaVersion: 2,
    lightingConfig: {
      transparentShadowMode: "pass-through",
      dirTarget: [2, 1, -3],
      dirShadowIntensity: 0.6,
      dirShadowBlurSamples: 12,
      postProcessing,
      localLights: [{ id: "lamp-1", type: "point" }],
    },
  });

  assert.equal(result.schemaVersion, SHOWROOM_CONFIG_SCHEMA_VERSION);
  assert.equal(result.lightingConfig.transparentShadowMode, "pass-through");
  assert.deepEqual(result.lightingConfig.dirTarget, [2, 1, -3]);
  assert.equal(result.lightingConfig.dirShadowIntensity, 0.6);
  assert.equal(result.lightingConfig.dirShadowBlurSamples, 12);
  assert.deepEqual(result.lightingConfig.postProcessing, postProcessing);
  assert.deepEqual(result.lightingConfig.localLights, [{ id: "lamp-1", type: "point" }]);
});

test("showroom: a previous v2 reader can open and resave additive v3 lighting fields without loss", () => {
  const current = normalizeShowroomConfigSnapshot({
    schemaVersion: 2,
    lightingConfig: {
      renderProfile: "studio-v2",
      localLights: [{ id: "local-1", type: "point" }],
      postProcessing: { enabled: true },
    },
  });
  // The v2 writer's snapshot contract is pass-through JSON with only its own
  // schema stamp changed; unknown additive fields must survive reader-first
  // rollout and rollback.
  const resavedByPreviousReader = structuredClone(current);
  resavedByPreviousReader.schemaVersion = 2;
  const reopened = normalizeShowroomConfigSnapshot(resavedByPreviousReader);
  assert.deepEqual(reopened.lightingConfig.localLights, current.lightingConfig.localLights);
  assert.deepEqual(reopened.lightingConfig.postProcessing, current.lightingConfig.postProcessing);
});

test("showroom: v3 snapshots gain a disabled static window exterior without changing existing fields", () => {
  const result = normalizeShowroomConfigSnapshot({
    schemaVersion: 3,
    name: "Room with windows",
    lightingConfig: { renderProfile: "studio-v2" },
  });

  assert.equal(result.schemaVersion, SHOWROOM_CONFIG_SCHEMA_VERSION);
  assert.equal(result.name, "Room with windows");
  assert.deepEqual(result.exteriorConfig, {
    enabled: false,
    preset: "city",
    timeOfDay: "day",
    rotation: 0,
    horizon: 0,
    motion: "still",
    motionSpeed: 0.35,
  });
});

test("showroom: v4 snapshots advance to v5 without opting existing exteriors into sun sync", () => {
  const result = normalizeShowroomConfigSnapshot({
    schemaVersion: 4,
    lightingConfig: { renderProfile: "studio-v2", dirPosition: [5, 10, 5] },
  });

  assert.equal(result.schemaVersion, SHOWROOM_CONFIG_SCHEMA_VERSION);
  assert.equal("sun" in result.lightingConfig, false);
});

test("showroom: v5 snapshots preserve an explicit exterior-sun sync setting", () => {
  const result = normalizeShowroomConfigSnapshot({
    schemaVersion: 5,
    lightingConfig: { sun: { syncExterior: true } },
  });

  assert.deepEqual(result.lightingConfig.sun, { syncExterior: true });
});

test("showroom: write schema defaults to current and can be pinned to v2 for reader-first rollout", () => {
  assert.equal(resolveShowroomConfigWriteSchemaVersion({}), SHOWROOM_CONFIG_SCHEMA_VERSION);
  assert.equal(
    resolveShowroomConfigWriteSchemaVersion({ SHOWROOM_CONFIG_WRITE_SCHEMA_VERSION: "2" }),
    2,
  );
  assert.throws(
    () => resolveShowroomConfigWriteSchemaVersion({ SHOWROOM_CONFIG_WRITE_SCHEMA_VERSION: "1" }),
    /must be an integer from 2 to 5/,
  );
});

test("showroom: a v4 write projection removes the v5 exterior-sun sync field", () => {
  const result = prepareShowroomConfigSnapshotForWrite({
    schemaVersion: 4,
    lightingConfig: {
      renderProfile: "studio-v2",
      sun: { syncExterior: true },
    },
  }, { storedSchemaVersion: 4, writeSchemaVersion: 4 });

  assert.equal(result.schemaVersion, 4);
  assert.equal("sun" in result.lightingConfig, false);
});

test("showroom: a v2 write projection removes v3-only lighting fields without losing v2 data", () => {
  const result = prepareShowroomConfigSnapshotForWrite({
    schemaVersion: 2,
    name: "Reader-first room",
    lightingConfig: {
      renderProfile: "studio-v2",
      ambientIntensity: 0.7,
      transparentShadowMode: "pass-through",
      dirTarget: [1, 2, 3],
      dirShadowIntensity: 0.5,
      dirShadowBlurSamples: 12,
      localLights: [{ id: "lamp-1", type: "point" }],
      postProcessing: { enabled: true },
      sun: { syncExterior: true },
    },
  }, { storedSchemaVersion: 2, writeSchemaVersion: 2 });

  assert.equal(result.schemaVersion, 2);
  assert.equal(result.name, "Reader-first room");
  assert.equal(result.lightingConfig.renderProfile, "studio-v2");
  assert.equal(result.lightingConfig.ambientIntensity, 0.7);
  for (const field of [
    "transparentShadowMode",
    "dirTarget",
    "dirShadowIntensity",
    "dirShadowBlurSamples",
    "localLights",
    "postProcessing",
    "sun",
  ]) {
    assert.equal(field in result.lightingConfig, false, `${field} must not be written into a v2 snapshot`);
  }
});

test("showroom: a v2 write pin preserves an already-stored newer snapshot during rollback", () => {
  const storedV3 = {
    schemaVersion: 3,
    lightingConfig: {
      renderProfile: "studio-v2",
      transparentShadowMode: "pass-through",
      localLights: [{ id: "lamp-1", type: "point" }],
      postProcessing: { enabled: true },
    },
  };
  const result = prepareShowroomConfigSnapshotForWrite(storedV3, {
    storedSchemaVersion: 3,
    writeSchemaVersion: 2,
  });

  assert.equal(result.schemaVersion, SHOWROOM_CONFIG_SCHEMA_VERSION);
  assert.deepEqual(result.lightingConfig.localLights, storedV3.lightingConfig.localLights);
  assert.equal(result.lightingConfig.postProcessing.enabled, true);
});
