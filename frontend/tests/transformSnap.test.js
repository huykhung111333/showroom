import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEFAULT_TRANSFORM_SNAP, normalizeTransformSnap, snapPlacementTransformPatch } from "../src/admin/showroom-editor/transformSnap.js";

describe("placement transform snapping", () => {
  it("uses stable defaults and rejects invalid persisted steps", () => {
    assert.deepEqual(normalizeTransformSnap({ translate: -1, rotate: "bad", scale: 0 }), DEFAULT_TRANSFORM_SNAP);
  });

  it("normalizes gizmo and numeric transform patches with the same rules", () => {
    const snap = normalizeTransformSnap({ translate: 0.25, rotate: Math.PI / 12, scale: 0.1 });
    assert.deepEqual(snapPlacementTransformPatch({ position: [0.38, -0.14, 1.13] }, snap), { position: [0.5, -0.25, 1.25] });
    assert.deepEqual(snapPlacementTransformPatch({ rotation: [0.17, 0.8, 0], scale: [1.06, 0.03, 1.14] }, snap), {
      rotation: [0.261799, 0.785398, 0],
      scale: [1.1, 0.01, 1.1],
    });
  });

  it("can bypass snapping temporarily without changing the saved preference", () => {
    const patch = { position: [0.38, 0, 0] };
    assert.equal(snapPlacementTransformPatch(patch, DEFAULT_TRANSFORM_SNAP, { bypass: true }), patch);
    assert.deepEqual(snapPlacementTransformPatch(patch, { ...DEFAULT_TRANSFORM_SNAP, enabled: false }), patch);
  });
});
