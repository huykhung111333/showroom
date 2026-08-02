import assert from "node:assert/strict";
import test from "node:test";
import { computeDirectionalShadowFrustum } from "../src/showroom-v2/directionalShadowFit.js";

test("directional shadow frustum follows off-origin placement bounds and target", () => {
  const frustum = computeDirectionalShadowFrustum({
    lightPosition: [-6, 8, 6],
    lightTarget: [8, 1, -4],
    placements: [{
      id: "chair",
      position: [10, 0, -6],
      rotation: [0, Math.PI / 4, 0],
      scale: [2, 1, 2],
    }],
    boundsByPlacementId: {
      chair: { center: [0, 1, 0], size: [2, 2, 2] },
    },
    spaceType: "INFINITE_STUDIO",
  });

  assert.ok(frustum.right > frustum.left);
  assert.ok(frustum.top > frustum.bottom);
  assert.ok(frustum.near >= 0.1);
  assert.ok(frustum.far > frustum.near);
  assert.notEqual(Math.abs(frustum.left), Math.abs(frustum.right));
});

test("bounded rooms are included even with no placements", () => {
  const frustum = computeDirectionalShadowFrustum({
    lightPosition: [-6, 8, 6],
    lightTarget: [0, 1, 0],
    placements: [],
    roomConfig: { width: 12, depth: 8, height: 3 },
    spaceType: "BOUNDED_ROOM",
  });

  assert.ok(frustum.right - frustum.left >= 8);
  assert.ok(frustum.top - frustum.bottom >= 3);
  assert.ok(frustum.far > frustum.near);
});
