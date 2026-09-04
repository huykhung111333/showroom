import assert from "node:assert/strict";
import test from "node:test";
import {
  createStudioLightingConfig,
  createWindowDaylightLightingConfig,
  isWindowDaylightLightingConfig,
  LEGACY_LIGHTING_PROFILE,
  MODERN_LIGHTING_PROFILE,
  normalizeShowroomLightingConfig,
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
  assert.deepEqual(upgraded.sun, { syncExterior: true });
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

test("cinematic-lighting normalization defaults to behavior-preserving settings", () => {
  const normalized = normalizeShowroomLightingConfig({
    renderProfile: MODERN_LIGHTING_PROFILE,
    dirIntensity: 1.4,
  });

  assert.equal(normalized.dirIntensity, 1.4);
  assert.equal(normalized.transparentShadowMode, "legacy");
  assert.deepEqual(normalized.dirTarget, [0, 0, 0]);
  assert.equal(normalized.dirShadowIntensity, 1);
  assert.equal(normalized.dirShadowBlurSamples, 8);
  assert.deepEqual(normalized.postProcessing, {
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

test("cinematic-lighting normalization clamps unsafe values without mutating the source", () => {
  const source = {
    transparentShadowMode: "pass-through",
    dirTarget: [2, "bad", -3],
    dirShadowIntensity: 9,
    dirShadowBlurSamples: 99,
    postProcessing: {
      enabled: true,
      ambientOcclusion: { enabled: true, intensity: -2 },
      bloom: { enabled: true, strength: 8, radius: -1, threshold: 99 },
    },
  };

  const normalized = normalizeShowroomLightingConfig(source);

  assert.notEqual(normalized, source);
  assert.equal(normalized.transparentShadowMode, "pass-through");
  assert.deepEqual(normalized.dirTarget, [0, 0, 0]);
  assert.equal(normalized.dirShadowIntensity, 1);
  assert.equal(normalized.dirShadowBlurSamples, 16);
  assert.equal(normalized.postProcessing.ambientOcclusion.intensity, 0);
  assert.equal(normalized.postProcessing.bloom.strength, 2);
  assert.equal(normalized.postProcessing.bloom.radius, 0);
  assert.equal(normalized.postProcessing.bloom.threshold, 2);
});

test("studio runtime exposes normalized sun targeting, shadow and effect settings", () => {
  const runtime = resolveShowroomLightingRuntime({
    renderProfile: MODERN_LIGHTING_PROFILE,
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

  assert.equal(runtime.transparentShadowMode, "pass-through");
  assert.deepEqual(runtime.key.target, [3, 1, -2]);
  assert.equal(runtime.key.shadowIntensity, 0.65);
  assert.equal(runtime.key.shadowBlurSamples, 12);
  assert.equal(runtime.postProcessing.enabled, true);
  assert.equal(runtime.postProcessing.ambientOcclusion.enabled, true);
  assert.equal(runtime.postProcessing.bloom.enabled, true);
});

test("window-daylight preset opts into transparent shadows and preserves authored lights", () => {
  const ceilingLights = [{ id: "panel-1", type: "panel" }];
  const localLights = [{ id: "lamp-1", type: "point" }];

  const preset = createWindowDaylightLightingConfig({ ceilingLights, localLights });

  assert.equal(preset.renderProfile, MODERN_LIGHTING_PROFILE);
  assert.equal(preset.transparentShadowMode, "pass-through");
  assert.deepEqual(preset.sun, { syncExterior: true });
  assert.deepEqual(preset.dirTarget, [0, 1, 0]);
  assert.equal(preset.dirColor, "#ffd7a3");
  assert.equal(preset.dirShadowIntensity, 0.85);
  assert.equal(preset.dirShadowBlurSamples, 12);
  assert.equal(preset.postProcessing.enabled, true);
  assert.equal(preset.postProcessing.ambientOcclusion.enabled, true);
  assert.equal(preset.postProcessing.bloom.enabled, true);
  assert.deepEqual(preset.ceilingLights, ceilingLights);
  assert.deepEqual(preset.localLights, localLights);
});

test("window-daylight status permits time-of-day adjustments but detects other lighting changes", () => {
  const preset = createWindowDaylightLightingConfig({});
  assert.equal(isWindowDaylightLightingConfig(preset), true);
  assert.equal(isWindowDaylightLightingConfig({ ...preset, dirPosition: [5, 8, -5] }), true);
  assert.equal(isWindowDaylightLightingConfig({ ...preset, fillIntensity: 0.5 }), false);
});

test("directional target is repaired when it equals the light position", () => {
  const normalized = normalizeShowroomLightingConfig({
    dirPosition: [2, 3, 4],
    dirTarget: [2, 3, 4],
  });
  assert.deepEqual(normalized.dirPosition, [2, 3, 4]);
  assert.deepEqual(normalized.dirTarget, [2, 2, 4]);
});
