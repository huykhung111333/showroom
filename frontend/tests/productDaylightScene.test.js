import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("Product scenes render a selected Experience GLB and suppress the generic floor", async () => {
  const [viewer, editor] = await Promise.all([
    readFile(new URL("../src/viewer/ProductViewerScene.jsx", import.meta.url), "utf8"),
    readFile(new URL("../src/admin/editor/EditorScene.jsx", import.meta.url), "utf8"),
  ]);
  for (const source of [viewer, editor]) {
    assert.match(source, /viewMode === "experience"/);
    assert.match(source, /ProductExperienceRoom/);
    assert.match(source, /productTransform/);
    assert.doesNotMatch(source, /ProductDaylightRoom/);
  }
});
