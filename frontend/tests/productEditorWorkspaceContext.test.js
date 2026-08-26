import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  PRODUCT_EDITOR_CONTEXTS,
  getDefaultProductEditorModeForContext,
  getProductEditorContextForMode,
  getProductEditorModesForContext,
  resolveProductEditorContextSelection,
} from "../src/admin/editor/productEditorWorkspaceContext.js";

describe("product editor workspace contexts", () => {
  it("groups every retained feature mode under one operator context", () => {
    assert.equal(getProductEditorContextForMode("asset"), PRODUCT_EDITOR_CONTEXTS.PRODUCT);
    assert.equal(getProductEditorContextForMode("settings"), PRODUCT_EDITOR_CONTEXTS.APPEARANCE);
    assert.equal(getProductEditorContextForMode("variants"), PRODUCT_EDITOR_CONTEXTS.APPEARANCE);
    assert.equal(getProductEditorContextForMode("gallery"), PRODUCT_EDITOR_CONTEXTS.EXPERIENCE);
    assert.equal(getProductEditorContextForMode("hotspot"), PRODUCT_EDITOR_CONTEXTS.EXPERIENCE);
    assert.equal(getProductEditorContextForMode("intro"), PRODUCT_EDITOR_CONTEXTS.EXPERIENCE);
    assert.equal(getProductEditorContextForMode("preview"), PRODUCT_EDITOR_CONTEXTS.PRODUCT);
  });

  it("keeps preview out of the primary workspace navigation", () => {
    assert.deepEqual(Object.keys(PRODUCT_EDITOR_CONTEXTS), ["PRODUCT", "APPEARANCE", "EXPERIENCE"]);
  });

  it("keeps the active feature when it already belongs to the selected context", () => {
    assert.deepEqual(
      resolveProductEditorContextSelection(PRODUCT_EDITOR_CONTEXTS.EXPERIENCE, "hotspot"),
      { mode: "hotspot", inspectorTab: "selection" },
    );
  });

  it("uses a task-oriented default and inspector destination for every context", () => {
    assert.equal(getDefaultProductEditorModeForContext(PRODUCT_EDITOR_CONTEXTS.PRODUCT), "asset");
    assert.deepEqual(getProductEditorModesForContext(PRODUCT_EDITOR_CONTEXTS.APPEARANCE), ["settings", "variants"]);
    assert.deepEqual(
      resolveProductEditorContextSelection("unknown", "settings"),
      { mode: "asset", inspectorTab: "product" },
    );
  });
});
