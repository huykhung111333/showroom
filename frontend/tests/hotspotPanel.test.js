import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// HotspotPanel is a React component (no DOM renderer under node --test), so we
// assert on its source plus the i18n keys the new list actions depend on.
const panelSource = readFileSync(new URL("../src/admin/editor/HotspotPanel.jsx", import.meta.url), "utf8");
const en = JSON.parse(readFileSync(new URL("../src/i18n/locales/en/editor.json", import.meta.url), "utf8"));
const vi = JSON.parse(readFileSync(new URL("../src/i18n/locales/vi/editor.json", import.meta.url), "utf8"));

describe("HotspotPanel list actions", () => {
  it("wires duplicate and fly-to actions", () => {
    assert.ok(panelSource.includes("duplicateHotspot"), "must use the duplicateHotspot store action");
    assert.ok(panelSource.includes("previewHotspot"), "fly-to must reuse previewHotspot");
    assert.ok(panelSource.includes("hotspotPanel.duplicateHotspot"), "duplicate label key");
    assert.ok(panelSource.includes("hotspotPanel.flyToHotspot"), "fly-to label key");
  });

  it("shows a visible drag handle affordance", () => {
    assert.ok(panelSource.includes("GripVertical"), "must render a drag-handle icon");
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
    it(`${name} defines duplicateHotspot and flyToHotspot`, () => {
      assert.equal(typeof dict.hotspotPanel?.duplicateHotspot, "string");
      assert.equal(typeof dict.hotspotPanel?.flyToHotspot, "string");
    });
  }
});
