import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(new URL("../src/admin/showroom-editor/useShowroomSceneResources.js", import.meta.url), "utf8");

test("Showroom scene resources own generation, retry attempts, and degraded HDR readiness", () => {
  assert.match(source, /useShowroomSceneLifecycle/);
  assert.match(source, /withRetryCacheBuster/);
  assert.match(source, /environmentUnavailable/);
  assert.match(source, /retryFailedSceneAssets/);
  assert.match(source, /handlePlacementModelError/);
  assert.match(source, /handleEnvironmentError/);
});

test("Showroom scene readiness does not wait for a global loader after every tracked asset is ready", () => {
  assert.match(source, /const combinedLoading = lifecycleLoading \|\| assetLoading;/);
  assert.doesNotMatch(source, /\(!warmedUp && resourceProgress\.active\)/);
});
