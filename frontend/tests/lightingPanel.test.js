import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(
  new URL("../src/admin/showroom-editor/LightingPanel.jsx", import.meta.url),
  "utf8",
);
const styles = readFileSync(
  new URL("../src/showroom-v2/showroomV2.css", import.meta.url),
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

test("lighting panel remains scrollable without reserving space for a visible browser scrollbar", () => {
  assert.match(styles, /\.v2-lighting-panel\s*\{[\s\S]*?overflow-y:\s*auto;[\s\S]*?scrollbar-width:\s*none;/);
  assert.match(styles, /\.v2-lighting-panel::-webkit-scrollbar\s*\{\s*display:\s*none;\s*\}/);
});

test("lighting panel fills the sidebar's remaining height so every look section can scroll", () => {
  assert.match(
    styles,
    /\.v2-lighting-panel\s*\{[\s\S]*?flex:\s*1\s+1\s+0;[\s\S]*?min-height:\s*0;/,
  );
});

test("environment controls keep the same inset as the other look sections", () => {
  assert.match(
    styles,
    /\.v2-lighting-environment\s*\{[\s\S]*?display:\s*grid;[\s\S]*?gap:\s*4px;[\s\S]*?padding:\s*7px\s+10px;/,
  );
});

test("every scroll region in the left authoring workspace hides its browser scrollbar", () => {
  const selectorRule = styles.match(/\.v2-sidebar :is\(([\s\S]*?)\)\s*\{([\s\S]*?)\n\}/);
  assert.ok(selectorRule, "expected a left-workspace scrollbar rule");
  for (const selector of [
    "v2-lighting-panel",
    "v2-outliner",
    "v2-product-list",
    "v2-navigation-waypoint-list",
    "v2-lp-light-list",
  ]) {
    assert.match(selectorRule[1], new RegExp(`\\.${selector}`));
  }
  assert.match(selectorRule[2], /scrollbar-gutter:\s*auto;/);
  assert.match(selectorRule[2], /scrollbar-width:\s*none;/);
  assert.match(styles, /\.v2-sidebar :is\([\s\S]*?\)::-webkit-scrollbar\s*\{\s*display:\s*none;\s*\}/);
});
