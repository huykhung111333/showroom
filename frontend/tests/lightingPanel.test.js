import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(
  new URL("../src/admin/showroom-editor/LightingPanel.jsx", import.meta.url),
  "utf8",
);
const vi = JSON.parse(readFileSync(
  new URL("../src/i18n/locales/vi/showroomEditor.json", import.meta.url),
  "utf8",
));
const en = JSON.parse(readFileSync(
  new URL("../src/i18n/locales/en/showroomEditor.json", import.meta.url),
  "utf8",
));

test("lighting panel exposes the daylight preset and directional shadow controls", () => {
  assert.match(source, /createWindowDaylightLightingConfig\(lightingConfig\)/);
  assert.match(source, /isWindowDaylightLightingConfig\(lightingConfig\)/);
  assert.match(source, /onLighting\(\{\s*dirTarget:\s*next\s*\}\)/);
  assert.match(source, /onLighting\(\{\s*dirShadowIntensity:/);
  assert.match(source, /onLighting\(\{\s*dirShadowBlurSamples:/);
  assert.match(source, /onLighting\(\{\s*transparentShadowMode:/);
});

test("daylight controls have complete Vietnamese and English copy", () => {
  for (const key of [
    "windowDaylightPreset",
    "windowDaylightActive",
    "windowDaylightInactive",
    "applyWindowDaylight",
    "reapplyWindowDaylight",
    "target",
    "shadowIntensity",
    "shadowSoftness",
    "transparentShadowMode",
    "transparentShadowLegacy",
    "transparentShadowPassThrough",
  ]) {
    assert.equal(typeof vi.lighting[key], "string", `missing vi lighting.${key}`);
    assert.ok(vi.lighting[key].trim());
    assert.equal(typeof en.lighting[key], "string", `missing en lighting.${key}`);
    assert.ok(en.lighting[key].trim());
  }
});

test("sun direction controls have complete Vietnamese and English copy", () => {
  assert.match(source, /createSunDirectionPatch/);
  assert.match(source, /SUN_DIRECTION_PRESETS/);
  for (const key of [
    "sunDirection",
    "sunDirectionHint",
    "sunAzimuth",
    "sunElevation",
    "sunPresetMorning",
    "sunPresetNoon",
    "sunPresetAfternoon",
  ]) {
    assert.equal(typeof vi.lighting[key], "string", `missing vi lighting.${key}`);
    assert.ok(vi.lighting[key].trim());
    assert.equal(typeof en.lighting[key], "string", `missing en lighting.${key}`);
    assert.ok(en.lighting[key].trim());
  }
});
