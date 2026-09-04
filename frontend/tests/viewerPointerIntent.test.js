import assert from "node:assert/strict";
import test from "node:test";
import { createViewerPointerIntentTracker } from "../src/showroom-v2/viewerPointerIntent.js";

function pointer({
  button = 0,
  clientX = 100,
  clientY = 100,
  isPrimary = true,
  pointerId = 1,
  pointerType = "mouse",
} = {}) {
  return { button, clientX, clientY, isPrimary, pointerId, pointerType };
}

test("a primary click with ordinary jitter activates the same target exactly once", () => {
  const tracker = createViewerPointerIntentTracker();
  tracker.begin(pointer(), "product-1");
  tracker.move(pointer({ clientX: 104, clientY: 102 }));
  tracker.end(pointer({ clientX: 104, clientY: 102 }));

  assert.equal(tracker.consumeActivation("product-1"), true);
  assert.equal(tracker.consumeActivation("product-1"), false);
});

test("a duplicate pointer-up does not clear a completed gesture before the scene click", () => {
  const tracker = createViewerPointerIntentTracker();
  tracker.begin(pointer(), "product-1");
  tracker.end(pointer());
  tracker.end(pointer());

  assert.equal(tracker.consumeActivation("product-1"), true);
});

test("crossing the mouse threshold remains a drag even after returning to the start", () => {
  const tracker = createViewerPointerIntentTracker();
  tracker.begin(pointer(), "product-1");
  tracker.move(pointer({ clientX: 120, clientY: 100 }));
  tracker.move(pointer({ clientX: 100, clientY: 100 }));
  tracker.end(pointer({ clientX: 100, clientY: 100 }));

  assert.equal(tracker.consumeActivation("product-1"), false);
});

test("down on empty space and up on a product never activates it", () => {
  const tracker = createViewerPointerIntentTracker();
  tracker.begin(pointer(), null);
  tracker.end(pointer());

  assert.equal(tracker.consumeActivation("product-1"), false);
});

test("down and up on different targets never activates either target", () => {
  const tracker = createViewerPointerIntentTracker();
  tracker.begin(pointer(), "product-1");
  tracker.end(pointer());

  assert.equal(tracker.consumeActivation("product-2"), false);
  assert.equal(tracker.consumeActivation("product-1"), false);
});

test("touch permits larger hand jitter but rejects a real drag", () => {
  const tap = createViewerPointerIntentTracker();
  tap.begin(pointer({ pointerType: "touch" }), "product-1");
  tap.move(pointer({ clientX: 108, clientY: 104, pointerType: "touch" }));
  tap.end(pointer({ clientX: 108, clientY: 104, pointerType: "touch" }));
  assert.equal(tap.consumeActivation("product-1"), true);

  const drag = createViewerPointerIntentTracker();
  drag.begin(pointer({ pointerType: "touch" }), "product-1");
  drag.move(pointer({ clientX: 111, pointerType: "touch" }));
  drag.end(pointer({ clientX: 111, pointerType: "touch" }));
  assert.equal(drag.consumeActivation("product-1"), false);
});

test("secondary, non-primary, cancelled and mismatched pointer gestures never activate", () => {
  const secondary = createViewerPointerIntentTracker();
  secondary.begin(pointer({ button: 2 }), "product-1");
  secondary.end(pointer({ button: 2 }));
  assert.equal(secondary.consumeActivation("product-1"), false);

  const nonPrimary = createViewerPointerIntentTracker();
  nonPrimary.begin(pointer({ isPrimary: false, pointerId: 2, pointerType: "touch" }), "product-1");
  nonPrimary.end(pointer({ isPrimary: false, pointerId: 2, pointerType: "touch" }));
  assert.equal(nonPrimary.consumeActivation("product-1"), false);

  const cancelled = createViewerPointerIntentTracker();
  cancelled.begin(pointer(), "product-1");
  cancelled.cancel(pointer());
  cancelled.end(pointer());
  assert.equal(cancelled.consumeActivation("product-1"), false);

  const mismatch = createViewerPointerIntentTracker();
  mismatch.begin(pointer(), "product-1");
  mismatch.move(pointer({ pointerId: 9, clientX: 200 }));
  mismatch.end(pointer({ pointerId: 9 }));
  assert.equal(mismatch.consumeActivation("product-1"), false);
});

test("a target can be attached after pointer-down for touch raycasting", () => {
  const tracker = createViewerPointerIntentTracker();
  tracker.begin(pointer({ pointerType: "touch" }), null);
  tracker.setDownTarget(1, "product-1");
  tracker.end(pointer({ pointerType: "touch" }));

  assert.equal(tracker.consumeActivation("product-1"), true);
});
