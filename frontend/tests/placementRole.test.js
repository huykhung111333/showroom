import { strict as assert } from "node:assert";
import { describe, it } from "node:test";

const { resolvePlacementRoleState } = await import("../src/showroom-v2/placementRole.js");

const MODEL_PLACEMENT = { isRoomShell: false, isInteractive: true, asset: { kind: "MODEL" } };
const IMAGE_PLACEMENT = { isRoomShell: false, isInteractive: false, asset: { kind: "IMAGE" } };

describe("resolvePlacementRoleState", () => {
  it("treats an IMAGE placement as always decoration-only, disabled, and unable to become a Room shell", () => {
    const state = resolvePlacementRoleState(IMAGE_PLACEMENT);
    assert.equal(state.isImagePlacement, true);
    assert.equal(state.value, "DECORATION");
    assert.equal(state.summaryKey, "image");
    assert.equal(state.disabled, true);
    assert.equal(state.canBeRoomShell, false);
  });

  it("keeps a MODEL placement's role select enabled and able to become a Room shell", () => {
    const state = resolvePlacementRoleState(MODEL_PLACEMENT);
    assert.equal(state.isImagePlacement, false);
    assert.equal(state.value, "PRODUCT");
    assert.equal(state.disabled, false);
    assert.equal(state.canBeRoomShell, true);
  });

  it("disables the select for a locked MODEL placement, but still allows Room shell as an option", () => {
    const state = resolvePlacementRoleState(MODEL_PLACEMENT, { locked: true });
    assert.equal(state.disabled, true);
    assert.equal(state.canBeRoomShell, true);
  });

  it("an IMAGE placement stays disabled even when not locked, unlike a MODEL placement", () => {
    const state = resolvePlacementRoleState(IMAGE_PLACEMENT, { locked: false });
    assert.equal(state.disabled, true);
  });

  it("reports Room shell role and summary regardless of asset kind once isRoomShell is set", () => {
    const state = resolvePlacementRoleState({ ...MODEL_PLACEMENT, isRoomShell: true });
    assert.equal(state.value, "ROOM_SHELL");
    assert.equal(state.summaryKey, "roomShell");
  });

  it("defaults safely for a null placement (no selection yet)", () => {
    const state = resolvePlacementRoleState(null);
    assert.equal(state.isImagePlacement, false);
    assert.equal(state.value, "PRODUCT");
    assert.equal(state.disabled, false);
  });
});
