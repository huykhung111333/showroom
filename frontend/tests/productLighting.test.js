import assert from "node:assert/strict";
import test from "node:test";
import {
  createProductLightingPreset,
  isDaylightRoomVisible,
  normalizeProductLightingConfig,
  resolveProductLightingRuntime,
} from "../src/canvas/productLighting.js";

test("legacy product lighting resolves to the unchanged studio rig", () => {
  const runtime = resolveProductLightingRuntime({ ambientIntensity: 0.8, dirIntensity: 1.2 });

  assert.equal(runtime.presentation, "studio");
  assert.equal(runtime.ambient.intensity, 0.8);
  assert.equal(runtime.key.intensity, 1.2);
  assert.equal(runtime.fill.intensity, 0.36);
  assert.equal(isDaylightRoomVisible({}, "orbit"), false);
});

test("daylight preset creates a window-facing warm key and cool fill", () => {
  const config = createProductLightingPreset("daylight");
  const runtime = resolveProductLightingRuntime(config);

  assert.equal(config.presentation, "daylight");
  assert.deepEqual(config.sun, { azimuthDegrees: 175, elevationDegrees: 24 });
  assert.equal(runtime.key.color, "#ffd7a3");
  assert.equal(runtime.fill.color, "#9fc5ff");
  assert.equal(runtime.key.shadowBlurSamples, 12);
  assert.ok(runtime.key.position[2] < 0, "daylight source sits behind the rear window");
  assert.equal(isDaylightRoomVisible(config, "orbit"), true);
  assert.equal(isDaylightRoomVisible(config, "showcase"), false);
});

test("every Daylight preset sends its center ray through the fixed rear-window opening", () => {
  const opening = { x: [-1.55, 1.55], y: [0.98, 2.7], z: -2.7 };
  const presets = [
    createProductLightingPreset("daylight").sun,
    { azimuthDegrees: 155, elevationDegrees: 14 },
    { azimuthDegrees: 175, elevationDegrees: 28 },
    { azimuthDegrees: 205, elevationDegrees: 14 },
  ];

  for (const sun of presets) {
    const runtime = resolveProductLightingRuntime({ presentation: "daylight", sun });
    const direction = runtime.key.position.map((value, index) => value - runtime.key.target[index]);
    const scale = opening.z / direction[2];
    const x = direction[0] * scale;
    const y = runtime.key.target[1] + direction[1] * scale;

    assert.ok(x >= opening.x[0] && x <= opening.x[1], `x=${x} should cross the opening`);
    assert.ok(y >= opening.y[0] && y <= opening.y[1], `y=${y} should cross the opening`);
  }
});

test("product daylight normalizer constrains the sun to the rear window aperture", () => {
  const normalized = normalizeProductLightingConfig({
    presentation: "daylight",
    ambientIntensity: 9,
    dirIntensity: -2,
    fillIntensity: 3,
    sun: { azimuthDegrees: 40, elevationDegrees: 100 },
  });

  assert.equal(normalized.ambientIntensity, 2);
  assert.equal(normalized.dirIntensity, 0);
  assert.equal(normalized.fillIntensity, 2);
  assert.deepEqual(normalized.sun, { azimuthDegrees: 175, elevationDegrees: 24 });
});
