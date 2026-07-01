import { create } from "zustand";

const DEFAULT_CONFIG = {
  name: "",
  slug: "",
  description: "",
  spaceType: "INFINITE_STUDIO",
  templateId: null,
  roomConfig: {
    width: 12,
    depth: 12,
    height: 4,
    wallColor: "#f3f4f6",
    floorColor: "#ffffff",
    walkSpeed: 3,
    eyeHeight: 1.7,
    collisionDefault: true,
    spawnPoint: { position: [0, 0, 6], direction: [0, 0, -1] },
  },
  environmentConfig: { id: null, showBackground: false, intensity: 1, backgroundBlurriness: 0.35 },
  lightingConfig: { ambientIntensity: 0.8, dirIntensity: 1.2, shadowEnabled: true },
  startCamera: { position: [0, 2, 8], target: [0, 1, 0], fov: 60 },
  placements: [],
  uiConfig: { showProductList: true, allowScreenshot: true, allowFullscreen: true, allowHideUi: true },
};

function clone(value) {
  return value == null ? value : structuredClone(value);
}

function normalizeConfig(config) {
  return { ...clone(DEFAULT_CONFIG), ...(config && typeof config === "object" ? clone(config) : {}) };
}

function localId() {
  return `placement-${crypto.randomUUID()}`;
}

function filterLockedPlacementPatch(patch) {
  const allowedKeys = new Set(["editorLocked", "visible"]);
  return Object.fromEntries(
    Object.entries(patch ?? {}).filter(([key]) => allowedKeys.has(key)),
  );
}

