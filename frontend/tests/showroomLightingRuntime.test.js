import assert from "node:assert/strict";
import test from "node:test";
import {
  createStudioLightingConfig,
  LEGACY_LIGHTING_PROFILE,
  MODERN_LIGHTING_PROFILE,
  resolveShowroomLightingRuntime,
} from "../src/showroom-v2/showroomLightingRuntime.js";
import {
  DEFAULT_AMBIENT_INTENSITY,
  RENDERER_EXPOSURE,
} from "../src/canvas/sceneRenderDefaults.js";

test("studio upgrade writes explicit defaults while preserving ceiling lights", () => {
  const ceilingLights = [{ id: "legacy-light", type: "panel" }];
  const upgraded = createStudioLightingConfig({ ceilingLights, ambientIntensity: 0.8 });

  assert.equal(upgraded.renderProfile, MODERN_LIGHTING_PROFILE);
  assert.equal(upgraded.ambientIntensity, DEFAULT_AMBIENT_INTENSITY);
  assert.equal(upgraded.exposure, RENDERER_EXPOSURE);
  assert.deepEqual(upgraded.ceilingLights, ceilingLights);
});

test("missing renderProfile resolves to the legacy lighting pipeline", () => {
  const runtime = resolveShowroomLightingRuntime({});

  assert.equal(runtime.profile, LEGACY_LIGHTING_PROFILE);
  assert.equal(runtime.exposure, 1);
  assert.deepEqual(runtime.ambient, {
    enabled: true,
    kind: "ambient",
    intensity: 0.8,
    color: "#ffffff",
  });
  assert.equal(runtime.key.intensity, 1.2);
  assert.equal(runtime.fill.intensity, 0.35);
  assert.equal(runtime.studioEnvironmentIntensity, 0.35);
});

test("studio-v2 resolves the tunable hemisphere/key/fill pipeline", () => {
  const runtime = resolveShowroomLightingRuntime({
    renderProfile: MODERN_LIGHTING_PROFILE,
    ambientEnabled: false,
    ambientIntensity: 0.7,
    ambientSkyColor: "#112233",
    ambientGroundColor: "#445566",
    dirIntensity: 1.4,
    fillEnabled: false,
    exposure: 1.1,
    shadowEnabled: false,
  });

  assert.equal(runtime.profile, MODERN_LIGHTING_PROFILE);
  assert.equal(runtime.exposure, 1.1);
  assert.deepEqual(runtime.ambient, {
    enabled: false,
    kind: "hemisphere",
    intensity: 0.7,
    color: "#112233",
    groundColor: "#445566",
  });
  assert.equal(runtime.key.intensity, 1.4);
  assert.equal(runtime.fill.enabled, false);
  assert.equal(runtime.shadowsEnabled, false);
});

test("legacy profile preserves explicit pre-existing intensities without accepting modern-only toggles", () => {
  const runtime = resolveShowroomLightingRuntime({
    renderProfile: LEGACY_LIGHTING_PROFILE,
    ambientIntensity: 0.65,
    dirIntensity: 1.05,
    ambientEnabled: false,
    fillEnabled: false,
    exposure: 0.4,
  });

  assert.equal(runtime.ambient.enabled, true);
  assert.equal(runtime.ambient.intensity, 0.65);
  assert.equal(runtime.key.intensity, 1.05);
  assert.equal(runtime.fill.enabled, true);
  assert.equal(runtime.exposure, 1);
});
