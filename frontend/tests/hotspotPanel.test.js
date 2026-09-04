import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// HotspotPanel is a React component (no DOM renderer under node --test), so we
// assert on its source plus the i18n keys the new list actions depend on.
const panelSource = readFileSync(new URL("../src/admin/editor/HotspotPanel.jsx", import.meta.url), "utf8");
const toolbarSource = readFileSync(new URL("../src/admin/editor/CanvasToolbar.jsx", import.meta.url), "utf8");
// X3 (MAINT-002) split .pe-* rules out of index.css into their own
// ownership file, loaded by ProductVisualEditorPage.jsx — concatenate both
// so these source-text assertions still find them.
const editorStyles = readFileSync(new URL("../src/index.css", import.meta.url), "utf8")
  + "\n"
  + readFileSync(new URL("../src/admin/editor/productEditor.css", import.meta.url), "utf8");
const en = JSON.parse(readFileSync(new URL("../src/i18n/locales/en/editor.json", import.meta.url), "utf8"));
const vi = JSON.parse(readFileSync(new URL("../src/i18n/locales/vi/editor.json", import.meta.url), "utf8"));

describe("HotspotPanel list actions", () => {
  it("resets the hotspot row button inside the inspector container", () => {
    assert.match(
      editorStyles,
      /\.pe-hotspot-inspector button\.pe-hotspot-card-select\s*\{/,
      "the row button must not fall back to the browser's default button layout",
    );
  });

  it("removes duplicate and dedicated fly-to buttons from the compact hotspot row", () => {
    assert.ok(!panelSource.includes("Copy"), "must not render the duplicate icon");
    assert.ok(!panelSource.includes("duplicateHotspot"), "must not wire duplicateHotspot from the list UI");
    assert.ok(!panelSource.includes("hotspotPanel.duplicateHotspot"), "duplicate label key must not be used by the list UI");
    assert.ok(!panelSource.includes("hotspotPanel.flyToHotspot"), "fly-to label key must not be used by the list UI");
  });

  it("clicking a hotspot row selects it and previews focus only when changing selection", () => {
    assert.ok(panelSource.includes("previewHotspot"), "row activation must reuse previewHotspot");
    assert.ok(panelSource.includes("activateHotspot"), "row activation must be centralized");
    assert.ok(panelSource.includes('previewHotspot(hotspotId, "focus")'), "changing rows previews the saved focus");
    assert.ok(!panelSource.includes("selected ? null : hotspotId"), "clicking the active row must not toggle selection off");
  });

  it("keeps row activation separate from nested action buttons for keyboard users", () => {
    assert.ok(panelSource.includes("pe-hotspot-card-select"), "row selection must live in its own button");
    assert.ok(!panelSource.includes('role="button"'), "list item must not masquerade as a button while containing buttons");
    assert.ok(!panelSource.includes("tabIndex={0}"), "list item must not create a competing keyboard stop");
  });

  it("shows a visible drag handle affordance", () => {
    assert.ok(panelSource.includes("GripVertical"), "must render a drag-handle icon");
  });

  it("aligns the numbered marker with the title row and reserves the accent border for saved camera views", () => {
    assert.match(
      editorStyles,
      /\.pe-panel button\.pe-hotspot-card-select,\s*\.pe-hotspot-inspector button\.pe-hotspot-card-select\s*\{[^}]*grid-template-rows:\s*auto auto/,
    );
    assert.match(editorStyles, /\.pe-hotspot-card-index\s*\{[^}]*grid-column:\s*2[^}]*grid-row:\s*1/);
    assert.match(editorStyles, /\.pe-hotspot-card-title\s*\{[^}]*grid-column:\s*3[^}]*grid-row:\s*1/);
    assert.match(editorStyles, /\.pe-hotspot-card-meta\s*\{[^}]*grid-column:\s*3[^}]*grid-row:\s*2/);
    assert.ok(panelSource.includes("has-saved-focus"));
    assert.ok(!panelSource.includes("has-anchor-fallback"));
    assert.match(editorStyles, /\.pe-hotspot-card-item\.has-saved-focus\s*\{/);
  });

  it("consolidates secondary hotspot actions into one labelled overflow menu", () => {
    assert.ok(panelSource.includes('import { ActionMenu } from "../primitives/ActionMenu.jsx"'));
    assert.ok(panelSource.includes('key: "move-up"'));
    assert.ok(panelSource.includes('key: "move-down"'));
    assert.ok(panelSource.includes('key: "move"'));
    assert.ok(panelSource.includes('key: "remove"'));
    assert.match(editorStyles, /\.pe-hotspot-card-actions\s*\{[^}]*align-self:\s*center/);
  });

  it("keeps annotation creation in the inspector instead of the global canvas toolbar", () => {
    assert.ok(!panelSource.includes("undoHotspot"));
    assert.ok(!panelSource.includes("redoHotspot"));
    assert.ok(panelSource.includes("setHotspotPlacementMode"));
    assert.ok(panelSource.includes("hotspotPanel.addHotspot"));
    assert.ok(!toolbarSource.includes("MapPin"));
    assert.ok(!toolbarSource.includes("placeHotspotOnModel"));
    assert.ok(!toolbarSource.includes("placeHotspotOnFloor"));
  });

  it("keeps the hotspot total on the same header row as its title", () => {
    assert.match(
      panelSource,
      /<div className="pe-hotspot-head">\s*<h3 className="pe-panel-title">\{t\("hotspotPanel\.title"\)\}<\/h3>\s*<span>\{hotspots\.length\}\/50<\/span>\s*<\/div>/,
    );
  });

  it("keeps the creation action compact and groups navigation settings with context", () => {
    assert.match(editorStyles, /\.pe-hotspot-place-card button:not\(\.pe-editor-icon-button\)[^{]*\{[^}]*white-space:\s*nowrap/);
    assert.match(editorStyles, /\.pe-hotspot-card-item button\.pe-editor-icon-button\s*\{/);
    assert.ok(panelSource.includes("pe-hotspot-navigation-card"));
    assert.ok(panelSource.includes("pe-hotspot-navigation-control"));
    assert.match(editorStyles, /\.pe-hotspot-navigation-card\s*\{/);
    assert.ok(panelSource.includes("hotspotPanel.navigationDescription"));
  });

  it("provides explicit keyboard reorder actions", () => {
    assert.ok(panelSource.includes("moveHotspotUp"));
    assert.ok(panelSource.includes("moveHotspotDown"));
  });

  it("wires move-mode (re-anchor) actions", () => {
    assert.ok(panelSource.includes("startMovingHotspot"), "must start move-mode");
    assert.ok(panelSource.includes("stopMovingHotspot"), "must be able to cancel move-mode");
    assert.ok(panelSource.includes("hotspotPanel.moveHotspot"), "move label key");
    assert.ok(panelSource.includes("hotspotPanel.cancelMove"), "cancel-move label key");
  });
});

describe("editor i18n has the new list-action labels in both locales", () => {
  for (const [name, dict] of [["en", en], ["vi", vi]]) {
    it(`${name} defines the remaining compact-row action labels`, () => {
      assert.equal(typeof dict.hotspotPanel?.clickCount_other, "string");
      assert.equal(typeof dict.hotspotPanel?.moveHotspot, "string");
      assert.equal(typeof dict.hotspotPanel?.removeHotspot, "string");
      assert.equal(typeof dict.hotspotPanel?.addHotspot, "string");
      assert.equal(typeof dict.hotspotPanel?.moreActions, "string");
      assert.equal(typeof dict.hotspotPanel?.navigationDescription, "string");
      assert.equal(typeof dict.hotspotPanel?.showNumbersDescription, "string");
    });
  }
});
