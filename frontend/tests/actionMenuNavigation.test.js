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
});
