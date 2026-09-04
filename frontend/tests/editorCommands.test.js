import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { EDITOR_COMMANDS, resolveEditorCommandShortcut } from "../src/admin/showroom-editor/editorCommands.js";

describe("showroom editor commands", () => {
  it("resolves primary editing commands while leaving text entry alone", () => {
    assert.equal(resolveEditorCommandShortcut({ key: "s", ctrlKey: true }), "save");
    assert.equal(resolveEditorCommandShortcut({ key: "z", metaKey: true }), "undo");
    assert.equal(resolveEditorCommandShortcut({ key: "z", ctrlKey: true, shiftKey: true }), "redo");
    assert.equal(resolveEditorCommandShortcut({ key: "y", ctrlKey: true }), "redo");
    assert.equal(resolveEditorCommandShortcut({ key: "d", ctrlKey: true }, { canCopySelection: true }), "duplicate-selected");
    assert.equal(resolveEditorCommandShortcut({ key: "c", metaKey: true }, { canCopySelection: true }), "copy-selected");
    assert.equal(resolveEditorCommandShortcut({ key: "v", ctrlKey: true }, { canPaste: true }), "paste");
    assert.equal(resolveEditorCommandShortcut({ key: "Backspace" }, { canDeleteSelection: true }), "delete-selected");
    assert.equal(resolveEditorCommandShortcut({ key: "s", ctrlKey: true, target: { tagName: "INPUT" } }), null);
  });

  it("keeps camera movement separate and exposes every resolved command in help", () => {
    assert.equal(resolveEditorCommandShortcut({ key: "w", code: "KeyW" }, { cameraNavigationActive: true }), "camera-key");
    assert.equal(resolveEditorCommandShortcut({ key: "w", code: "KeyW" }, { cameraNavigationActive: false }), "tool:move");
    assert.equal(resolveEditorCommandShortcut({ key: "Escape" }), "escape");
    for (const id of ["save", "undo", "redo", "delete-selected", "focus", "tool:move", "escape"]) {
      assert.ok(EDITOR_COMMANDS.some((command) => command.id === id), `${id} is documented`);
    }
  });

  it("does not dispatch global authoring commands while an editor modal owns focus", () => {
    const modalContext = { canDeleteSelection: true, canCopySelection: true, canPaste: true, modalOpen: true };

    assert.equal(resolveEditorCommandShortcut({ key: "s", ctrlKey: true }, modalContext), null);
    assert.equal(resolveEditorCommandShortcut({ key: "Delete" }, modalContext), null);
    assert.equal(resolveEditorCommandShortcut({ key: "Escape" }, modalContext), null);
  });
});
