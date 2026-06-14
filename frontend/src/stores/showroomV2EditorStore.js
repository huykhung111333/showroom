import { create } from "zustand";

function clone(value) {
  return value == null ? value : structuredClone(value);
}

function authoringState(state) {
  return {
    showroom: clone(state.showroom),
    placements: clone(state.placements),
    selectedPlacementId: state.selectedPlacementId,
  };
}

function restoreCommandState(commandState) {
  const selectedExists = commandState.placements.some(
    (placement) => placement.id === commandState.selectedPlacementId,
  );
  return {
    showroom: clone(commandState.showroom),
    placements: clone(commandState.placements),
    selectedPlacementId: selectedExists ? commandState.selectedPlacementId : null,
  };
}

function runCommand(set, label, mutate) {
  set((state) => {
    const before = authoringState(state);
    const changed = mutate(before);
    const after = { ...before, ...changed };
    return {
      ...restoreCommandState(after),
      undoStack: [...state.undoStack, { label, before, after: clone(after) }],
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
  selectedPlacementId: null,
  selectedSpawn: false,
  hiddenPlacementIds: [],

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
    set({
      ...hydrated,
      productCatalog,
      selectedPlacementId: null,
      selectedSpawn: false,
      hiddenPlacementIds: [],
      isDirty: false,
      hasDraft: !!showroom.draft,
      isPreviewMode: false,
      undoStack: [],
      redoStack: [],
      frameRequest: { target: "all", nonce: Date.now() },
    });
  },

  selectPlacement: (id) => set({ selectedPlacementId: id, selectedSpawn: false }),
  clearSelection: () => set({ selectedPlacementId: null, selectedSpawn: false }),
  selectSpawn: () => set({ selectedSpawn: true, selectedPlacementId: null }),
  togglePlacementVisibility: (id) =>
    set((state) => ({
      hiddenPlacementIds: state.hiddenPlacementIds.includes(id)
        ? state.hiddenPlacementIds.filter((placementId) => placementId !== id)
        : [...state.hiddenPlacementIds, id],
    })),

  addPlacement: (placement) =>
    runCommand(set, `Add ${placement.instanceLabel}`, (state) => ({
      placements: [...state.placements, clone(placement)],
      selectedPlacementId: placement.id,
    })),

  duplicatePlacement: (placement) =>
    runCommand(set, `Duplicate ${placement.instanceLabel}`, (state) => ({
      placements: [...state.placements, clone(placement)],
      selectedPlacementId: placement.id,
    })),

  removePlacement: (id) =>
    runCommand(set, "Delete placement", (state) => ({
      placements: state.placements.filter((placement) => placement.id !== id),
      selectedPlacementId: state.selectedPlacementId === id ? null : state.selectedPlacementId,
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
    set({
      ...hydrated,
      isDirty: false,
      hasDraft: showroom ? !!showroom.draft : get().hasDraft,
      undoStack: [],
      redoStack: [],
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