export const useShowroomEditorStore = create((set, get) => ({
  showroomId: null,
  showroomMeta: null,
  draftConfig: normalizeConfig(),
  draftVersion: null,
  checklist: null,
  selectedPlacementId: null,
  hoveredPlacementId: null,
  isDirty: false,
  autosaveStatus: "idle",
  lastSavedAt: null,
  undoStack: [],
  redoStack: [],

  init(showroomId, showroom, draft, checklist) {
    const config = normalizeConfig(draft?.configSnapshot ?? showroom?.draft?.configSnapshot);
    set({
      showroomId,
      showroomMeta: showroom ?? null,
      draftConfig: config,
      draftVersion: draft?.version ?? showroom?.draft?.version ?? null,
      checklist: checklist ?? null,
      selectedPlacementId: null,
      hoveredPlacementId: null,
      isDirty: false,
      autosaveStatus: "idle",
      lastSavedAt: null,
      undoStack: [],
      redoStack: [],
    });
  },

  setChecklist(checklist) {
    set({ checklist });
  },

  markSaved({ version, checklist, configSnapshot }) {
    set((state) => ({
      draftVersion: version ?? state.draftVersion,
      checklist: checklist ?? state.checklist,
      draftConfig: configSnapshot ? normalizeConfig(configSnapshot) : state.draftConfig,
      isDirty: false,
      autosaveStatus: "saved",
      lastSavedAt: new Date(),
    }));
  },

  setAutosaveStatus(status) {
    set({ autosaveStatus: status });
  },

  updateConfig(patch, label = "Update showroom") {
    pushCommand(set, label, (state) => ({
      draftConfig: { ...state.draftConfig, ...clone(patch) },
    }));
  },

  updateRoomConfig(patch) {
    pushCommand(set, "Update room", (state) => ({
      draftConfig: {
        ...state.draftConfig,
        roomConfig: { ...(state.draftConfig.roomConfig ?? {}), ...clone(patch) },
      },
    }));
  },

  updateLightingConfig(patch) {
    pushCommand(set, "Update lighting", (state) => ({
      draftConfig: {
        ...state.draftConfig,
        lightingConfig: { ...(state.draftConfig.lightingConfig ?? {}), ...clone(patch) },
      },
    }));
  },

  updateEnvironmentConfig(patch) {
    pushCommand(set, "Update environment", (state) => ({
      draftConfig: {
        ...state.draftConfig,
        environmentConfig: { ...(state.draftConfig.environmentConfig ?? {}), ...clone(patch) },
      },
    }));
  },

  addPlacement(asset) {
    const placement = {
      id: localId(),
      localId: localId(),
      assetId: asset.id,
      asset,
      modelUrl: asset.publicUrl,
      linkedProductId: null,
      instanceLabel: asset.metadata?.name || asset.key?.split("/").at(-1) || "Product",
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      visible: true,
      isInteractive: true,
      editorLocked: false,
      displayOrder: get().draftConfig.placements.length,
      focusCamera: null,
      labelConfig: null,
      overrides: null,
    };
    pushCommand(set, "Add placement", (state) => ({
      draftConfig: {
        ...state.draftConfig,
        placements: [...(state.draftConfig.placements ?? []), placement],
      },
      selectedPlacementId: placement.id,
    }));
  },

  updatePlacement(id, patch, label = "Update placement") {
    const source = get().draftConfig.placements?.find((placement) => placement.id === id);
    const nextPatch = source?.editorLocked ? filterLockedPlacementPatch(patch) : patch;
    if (!nextPatch || Object.keys(nextPatch).length === 0) return;
    pushCommand(set, label, (state) => ({
      draftConfig: {
        ...state.draftConfig,
        placements: (state.draftConfig.placements ?? []).map((placement) =>
          placement.id === id ? { ...placement, ...clone(nextPatch) } : placement,
        ),
      },
    }));
  },

  removePlacement(id) {
    pushCommand(set, "Remove placement", (state) => ({
      draftConfig: {
        ...state.draftConfig,
        placements: (state.draftConfig.placements ?? []).filter((placement) => placement.id !== id),
      },
      selectedPlacementId: state.selectedPlacementId === id ? null : state.selectedPlacementId,
    }));
  },

  duplicatePlacement(id) {
    const source = get().draftConfig.placements.find((placement) => placement.id === id);
    if (!source) return;
    const duplicate = {
      ...clone(source),
      id: localId(),
      localId: localId(),
      instanceLabel: `${source.instanceLabel ?? "Placement"} copy`,
      position: [(source.position?.[0] ?? 0) + 0.6, source.position?.[1] ?? 0, (source.position?.[2] ?? 0) + 0.6],
    };
    pushCommand(set, "Duplicate placement", (state) => ({
      draftConfig: {
        ...state.draftConfig,
        placements: [...(state.draftConfig.placements ?? []), duplicate],
      },
      selectedPlacementId: duplicate.id,
    }));
  },

  selectPlacement(id) {
    set({ selectedPlacementId: id });
  },

  setHoveredPlacement(id) {
    set({ hoveredPlacementId: id });
  },

  undo() {
    const state = get();
    const command = state.undoStack.at(-1);
    if (!command) return;
    set({
      ...clone(command.before),
      undoStack: state.undoStack.slice(0, -1),
      redoStack: [...state.redoStack, command],
      isDirty: true,
    });
  },

  redo() {
    const state = get();
    const command = state.redoStack.at(-1);
    if (!command) return;
    set({
      ...clone(command.after),
      undoStack: [...state.undoStack, command],
      redoStack: state.redoStack.slice(0, -1),
      isDirty: true,
    });
  },
}));

function commandState(state) {
  return {
    draftConfig: clone(state.draftConfig),
    selectedPlacementId: state.selectedPlacementId,
  };
}

function pushCommand(set, label, mutate) {
  set((state) => {
    const before = commandState(state);
    const changed = mutate(state);
    const afterState = { ...state, ...changed };
    const after = commandState(afterState);
    return {
      ...changed,
      undoStack: [...state.undoStack, { label, before, after }].slice(-50),
      redoStack: [],
      isDirty: true,
      autosaveStatus: "idle",
    };
  });
}
