import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// GalleryPanel is a React component (no DOM renderer under node --test), so we
// assert on its source, same pattern as hotspotForm.test.js.
const panelSource = readFileSync(new URL("../src/admin/editor/GalleryPanel.jsx", import.meta.url), "utf8");
const apiSource = readFileSync(new URL("../src/admin/adminApi.js", import.meta.url), "utf8");

describe("GalleryPanel asset purpose tags", () => {
  it("filters the image library picker by purpose tag, not the whole IMAGE pool", () => {
    assert.ok(
      panelSource.includes('tags: ["PRODUCT_GALLERY", "CAPTURE"]'),
      "gallery/thumbnail picker must scope loadAdminAssets by purpose tag",
    );
  });

  it("tags newly-uploaded images as PRODUCT_GALLERY at creation time", () => {
    assert.ok(
      panelSource.includes('tags: ["PRODUCT_GALLERY"]'),
      "createUpload call must tag new uploads so they're visible to tag-filtered pickers",
    );
  });
});

describe("adminApi loadAdminAssets tags param", () => {
  it("serializes an optional tags array into the query string", () => {
    assert.ok(apiSource.includes("options.tags"), "loadAdminAssets must forward options.tags");
  });
});
