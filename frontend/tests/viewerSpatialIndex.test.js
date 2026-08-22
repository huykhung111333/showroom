import assert from "node:assert/strict";
import test from "node:test";
import { createViewerSpatialIndex, queryViewerSpatialIndex } from "../src/showroom-v2/viewer/viewerSpatialIndex.js";

test("spatial index returns only interactive placements near the camera", () => {
  const index = createViewerSpatialIndex([
    { id: "near", isInteractive: true, linkedProductId: "p1", position: [3, 0, 2] },
    { id: "far", isInteractive: true, linkedProductId: "p2", position: [100, 0, 0] },
    { id: "decoration", isInteractive: false, position: [1, 0, 1] },
  ]);

  assert.deepEqual(queryViewerSpatialIndex(index, [0, 0, 0], 12), ["near"]);
});
