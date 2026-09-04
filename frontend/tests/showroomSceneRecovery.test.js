import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

const source = fs.readFileSync(new URL("../src/showroom-v2/viewer/ShowroomV2Viewer.jsx", import.meta.url), "utf8");

test("showroom lifecycle controller is mounted above Canvas and reaches recoverable failure UI", () => {
  assert.ok(source.indexOf("useShowroomSceneLifecycle") < source.indexOf("<Canvas"));
  assert.match(source, /lifecycleFailed[\s\S]*retryScenePreparation/);
  assert.match(source, /useGLTF\.clear/);
  assert.match(source, /setSceneAttempt\(\(current\) => current \+ 1\)/);
  assert.doesNotMatch(source.match(/function retryScenePreparation[\s\S]*?\n[ ]{2}\}/)?.[0] ?? "", /location\.reload/);
});

test("showroom model and environment errors report into the lifecycle", () => {
  assert.match(source, /reportResourceFailed\(id, "model_load_failed"\)/);
  assert.match(source, /reportResourceFailed\("environment", "environment_load_failed"\)/);
});

test("showroom telemetry covers selection, renderer pressure, terminal preparation, and context loss", () => {
  assert.match(source, /showroom3d\.asset_selection/);
  assert.match(source, /showroom3d\.renderer_tier/);
  assert.match(source, /showroom3d\.frame_time/);
  assert.match(source, /webgl_context_lost/);
});
