import { create } from "zustand";
import { normalizePlacement } from "../showroom-v2/editor/placementBaseline.js";

function clone(value) {
  return value == null ? value : structuredClone(value);
}

function authoringState(state) {
  return {
    showroom: clone(state.showroom),
    placements: clone(state.placements),
    selectedPlacementId: state.selectedPlacementId,
    selectedSpawn: state.selectedSpawn,
    selection: state.selection,
  };
}

function restoreCommandState(commandState) {
  const selectedExists = commandState.placements.some(
    (placement) => placement.id === commandState.selectedPlacementId,
  );
  const restoredId = selectedExists ? commandState.selectedPlacementId : null;
  return {
    showroom: clone(commandState.showroom),
    placements: clone(commandState.placements),
    selectedPlacementId: restoredId,
    selection: restoredId
      ? { type: "placement", id: restoredId }
      : commandState.selection ?? { type: "room" },
    selectedSpawn: commandState.selectedSpawn ?? false,
  };
}

const UNDO_HISTORY_CAP = 50;

function runCommand(set, label, mutate) {
  set((state) => {
    const before = authoringState(state);
    const changed = mutate(before);
    const after = { ...before, ...changed };

    // Task 5.1: coalesce high-frequency edits (same label + same placement)
    const lastCmd = state.undoStack.at(-1);
    const canCoalesce =
      lastCmd !== undefined &&
      lastCmd.label === label &&
      after.selectedPlacementId !== null &&
      lastCmd.after.selectedPlacementId === after.selectedPlacementId;

    const newEntry = { label, before: canCoalesce ? lastCmd.before : before, after: clone(after) };
    const base = canCoalesce ? state.undoStack.slice(0, -1) : state.undoStack;
    // Task 5.2: cap at UNDO_HISTORY_CAP entries
    const undoStack = [...base, newEntry].slice(-UNDO_HISTORY_CAP);

    return {
      ...restoreCommandState(after),
      undoStack,
      redoStack: [],
      isDirty: true,
    };
  });
}

function hydrateEditorData(showroom, productCatalog) {
  const productById = new Map(productCatalog.map((product) => [product.id, product]));
  const snapshot = showroom.draft?.snapshot;
  if (!snapshot) {
    return {
      showroom,
      placements: showroom.products ?? [],
    };
  }

  const placements = (snapshot.products ?? []).map((placement, index) => ({
    ...placement,
    id: `draft-${index}-${placement.productId}`,
    product: productById.get(placement.productId) ?? {
      id: placement.productId,
      name: placement.productId,
      status: "MISSING",
    },
  }));

  return {
    showroom: {
      ...showroom,
      ...snapshot,
      products: placements,
      draft: showroom.draft,
      status: showroom.status,
    },
    placements,
  };
}

