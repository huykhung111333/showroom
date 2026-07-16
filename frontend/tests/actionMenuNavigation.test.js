import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { nextMenuItemIndex } from "../src/admin/primitives/actionMenuNavigation.js";

describe("nextMenuItemIndex", () => {
  it("returns -1 for an empty menu regardless of key", () => {
    assert.equal(nextMenuItemIndex(-1, "ArrowDown", 0), -1);
    assert.equal(nextMenuItemIndex(0, "ArrowUp", 0), -1);
  });

  it("ArrowDown from no selection (-1) lands on the first item", () => {
    assert.equal(nextMenuItemIndex(-1, "ArrowDown", 3), 0);
  });

  it("ArrowDown advances and wraps past the last item", () => {
    assert.equal(nextMenuItemIndex(0, "ArrowDown", 3), 1);
    assert.equal(nextMenuItemIndex(1, "ArrowDown", 3), 2);
    assert.equal(nextMenuItemIndex(2, "ArrowDown", 3), 0);
  });

  it("ArrowUp from no selection (-1) lands on the last item", () => {
    assert.equal(nextMenuItemIndex(-1, "ArrowUp", 3), 2);
  });

  it("ArrowUp retreats and wraps before the first item", () => {
    assert.equal(nextMenuItemIndex(2, "ArrowUp", 3), 1);
    assert.equal(nextMenuItemIndex(1, "ArrowUp", 3), 0);
    assert.equal(nextMenuItemIndex(0, "ArrowUp", 3), 2);
  });

  it("Home always jumps to the first item", () => {
    assert.equal(nextMenuItemIndex(2, "Home", 3), 0);
    assert.equal(nextMenuItemIndex(-1, "Home", 3), 0);
  });

  it("End always jumps to the last item", () => {
    assert.equal(nextMenuItemIndex(0, "End", 3), 2);
    assert.equal(nextMenuItemIndex(-1, "End", 3), 2);
  });

  it("an unhandled key leaves the current index unchanged", () => {
    assert.equal(nextMenuItemIndex(1, "Escape", 3), 1);
    assert.equal(nextMenuItemIndex(-1, "Tab", 3), -1);
  });

  it("a single-item menu wraps to itself on both arrow directions", () => {
    assert.equal(nextMenuItemIndex(0, "ArrowDown", 1), 0);
    assert.equal(nextMenuItemIndex(0, "ArrowUp", 1), 0);
  });

  it("a single disabled item has no valid target on any key", () => {
    assert.equal(nextMenuItemIndex(-1, "ArrowDown", 1, [true]), -1);
    assert.equal(nextMenuItemIndex(-1, "ArrowUp", 1, [true]), -1);
    assert.equal(nextMenuItemIndex(-1, "Home", 1, [true]), -1);
    assert.equal(nextMenuItemIndex(-1, "End", 1, [true]), -1);
  });

  it("ArrowDown/ArrowUp from no selection skip a disabled first/last item", () => {
    assert.equal(nextMenuItemIndex(-1, "ArrowDown", 3, [true, false, false]), 1);
    assert.equal(nextMenuItemIndex(-1, "ArrowUp", 3, [false, false, true]), 1);
  });

  it("ArrowDown skips over a disabled item in the middle", () => {
    assert.equal(nextMenuItemIndex(0, "ArrowDown", 3, [false, true, false]), 2);
  });

  it("ArrowUp skips over a disabled item in the middle", () => {
    assert.equal(nextMenuItemIndex(2, "ArrowUp", 3, [false, true, false]), 0);
  });

  it("Home/End land on the first/last enabled item, not index 0/length-1", () => {
    assert.equal(nextMenuItemIndex(1, "Home", 3, [true, false, false]), 1);
    assert.equal(nextMenuItemIndex(0, "End", 3, [false, false, true]), 1);
  });

  it("wrapping ArrowDown/ArrowUp only cycles through enabled items", () => {
    assert.equal(nextMenuItemIndex(2, "ArrowDown", 3, [false, true, false]), 0);
    assert.equal(nextMenuItemIndex(0, "ArrowUp", 3, [false, true, false]), 2);
  });
});
