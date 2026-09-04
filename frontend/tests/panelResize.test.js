import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getPanelResizeKeyboardDelta } from "../src/admin/primitives/panelResize.js";

describe("panel resize keyboard primitive", () => {
  it("maps arrow keys to the visual panel edge", () => {
    assert.equal(getPanelResizeKeyboardDelta({ side: "left", key: "ArrowRight", step: 16 }), 16);
    assert.equal(getPanelResizeKeyboardDelta({ side: "left", key: "ArrowLeft", step: 16 }), -16);
    assert.equal(getPanelResizeKeyboardDelta({ side: "right", key: "ArrowRight", step: 20 }), -20);
    assert.equal(getPanelResizeKeyboardDelta({ side: "right", key: "ArrowLeft", step: 20 }), 20);
  });

  it("does not consume unrelated keys or unknown panel sides", () => {
    assert.equal(getPanelResizeKeyboardDelta({ side: "left", key: "Enter", step: 16 }), null);
    assert.equal(getPanelResizeKeyboardDelta({ side: "other", key: "ArrowRight", step: 16 }), null);
  });
});
