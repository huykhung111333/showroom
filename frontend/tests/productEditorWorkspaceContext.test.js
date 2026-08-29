import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  PRODUCT_EDITOR_NAVIGATION_GROUPS,
  getProductEditorNavigationItem,
} from "../src/admin/editor/productEditorWorkspaceContext.js";

describe("product editor workspace navigation", () => {
  it("exposes every authoring task as a direct navigation item", () => {
    assert.deepEqual(
      PRODUCT_EDITOR_NAVIGATION_GROUPS.flatMap((group) => group.items.map((item) => item.mode)),
      ["asset", "variants", "settings", "view", "gallery", "hotspot", "intro"],
    );
  });

  it("keeps preview out of the direct workspace navigation", () => {
    assert.equal(getProductEditorNavigationItem("preview"), null);
  });

  it("keeps the product inspector for Model and selection inspector for authoring tools", () => {
    assert.equal(getProductEditorNavigationItem("asset")?.inspectorTab, "product");
    assert.equal(getProductEditorNavigationItem("view")?.inspectorTab, "selection");
    assert.equal(getProductEditorNavigationItem("hotspot")?.inspectorTab, "selection");
  });
});
