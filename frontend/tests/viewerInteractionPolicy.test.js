import assert from "node:assert/strict";
import test from "node:test";
import { isViewerProductPlacement } from "../src/showroom-v2/viewerInteractionPolicy.js";

const product = {
  id: "product-1",
  visible: true,
  isInteractive: true,
  isRoomShell: false,
  linkedProductId: "linked-1",
};

test("only visible linked product placements are viewer-interactive", () => {
  assert.equal(isViewerProductPlacement(product), true);
  assert.equal(isViewerProductPlacement({ ...product, visible: false }), false);
  assert.equal(isViewerProductPlacement({ ...product, isInteractive: false }), false);
  assert.equal(isViewerProductPlacement({ ...product, isRoomShell: true }), false);
  assert.equal(isViewerProductPlacement({ ...product, linkedProductId: null }), false);
  assert.equal(isViewerProductPlacement(null), false);
});

