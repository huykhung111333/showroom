import assert from "node:assert/strict";
import test from "node:test";
import {
  normalizeProductExperienceTransform,
  resolveGroundedProductPosition,
  transformProductFrame,
} from "../src/canvas/productExperienceTransform.js";

test("Experience transform moves, rotates and scales the product camera frame", () => {
  const result = transformProductFrame(
    { center: [1, 2, 3], size: [2, 4, 6] },
    {
      position: [10, 20, 30],
      rotation: [0, Math.PI / 2, 0],
      scale: [2, 1, 0.5],
    },
  );

  assert.deepEqual(result.center.map((value) => Number(value.toFixed(6))), [11.5, 22, 28]);
  assert.deepEqual(result.size.map((value) => Number(value.toFixed(6))), [3, 4, 4]);
});

test("Experience transform falls back safely for malformed saved values", () => {
  assert.deepEqual(
    transformProductFrame({ center: [0, 1, 0], size: [2, 2, 2] }, { position: ["bad"], scale: [0] }),
    { center: [0, 1, 0], size: [2, 2, 2] },
  );
});

test("legacy Experience transforms remain manual while auto grounding preserves the authored lift", () => {
  assert.equal(normalizeProductExperienceTransform({}).groundingMode, "manual");
  assert.deepEqual(
    resolveGroundedProductPosition({
      transform: { groundingMode: "auto", position: [2, 0.3, -4] },
      baseMinY: 0.5,
      supportY: -0.25,
    }),
    [2, -0.448, -4],
  );
  assert.deepEqual(
    resolveGroundedProductPosition({
      transform: { groundingMode: "manual", position: [2, 0.3, -4] },
      baseMinY: 0.5,
      supportY: -0.25,
    }),
    [2, 0.3, -4],
  );
});
