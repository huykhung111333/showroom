import assert from "node:assert/strict";
import test from "node:test";
import {
  classifyCeilingPlacementClick,
  projectRayToCeilingPlacement,
} from "../src/showroom-v2/ceilingLightPlacement.js";

test("projects a downward camera ray onto the floor and mounts the light at ceiling height", () => {
  const result = projectRayToCeilingPlacement({
    origin: [2, 5, 3],
    direction: [0, -1, 0],
    roomConfig: { width: 12, depth: 10, height: 4 },
    spaceType: "BOUNDED_ROOM",
    snapEnabled: false,
  });

  assert.equal(result.valid, true);
  assert.deepEqual(result.rawPoint, [2, 0, 3]);
  assert.deepEqual(result.snappedPoint, [2, 0, 3]);
  assert.deepEqual(result.ceilingPoint, [2, 3.95, 3]);
});

test("snaps to the configured grid and aligns to an existing light axis", () => {
  const result = projectRayToCeilingPlacement({
    origin: [1.24, 5, 2.26],
    direction: [0, -1, 0],
    roomConfig: { width: 12, depth: 12, height: 4 },
    spaceType: "BOUNDED_ROOM",
    snapEnabled: true,
    snapStep: 0.5,
    existingLights: [{ position: [1, 3.95, -2] }],
  });

  assert.equal(result.valid, true);
  assert.deepEqual(result.snappedPoint, [1, 0, 2.5]);
  assert.deepEqual(result.guides, [{ axis: "x", value: 1, source: "light" }]);
});

test("reports an out-of-bounds placement instead of clamping it into the room", () => {
  const result = projectRayToCeilingPlacement({
    origin: [20, 5, 0],
    direction: [0, -1, 0],
    roomConfig: { width: 12, depth: 12, height: 4 },
    spaceType: "BOUNDED_ROOM",
  });

  assert.equal(result.valid, false);
  assert.equal(result.reason, "outside_bounds");
  assert.deepEqual(result.ceilingPoint, [20, 3.95, 0]);
});

test("reports rays that cannot reach the floor in front of the camera", () => {
  const parallel = projectRayToCeilingPlacement({
    origin: [0, 5, 0],
    direction: [1, 0, 0],
    roomConfig: {},
    spaceType: "INFINITE_STUDIO",
  });
  const upward = projectRayToCeilingPlacement({
    origin: [0, 5, 0],
    direction: [0, 1, 0],
    roomConfig: {},
    spaceType: "INFINITE_STUDIO",
  });

  assert.equal(parallel.reason, "parallel_to_floor");
  assert.equal(upward.reason, "floor_behind_camera");
});

test("classifies a short primary-button gesture as a placement click", () => {
  assert.equal(classifyCeilingPlacementClick({
    button: 0,
    start: [100, 100],
    end: [103, 104],
  }), true);
});

test("rejects drags, non-primary buttons, modifiers and camera gestures", () => {
  assert.equal(classifyCeilingPlacementClick({ button: 0, start: [0, 0], end: [8, 0] }), false);
  assert.equal(classifyCeilingPlacementClick({ button: 2, start: [0, 0], end: [0, 0] }), false);
  assert.equal(classifyCeilingPlacementClick({ button: 0, start: [0, 0], end: [0, 0], altKey: true }), false);
  assert.equal(classifyCeilingPlacementClick({ button: 0, start: [0, 0], end: [0, 0], cameraGesture: true }), false);
});
