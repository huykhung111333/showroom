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

describe("showroom lighting profile state", () => {
  it("does not inject studio-v2 into a loaded legacy lighting config", () => {
    getState().init("legacy", null, {
      version: 1,
      configSnapshot: { placements: [], lightingConfig: { ambientIntensity: 0.8 } },
    }, null);
    assert.equal(getState().draftConfig.lightingConfig.renderProfile, undefined);
    assert.equal(getState().isDirty, false);
  });

  it("profile upgrade is one undoable command", () => {
    getState().init("legacy", null, {
      version: 1,
      configSnapshot: { placements: [], lightingConfig: { renderProfile: "legacy-v1" } },
    }, null);
    getState().updateLightingConfig({ renderProfile: "studio-v2", exposure: 0.9 });
    assert.equal(getState().draftConfig.lightingConfig.renderProfile, "studio-v2");
    assert.equal(getState().undoStack.length, 1);
    getState().undo();
    assert.deepEqual(getState().draftConfig.lightingConfig, { renderProfile: "legacy-v1" });
  });

  it("applies a showroom look across room, environment, and lighting as one undoable draft change", () => {
    getState().init("look", null, {
      version: 1,
      configSnapshot: { placements: [] },
    }, null);

    const before = {
      floorColor: getState().draftConfig.roomConfig.floorColor,
      exposure: getState().draftConfig.lightingConfig.exposure,
    };
    assert.equal(getState().applyLookPreset("gallery"), true);
    assert.equal(getState().draftConfig.roomConfig.floorColor, "#e7e5e4");
    assert.equal(getState().draftConfig.environmentConfig.showBackground, false);
    assert.equal(getState().draftConfig.lightingConfig.exposure, 0.95);
    assert.equal(getState().undoStack.length, 1);

    getState().undo();
    assert.equal(getState().draftConfig.roomConfig.floorColor, before.floorColor);
    assert.equal(getState().draftConfig.lightingConfig.exposure, before.exposure);
  });

  it("rejects an unknown showroom look without dirtying the draft", () => {
    getState().init("look", null, { version: 1, configSnapshot: { placements: [] } }, null);
    assert.equal(getState().applyLookPreset("unknown"), false);
    assert.equal(getState().isDirty, false);
  });
});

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

describe("showroom editor publish-readiness freshness", () => {
  const READY_CHECKLIST = {
    valid: true,
    errors: [],
    warnings: [],
    draftVersion: 1,
    draftHash: "draft-hash-1",
  };

  beforeEach(() => {
    getState().init("showroom-1", null, { version: 1, configSnapshot: { placements: [] } }, READY_CHECKLIST);
  });

  it("marks a previously ready checklist stale as soon as an editing command changes the draft", () => {
    getState().updateConfig({ name: "Changed after validation" });

    assert.equal(getState().checklist.valid, false);
    assert.equal(getState().checklist.stale, true);
    assert.deepEqual(getState().checklist.errors, []);
    assert.deepEqual(getState().checklist.warnings, []);
  });

  it("rejects a validation response that belongs to an older local edit revision", () => {
    const staleRevision = getState().editRevision;
    getState().updateConfig({ name: "Newer local edit" });

    getState().setChecklist(READY_CHECKLIST, {
      expectedEditRevision: staleRevision,
      expectedDraftVersion: 1,
    });

    assert.equal(getState().checklist.stale, true);
    assert.equal(getState().checklist.valid, false);
  });

  it("accepts a validation response only when the current edit and draft versions still match", () => {
    const currentRevision = getState().editRevision;
    getState().setChecklist(READY_CHECKLIST, {
      expectedEditRevision: currentRevision,
      expectedDraftVersion: 1,
    });

    assert.equal(getState().checklist.stale, false);
    assert.equal(getState().checklist.valid, true);
  });
});

