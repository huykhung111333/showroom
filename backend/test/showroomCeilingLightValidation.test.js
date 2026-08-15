import assert from "node:assert/strict";
import test from "node:test";
import { createDefaultShowroomConfig, validateCeilingLights } from "../src/lib/showroomService.js";

function issuesFrom(lightingConfig) {
  const errors = [];
  const warnings = [];
  validateCeilingLights(lightingConfig, errors, warnings);
  return {
    errors: errors.map((item) => item.code),
    warnings: warnings.map((item) => item.code),
  };
}

function panel(overrides = {}) {
  return {
    id: "panel-1",
    type: "panel",
    position: [0, 3, 0],
    rotation: [-Math.PI / 2, 0, 0],
    intensity: 3,
    width: 2,
    height: 1,
    ...overrides,
  };
}

function spot(overrides = {}) {
  return {
    id: "spot-1",
    type: "spot",
    position: [0, 3, 0],
    intensity: 3,
    target: [0, 0, 0],
    angle: 0.5,
    penumbra: 0.4,
    distance: 12,
    ...overrides,
  };
}

test("a well-formed set of ceiling lights has no issues", () => {
  assert.deepEqual(issuesFrom({ ceilingLights: [panel(), spot()] }), { errors: [], warnings: [] });
});

test("too many lights blocks publish for both legacy and studio profiles", () => {
  const lights = Array.from({ length: 13 }, () => panel());
  assert.ok(issuesFrom({ ceilingLights: lights }).errors.includes("TOO_MANY_CEILING_LIGHTS"));
  assert.ok(issuesFrom({ renderProfile: "studio-v2", ceilingLights: lights }).errors.includes("TOO_MANY_CEILING_LIGHTS"));
  assert.ok(!issuesFrom({ ceilingLights: Array.from({ length: 12 }, () => panel()) }).errors.includes("TOO_MANY_CEILING_LIGHTS"));
});

test("more than 2 shadow-casting spotlights blocks publish", () => {
  const three = [spot({ castShadow: true }), spot({ castShadow: true }), spot({ castShadow: true })];
  assert.ok(issuesFrom({ ceilingLights: three }).errors.includes("TOO_MANY_SHADOW_SPOTLIGHTS"));
  const two = [spot({ castShadow: true }), spot({ castShadow: true })];
  assert.ok(!issuesFrom({ ceilingLights: two }).errors.includes("TOO_MANY_SHADOW_SPOTLIGHTS"));
});

test("studio-v2 invalid light fields are publish errors", () => {
  const result = issuesFrom({
    renderProfile: "studio-v2",
    ceilingLights: [
      panel({ id: "invalid-type", type: "flood" }),
      panel({ id: "invalid-panel", position: [0, 3], intensity: 25, width: 9, height: 0, rotation: null }),
      spot({ id: "invalid-spot", target: null, angle: 2, penumbra: 1.5, distance: 60 }),
    ],
  });
  assert.deepEqual(new Set(result.errors), new Set([
    "INVALID_CEILING_LIGHT_TYPE",
    "INVALID_CEILING_LIGHT_POSITION",
    "INVALID_CEILING_LIGHT_INTENSITY",
    "INVALID_CEILING_LIGHT_WIDTH",
    "INVALID_CEILING_LIGHT_HEIGHT",
    "INVALID_CEILING_LIGHT_ROTATION",
    "INVALID_CEILING_LIGHT_TARGET",
    "INVALID_CEILING_LIGHT_ANGLE",
    "INVALID_CEILING_LIGHT_PENUMBRA",
    "INVALID_CEILING_LIGHT_DISTANCE",
  ]));
});

test("studio-v2 requires present and unique light ids", () => {
  const result = issuesFrom({
    renderProfile: "studio-v2",
    ceilingLights: [
      panel({ id: "" }),
      panel({ id: "duplicate" }),
      spot({ id: "duplicate" }),
    ],
  });
  assert.ok(result.errors.includes("CEILING_LIGHT_MISSING_ID"));
  assert.ok(result.errors.includes("CEILING_LIGHT_DUPLICATE_ID"));
});

test("legacy invalid fields remain warnings so old snapshots stay readable", () => {
  const result = issuesFrom({ ceilingLights: [panel({ position: "up" })] });
  assert.deepEqual(result.errors, []);
  assert.ok(result.warnings.includes("INVALID_CEILING_LIGHT_POSITION"));
});

test("missing or non-array ceilingLights is treated as empty", () => {
  assert.deepEqual(issuesFrom({}), { errors: [], warnings: [] });
  assert.deepEqual(issuesFrom({ ceilingLights: null }), { errors: [], warnings: [] });
});

