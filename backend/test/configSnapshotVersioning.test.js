import assert from "node:assert/strict";
import test from "node:test";
import {
  normalizeProductConfigSnapshot,
  normalizeShowroomConfigSnapshot,
  PRODUCT_CONFIG_SCHEMA_VERSION,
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

  assert.equal(result.schemaVersion, 2);
  assert.equal(result.lightingConfig.renderProfile, "legacy-v1");
  assert.equal(result.lightingConfig.ambientIntensity, 0.72);
  assert.deepEqual(result.lightingConfig.ceilingLights, snapshot.lightingConfig.ceilingLights);
});

test("showroom: v1 snapshots keep an explicit render profile", () => {
  const result = normalizeShowroomConfigSnapshot({
    schemaVersion: 1,
    lightingConfig: { renderProfile: "studio-v2", exposure: 0.9 },
  });

  assert.equal(result.schemaVersion, 2);
  assert.equal(result.lightingConfig.renderProfile, "studio-v2");
  assert.equal(result.lightingConfig.exposure, 0.9);
});

test("showroom: a v1 snapshot without lightingConfig is explicitly legacy", () => {
  const result = normalizeShowroomConfigSnapshot({ schemaVersion: 1, name: "Old room" });

  assert.deepEqual(result.lightingConfig, { renderProfile: "legacy-v1" });
});
