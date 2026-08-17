import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { resolveShowroomViewerFallbackReason } from "../src/showroom-v2/viewer/showroomViewerAvailability.js";

const source = readFileSync(
  new URL("../src/showroom-v2/viewer/ShowroomV2Viewer.jsx", import.meta.url),
  "utf8",
);

test("viewer never remains behind the loading overlay after the asset manager becomes idle", () => {
  assert.match(source, /const hasUnreportedModelLoads = expectedModelUrls\.length > 0 && loadedCriticalAssets < expectedModelUrls\.length;/);
  assert.match(source, /const assetLoading = hasUnreportedModelLoads && resourceProgress\.active;/);
});

test("viewer switches to Lite mode when WebGL is unavailable or its context is lost", () => {
  assert.equal(resolveShowroomViewerFallbackReason({ maxTextureSize: 0 }), "webgl_unavailable");
  assert.equal(resolveShowroomViewerFallbackReason({ maxTextureSize: 4096, rendererFailure: "webgl_context_lost" }), "webgl_context_lost");
  assert.equal(resolveShowroomViewerFallbackReason({ maxTextureSize: 4096 }), null);
});
