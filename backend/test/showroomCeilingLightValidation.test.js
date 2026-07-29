import assert from "node:assert/strict";
import test from "node:test";
import { validateCeilingLights } from "../src/lib/showroomService.js";

function codesFrom(lightingConfig) {
  const warnings = [];
  validateCeilingLights(lightingConfig, warnings);
  return warnings.map((w) => w.code);
}

function panel(overrides = {}) {
  return { type: "panel", position: [0, 3, 0], intensity: 3, width: 2, height: 1, ...overrides };
}

function spot(overrides = {}) {
  return { type: "spot", position: [0, 3, 0], intensity: 3, target: [0, 0, 0], angle: 0.5, penumbra: 0.4, ...overrides };
}

test("no warnings for a well-formed set of ceiling lights", () => {
  assert.deepEqual(codesFrom({ ceilingLights: [panel(), spot()] }), []);
});

test("MANY_CEILING_LIGHTS fires past the 12-light cap", () => {
  const lights = Array.from({ length: 13 }, () => panel());
  assert.ok(codesFrom({ ceilingLights: lights }).includes("MANY_CEILING_LIGHTS"));
  assert.ok(!codesFrom({ ceilingLights: Array.from({ length: 12 }, () => panel()) }).includes("MANY_CEILING_LIGHTS"));
});

test("MANY_SHADOW_SPOTLIGHTS fires past 2 shadow-casting spotlights", () => {
  const lights = [spot({ castShadow: true }), spot({ castShadow: true }), spot({ castShadow: true })];
  assert.ok(codesFrom({ ceilingLights: lights }).includes("MANY_SHADOW_SPOTLIGHTS"));
  const twoOnly = [spot({ castShadow: true }), spot({ castShadow: true })];
  assert.ok(!codesFrom({ ceilingLights: twoOnly }).includes("MANY_SHADOW_SPOTLIGHTS"));
});

test("INVALID_CEILING_LIGHT_TYPE fires for a type other than panel/spot", () => {
  assert.ok(codesFrom({ ceilingLights: [panel({ type: "flood" })] }).includes("INVALID_CEILING_LIGHT_TYPE"));
});

test("INVALID_CEILING_LIGHT_POSITION fires for a non-[x,y,z] position", () => {
  assert.ok(codesFrom({ ceilingLights: [panel({ position: [0, 3] })] }).includes("INVALID_CEILING_LIGHT_POSITION"));
  assert.ok(codesFrom({ ceilingLights: [panel({ position: "up" })] }).includes("INVALID_CEILING_LIGHT_POSITION"));
});

test("INVALID_CEILING_LIGHT_INTENSITY fires outside the 0-20 range", () => {
  assert.ok(codesFrom({ ceilingLights: [panel({ intensity: 25 })] }).includes("INVALID_CEILING_LIGHT_INTENSITY"));
  assert.ok(codesFrom({ ceilingLights: [panel({ intensity: -1 })] }).includes("INVALID_CEILING_LIGHT_INTENSITY"));
});

test("panel-only checks: INVALID_CEILING_LIGHT_WIDTH / HEIGHT fire outside 0.1-8, and don't fire for spots", () => {
  assert.ok(codesFrom({ ceilingLights: [panel({ width: 9 })] }).includes("INVALID_CEILING_LIGHT_WIDTH"));
  assert.ok(codesFrom({ ceilingLights: [panel({ height: 0 })] }).includes("INVALID_CEILING_LIGHT_HEIGHT"));
  // A spot has no width/height fields at all — must not spuriously trigger the panel-only checks.
  assert.ok(!codesFrom({ ceilingLights: [spot()] }).includes("INVALID_CEILING_LIGHT_WIDTH"));
});

test("spot-only checks: INVALID_CEILING_LIGHT_TARGET / ANGLE / PENUMBRA, and don't fire for panels", () => {
  assert.ok(codesFrom({ ceilingLights: [spot({ target: null })] }).includes("INVALID_CEILING_LIGHT_TARGET"));
  assert.ok(codesFrom({ ceilingLights: [spot({ angle: 2 })] }).includes("INVALID_CEILING_LIGHT_ANGLE"));
  assert.ok(codesFrom({ ceilingLights: [spot({ penumbra: 1.5 })] }).includes("INVALID_CEILING_LIGHT_PENUMBRA"));
  // A panel has no target/angle/penumbra fields at all — must not spuriously trigger the spot-only checks.
  assert.ok(!codesFrom({ ceilingLights: [panel()] }).includes("INVALID_CEILING_LIGHT_TARGET"));
});

test("missing/non-array ceilingLights is treated as empty, no crash", () => {
  assert.deepEqual(codesFrom({}), []);
  assert.deepEqual(codesFrom({ ceilingLights: null }), []);
});
