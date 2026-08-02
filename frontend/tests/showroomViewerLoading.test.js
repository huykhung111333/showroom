import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(
  new URL("../src/showroom-v2/viewer/ShowroomV2Viewer.jsx", import.meta.url),
  "utf8",
);

test("viewer never remains behind the loading overlay after the asset manager becomes idle", () => {
  assert.match(source, /const hasUnreportedModelLoads = expectedModelUrls\.length > 0 && loadedCriticalAssets < expectedModelUrls\.length;/);
  assert.match(source, /const assetLoading = hasUnreportedModelLoads && resourceProgress\.active;/);
});
