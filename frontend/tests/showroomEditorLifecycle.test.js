import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

const editorSource = fs.readFileSync(new URL("../src/admin/ShowroomEditorPage.jsx", import.meta.url), "utf8");
const viewportSource = fs.readFileSync(new URL("../src/admin/showroom-editor/ShowroomEditorViewport.jsx", import.meta.url), "utf8");
const resourcesSource = fs.readFileSync(new URL("../src/admin/showroom-editor/useShowroomSceneResources.js", import.meta.url), "utf8");
const sceneSource = fs.readFileSync(new URL("../src/showroom-v2/ShowroomV2Scene.jsx", import.meta.url), "utf8");
const sceneStyles = fs.readFileSync(new URL("../src/showroom-v2/showroomV2.css", import.meta.url), "utf8");

test("editor scene lifecycle owns a generation, reports failures, and exposes retry without reloading the page", () => {
  assert.match(editorSource, /useShowroomSceneResources/);
  assert.ok(resourcesSource.indexOf("useShowroomSceneLifecycle") < resourcesSource.indexOf("return {"));
  assert.match(resourcesSource, /reportResourceFailed\(resourceId, "model_load_failed"\)/);
  assert.match(resourcesSource, /reportResourceFailed\("environment", "environment_load_failed"\)/);
  assert.match(viewportSource, /CanvasSceneRecoveryNotice/);
  assert.match(resourcesSource, /lifecycle\.retryResource\(resourceId\)/);
  assert.doesNotMatch(resourcesSource, /retryFailedSceneAssets[\s\S]*location\.reload/);
});

test("editor temporarily falls back when HDR fails and the scene boundary renders a studio environment", () => {
  assert.match(resourcesSource, /const environmentUnavailable = \["failed", "timed_out"\]/);
  assert.match(resourcesSource, /hdrPublicUrl: environmentUnavailable \? null : runtimeEnvironmentUrl/);
  assert.match(sceneSource, /fallback=\{<DefaultStudioEnvironment/);
});

test("loading overlay suppresses Drei HTML labels until the scene is ready", () => {
  assert.match(viewportSource, /const showLoadingOverlay = !v\.sceneReady && !v\.lifecycleFailed && v\.placements\.length > 0;/);
  assert.match(viewportSource, /is-scene-loading/);
  assert.match(sceneStyles, /\.v2-viewport\.is-scene-loading > :not\(\.v2-canvas-asset-loading\)/);
});
