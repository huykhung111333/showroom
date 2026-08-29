import assert from "node:assert/strict";
import test from "node:test";
import {
  PRODUCT_CONFIG_SCHEMA_VERSION,
  normalizeProductConfigSnapshot,
} from "../src/lib/configSnapshotVersioning.js";

test("Product snapshots retire room skins and preserve a valid Experience room reference", () => {
  const result = normalizeProductConfigSnapshot({
    schemaVersion: 4,
    viewMode: "experience",
    roomSkinId: "warm-home",
    experienceConfig: {
      roomAssetId: "room-loft",
      roomPublicUrl: "https://assets.example/rooms/loft.glb",
      productTransform: {
        position: [1, 0, -2],
        rotation: [0, 1.57, 0],
        scale: [1, 1, 1],
      },
    },
  });

  assert.equal(PRODUCT_CONFIG_SCHEMA_VERSION, 7);
  assert.equal(result.schemaVersion, 7);
  assert.equal("roomSkinId" in result, false);
  assert.deepEqual(result.experienceConfig, {
    roomAssetId: "room-loft",
    productTransform: {
      position: [1, 0, -2],
      rotation: [0, 1.57, 0],
      scale: [1, 1, 1],
      groundingMode: "manual",
    },
    cameraSafety: {
      rotationMode: "auto",
      custom: { leftDegrees: 180, rightDegrees: 180, minPolarDegrees: 0, maxPolarDegrees: 88 },
    },
  });
});

test("legacy room-skin snapshots remain Orbit without a procedural room", () => {
  const result = normalizeProductConfigSnapshot({
    schemaVersion: 4,
    viewMode: "orbit",
    lightingConfig: { presentation: "daylight" },
    roomSkinId: "dark-luxe",
  });

  assert.equal(result.viewMode, "orbit");
  assert.equal("roomSkinId" in result, false);
});
