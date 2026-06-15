/**
 * Unit tests for showroomV2EditorStore selection state machine.
 * Verifies the explicit room/spawn/placement discriminated union.
 */

import { strict as assert } from "node:assert";
import { describe, it, beforeEach } from "node:test";

const { useShowroomV2EditorStore } = await import(
  "../src/stores/showroomV2EditorStore.js"
);

function getState() {
  return useShowroomV2EditorStore.getState();
}

const MINIMAL_SHOWROOM = {
  id: "s1",
  name: "Test",
  status: "DRAFT",
  spaceType: "BOUNDED_ROOM",
  products: [],
  roomConfig: {},
  draft: null,
};

describe("Editor selection state machine", () => {
  beforeEach(() => {
    getState().init(MINIMAL_SHOWROOM, []);
  });

  it("initialises to room selection", () => {
    assert.deepEqual(getState().selection, { type: "room" });
    assert.equal(getState().selectedPlacementId, null);
    assert.equal(getState().selectedSpawn, false);
  });

  it("selectRoom() sets selection to room", () => {
    getState().selectSpawn();
    getState().selectRoom();
    assert.deepEqual(getState().selection, { type: "room" });
    assert.equal(getState().selectedSpawn, false);
  });

  it("clearSelection() transitions to room", () => {
    getState().selectSpawn();
    getState().clearSelection();
    assert.deepEqual(getState().selection, { type: "room" });
    assert.equal(getState().selectedSpawn, false);
    assert.equal(getState().selectedPlacementId, null);
  });

  it("selectSpawn() sets selection to spawn", () => {
    getState().selectSpawn();
    assert.deepEqual(getState().selection, { type: "spawn" });
    assert.equal(getState().selectedSpawn, true);
    assert.equal(getState().selectedPlacementId, null);
  });

  it("selectPlacement() sets selection to placement with id", () => {
    getState().selectPlacement("p1");
    assert.deepEqual(getState().selection, { type: "placement", id: "p1" });
    assert.equal(getState().selectedPlacementId, "p1");
    assert.equal(getState().selectedSpawn, false);
  });

  it("deleting the selected placement transitions to room", () => {
    const placement = {
      id: "p1",
      productId: "prod1",
      instanceLabel: "Chair",
      product: { id: "prod1", name: "Chair", status: "PUBLISHED" },
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      isInteractive: true,
      overrides: {},
    };
    getState().addPlacement(placement);
    getState().selectPlacement("p1");
    assert.deepEqual(getState().selection, { type: "placement", id: "p1" });

    getState().removePlacement("p1");
    assert.deepEqual(getState().selection, { type: "room" });
    assert.equal(getState().selectedPlacementId, null);
  });

  it("deleting a non-selected placement preserves current selection", () => {
    const p1 = { id: "p1", productId: "prod1", instanceLabel: "A", product: { id: "prod1", name: "A", status: "PUBLISHED" }, position: [0,0,0], rotation: [0,0,0], scale: [1,1,1], isInteractive: true, overrides: {} };
    const p2 = { id: "p2", productId: "prod2", instanceLabel: "B", product: { id: "prod2", name: "B", status: "PUBLISHED" }, position: [0,0,0], rotation: [0,0,0], scale: [1,1,1], isInteractive: true, overrides: {} };
    getState().addPlacement(p1);
    getState().addPlacement(p2);
    getState().selectPlacement("p1");

    getState().removePlacement("p2");
    assert.deepEqual(getState().selection, { type: "placement", id: "p1" });
  });

  it("spawn→Escape→room transition (clearSelection)", () => {
    getState().selectSpawn();
    assert.equal(getState().selection.type, "spawn");
    getState().clearSelection(); // Escape key handler calls clearSelection
    assert.equal(getState().selection.type, "room");
  });
});