test("studio-v2 rejects invalid daylight and post-processing fields", () => {
  const result = issuesFrom({
    renderProfile: "studio-v2",
    transparentShadowMode: "material-name",
    dirTarget: [0, 1],
    dirShadowIntensity: 2,
    dirShadowBlurSamples: 4.5,
    postProcessing: {
      enabled: "yes",
      ambientOcclusion: { enabled: true, intensity: -1 },
      bloom: { enabled: false, strength: 3, radius: 2, threshold: -1 },
    },
  });

  assert.deepEqual(new Set(result.errors), new Set([
    "INVALID_TRANSPARENT_SHADOW_MODE",
    "INVALID_DIRECTIONAL_LIGHT_TARGET",
    "INVALID_DIRECTIONAL_SHADOW_INTENSITY",
    "INVALID_DIRECTIONAL_SHADOW_BLUR_SAMPLES",
    "INVALID_POST_PROCESSING_ENABLED",
    "INVALID_AMBIENT_OCCLUSION_INTENSITY",
    "INVALID_BLOOM_STRENGTH",
    "INVALID_BLOOM_RADIUS",
    "INVALID_BLOOM_THRESHOLD",
  ]));
});

test("legacy invalid cinematic-lighting fields remain warnings", () => {
  const result = issuesFrom({
    transparentShadowMode: "unknown",
    dirTarget: "origin",
  });

  assert.deepEqual(result.errors, []);
  assert.ok(result.warnings.includes("INVALID_TRANSPARENT_SHADOW_MODE"));
  assert.ok(result.warnings.includes("INVALID_DIRECTIONAL_LIGHT_TARGET"));
});

test("studio-v2 accepts bounded cinematic-lighting fields", () => {
  const result = issuesFrom({
    renderProfile: "studio-v2",
    transparentShadowMode: "pass-through",
    dirTarget: [3, 1, -2],
    dirShadowIntensity: 0.65,
    dirShadowBlurSamples: 12,
    postProcessing: {
      enabled: true,
      ambientOcclusion: { enabled: true, intensity: 0.8 },
      bloom: { enabled: true, strength: 0.4, radius: 0.25, threshold: 0.9 },
    },
  });

  assert.deepEqual(result, { errors: [], warnings: [] });
});

test("new showrooms opt into exterior-sun sync", () => {
  const config = createDefaultShowroomConfig({});
  assert.deepEqual(config.lightingConfig.sun, { syncExterior: true });
});

test("studio-v2 accepts an explicit exterior-sun sync setting and rejects malformed values", () => {
  assert.deepEqual(issuesFrom({
    renderProfile: "studio-v2",
    sun: { syncExterior: true },
  }), { errors: [], warnings: [] });

  const invalid = issuesFrom({
    renderProfile: "studio-v2",
    sun: { syncExterior: "yes" },
  });
  assert.ok(invalid.errors.includes("INVALID_SUN_SYNC_EXTERIOR"));
});

test("legacy malformed exterior-sun sync remains a warning", () => {
  const result = issuesFrom({ sun: "enabled" });
  assert.deepEqual(result.errors, []);
  assert.ok(result.warnings.includes("INVALID_SUN_CONFIG"));
});

test("studio-v2 rejects numeric strings and a zero-length directional vector", () => {
  const errors = [];
  validateCeilingLights({
    renderProfile: "studio-v2",
    dirPosition: [1, 2, 3],
    dirTarget: [1, 2, 3],
    dirShadowIntensity: "0.5",
    postProcessing: {
      ambientOcclusion: { intensity: "0.8" },
      bloom: { strength: "0.2", radius: "0.2", threshold: "1" },
    },
  }, errors, []);
  assert.ok(errors.some((entry) => entry.code === "INVALID_DIRECTIONAL_LIGHT_DIRECTION"));
  assert.ok(errors.some((entry) => entry.code === "INVALID_DIRECTIONAL_SHADOW_INTENSITY"));
  assert.ok(errors.some((entry) => entry.code === "INVALID_AMBIENT_OCCLUSION_INTENSITY"));
  assert.ok(errors.some((entry) => entry.code === "INVALID_BLOOM_STRENGTH"));
});

test("studio-v2 rejects a target equal to the effective default directional position", () => {
  const errors = [];
  validateCeilingLights({
    renderProfile: "studio-v2",
    dirTarget: [5, 10, 5],
  }, errors, []);
  assert.ok(errors.some((entry) => entry.code === "INVALID_DIRECTIONAL_LIGHT_DIRECTION"));
});
