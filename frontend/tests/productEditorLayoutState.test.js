import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_PRODUCT_EDITOR_LAYOUT,
  clampProductEditorPanelWidth,
  normalizeProductEditorLayout,
} from "../src/admin/editor/productEditorLayoutState.js";

describe("product editor panel layout preferences", () => {
  it("uses a slightly wider left workspace by default and clamps saved widths", () => {
    assert.deepEqual(normalizeProductEditorLayout(null), DEFAULT_PRODUCT_EDITOR_LAYOUT);
    assert.equal(DEFAULT_PRODUCT_EDITOR_LAYOUT.leftWidth, 300);
    assert.deepEqual(normalizeProductEditorLayout({ leftCollapsed: 1, leftWidth: 1, rightCollapsed: false, rightWidth: 999 }), {
      leftCollapsed: true,
      leftWidth: 220,
      rightCollapsed: false,
      rightWidth: 440,
    });
    assert.equal(clampProductEditorPanelWidth("invalid", 300), 300);
  });
});
