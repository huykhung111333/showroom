import assert from "node:assert/strict";
import test from "node:test";
import { resolvePostProcessingPreparation } from "../src/showroom-v2/showroomPostProcessingReadiness.js";

test("enabled post-processing keeps the viewer gated until its current generation has prepared", () => {
  assert.deepEqual(resolvePostProcessingPreparation({ enabled: true, generation: "room:1" }), {
    pending: true,
    renderEffects: true,
  });
  assert.deepEqual(resolvePostProcessingPreparation({ enabled: true, generation: "room:1", preparedGeneration: "room:1" }), {
    pending: false,
    renderEffects: true,
  });
});

test("a post-processing failure releases the viewer in degraded mode", () => {
  assert.deepEqual(resolvePostProcessingPreparation({ enabled: true, generation: "room:1", failedGeneration: "room:1" }), {
    pending: false,
    renderEffects: false,
  });
});
