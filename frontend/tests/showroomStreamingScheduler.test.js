import assert from "node:assert/strict";
import test from "node:test";
import {
  buildShowroomStreamingPlan,
  createShowroomStreamingScheduler,
} from "../src/showroom-v2/viewer/showroomStreamingScheduler.js";

const placements = [
  { id: "near", visible: true, modelUrl: "https://cdn.example/near.glb", position: [0, 0, -4] },
  { id: "front", visible: true, modelUrl: "https://cdn.example/front.glb", position: [0, 0, -10] },
  { id: "far", visible: true, modelUrl: "https://cdn.example/far.glb", position: [0, 0, -50] },
  { id: "duplicate", visible: true, modelUrl: "https://cdn.example/near.glb", position: [20, 0, 0] },
];

test("streaming plan deduplicates URLs and keeps only the closest initial assets critical", () => {
  const plan = buildShowroomStreamingPlan(placements, {
    spawnPosition: [0, 0, 0],
    spawnDirection: [0, 0, -1],
    tier: "constrained",
  });

  assert.deepEqual(plan.criticalUrls, ["https://cdn.example/near.glb", "https://cdn.example/front.glb"]);
  assert.deepEqual(plan.deferredUrls, ["https://cdn.example/far.glb"]);
});

test("scheduler starts only its bounded critical batch and releases one URL per settled asset", () => {
  const scheduler = createShowroomStreamingScheduler({
    criticalUrls: ["near", "front"],
    deferredUrls: ["far", "side"],
    maxConcurrent: 2,
  });

  assert.deepEqual(scheduler.getSnapshot().requestedUrls, ["near", "front"]);
  scheduler.markSettled("near");
  assert.deepEqual(scheduler.getSnapshot().requestedUrls, ["near", "front", "far"]);
  scheduler.markSettled("front");
  assert.deepEqual(scheduler.getSnapshot().requestedUrls, ["near", "front", "far", "side"]);
});

test("scheduler reprioritizes only unrequested deferred URLs when the visitor changes area", () => {
  const scheduler = createShowroomStreamingScheduler({
    criticalUrls: ["near"],
    deferredUrls: ["far", "side"],
    maxConcurrent: 1,
  });

  scheduler.prioritize(["side", "far"]);
  scheduler.markSettled("near");

  assert.deepEqual(scheduler.getSnapshot().requestedUrls, ["near", "side"]);
});
