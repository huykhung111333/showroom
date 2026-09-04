import assert from "node:assert/strict";
import test from "node:test";
import {
  normalizeProductLightingConfig,
  validateProductLightingConfig,
} from "../src/lib/productLightingConfig.js";

test("normalizes legacy product lighting to the studio presentation without public asset fields", () => {
  const normalized = normalizeProductLightingConfig({
    ambientIntensity: 0.8,
    dirIntensity: 1.2,
    hdrPublicUrl: "https://example.invalid/scene.hdr",
  });

  assert.equal(normalized.presentation, "studio");
  assert.equal(normalized.fillIntensity, 0.36);
  assert.equal("hdrPublicUrl" in normalized, false);
});

test("rejects a daylight sun outside the window aperture range", () => {
  assert.deepEqual(validateProductLightingConfig({
    presentation: "daylight",
    sun: { azimuthDegrees: 154, elevationDegrees: 24 },
  }), [{
    code: "INVALID_PRODUCT_SUN_AZIMUTH",
    field: "lightingConfig.sun.azimuthDegrees",
    message: "Daylight sun azimuth must be between 155 and 205 degrees",
  }]);
});

test("rejects a daylight sun above the fixed window opening", () => {
  assert.deepEqual(validateProductLightingConfig({
    presentation: "daylight",
    sun: { azimuthDegrees: 175, elevationDegrees: 31 },
  }), [{
    code: "INVALID_PRODUCT_SUN_ELEVATION",
    field: "lightingConfig.sun.elevationDegrees",
    message: "Daylight sun elevation must be between 5 and 30 degrees",
  }]);
});

test("rejects Daylight outside the Orbit presentation", () => {
  assert.deepEqual(validateProductLightingConfig(
    { presentation: "daylight" },
    { viewMode: "showcase" },
  ), [{
    code: "INVALID_PRODUCT_DAYLIGHT_VIEW_MODE",
    field: "viewMode",
    message: "Daylight presentation is only available in Orbit view",
  }]);
});
