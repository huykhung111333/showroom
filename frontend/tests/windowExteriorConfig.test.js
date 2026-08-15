import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_EXTERIOR_CONFIG,
  normalizeExteriorConfig,
  resolveExteriorVisuals,
} from "../src/showroom-v2/windowExteriorConfig.js";

test("window exterior: legacy or malformed config receives a complete safe default", () => {
  assert.deepEqual(normalizeExteriorConfig(null), DEFAULT_EXTERIOR_CONFIG);
  assert.deepEqual(DEFAULT_EXTERIOR_CONFIG, {
    enabled: false,
    preset: "city",
    timeOfDay: "day",
    rotation: 0,
    horizon: 0,
    motion: "still",
    motionSpeed: 0.35,
  });
  assert.deepEqual(normalizeExteriorConfig({ preset: "unknown", rotation: "nope", motionSpeed: 9 }), {
    ...DEFAULT_EXTERIOR_CONFIG,
    motionSpeed: 1,
  });
});

test("window exterior: accepted operator settings survive normalization within their supported bounds", () => {
  assert.deepEqual(normalizeExteriorConfig({
    enabled: false,
    preset: "coast",
    timeOfDay: "dusk",
    rotation: 90,
    horizon: -1.2,
    motion: "lively",
    motionSpeed: 0.8,
  }), {
    enabled: false,
    preset: "coast",
    timeOfDay: "dusk",
    rotation: 90,
    horizon: -1.2,
    motion: "lively",
    motionSpeed: 0.8,
  });
});

test("window exterior: visual resolution combines a preset with time of day", () => {
  const visuals = resolveExteriorVisuals({ preset: "garden", timeOfDay: "night" });
  assert.equal(visuals.foreground, "#264b3d");
  assert.equal(visuals.sky, "#111b36");
  assert.deepEqual(visuals.sun, [-12, -18, -40]);
});
