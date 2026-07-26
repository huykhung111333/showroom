import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// HotspotPanel is a React component (no DOM renderer under node --test), so we
// assert on its source plus the i18n keys the new list actions depend on.
const panelSource = readFileSync(new URL("../src/admin/editor/HotspotPanel.jsx", import.meta.url), "utf8");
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

  it("keeps annotation placement and history in the canvas tool strip only", () => {
    assert.ok(!panelSource.includes("undoHotspot"));
    assert.ok(!panelSource.includes("redoHotspot"));
    assert.ok(!panelSource.includes("setHotspotPlacementMode"));
    assert.ok(!panelSource.includes("hotspotPanel.place"));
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
    });
  }
});
