import assert from "node:assert/strict";
import test from "node:test";
import { resolvePlacementAtView } from "../src/admin/showroom-editor/placementAtView.js";

const bounds = { minX: -4, maxX: 4, minZ: -4, maxZ: 4 };

test("new placement lands on the viewed ground point and stays inside movement bounds", () => {
  const position = resolvePlacementAtView({
    cameraPosition: [0, 4, 8],
    cameraDirection: [0, -0.5, -1],
    cameraTarget: [0, 0, 0],
    movementBounds: bounds,
  });
  assert.deepEqual(position, [0, 0, 0]);

  const clamped = resolvePlacementAtView({
    cameraPosition: [20, 2, 20],
    cameraDirection: [0, -1, 0],
    cameraTarget: [0, 0, 0],
    movementBounds: bounds,
  });
  assert.deepEqual(clamped, [4, 0, 4]);
});

test("repeated additions use deterministic free offsets instead of piling at the origin", () => {
  const first = { id: "first", position: [0, 0, 0], scale: [1, 1, 1], visible: true };
  const position = resolvePlacementAtView({
    cameraPosition: [0, 4, 8],
    cameraDirection: [0, -0.5, -1],
    cameraTarget: [0, 0, 0],
    movementBounds: bounds,
    placements: [first],
  });
  assert.deepEqual(position, [1.6, 0, 0]);
});

test("fallback remains deterministic when no usable camera ray exists", () => {
  const position = resolvePlacementAtView({
    cameraPosition: [0, 3, 7],
    cameraDirection: [0, 0, 0],
    cameraTarget: [1, 0, -2],
    movementBounds: bounds,
  });
  assert.deepEqual(position, [1, 0, -2]);
});
