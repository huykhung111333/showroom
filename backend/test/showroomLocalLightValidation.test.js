import assert from "node:assert/strict";
import test from "node:test";
import { validateLocalLights } from "../src/lib/showroomService.js";

function point(overrides = {}) {
  return {
    id: "lamp-1",
    type: "point",
    enabled: true,
    position: [0, 1.4, 0],
    color: "#ffd7a3",
    intensity: 8,
    distance: 6,
    decay: 2,
    castShadow: false,
    ...overrides,
  };
}

function errorCodes(localLights) {
  const errors = [];
  validateLocalLights({ localLights }, errors);
  return errors.map((issue) => issue.code);
}

test("well-formed point lights pass validation", () => {
  assert.deepEqual(errorCodes([point()]), []);
});

test("more than eight local lights blocks publish", () => {
  const lights = Array.from({ length: 9 }, (_, index) => point({ id: `lamp-${index}` }));
  assert.ok(errorCodes(lights).includes("TOO_MANY_LOCAL_LIGHTS"));
});

test("local light ids are required and unique", () => {
  const codes = errorCodes([
    point({ id: "" }),
    point({ id: "duplicate" }),
    point({ id: "duplicate" }),
  ]);
  assert.ok(codes.includes("MISSING_LOCAL_LIGHT_ID"));
  assert.ok(codes.includes("DUPLICATE_LOCAL_LIGHT_ID"));
});

test("invalid point-light fields block publish", () => {
  const codes = errorCodes([
    point({
      type: "panel",
      position: [0, 1],
      intensity: 51,
      distance: -1,
      decay: 1,
      castShadow: true,
    }),
  ]);

  assert.deepEqual(new Set(codes), new Set([
    "INVALID_LOCAL_LIGHT_TYPE",
    "INVALID_LOCAL_LIGHT_POSITION",
    "INVALID_LOCAL_LIGHT_INTENSITY",
    "INVALID_LOCAL_LIGHT_DISTANCE",
    "INVALID_LOCAL_LIGHT_DECAY",
    "LOCAL_LIGHT_SHADOW_UNSUPPORTED",
  ]));
});

test("missing localLights is treated as empty", () => {
  const errors = [];
  validateLocalLights({}, errors);
  assert.deepEqual(errors, []);
});

test("numeric strings and ids duplicated across light collections are rejected", () => {
  const errors = [];
  validateLocalLights({
    ceilingLights: [{ id: "shared" }],
    localLights: [{
      id: "shared",
      type: "point",
      enabled: true,
      position: [0, 1, 0],
      color: "#ffffff",
      intensity: "8",
      distance: "6",
      decay: "2",
      castShadow: false,
    }],
  }, errors);
  assert.ok(errors.some((entry) => entry.code === "DUPLICATE_LIGHT_ID_ACROSS_COLLECTIONS"));
  assert.ok(errors.some((entry) => entry.code === "INVALID_LOCAL_LIGHT_INTENSITY"));
  assert.ok(errors.some((entry) => entry.code === "INVALID_LOCAL_LIGHT_DISTANCE"));
  assert.ok(errors.some((entry) => entry.code === "INVALID_LOCAL_LIGHT_DECAY"));
});