describe("removeAllPlacements", () => {
  const p1 = { id: "p1", productId: "prod1", instanceLabel: "A", product: { id: "prod1", name: "A", status: "PUBLISHED" }, position: [0,0,0], rotation: [0,0,0], scale: [1,1,1], isInteractive: true, overrides: {} };
  const p2 = { id: "p2", productId: "prod2", instanceLabel: "B", product: { id: "prod2", name: "B", status: "PUBLISHED" }, position: [0,0,0], rotation: [0,0,0], scale: [1,1,1], isInteractive: true, overrides: {} };

  beforeEach(() => {
    getState().init(MINIMAL_SHOWROOM, []);
    getState().addPlacement(p1);
    getState().addPlacement(p2);
  });

  it("removes all placements in one command", () => {
    assert.equal(getState().placements.length, 2);
    getState().removeAllPlacements();
    assert.equal(getState().placements.length, 0);
  });

  it("selection becomes room after remove-all", () => {
    getState().selectPlacement("p1");
    getState().removeAllPlacements();
    assert.deepEqual(getState().selection, { type: "room" });
    assert.equal(getState().selectedPlacementId, null);
  });

  it("undo restores all placements", () => {
    getState().removeAllPlacements();
    assert.equal(getState().placements.length, 0);
    getState().undo();
    assert.equal(getState().placements.length, 2);
  });

  it("isDirty after remove-all", () => {
    getState().removeAllPlacements();
    assert.equal(getState().isDirty, true);
  });
});

describe("placement lock (session-only)", () => {
  const p1 = { id: "p1", productId: "prod1", instanceLabel: "A", product: { id: "prod1", name: "A", status: "PUBLISHED" }, position: [0,0,0], rotation: [0,0,0], scale: [1,1,1], isInteractive: true, overrides: {} };

  beforeEach(() => {
    getState().init(MINIMAL_SHOWROOM, []);
    getState().addPlacement(p1);
  });

  it("placement starts unlocked", () => {
    assert.equal(getState().lockedPlacementIds.has("p1"), false);
  });

  it("lockPlacement adds id to set", () => {
    getState().lockPlacement("p1");
    assert.equal(getState().lockedPlacementIds.has("p1"), true);
  });

  it("unlockPlacement removes id from set", () => {
    getState().lockPlacement("p1");
    getState().unlockPlacement("p1");
    assert.equal(getState().lockedPlacementIds.has("p1"), false);
  });

  it("isPlacementLocked returns correct value", () => {
    getState().lockPlacement("p1");
    assert.equal(getState().isPlacementLocked("p1"), true);
    getState().unlockPlacement("p1");
    assert.equal(getState().isPlacementLocked("p1"), false);
  });

  it("lock state resets on init", () => {
    getState().lockPlacement("p1");
    getState().init(MINIMAL_SHOWROOM, []);
    assert.equal(getState().lockedPlacementIds.size, 0);
  });
});

describe("placement baselines", () => {
  const p1 = { id: "p1", productId: "prod1", instanceLabel: "Chair A", product: { id: "prod1", name: "A", status: "PUBLISHED" }, position: [1, 0, 2], rotation: [0, 0.5, 0], scale: [1, 1, 1], isInteractive: true, overrides: null };

  beforeEach(() => {
    getState().init(MINIMAL_SHOWROOM, []);
    getState().addPlacement(p1);
  });

  it("sets baseline on addPlacement", () => {
    const baseline = getState().placementBaselines.get("p1");
    assert.ok(baseline, "baseline exists");
    assert.deepEqual(baseline.position, [1, 0, 2]);
    assert.equal(baseline.instanceLabel, "Chair A");
  });

  it("baseline resets on init", () => {
    // init with a showroom that has no products
    getState().init(MINIMAL_SHOWROOM, []);
    assert.equal(getState().placementBaselines.size, 0);
  });

  it("resetPlacementToBaseline restores fields and is undoable", () => {
    getState().updatePlacement("p1", { instanceLabel: "Changed", position: [9, 0, 9] });
    getState().resetPlacementToBaseline("p1");
    const p = getState().placements.find(x => x.id === "p1");
    assert.equal(p.instanceLabel, "Chair A");
    assert.deepEqual(p.position, [1, 0, 2]);
    // Undo
    getState().undo();
    const pAfterUndo = getState().placements.find(x => x.id === "p1");
    assert.equal(pAfterUndo.instanceLabel, "Changed");
  });

  it("skipResetConfirmation defaults false and can be set", () => {
    assert.equal(getState().skipResetConfirmation, false);
    getState().setSkipResetConfirmation(true);
    assert.equal(getState().skipResetConfirmation, true);
  });

  it("skipResetConfirmation resets on init", () => {
    getState().setSkipResetConfirmation(true);
    getState().init(MINIMAL_SHOWROOM, []);
    assert.equal(getState().skipResetConfirmation, false);
  });
});

