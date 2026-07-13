import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const modeTabsSource = readFileSync(new URL("../src/admin/editor/EditorModeTabs.jsx", import.meta.url), "utf8");
const editorPageSource = readFileSync(new URL("../src/admin/editor/ProductVisualEditorPage.jsx", import.meta.url), "utf8");
const editorHeaderSource = readFileSync(new URL("../src/admin/editor/EditorHeader.jsx", import.meta.url), "utf8");

describe("Product Editor modes", () => {
  it("does not expose the removed legacy Tour authoring tab", () => {
    assert.ok(!modeTabsSource.includes('mode: "tour"'));
    assert.ok(!editorPageSource.includes('editorMode === "tour"'));
    assert.ok(!editorPageSource.includes('setEditorMode("tour")'));
    assert.ok(!editorPageSource.includes('import { TourPanel }'));
  });

  it("does not advertise the removed Tour keyboard shortcut", () => {
    assert.ok(!editorHeaderSource.includes("shortcuts.tourMode"));
  });
});