export const useShowroomV2EditorStore = create((set, get) => ({
  showroom: null,
  placements: [],
  productCatalog: [],
  // Explicit selection state machine: room | spawn | placement
  selection: { type: "room" },
  // Legacy derived fields kept for backward compatibility
  selectedPlacementId: null,
  selectedSpawn: false,
  hiddenPlacementIds: [],

  lockedPlacementIds: new Set(),
  placementBaselines: new Map(),
  skipResetConfirmation: false,
  placementSort: "added",
  snapToFloorRequest: { id: null, nonce: 0 },
  snapEnabled: false,
  snapSize: 0.25,
  gizmoMode: "translate",
  transformSpace: "world",
  isDirty: false,
  hasDraft: false,
  isPreviewMode: false,
  undoStack: [],
  redoStack: [],
  frameRequest: { target: "all", nonce: 0 },

  init: (showroom, productCatalog = []) => {
    const hydrated = hydrateEditorData(showroom, productCatalog);
    const baselines = new Map();
    (hydrated.placements ?? []).forEach((p) => baselines.set(p.id, normalizePlacement(p)));
    set({
      ...hydrated,
      productCatalog,
      selection: { type: "room" },
      selectedPlacementId: null,
      selectedSpawn: false,
      hiddenPlacementIds: [],
      lockedPlacementIds: new Set(),
      placementBaselines: baselines,
      skipResetConfirmation: false,
      placementSort: "added",
      isDirty: false,
      hasDraft: !!showroom.draft,
      isPreviewMode: false,
      undoStack: [],
      redoStack: [],
      frameRequest: { target: "all", nonce: Date.now() },
    });
  },

  selectPlacement: (id) =>
    set((state) => {
      if (state.lockedPlacementIds.has(id)) return state;
      return { selection: { type: "placement", id }, selectedPlacementId: id, selectedSpawn: false };
    }),
  clearSelection: () => set({ selection: { type: "room" }, selectedPlacementId: null, selectedSpawn: false }),
  selectSpawn: () => set({ selection: { type: "spawn" }, selectedSpawn: true, selectedPlacementId: null }),
  selectRoom: () => set({ selection: { type: "room" }, selectedPlacementId: null, selectedSpawn: false }),
  togglePlacementVisibility: (id) =>
    set((state) => ({
      hiddenPlacementIds: state.hiddenPlacementIds.includes(id)
        ? state.hiddenPlacementIds.filter((placementId) => placementId !== id)
        : [...state.hiddenPlacementIds, id],
    })),

  lockPlacement: (id) =>
    set((state) => {
      const next = new Set(state.lockedPlacementIds);
      next.add(id);
      const wasSelected = state.selectedPlacementId === id;
      return {
        lockedPlacementIds: next,
        ...(wasSelected
          ? {
            selection: { type: "room" },
            selectedPlacementId: null,
            selectedSpawn: false,
          }
          : {}),
      };
    }),

  unlockPlacement: (id) =>
    set((state) => {
      const next = new Set(state.lockedPlacementIds);
      next.delete(id);
      return { lockedPlacementIds: next };
    }),

  isPlacementLocked: (id) => get().lockedPlacementIds.has(id),

  resetPlacementToBaseline: (id) => {
    const baseline = get().placementBaselines.get(id);
    if (!baseline) return;
    runCommand(set, "Reset to baseline", (state) => ({
      placements: state.placements.map((p) =>
        p.id === id ? { ...p, ...clone(baseline) } : p,
      ),
    }));
  },

  setSkipResetConfirmation: (value) => set({ skipResetConfirmation: value }),
  setPlacementSort: (sort) => set({ placementSort: sort }),
  requestSnapToFloor: (id) => set((state) => ({
    snapToFloorRequest: { id, nonce: state.snapToFloorRequest.nonce + 1 },
  })),

  addPlacement: (placement) => {
    runCommand(set, `Add ${placement.instanceLabel}`, (state) => ({
      placements: [...state.placements, clone(placement)],
      selectedPlacementId: placement.id,
    }));
    set((state) => {
      const next = new Map(state.placementBaselines);
      next.set(placement.id, normalizePlacement(placement));
      return { placementBaselines: next };
    });
  },

  duplicatePlacement: (placement) => {
    runCommand(set, `Duplicate ${placement.instanceLabel}`, (state) => ({
      placements: [...state.placements, clone(placement)],
      selectedPlacementId: placement.id,
    }));
    set((state) => {
      const next = new Map(state.placementBaselines);
      next.set(placement.id, normalizePlacement(placement));
      return { placementBaselines: next };
    });
  },

  removePlacement: (id) =>
    runCommand(set, "Delete placement", (state) => ({
      placements: state.placements.filter((placement) => placement.id !== id),
      // Always clear to room when the deleted placement was selected
      selectedPlacementId: state.selectedPlacementId === id ? null : state.selectedPlacementId,
      selection: state.selectedPlacementId === id ? { type: "room" } : state.selection,
      selectedSpawn: state.selectedPlacementId === id ? false : state.selectedSpawn,
    })),

  removeAllPlacements: () =>
    runCommand(set, "Remove all placements", () => ({
      placements: [],
      selectedPlacementId: null,
      selection: { type: "room" },
      selectedSpawn: false,
    })),

  updatePlacement: (id, fields, label = "Update placement") =>
    runCommand(set, label, (state) => ({
      placements: state.placements.map((placement) =>
        placement.id === id ? { ...placement, ...clone(fields) } : placement,
      ),
    })),

  updatePlacementTransform: (id, transform, label = "Transform placement") =>
    runCommand(set, label, (state) => ({
      placements: state.placements.map((placement) =>
        placement.id === id ? { ...placement, ...clone(transform) } : placement,
      ),
    })),

  updateShowroomField: (fields, label = "Update showroom") =>
    runCommand(set, label, (state) => ({
      showroom: { ...state.showroom, ...clone(fields) },
    })),

  updateRoomConfig: (roomConfig, label = "Update room") =>
    runCommand(set, label, (state) => ({
      showroom: { ...state.showroom, roomConfig: clone(roomConfig) },
    })),

  updateSpawnPoint: (spawnPoint, label = "Update spawn point") =>
    runCommand(set, label, (state) => {
      const currentConfig = state.showroom?.roomConfig ?? {};
      return {
        showroom: {
          ...state.showroom,
          roomConfig: { ...currentConfig, spawnPoint: clone(spawnPoint) },
        },
      };
    }),

  undo: () =>
    set((state) => {
      const command = state.undoStack.at(-1);
      if (!command) return state;
      return {
        ...restoreCommandState(command.before),
        undoStack: state.undoStack.slice(0, -1),
        redoStack: [...state.redoStack, command],
        isDirty: state.undoStack.length > 1,
      };
    }),

  redo: () =>
    set((state) => {
      const command = state.redoStack.at(-1);
      if (!command) return state;
      return {
        ...restoreCommandState(command.after),
        undoStack: [...state.undoStack, command],
        redoStack: state.redoStack.slice(0, -1),
        isDirty: true,
      };
    }),

  markSaved: (showroom) => {
    const productCatalog = get().productCatalog;
    const hydrated = showroom ? hydrateEditorData(showroom, productCatalog) : {};
    const savedPlacements = hydrated.placements ?? get().placements;
    const baselines = new Map();
    savedPlacements.forEach((p) => baselines.set(p.id, normalizePlacement(p)));
    set({
      ...hydrated,
      isDirty: false,
      hasDraft: showroom ? !!showroom.draft : get().hasDraft,
      undoStack: [],
      redoStack: [],
      placementBaselines: baselines,
    });
  },

  setSnapEnabled: (snapEnabled) => set({ snapEnabled }),
  setSnapSize: (snapSize) => set({ snapSize }),
  setGizmoMode: (gizmoMode) => set({ gizmoMode }),
  setTransformSpace: (transformSpace) => set({ transformSpace }),
  setPreviewMode: (isPreviewMode) => set({ isPreviewMode }),
  requestFrame: (target = "all") =>
    set((state) => ({ frameRequest: { target, nonce: state.frameRequest.nonce + 1 } })),

  getSelectedPlacement: () => {
    const { placements, selectedPlacementId } = get();
    return placements.find((placement) => placement.id === selectedPlacementId) ?? null;
  },
}));