describe("Command coalescing (Task 5.1)", () => {
  const PLACEMENT = {
    id: "p1",
    productId: "prod1",
    instanceLabel: "Table",
    product: { id: "prod1", name: "Table", status: "PUBLISHED" },
    position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1],
    isInteractive: true, overrides: {},
  };

  beforeEach(() => {
    getState().init(MINIMAL_SHOWROOM, []);
    getState().addPlacement(PLACEMENT);
    getState().selectPlacement("p1");
  });

  it("consecutive same-label same-placement transforms coalesce into one undo entry", () => {
    getState().updatePlacementTransform("p1", { position: [1, 0, 0] }, "translate placement");
    getState().updatePlacementTransform("p1", { position: [2, 0, 0] }, "translate placement");
    getState().updatePlacementTransform("p1", { position: [3, 0, 0] }, "translate placement");

    // addPlacement added one entry; all three transforms should merge into one
    const afterAdd = getState().undoStack.length;
    assert.equal(afterAdd, 2); // addPlacement + ONE coalesced transform
    // Undo the transform should restore to [0,0,0]
    getState().undo();
    const p = getState().placements.find(x => x.id === "p1");
    assert.deepEqual(p.position, [0, 0, 0]);
  });

  it("different labels do not coalesce", () => {
    getState().updatePlacementTransform("p1", { position: [1, 0, 0] }, "translate placement");
    getState().updatePlacementTransform("p1", { rotation: [0, 1, 0] }, "rotate placement");

    const undoEntries = getState().undoStack.length;
    assert.equal(undoEntries, 3); // addPlacement + translate + rotate
  });

  it("different placements do not coalesce", () => {
    const p2 = { ...PLACEMENT, id: "p2", instanceLabel: "Chair" };
    getState().addPlacement(p2);
    getState().selectPlacement("p1");
    getState().updatePlacementTransform("p1", { position: [1, 0, 0] }, "translate placement");
    getState().selectPlacement("p2");
    getState().updatePlacementTransform("p2", { position: [1, 0, 0] }, "translate placement");

    // addP1 + addP2 + translate p1 + translate p2 = 4 entries
    assert.equal(getState().undoStack.length, 4);
  });
});

describe("Undo history cap (Task 5.2)", () => {
  const PLACEMENT = {
    id: "p1",
    productId: "prod1",
    instanceLabel: "Cube",
    product: { id: "prod1", name: "Cube", status: "PUBLISHED" },
    position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1],
    isInteractive: true, overrides: {},
  };

  it("undo stack never exceeds 50 entries", () => {
    getState().init(MINIMAL_SHOWROOM, []);
    getState().addPlacement(PLACEMENT);
    getState().selectPlacement("p1");
    // Push 60 distinct commands (different labels to prevent coalescing)
    for (let i = 0; i < 60; i++) {
      getState().updateShowroomField({ name: `Name ${i}` });
    }
    assert.ok(getState().undoStack.length <= 50);
  });
});
