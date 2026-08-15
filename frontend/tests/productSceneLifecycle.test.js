import assert from "node:assert/strict";
import test from "node:test";
import { createSceneLifecycleController } from "../src/scene-preparation/sceneLifecycleController.js";

const manifest = [
  { id: "model", required: true, canDegrade: false },
  { id: "environment", required: true, canDegrade: true },
];

test("a repeat identical resource-ready event notifies subscribers exactly once, not forever", () => {
  // Regression: a non-memoized onModelReady/onEnvironmentReady callback
  // re-fires on every parent render because its identity changes each time
  // (useProductSceneLifecycle returns a fresh object every call). Each
  // refire redispatches the same RESOURCE_READY event. If the controller
  // renotified on every one of those repeats, React would re-render ->
  // refire the effect -> dispatch again, forever. Caught by a live
  // showroom.smoke.spec.js run (a "Showcase" button Playwright could never
  // click because the page never stopped re-rendering), not by any test
  // above this one — none of them dispatch the same event twice.
  const controller = createSceneLifecycleController({ generation: "g1", manifest });
  let notifications = 0;
  controller.subscribe(() => { notifications += 1; });
  controller.start();

  controller.reportResourceReady("model");
  controller.reportResourceReady("model");
  controller.reportResourceReady("model");
  assert.equal(notifications, 1, "three identical repeat events must notify only once");

  controller.dispose();
});

test("survives React StrictMode's dev mount -> cleanup -> mount double-invoke", (t) => {
  // useProductSceneLifecycle's effect body is `controller.start(); return () =>
  // controller.dispose();`. StrictMode (src/main.jsx wraps the whole app in
  // it) runs that exact mount/cleanup/mount sequence once in dev, on the very
  // same controller instance (useMemo only recreates it when `generation`
  // changes). A controller whose dispose() permanently wedges itself would
  // silently drop every real RESOURCE_READY/FAILED event and every timer for
  // the rest of the component's life — exactly the regression this proves.
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const controller = createSceneLifecycleController({
    generation: "g1",
    manifest: [{ id: "model", required: true, canDegrade: false }],
    timeouts: { model: 8_000 },
  });

  controller.start(); // mount
  controller.dispose(); // StrictMode's simulated cleanup
  controller.start(); // StrictMode's simulated remount — the real, lasting one

  controller.reportResourceReady("model");
  assert.equal(controller.getState().status, "preparing", "a real event after the double-invoke must not be dropped");

  controller.dispose();
});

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

test("a resource that becomes ready cannot be overwritten by its stale timeout", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const controller = createSceneLifecycleController({
    generation: "g1",
    manifest: [{ id: "model", required: true, canDegrade: false }],
    timeouts: { model: 8_000 },
  });
  controller.start();

  t.mock.timers.tick(2_000);
  controller.reportResourceReady("model");
  controller.completeRendererPreparation("ready");
  assert.equal(controller.getState().status, "ready");

  t.mock.timers.tick(10_000);
  assert.equal(controller.getState().status, "ready");
  assert.equal(controller.getState().resources.model, "ready");

  controller.dispose();
});

test("a resource failure keeps its original reason after the timeout budget passes", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const controller = createSceneLifecycleController({
    generation: "g1",
    manifest: [{ id: "model", required: true, canDegrade: false }],
    timeouts: { model: 8_000 },
  });
  controller.start();

  controller.reportResourceFailed("model", "HTTP_404");
  t.mock.timers.tick(8_000);

  assert.equal(controller.getState().status, "failed");
  assert.equal(controller.getState().resources.model, "failed");
  assert.equal(controller.getState().result, "HTTP_404");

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

test("a never-settling renderer preparation becomes a recoverable failure", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const controller = createSceneLifecycleController({
    generation: "g1",
    manifest: [{ id: "model", required: true, canDegrade: false }],
    timeouts: { model: 8_000, renderer: 5_000 },
  });
  controller.start();
  controller.reportResourceReady("model");
  assert.equal(controller.getState().status, "preparing");

  t.mock.timers.tick(4_999);
  assert.equal(controller.getState().status, "preparing");
  t.mock.timers.tick(1);
  assert.equal(controller.getState().status, "failed");
  assert.equal(controller.getState().result, "renderer_preparation_timeout");
  controller.dispose();
});
