import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEFAULT_EDITOR_LAYOUT, clampWidth, normalizeEditorLayout } from "../src/admin/showroom-editor/editorLayoutState.js";

describe("editor panel layout preferences", () => {
  it("uses stable independent defaults and clamps persisted widths", () => {
    assert.deepEqual(normalizeEditorLayout(null), DEFAULT_EDITOR_LAYOUT);
    assert.deepEqual(normalizeEditorLayout({ leftCollapsed: 1, leftWidth: 1, rightWidth: 999, rightCollapsed: false }), {
      leftCollapsed: true,
      leftWidth: 220,
      rightCollapsed: false,
      rightWidth: 480,
    });
    assert.equal(clampWidth("bad", 320), 320);
  });
});