describe("showroom editor markSaved — lastSynced capture-field snapshot", () => {
  beforeEach(() => {
    getState().init(
      "showroom-1",
      null,
      { version: 1, configSnapshot: { placements: [], thumbnailAssetId: "asset-1", gallery: [{ id: "g1", assetId: "asset-1" }] } },
      null,
    );
  });

  it("init() seeds lastSynced fields from the loaded config", () => {
    assert.equal(getState().lastSyncedThumbnailAssetId, "asset-1");
    assert.equal(getState().lastSyncedGallery.length, 1);
    assert.equal(getState().lastSyncedGallery[0].assetId, "asset-1");
  });

  it("a normal markSaved refreshes lastSynced fields from the newly applied snapshot", () => {
    const dispatchedRevision = getState().editRevision;
    getState().markSaved({
      version: 2,
      configSnapshot: { placements: [], thumbnailAssetId: "asset-2", gallery: [{ id: "g2", assetId: "asset-2" }] },
    }, dispatchedRevision);

    assert.equal(getState().lastSyncedThumbnailAssetId, "asset-2");
    assert.equal(getState().lastSyncedGallery[0].assetId, "asset-2");
  });

  it("preserveDraftConfig leaves draftConfig untouched, forces isDirty true, and does not advance lastSynced", () => {
    getState().setThumbnailAsset("local-capture-abc");
    const dispatchedRevision = getState().editRevision;

    getState().markSaved(
      { version: 2, configSnapshot: { placements: [], thumbnailAssetId: "asset-1", gallery: [] } },
      dispatchedRevision,
      { preserveDraftConfig: true },
    );

    // The pending local capture must survive in the live draft...
    assert.equal(getState().draftConfig.thumbnailAssetId, "local-capture-abc");
    // ...and the UI must keep showing "unsaved" rather than falsely "saved".
    assert.equal(getState().isDirty, true);
    assert.equal(getState().autosaveStatus, "idle");
    // Version bookkeeping still advances so the next save isn't a conflict.
    assert.equal(getState().draftVersion, 2);
    // lastSynced must NOT move — nothing was actually promoted/persisted.
    assert.equal(getState().lastSyncedThumbnailAssetId, "asset-1");
  });

  it("editedSinceDispatch still wins over preserveDraftConfig with no double-handling surprises", () => {
    const dispatchedRevision = getState().editRevision;
    getState().updateConfig({ name: "Edited during flight" });

    getState().markSaved(
      { version: 2, configSnapshot: { placements: [], thumbnailAssetId: "asset-1", gallery: [] } },
      dispatchedRevision,
      { preserveDraftConfig: false },
    );

    assert.equal(getState().draftConfig.name, "Edited during flight");
    assert.equal(getState().isDirty, true);
    assert.equal(getState().lastSyncedThumbnailAssetId, "asset-1");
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

  it("keeps rapid discrete lighting additions as separate undo entries", () => {
    const initialLights = getState().draftConfig.lightingConfig.ceilingLights ?? [];
    const first = { id: "panel-1", type: "panel" };
    const second = { id: "panel-2", type: "panel" };

    getState().updateLightingConfig(
      { ceilingLights: [...initialLights, first] },
      "place_ceiling_light",
      { coalesce: false },
    );
    getState().updateLightingConfig(
      { ceilingLights: [...initialLights, first, second] },
      "place_ceiling_light",
      { coalesce: false },
    );

    assert.equal(getState().undoStack.length, 2);
    getState().undo();
    assert.deepEqual(getState().draftConfig.lightingConfig.ceilingLights, [first]);
  });

  it("keeps atomic lighting actions as separate undo entries", () => {
    const before = getState().undoStack.length;
    const initialProfile = getState().draftConfig.lightingConfig.renderProfile;
    getState().updateLightingConfig(
      { renderProfile: "studio-v2" },
      "apply_window_daylight",
    );
    getState().updateLightingConfig(
      { localLights: [{ id: "point-1", type: "point" }] },
      "add_local_light",
    );

    assert.equal(getState().undoStack.length, before + 2);
    getState().undo();
    assert.deepEqual(getState().draftConfig.lightingConfig.localLights, undefined);
    assert.equal(getState().draftConfig.lightingConfig.renderProfile, "studio-v2");
    getState().undo();
    assert.equal(getState().draftConfig.lightingConfig.renderProfile, initialProfile);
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

describe("showroom editor placement insertion", () => {
  beforeEach(() => {
    getState().init("showroom-1", null, { version: 1, configSnapshot: { placements: [] } }, null);
  });

  it("preserves the caller's calculated placement position in the undoable add command", () => {
    getState().addPlacement(ASSET, { position: [2.5, 0, -1.25] });
    assert.deepEqual(placement().position, [2.5, 0, -1.25]);
    getState().undo();
    assert.equal(getState().draftConfig.placements.length, 0);
  });
});

describe("showroom editor ordered placement selection", () => {
  it("supports additive and range selection without touching draft history", () => {
    const store = useShowroomEditorStore.getState();
    store.init("selection", {}, { version: 1, configSnapshot: { placements: [
      { id: "a", localId: "a", assetId: "asset", position: [0, 0, 0] },
      { id: "b", localId: "b", assetId: "asset", position: [1, 0, 0] },
      { id: "c", localId: "c", assetId: "asset", position: [2, 0, 0] },
    ] } });
    store.selectPlacement("a");
    store.selectPlacement("c", { additive: true });
    assert.deepEqual(useShowroomEditorStore.getState().selectedPlacementIds, ["a", "c"]);
    assert.equal(useShowroomEditorStore.getState().selectedPlacementId, "c");
    store.selectPlacement("b", { rangeIds: ["a", "b", "c"] });
    assert.deepEqual(useShowroomEditorStore.getState().selectedPlacementIds, ["a", "b", "c"]);
    assert.equal(useShowroomEditorStore.getState().undoStack.length, 0);
    assert.equal(useShowroomEditorStore.getState().isDirty, false);
  });
});

describe("showroom editor batch placement commands", () => {
  it("duplicates, deletes, and pastes selected placements as atomic undoable commands", () => {
    const store = useShowroomEditorStore.getState();
    store.init("batch", {}, { version: 1, configSnapshot: { placements: [
      { id: "a", localId: "a", assetId: "asset", instanceLabel: "A", position: [0, 0, 0] },
      { id: "b", localId: "b", assetId: "asset", instanceLabel: "B", position: [1, 0, 0] },
    ] } });
    store.selectPlacement("b", { rangeIds: ["a", "b"] });
    store.copyPlacements(["a", "b"]);
    store.duplicatePlacements(["a", "b"]);
    let state = useShowroomEditorStore.getState();
    assert.equal(state.draftConfig.placements.length, 4);
    assert.equal(state.undoStack.length, 1);
    assert.equal(new Set(state.selectedPlacementIds).size, 2);
    assert.ok(state.selectedPlacementIds.every((id) => !["a", "b"].includes(id)));
    store.undo();
    assert.equal(useShowroomEditorStore.getState().draftConfig.placements.length, 2);
    store.pastePlacements();
    state = useShowroomEditorStore.getState();
    assert.equal(state.draftConfig.placements.length, 4);
    assert.equal(new Set(state.draftConfig.placements.map((placement) => placement.id)).size, 4);
    store.removePlacements(state.selectedPlacementIds);
    assert.equal(useShowroomEditorStore.getState().draftConfig.placements.length, 2);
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

describe("showroom editor resolveLocalCapture", () => {
  beforeEach(() => {
    getState().init("showroom-1", null, { version: 1, configSnapshot: { placements: [] } }, null);
  });

  const LOCAL_PLACEHOLDER = {
    id: "local-capture-abc",
    kind: "IMAGE",
    status: "LOCAL",
    publicUrl: "blob:local-capture-abc",
    metadata: { name: "zzz thumbnail" },
  };

  const REAL_ASSET = {
    id: "asset-real-1",
    key: "images/zzz-thumbnail-xyz.png",
    kind: "IMAGE",
    publicUrl: "https://assets.example/zzz-thumbnail-xyz.png",
    metadata: { name: "zzz thumbnail" },
  };

  it("swaps a pending local capture used as both thumbnail and gallery item to the real asset in one call", () => {
    // addGalleryImage's own fallback (thumbnail only set when previously empty)
    // makes a single local capture become both references at once — the exact
    // scenario resolveLocalCapture must dedupe/resolve together.
    getState().addGalleryImage(LOCAL_PLACEHOLDER);
    assert.equal(getState().draftConfig.thumbnailAssetId, LOCAL_PLACEHOLDER.id);
    assert.equal(getState().draftConfig.gallery[0].assetId, LOCAL_PLACEHOLDER.id);

    getState().resolveLocalCapture(LOCAL_PLACEHOLDER.id, REAL_ASSET);

    assert.equal(getState().draftConfig.thumbnailAssetId, REAL_ASSET.id);
    assert.equal(getState().draftConfig.gallery[0].assetId, REAL_ASSET.id);
    assert.equal(getState().draftConfig.gallery[0].key, REAL_ASSET.key);
    assert.equal(getState().draftConfig.gallery[0].url, REAL_ASSET.publicUrl);
  });

  it("preserves user-edited title/description on the gallery item across resolution", () => {
    getState().addGalleryImage(LOCAL_PLACEHOLDER);
    const item = getState().draftConfig.gallery[0];
    getState().updateGalleryImage(item.id, { title: "Custom title", description: "Custom description" });

    getState().resolveLocalCapture(LOCAL_PLACEHOLDER.id, REAL_ASSET);

    assert.equal(getState().draftConfig.gallery[0].title, "Custom title");
    assert.equal(getState().draftConfig.gallery[0].description, "Custom description");
    assert.equal(getState().draftConfig.gallery[0].assetId, REAL_ASSET.id);
  });

  it("resolves a thumbnail-only capture (no gallery entry) without touching gallery", () => {
    getState().setThumbnailAsset(LOCAL_PLACEHOLDER.id);
    getState().resolveLocalCapture(LOCAL_PLACEHOLDER.id, REAL_ASSET);

    assert.equal(getState().draftConfig.thumbnailAssetId, REAL_ASSET.id);
    assert.equal(getState().draftConfig.gallery.length, 0);
  });

  it("undo restores the local placeholder id; redo re-applies the real asset id", () => {
    getState().setThumbnailAsset(LOCAL_PLACEHOLDER.id);
    getState().resolveLocalCapture(LOCAL_PLACEHOLDER.id, REAL_ASSET);
    assert.equal(getState().draftConfig.thumbnailAssetId, REAL_ASSET.id);

    getState().undo();
    assert.equal(getState().draftConfig.thumbnailAssetId, LOCAL_PLACEHOLDER.id);

    getState().redo();
    assert.equal(getState().draftConfig.thumbnailAssetId, REAL_ASSET.id);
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
    assert.notEqual(getState().draftConfig.placements[1].id, id);
    assert.notEqual(getState().draftConfig.placements[1].localId, getState().draftConfig.placements[0].localId);

    getState().removePlacement(id);
    assert.equal(getState().draftConfig.placements.length, 1);
    assert.equal(getState().draftConfig.placements[0].instanceLabel, "Chair copy");
  });

  it("QUA-001: duplicatePlacement never reuses the source placement's id or localId", () => {
    const source = placement();
    getState().duplicatePlacement(source.id);

    const [original, duplicate] = getState().draftConfig.placements;
    assert.equal(original.id, source.id);
    assert.notEqual(duplicate.id, source.id);
    assert.notEqual(duplicate.localId, source.localId);
    assert.equal(getState().selectedPlacementId, duplicate.id);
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
