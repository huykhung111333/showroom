import { strict as assert } from "node:assert";
import { beforeEach, describe, it } from "node:test";

const { useShowroomEditorStore } = await import("../src/stores/useShowroomEditorStore.js");

const ASSET = {
  id: "asset-1",
  key: "models/chair.glb",
  publicUrl: "https://assets.example/chair.glb",
  metadata: { name: "Chair" },
};

function getState() {
  return useShowroomEditorStore.getState();
}

function placement() {
  return getState().draftConfig.placements.find((item) => item.assetId === ASSET.id);
}

describe("showroom editor placement lock", () => {
  beforeEach(() => {
    getState().init("showroom-1", null, { version: 1, configSnapshot: { placements: [] } }, null);
    getState().addPlacement(ASSET);
  });

  it("blocks locked placement edits except visibility and lock state", () => {
    const id = placement().id;
    getState().updatePlacement(id, { editorLocked: true }, "Lock placement");

    getState().updatePlacement(id, {
      instanceLabel: "Changed",
      linkedProductId: "product-1",
      position: [4, 0, 4],
      visible: false,
    });

    const locked = placement();
    assert.equal(locked.instanceLabel, "Chair");
    assert.equal(locked.linkedProductId, null);
    assert.deepEqual(locked.position, [0, 0, 0]);
    assert.equal(locked.visible, false);
  });

  it("still allows duplicate and remove while locked", () => {
    const id = placement().id;
    getState().updatePlacement(id, { editorLocked: true }, "Lock placement");

    getState().duplicatePlacement(id);
    assert.equal(getState().draftConfig.placements.length, 2);

    getState().removePlacement(id);
    assert.equal(getState().draftConfig.placements.length, 1);
    assert.equal(getState().draftConfig.placements[0].instanceLabel, "Chair copy");
  });

  it("does not create history for blocked locked placement edits", () => {
    const id = placement().id;
    getState().updatePlacement(id, { editorLocked: true }, "Lock placement");
    const beforeUndoCount = getState().undoStack.length;

    getState().updatePlacement(id, { instanceLabel: "Blocked" });

    assert.equal(placement().instanceLabel, "Chair");
    assert.equal(getState().undoStack.length, beforeUndoCount);
  });
});
