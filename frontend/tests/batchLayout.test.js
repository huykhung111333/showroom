import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { alignPlacementPatches, distributePlacementPatches } from "../src/admin/showroom-editor/batchLayout.js";

const placements = [
  { id: "a", position: [0, 0, 0], overrides: { boundsOverride: { center: [0, 0, 0], size: [2, 1, 2] } } },
  { id: "b", position: [4, 0, 2], overrides: { boundsOverride: { center: [0, 0, 0], size: [4, 1, 2] } } },
  { id: "c", position: [12, 0, 8], overrides: { boundsOverride: { center: [0, 0, 0], size: [1, 1, 2] } } },
];

describe("batch placement layout", () => {
  it("aligns to the ordered primary placement using actual bounds", () => {
    const patches = alignPlacementPatches(placements, {}, "x", "end");
    assert.deepEqual(patches.a.position, [11.5, 0, 0]);
    assert.deepEqual(patches.b.position, [10.5, 0, 2]);
    assert.deepEqual(patches.c.position, [12, 0, 8]);
  });

  it("distributes intermediate placements and refuses undersized selections", () => {
    const patches = distributePlacementPatches(placements, {}, "x");
    assert.deepEqual(patches.a.position, [0, 0, 0]);
    assert.deepEqual(patches.b.position, [6, 0, 2]);
    assert.deepEqual(patches.c.position, [12, 0, 8]);
    assert.deepEqual(distributePlacementPatches(placements.slice(0, 2), {}, "x"), {});
  });
});
