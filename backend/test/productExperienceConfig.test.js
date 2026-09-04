import assert from "node:assert/strict";
import test from "node:test";
import { validateProductExperienceConfig } from "../src/lib/productExperienceConfig.js";
import { collectProductAssetReferences } from "../src/lib/referencedAssets.js";

test("Product Experience accepts a tagged room reference and a manual product transform", () => {
  assert.deepEqual(validateProductExperienceConfig({
    roomAssetId: "room-loft",
    productTransform: {
      position: [1.25, 0, -2],
      rotation: [0, 1.57, 0],
      scale: [1.1, 1.1, 1.1],
    },
  }, { viewMode: "experience" }), []);
});

test("Product Experience accepts only explicit auto or manual grounding modes", () => {
  assert.deepEqual(validateProductExperienceConfig({
    roomAssetId: "room-loft",
    productTransform: { groundingMode: "auto" },
  }, { viewMode: "experience" }), []);

  assert.equal(validateProductExperienceConfig({
    roomAssetId: "room-loft",
    productTransform: { groundingMode: "hover" },
  }, { viewMode: "experience" })[0].code, "INVALID_PRODUCT_EXPERIENCE_TRANSFORM");
});

test("Product Experience validates persisted camera-safety modes and degree limits", () => {
  assert.deepEqual(validateProductExperienceConfig({
    roomAssetId: "room-loft",
    cameraSafety: { rotationMode: "custom", custom: { leftDegrees: 90, rightDegrees: 120, minPolarDegrees: 5, maxPolarDegrees: 80 } },
  }, { viewMode: "experience" }), []);

  assert.equal(validateProductExperienceConfig({
    roomAssetId: "room-loft",
    cameraSafety: { rotationMode: "custom", custom: { leftDegrees: 181, rightDegrees: 10, minPolarDegrees: 5, maxPolarDegrees: 80 } },
  }, { viewMode: "experience" })[0].code, "INVALID_PRODUCT_EXPERIENCE_CAMERA_SAFETY");
});

test("Product Experience requires a room only in Experience mode", () => {
  assert.deepEqual(validateProductExperienceConfig(undefined, { viewMode: "experience" }), [{
    code: "MISSING_PRODUCT_EXPERIENCE_ROOM",
    field: "experienceConfig.roomAssetId",
    message: "Experience mode requires a room asset",
  }]);

  assert.deepEqual(validateProductExperienceConfig({ roomAssetId: "room-loft" }, { viewMode: "orbit" }), [{
    code: "PRODUCT_EXPERIENCE_UNAVAILABLE",
    field: "experienceConfig",
    message: "Experience settings are available only in Experience mode",
  }]);
});

test("Product Experience rejects malformed transforms instead of accepting runtime values", () => {
  assert.deepEqual(validateProductExperienceConfig({
    roomAssetId: "room-loft",
    productTransform: { position: [0, "bad", 0] },
  }, { viewMode: "experience" }), [{
    code: "INVALID_PRODUCT_EXPERIENCE_TRANSFORM",
    field: "experienceConfig.productTransform.position",
    message: "Product transform position must contain three finite numbers",
  }]);
});

test("Product Experience room assets participate in product reference authorization", () => {
  assert.deepEqual(collectProductAssetReferences({
    experienceConfig: { roomAssetId: "room-loft" },
  }), [{
    assetId: "room-loft",
    key: null,
    purpose: "experienceRoom",
  }]);
});
