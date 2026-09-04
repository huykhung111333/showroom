import assert from "node:assert/strict";
import test from "node:test";
import { createIntroPlaybackGate } from "../src/camera-motion/introPlaybackGate.js";

test("delayed room readiness starts an automatic intro once instead of replaying it", () => {
  const gate = createIntroPlaybackGate();
  const requestKey = "sofa:experience:opening";

  assert.equal(gate.claim({ enabled: true, ready: false, requestKey }), false);
  assert.equal(gate.claim({ enabled: true, ready: true, requestKey }), true);
  assert.equal(gate.claim({ enabled: true, ready: true, requestKey }), false);
});

test("a new scene generation can play its own automatic intro", () => {
  const gate = createIntroPlaybackGate();

  assert.equal(gate.claim({ enabled: true, ready: true, requestKey: "sofa:experience:opening" }), true);
  assert.equal(gate.claim({ enabled: true, ready: true, requestKey: "chair:experience:opening" }), true);
});
