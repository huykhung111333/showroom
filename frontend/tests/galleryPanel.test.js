import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { duplicateCandidateCount, hasDuplicateCandidates } from "../src/admin/editor/galleryDuplicateWarning.js";

// GalleryPanel is a React component (no DOM renderer under node --test), so we
// assert on its source, same pattern as hotspotForm.test.js.
const panelSource = readFileSync(new URL("../src/admin/editor/GalleryPanel.jsx", import.meta.url), "utf8");
const apiSource = readFileSync(new URL("../src/admin/adminApi.js", import.meta.url), "utf8");
// X3 (MAINT-002) split .pe-* rules out of index.css into their own
// ownership file, loaded by ProductVisualEditorPage.jsx — concatenate both
// so these source-text assertions still find them.
function readEditorCss() {
  return readFileSync(new URL("../src/index.css", import.meta.url), "utf8")
    + "\n"
    + readFileSync(new URL("../src/admin/editor/productEditor.css", import.meta.url), "utf8");
}

describe("GalleryPanel asset purpose tags", () => {
  it("filters the image library picker by purpose tag, not the whole IMAGE pool", () => {
    assert.ok(
      panelSource.includes('tags: ["PRODUCT_GALLERY", "CAPTURE"]'),
      "gallery/thumbnail picker must scope the paginated asset query by purpose tag",
    );
  });

  it("tags newly-uploaded images as PRODUCT_GALLERY at creation time", () => {
    assert.ok(
      panelSource.includes('tags: ["PRODUCT_GALLERY"]'),
      "createUpload call must tag new uploads so they're visible to tag-filtered pickers",
    );
  });
});

describe("GalleryPanel media overview", () => {
  it("shows a disabled current-view capture preview action in the panel", () => {
    assert.ok(panelSource.includes('data-testid="gallery-capture-preview"'));
    assert.ok(panelSource.includes("disabled"));
  });

  it("separates catalog-cover and gallery management into dedicated dialogs", () => {
    assert.ok(panelSource.includes("coverManagerOpen"));
    assert.ok(panelSource.includes("galleryManagerOpen"));
    assert.ok(panelSource.includes("pe-cover-manager"));
    assert.ok(panelSource.includes("pe-gallery-manager"));
  });

  it("keeps both the panel summary and gallery manager in a vertical list", () => {
    assert.ok(panelSource.includes("pe-media-summary-list"));
    assert.ok(panelSource.includes("pe-gallery-list"));
    const cssSource = readEditorCss();
    assert.ok(cssSource.includes(".pe-media-summary-list { display: grid; grid-template-columns: 1fr;"));
    assert.ok(cssSource.includes(".pe-gallery-manager .pe-gallery-list { grid-template-columns: 1fr;"));
  });

  it("does not leave the other manager's sections in the dialog layout", () => {
    const cssSource = readEditorCss();
    assert.ok(cssSource.includes(".pe-media-manager .pe-editor-section.is-hidden { display: none; }"));
  });

  it("caps the gallery at ten images and preserves drag reorder affordance", () => {
    assert.ok(panelSource.includes("MAX_GALLERY_IMAGES = 10"));
    assert.ok(panelSource.includes("galleryAtCapacity"));
    assert.ok(panelSource.includes("draggable"));
  });

  it("uses stable cover and split gallery manager layouts", () => {
    const cssSource = readEditorCss();
    assert.ok(cssSource.includes(".pe-media-manager__surface {"));
    assert.ok(cssSource.includes("height: min(680px, calc(100vh - 48px));"));
    assert.ok(cssSource.includes(".pe-gallery-manager__surface { grid-template-columns:"));
  });

  it("uses the same two-pane manager model for the catalog cover", () => {
    assert.ok(panelSource.includes("pe-cover-selected-pane"));
    const cssSource = readEditorCss();
    assert.ok(cssSource.includes(".pe-cover-manager__surface { grid-template-columns:"));
    assert.ok(cssSource.includes(".pe-cover-manager .pe-thumbnail-card__media"));
  });

  it("shares the gallery library and upload pane with the catalog-cover manager", () => {
    assert.ok(
      panelSource.includes('coverManagerOpen ? "pe-cover-manager__surface" : "pe-gallery-manager__surface"'),
      "the rendered surface must opt into the active manager's two-pane layout",
    );
    assert.ok(
      panelSource.includes('const uploadTarget = coverManagerOpen ? "cover" : "gallery"'),
      "file selection must remember which manager owns the upload",
    );
    assert.ok(
      panelSource.includes('setThumbnailAsset(completed.id)'),
      "a READY cover upload must immediately become the catalog cover",
    );
    assert.ok(
      !panelSource.includes('pe-gallery-library-pane${coverManagerOpen ? " is-hidden" : ""}'),
      "the shared library/upload pane must remain visible in the cover manager",
    );
  });
});

describe("adminApi loadAdminAssetsPage tags param", () => {
  it("serializes an optional tags array into the query string", () => {
    assert.ok(apiSource.includes("options.tags"), "loadAdminAssetsPage must forward options.tags");
  });
});

describe("gallery duplicate-warning helper", () => {
  it("flags a completed upload only when it carries at least one candidate", () => {
    assert.equal(hasDuplicateCandidates({ duplicateCandidates: [{ id: "a" }] }), true);
    assert.equal(hasDuplicateCandidates({ duplicateCandidates: [] }), false);
    assert.equal(hasDuplicateCandidates({}), false);
    assert.equal(hasDuplicateCandidates(null), false);
  });

  it("counts candidates for the pluralized warning copy", () => {
    assert.equal(duplicateCandidateCount({ duplicateCandidates: [{ id: "a" }, { id: "b" }] }), 2);
    assert.equal(duplicateCandidateCount({}), 0);
  });
});

describe("GalleryPanel duplicate warning wiring", () => {
  it("renders an advisory (non-error) duplicate notice after a ready upload", () => {
    assert.ok(
      panelSource.includes("hasDuplicateCandidates(upload.asset)"),
      "the panel must gate the warning on the completed upload's duplicateCandidates",
    );
    assert.ok(
      panelSource.includes('t("galleryPanel.possibleDuplicate"'),
      "the panel must use the advisory possibleDuplicate copy",
    );
    assert.ok(
      panelSource.includes('className="pe-warning"'),
      "the duplicate notice must be styled as a warning, not an error",
    );
  });
});
