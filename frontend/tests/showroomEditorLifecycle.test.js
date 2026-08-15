import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

const editorSource = fs.readFileSync(new URL("../src/admin/ShowroomEditorPage.jsx", import.meta.url), "utf8");
const sceneSource = fs.readFileSync(new URL("../src/showroom-v2/ShowroomV2Scene.jsx", import.meta.url), "utf8");

test("editor scene lifecycle owns a generation, reports failures, and exposes retry without reloading the page", () => {
  assert.ok(editorSource.indexOf("useShowroomSceneLifecycle") < editorSource.indexOf("<Canvas"));
  assert.match(editorSource, /reportResourceFailed\(resourceId, "model_load_failed"\)/);
  assert.match(editorSource, /reportResourceFailed\("environment", "environment_load_failed"\)/);
  assert.match(editorSource, /CanvasSceneRecoveryNotice/);
  assert.match(editorSource, /lifecycle\.retryResource\(resourceId\)/);
  assert.doesNotMatch(editorSource, /retryFailedSceneAssets[\s\S]*location\.reload/);
});

test("editor temporarily falls back when HDR fails and the scene boundary renders a studio environment", () => {
  assert.match(editorSource, /const environmentUnavailable = \["failed", "timed_out"\]/);
  assert.match(editorSource, /hdrPublicUrl: environmentUnavailable \? null : runtimeEnvironmentUrl/);
  assert.match(sceneSource, /fallback=\{<DefaultStudioEnvironment/);
});
