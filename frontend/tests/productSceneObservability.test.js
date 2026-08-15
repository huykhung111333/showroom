import assert from "node:assert/strict";
import test from "node:test";
import { createSceneLifecycleController } from "../src/scene-preparation/sceneLifecycleController.js";
import { sanitizeProduct3dAttributes, sanitizeShowroomEditorAttributes } from "../src/monitoring.js";

const manifest = [
  { id: "model", required: true, canDegrade: false },
  { id: "environment", required: true, canDegrade: true },
];

test("terminal report includes generation, reason, result, retry count, and duration", () => {
  const reports = [];
  const controller = createSceneLifecycleController({
    generation: "g1",
    manifest,
    onTerminal: (payload) => reports.push(payload),
  });
  controller.start();
  controller.reportResourceReady("model");
  controller.reportResourceFailed("environment", "HDR_LOAD");
  controller.completeRendererPreparation("ready");

  assert.equal(reports.length, 1);
  assert.equal(reports[0].generation, "g1");
  assert.equal(reports[0].reason, "HDR_LOAD");
  assert.equal(reports[0].result, "degraded");
  assert.equal(reports[0].retryCount, 0);
  assert.equal(typeof reports[0].durationMs, "number");

  controller.dispose();
});

test("a retry that reopens a settled generation gets its own terminal report, with the retry counted", () => {
  const reports = [];
  const controller = createSceneLifecycleController({
    generation: "g1",
    manifest: [{ id: "model", required: true, canDegrade: false }],
    onTerminal: (payload) => reports.push(payload),
  });
  controller.start();
  controller.reportResourceFailed("model", "MODEL_LOAD");
  assert.equal(reports.length, 1);
  assert.equal(reports[0].result, "failed");
  assert.equal(reports[0].retryCount, 0);

  controller.retryResource("model");
  controller.reportResourceReady("model");
  controller.completeRendererPreparation("ready");

  assert.equal(reports.length, 2, "the retry's own outcome must be reported, not swallowed by the one-shot latch");
  assert.equal(reports[1].result, "ready");
  assert.equal(reports[1].retryCount, 1);

  controller.dispose();
});

test("sanitizeProduct3dAttributes whitelists retry_count without hashing it like an asset identifier", () => {
  const safe = sanitizeProduct3dAttributes({
    generation: "https://cdn.example/models/secret-product.glb:studio",
    reason: "ok",
    result: "ready",
    retry_count: 2,
    unlisted_key: "must not appear",
  });

  assert.equal(safe.retry_count, "2");
  assert.equal(safe.unlisted_key, undefined, "keys outside the whitelist must be dropped");
  assert.ok(!safe.generation.includes("secret-product"), "generation must be opaque, never the raw model URL");
});

test("showroom editor funnel attributes are closed-vocabulary and never retain content", () => {
  const safe = sanitizeShowroomEditorAttributes({
    action: "publish",
    result: "failed",
    reason: "conflict",
    source: "readiness",
    showroomId: "private-showroom-id",
    assetName: "secret catalogue name",
    url: "https://cdn.example/private.glb",
    message: "free text must never be emitted",
  });

  assert.deepEqual(safe, {
    action: "publish",
    result: "failed",
    reason: "conflict",
    source: "readiness",
  });
});
