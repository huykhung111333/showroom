import assert from "node:assert/strict";
import test from "node:test";
import { createSceneLifecycleController } from "../src/scene-preparation/sceneLifecycleController.js";

const manifest = [
  { id: "model", required: true, canDegrade: false },
  { id: "environment", required: true, canDegrade: true },
];

test("controller reaches ready and prepares the renderer exactly once", () => {
  const controller = createSceneLifecycleController({ generation: "g1", manifest });
  const snapshots = [];
  controller.subscribe((state) => snapshots.push(state));
  controller.start();

  controller.reportResourceReady("model");
  controller.reportResourceReady("environment");
  assert.equal(controller.getState().status, "preparing");

  controller.completeRendererPreparation("ready");
  assert.equal(controller.getState().status, "ready");

  // A stale/duplicate completion for the same generation must not be able to
  // move a settled scene backward or re-trigger preparation.
  controller.completeRendererPreparation("timeout");
  assert.equal(controller.getState().status, "ready", "PREPARED is only accepted while status is 'preparing'");

  controller.dispose();
});

test("a disposed controller ignores every further event, including its own late completion", () => {
  const controller = createSceneLifecycleController({ generation: "g1", manifest });
  controller.start();
  controller.reportResourceReady("model");
  controller.reportResourceReady("environment");
  assert.equal(controller.getState().status, "preparing");

  controller.dispose();
  controller.completeRendererPreparation("ready");
  assert.equal(controller.getState().status, "preparing", "dispose() freezes the snapshot, even against its own async completion");
});

test("a never-settling model resource times out to failed without any external unmount", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const controller = createSceneLifecycleController({
    generation: "g1",
    manifest: [{ id: "model", required: true, canDegrade: false }],
    timeouts: { model: 8_000 },
  });
  controller.start();

  t.mock.timers.tick(7_999);
  assert.equal(controller.getState().status, "loading", "must not fire early");

  t.mock.timers.tick(1);
  assert.equal(controller.getState().status, "failed");
  assert.equal(controller.getState().resources.model, "timed_out");

  controller.dispose();
});

test("a never-settling HDR resource degrades instead of failing the scene", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const controller = createSceneLifecycleController({
    generation: "g1",
    manifest,
    timeouts: { model: 8_000, environment: 4_000 },
  });
  controller.start();
  controller.reportResourceReady("model");

  t.mock.timers.tick(4_000);
  assert.equal(controller.getState().status, "preparing");

  controller.completeRendererPreparation("ready");
  assert.equal(controller.getState().status, "degraded");
  assert.equal(controller.getState().resources.environment, "timed_out");

  controller.dispose();
});

test("retry rearms a fresh timeout window for just the failed resource", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const controller = createSceneLifecycleController({
    generation: "g1",
    manifest: [{ id: "model", required: true, canDegrade: false }],
    timeouts: { model: 8_000 },
  });
  controller.start();

  t.mock.timers.tick(8_000);
  assert.equal(controller.getState().status, "failed");

  controller.retryResource("model");
  assert.equal(controller.getState().status, "loading");

  t.mock.timers.tick(7_999);
  assert.equal(controller.getState().status, "loading", "the new attempt gets its own full budget");

  t.mock.timers.tick(1);
  assert.equal(controller.getState().status, "failed");
  assert.equal(controller.getState().attempts.model, 1);

  controller.dispose();
});

test("dispose() clears pending timers so they cannot fire after teardown", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const controller = createSceneLifecycleController({
    generation: "g1",
    manifest: [{ id: "model", required: true, canDegrade: false }],
    timeouts: { model: 8_000 },
  });
  controller.start();
  controller.dispose();

  t.mock.timers.tick(8_000);
  assert.equal(controller.getState().status, "loading", "no timeout may fire once disposed");
});

test("getState returns an immutable snapshot for the currently active generation", () => {
  const controller = createSceneLifecycleController({ generation: "g1", manifest });
  controller.start();
  const before = controller.getState();
  controller.reportResourceReady("model");
  const after = controller.getState();
  assert.notEqual(before, after, "each transition produces a new snapshot object");
  assert.equal(before.status, "loading", "the earlier snapshot reference is never mutated in place");
  controller.dispose();
});
