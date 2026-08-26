import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  PRODUCT_EDITOR_COMMANDS,
  createProductEditorCommandItems,
  resolveProductEditorCommandShortcut,
} from "../src/admin/editor/productEditorCommands.js";

const productEditorCss = readFileSync(new URL("../src/admin/editor/productEditor.css", import.meta.url), "utf8");

describe("product editor commands", () => {
  it("resolves documented shortcuts while leaving text entry alone", () => {
    assert.equal(resolveProductEditorCommandShortcut({ key: "s", ctrlKey: true }), "save");
    assert.equal(resolveProductEditorCommandShortcut({ key: "z", metaKey: true }), "undo");
    assert.equal(resolveProductEditorCommandShortcut({ key: "z", ctrlKey: true, shiftKey: true }), "redo");
    assert.equal(resolveProductEditorCommandShortcut({ key: "y", ctrlKey: true }), "redo");
    assert.equal(resolveProductEditorCommandShortcut({ key: "h" }), "workspace:hotspot");
    assert.equal(resolveProductEditorCommandShortcut({ key: "p" }), "workspace:preview");
    assert.equal(resolveProductEditorCommandShortcut({ key: "v" }), "workspace:variants");
    assert.equal(resolveProductEditorCommandShortcut({ key: "Escape" }, { hasActiveTool: true }), "cancel-tool");
    assert.equal(resolveProductEditorCommandShortcut({ key: "s", ctrlKey: true, target: { tagName: "INPUT" } }), null);
  });

  it("only documents commands that the editor can dispatch", () => {
    for (const id of ["save", "undo", "redo", "workspace:hotspot", "workspace:preview", "workspace:variants", "cancel-tool"]) {
      assert.ok(PRODUCT_EDITOR_COMMANDS.some((command) => command.id === id), `${id} is documented`);
    }
  });

  it("includes supporting text and display shortcuts for command-palette rows", () => {
    const items = createProductEditorCommandItems(
      (key, values) => (key === "commandPalette.openWorkspace" ? `Open ${values.workspace}` : key),
      { execute: () => {} },
    );

    const hotspot = items.find((item) => item.id === "workspace:hotspot");
    const product = items.find((item) => item.id === "workspace:asset");
    const save = items.find((item) => item.id === "save");

    assert.equal(hotspot.description, "commandPalette.descriptions.annotations");
    assert.equal(hotspot.shortcut, "H");
    assert.equal(product.description, "commandPalette.descriptions.product");
    assert.equal(product.shortcut, null);
    assert.equal(product.group, "workspace");
    assert.equal(save.group, "actions");
  });

  it("keeps command descriptions visually secondary to their labels", () => {
    const descriptionRule = productEditorCss.match(/\.pe-command-result__description\s*\{[^}]*\}/)?.[0] ?? "";

    assert.match(descriptionRule, /font-size:\s*11px/, "description text should use the compact secondary type scale");
  });
});
