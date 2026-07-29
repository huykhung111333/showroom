import assert from "node:assert/strict";
import test from "node:test";
import { validateCeilingLights } from "../src/lib/showroomService.js";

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
  assert.ok(result.errors.includes("MISSING_CEILING_LIGHT_ID"));
  assert.ok(result.errors.includes("DUPLICATE_CEILING_LIGHT_ID"));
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
