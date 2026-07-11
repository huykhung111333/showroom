import { strict as assert } from "node:assert";
import { beforeEach, describe, it } from "node:test";

const { useShowroomEditorStore } = await import("../src/stores/useShowroomEditorStore.js");

const ASSET = {
  id: "asset-1",
  key: "models/chair.glb",
  kind: "MODEL",
  publicUrl: "https://assets.example/chair.glb",
  metadata: { name: "Chair" },
};

const IMAGE_ASSET = {
  id: "image-asset-1",
  key: "images/poster.png",
  kind: "IMAGE",
  publicUrl: "https://assets.example/poster.png",
  metadata: { name: "Poster" },
};

function getState() {
  return useShowroomEditorStore.getState();
}

function placement() {
  return getState().draftConfig.placements.find((item) => item.assetId === ASSET.id);
}

describe("showroom editor autosave lost-update guard", () => {
  beforeEach(() => {
    getState().init("showroom-1", null, { version: 1, configSnapshot: { placements: [] } }, null);
  });

  it("keeps newer edits when a stale save response resolves", () => {
    // A save is dispatched at the current edit revision...
    const dispatchedRevision = getState().editRevision;
    // ...then the operator edits again before that save resolves.
    getState().addPlacement(ASSET);
    // The stale save resolves, echoing the OLD (empty) snapshot.
    getState().markSaved({ version: 2, configSnapshot: { placements: [] } }, dispatchedRevision);

    // The newer edit must survive and remain dirty so autosave reschedules.
    assert.equal(getState().draftConfig.placements.length, 1);
    assert.equal(getState().isDirty, true);
    // Version still advances so the next save uses the server's version.
    assert.equal(getState().draftVersion, 2);
  });

  it("applies the snapshot when no edit happened after dispatch", () => {
    getState().addPlacement(ASSET);
    const dispatchedRevision = getState().editRevision;
    getState().markSaved({ version: 3, configSnapshot: { placements: [], name: "Saved" } }, dispatchedRevision);

    assert.equal(getState().isDirty, false);
    assert.equal(getState().draftConfig.name, "Saved");
    assert.equal(getState().draftVersion, 3);
  });
});

describe("showroom editor undo coalescing", () => {
  beforeEach(() => {
    getState().init("showroom-1", null, { version: 1, configSnapshot: { placements: [] } }, null);
  });

  it("collapses rapid same-label edits into one undo entry", () => {
    const before = getState().undoStack.length;
    getState().updateConfig({ name: "A" });
    getState().updateConfig({ name: "AB" });
    getState().updateConfig({ name: "ABC" });
    assert.equal(getState().undoStack.length, before + 1);
    getState().undo();
    assert.equal(getState().draftConfig.name ?? "", "");
  });

  it("keeps distinct-label edits as separate undo entries", () => {
    const before = getState().undoStack.length;
    getState().updateConfig({ name: "A" }, "Update name");
    getState().updateRoomConfig({ width: 5 });
    assert.equal(getState().undoStack.length, before + 2);
  });

  it("does not coalesce unrelated room-config edits sharing the default label", () => {
    // Regression: updateRoomConfig used to push every call under one hardcoded
    // "Update room" label, so e.g. connecting two waypoints and then deleting a
    // third within the coalesce window silently merged into a single undo step.
    const before = getState().undoStack.length;
    getState().updateRoomConfig({ navigation: { waypoints: [] } }, "Connect waypoints");
    getState().updateRoomConfig({ navigation: { waypoints: [], mode: "guided_waypoints" } }, "Remove waypoint");
    assert.equal(getState().undoStack.length, before + 2);
  });

  it("still coalesces rapid edits that share an explicit label", () => {
    const initialEyeHeight = getState().draftConfig.roomConfig.eyeHeight;
    const before = getState().undoStack.length;
    getState().updateRoomConfig({ eyeHeight: 1.6 }, "Update eye height");
    getState().updateRoomConfig({ eyeHeight: 1.9 }, "Update eye height");
    assert.equal(getState().undoStack.length, before + 1);
    getState().undo();
    assert.equal(getState().draftConfig.roomConfig.eyeHeight, initialEyeHeight);
  });
});

describe("showroom editor room shell placement role", () => {
  beforeEach(() => {
    getState().init("showroom-1", null, { version: 1, configSnapshot: { placements: [] } }, null);
    getState().addPlacement(ASSET);
  });

  it("defaults new placements to isRoomShell: false", () => {
    assert.equal(placement().isRoomShell, false);
  });

  it("marks a placement as a room shell via updatePlacement", () => {
    const id = placement().id;
    getState().updatePlacement(id, { isRoomShell: true, isInteractive: false, linkedProductId: null });

    const updated = placement();
    assert.equal(updated.isRoomShell, true);
    assert.equal(updated.isInteractive, false);
  });
});

describe("showroom editor IMAGE placement defaults", () => {
  beforeEach(() => {
    getState().init("showroom-1", null, { version: 1, configSnapshot: { placements: [] } }, null);
    getState().addPlacement(IMAGE_ASSET);
  });

  it("defaults an IMAGE asset placement to non-interactive with no linked product", () => {
    const state = getState();
    const added = state.draftConfig.placements.find((item) => item.assetId === IMAGE_ASSET.id);
    assert.equal(added.isInteractive, false);
    assert.equal(added.linkedProductId, null);
    assert.equal(added.isRoomShell, false);
    assert.equal(state.selectedPlacementId, added.id);
  });

  it("still defaults a MODEL asset placement to interactive", () => {
    getState().addPlacement(ASSET);
    const added = getState().draftConfig.placements.find((item) => item.assetId === ASSET.id);
    assert.equal(added.isInteractive, true);
  });
});

describe("showroom editor media gallery", () => {
  beforeEach(() => {
    getState().init("showroom-1", null, { version: 1, configSnapshot: { placements: [] } }, null);
  });

  it("adds an image asset to gallery and sets thumbnail only when empty", () => {
    getState().addGalleryImage(IMAGE_ASSET);

    assert.equal(getState().draftConfig.gallery.length, 1);
    assert.equal(getState().draftConfig.gallery[0].assetId, IMAGE_ASSET.id);
    assert.equal(getState().draftConfig.thumbnailAssetId, IMAGE_ASSET.id);

    const secondImage = { ...IMAGE_ASSET, id: "image-asset-2", key: "images/detail.png" };
    getState().addGalleryImage(secondImage);
    assert.equal(getState().draftConfig.gallery.length, 2);
    assert.equal(getState().draftConfig.thumbnailAssetId, IMAGE_ASSET.id);
  });

  it("edits, reorders, removes, and clears thumbnail when removing the thumbnail image", () => {
    const secondImage = { ...IMAGE_ASSET, id: "image-asset-2", key: "images/detail.png" };
    getState().addGalleryImage(IMAGE_ASSET);
    getState().addGalleryImage(secondImage);
    const firstItem = getState().draftConfig.gallery[0];

    getState().updateGalleryImage(firstItem.id, { title: "Hero angle", description: "Detail", altText: "Hero" });
    assert.equal(getState().draftConfig.gallery[0].title, "Hero angle");

    getState().reorderGalleryImage(0, 1);
    assert.equal(getState().draftConfig.gallery[1].assetId, IMAGE_ASSET.id);

    getState().removeGalleryImage(firstItem.id);
    assert.equal(getState().draftConfig.gallery.length, 1);
    assert.equal(getState().draftConfig.thumbnailAssetId, null);
  });
});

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
