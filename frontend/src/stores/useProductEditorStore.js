import { create } from "zustand";
import { createDefaultIntroConfig, resolveIntroConfig } from "../canvas/introPresets.js";

const AUTOSAVE_DELAY_MS = 1500;
const EDITOR_MODES = ["settings", "asset", "variants", "intro", "hotspot", "tour", "preview"];

function createEmptyConfig(name = "") {
  return {
    name,
    slug: "",
    description: "",
    modelAssetId: null,
    thumbnailAssetId: null,
    environmentConfig: null,
    floorConfig: null,
    lightingConfig: null,
    cameraConfig: null,
    introConfig: null,
    viewMode: "orbit",
    productInfo: {},
    gallery: [],
    hotspots: [],
    tour: { enabled: false, autoPlay: false, loopMode: "none", steps: [] },
    colors: [],
    materials: [],
    defaultColorId: null,
    defaultMaterialId: null,
  };
}

export const useProductEditorStore = create((set, get) => ({
  // Remote data
  productId: null,
  productMeta: null,
  publishedConfigSnapshot: null,

  // Working copy
  draftConfig: createEmptyConfig(),

  // UI state
  editorMode: "asset",
  selectedHotspotLocalId: null,
  selectedTourStepLocalId: null,
  hotspotPlacementMode: "idle", // idle | surface | floor
  hotspotPreviewRequest: null,
  currentCameraState: null,
  modelMaterialOptions: [],
  selectedMaterialTargetName: null,
  previewColorId: null,
  previewMaterialId: null,

  // Autosave
  isDirty: false,
  autosaveStatus: "idle", // idle | saving | saved | error
  lastSavedAt: null,
  _autosaveTimer: null,

  // Publish checklist
  checklist: null,

  // Undo stack for hotspot edits (session only)
  _undoStack: [],
  _redoStack: [],

  // Camera reset trigger (increment to request a reset in the canvas)
  _cameraResetCounter: 0,

  // Intro animation replay trigger (increment to replay intro in the canvas)
  _introReplayCounter: 0,

  // Actions

  init(productId, productMeta, draftSnapshot, publishedConfigSnapshot, checklist, productSlug) {
    const base = draftSnapshot && typeof draftSnapshot === "object"
      ? { ...createEmptyConfig(productMeta?.name), ...draftSnapshot }
      : createEmptyConfig(productMeta?.name);
    // Fall back to the DB slug when draft doesn't carry one yet
    if (!base.slug && productSlug) base.slug = productSlug;

    if (base.introConfig && typeof base.introConfig === "object") {
      const presetId = base.introConfig.presetId ?? "dolly_in";
      const defaults = createDefaultIntroConfig(presetId);
      const resolved = resolveIntroConfig({ ...defaults, ...base.introConfig, presetId });
      const { startDistanceMultiplier, ...introConfig } = base.introConfig;
      void startDistanceMultiplier;
      base.introConfig = {
        ...defaults,
        ...introConfig,
        presetId: resolved.presetId,
        durationMs: resolved.durationMs,
        intensity: resolved.intensity,
        easingId: resolved.easingId,
        directionId: resolved.directionId,
        startAngleDeg: resolved.startAngleDeg,
        startHeightOffset: resolved.startHeightOffset,
        delayMs: resolved.delayMs,
        autoPlay: resolved.autoPlay,
      };
    }

    // Determine editorMode:
    //   First load of this product  → no model: "asset"; has model: "settings"
    //   Re-init (publish / revert)  → preserve current tab so context is not lost
    const state = get();
    if (state._autosaveTimer) clearTimeout(state._autosaveTimer);
    const isFirstLoad = state.productId !== productId;
    const hasModel = Boolean(base.modelAssetId);
    const newMode = isFirstLoad
      ? (hasModel ? "settings" : "asset")
      : state.editorMode;

    set({
      productId,
      productMeta,
      draftConfig: base,
      publishedConfigSnapshot: publishedConfigSnapshot ?? null,
      checklist: checklist ?? null,
      editorMode: newMode,
      isDirty: false,
      autosaveStatus: "idle",
      lastSavedAt: null,
      _autosaveTimer: null,
      currentCameraState: null,
      selectedHotspotLocalId: null,
      selectedTourStepLocalId: null,
      hotspotPlacementMode: "idle",
      hotspotPreviewRequest: null,
      modelMaterialOptions: [],
      selectedMaterialTargetName: null,
      previewColorId: base.defaultColorId ?? null,
      previewMaterialId: base.defaultMaterialId ?? null,
      _undoStack: [],
      _redoStack: [],
    });
  },

  setEditorMode(mode) {
    if (EDITOR_MODES.includes(mode)) set({ editorMode: mode });
  },

  updateConfig(partial) {
    set((state) => ({
      draftConfig: { ...state.draftConfig, ...partial },
      isDirty: true,
    }));
    get()._scheduleAutosave();
  },

  setChecklist(checklist) {
    set({ checklist });
  },

  setCurrentCameraState(cameraState) {
    set({ currentCameraState: cameraState ?? null });
  },

  setModelMaterialOptions(options) {
    const next = Array.isArray(options) ? options : [];
    set((state) => ({
      modelMaterialOptions: next,
      selectedMaterialTargetName: next.some((option) => option.name === state.selectedMaterialTargetName)
        ? state.selectedMaterialTargetName
        : null,
    }));
  },

  setSelectedMaterialTarget(name) {
    set((state) => {
      const next = name && state.modelMaterialOptions.some((option) => option.name === name)
        ? name
        : null;
      return { selectedMaterialTargetName: next };
    });
  },

  // Autosave internals

  _scheduleAutosave() {
    const state = get();
    if (state._autosaveTimer) clearTimeout(state._autosaveTimer);
    const timer = setTimeout(() => get()._doAutosave(), AUTOSAVE_DELAY_MS);
    set({ _autosaveTimer: timer });
  },

  _triggerImmediateSave() {
    const state = get();
    if (state._autosaveTimer) {
      clearTimeout(state._autosaveTimer);
      set({ _autosaveTimer: null });
    }
    return get()._doAutosave();
  },

  async _doAutosave() {
    const state = get();
    if (!state.isDirty || !state.productId) return;
    set({ autosaveStatus: "saving", _autosaveTimer: null });
    const apiBase = (import.meta.env?.VITE_API_BASE_URL ?? "").replace(/\/+$/, "");
    try {
      const response = await fetch(`${apiBase}/api/admin/products/${state.productId}/draft`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${getAdminToken()}`,
        },
        body: JSON.stringify({ config: state.draftConfig }),
      });
      if (!response.ok) throw new Error(`Autosave failed: ${response.status}`);
      set({ autosaveStatus: "saved", isDirty: false, lastSavedAt: new Date() });
      get()._validateChecklist();
    } catch {
      set({ autosaveStatus: "error" });
    }
  },

  async _validateChecklist() {
    const state = get();
    if (!state.productId) return;
    const apiBase = (import.meta.env?.VITE_API_BASE_URL ?? "").replace(/\/+$/, "");
    try {
      const res = await fetch(`${apiBase}/api/admin/products/${state.productId}/validate`, {
        method: "POST",
        headers: { Authorization: `Bearer ${getAdminToken()}` },
      });
      if (!res.ok) return;
      const result = await res.json();
      set({ checklist: result });
    } catch {
      // silently ignore — checklist stays stale until next save or publish
    }
  },

  // Hotspot actions

  addHotspot(position) {
    const localId = `hs-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const markerPosition = [position.x, position.y, position.z];
    const normal = Array.isArray(position.normal) ? position.normal : [0, 1, 0];
    const cameraPosition = [
      position.x + normal[0] * 0.8,
      position.y + Math.max(0.5, normal[1] * 0.8),
      position.z + normal[2] * 0.8 + 2,
    ];
    const newHotspot = {
      localId,
      markerPosition,
      cameraPosition,
      target: markerPosition,
      marker: {
        position: markerPosition,
        normal,
        anchorMode: position.anchorMode ?? "surface",
        objectName: position.objectName ?? null,
        materialName: position.materialName ?? null,
      },
      focus: {
        enabled: true,
        cameraPosition,
        target: markerPosition,
        transitionPreset: "smooth_orbit",
        durationMs: 1200,
        easingId: "smooth",
      },
      action: {
        type: "show_panel",
        title: "",
        body: "",
        url: "",
        variantColorId: null,
        variantMaterialId: null,
        tourStepId: null,
      },
      title: "New Hotspot",
      description: "",
      iconType: "info",
      actionType: "show_panel",
      visibilityRule: "always",
    };
    const state = get();
    const before = state.draftConfig.hotspots;
    set((s) => ({
      draftConfig: { ...s.draftConfig, hotspots: [...s.draftConfig.hotspots, newHotspot] },
      selectedHotspotLocalId: localId,
      hotspotPlacementMode: "idle",
      isDirty: true,
      _undoStack: [...s._undoStack, { type: "hotspot_add", before, localId }],
      _redoStack: [],
    }));
    get()._scheduleAutosave();
    return localId;
  },

  updateHotspot(localId, patch) {
    set((state) => ({
      draftConfig: {
        ...state.draftConfig,
        hotspots: state.draftConfig.hotspots.map((hs) =>
          hs.localId === localId ? { ...hs, ...patch } : hs,
        ),
      },
      isDirty: true,
    }));
    get()._scheduleAutosave();
  },

  removeHotspot(localId) {
    const state = get();
    const before = state.draftConfig.hotspots;
    set((s) => ({
      draftConfig: {
        ...s.draftConfig,
        hotspots: s.draftConfig.hotspots.filter((hs) => hs.localId !== localId),
      },
      selectedHotspotLocalId:
        s.selectedHotspotLocalId === localId ? null : s.selectedHotspotLocalId,
      isDirty: true,
      _undoStack: [...s._undoStack, { type: "hotspot_remove", before, localId }],
      _redoStack: [],
    }));
    get()._scheduleAutosave();
  },

  selectHotspot(localId) {
    set({ selectedHotspotLocalId: localId, hotspotPlacementMode: "idle" });
  },

  setHotspotPlacementMode(mode) {
    const next = ["idle", "surface", "floor"].includes(mode) ? mode : "idle";
    set({ hotspotPlacementMode: next });
  },

  previewHotspot(localId, mode = "focus") {
    set({
      hotspotPreviewRequest: {
        localId,
        mode,
        nonce: Date.now(),
      },
    });
  },

  undoHotspot() {
    const state = get();
    const last = state._undoStack.at(-1);
    if (!last) return;
    set((s) => ({
      draftConfig: { ...s.draftConfig, hotspots: last.before },
      _undoStack: s._undoStack.slice(0, -1),
      _redoStack: [{ ...last, current: s.draftConfig.hotspots }, ...s._redoStack],
      isDirty: true,
    }));
    get()._scheduleAutosave();
  },

  redoHotspot() {
    const state = get();
    const next = state._redoStack[0];
    if (!next) return;
    set((s) => ({
      draftConfig: { ...s.draftConfig, hotspots: next.current ?? s.draftConfig.hotspots },
      _undoStack: [...s._undoStack, next],
      _redoStack: s._redoStack.slice(1),
      isDirty: true,
    }));
    get()._scheduleAutosave();
  },

  // Tour actions

  addTourStep(cameraState) {
    const localId = `ts-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const state = get();
    const steps = state.draftConfig.tour?.steps ?? [];
    const newStep = {
      localId,
      order: steps.length,
      title: "New Step",
      description: "",
      cameraPosition: cameraState?.position ?? [0, 1, 3],
      cameraTarget: cameraState?.target ?? [0, 0, 0],
      transitionPreset: "smooth_orbit",
      duration: 2000,
      dwellDuration: 3000,
    };
    set((s) => ({
      draftConfig: {
        ...s.draftConfig,
        tour: {
          ...(s.draftConfig.tour ?? {}),
          steps: [...(s.draftConfig.tour?.steps ?? []), newStep],
        },
      },
      selectedTourStepLocalId: localId,
      isDirty: true,
    }));
    get()._scheduleAutosave();
    return localId;
  },

  updateTourStep(localId, patch) {
    set((state) => ({
      draftConfig: {
        ...state.draftConfig,
        tour: {
          ...state.draftConfig.tour,
          steps: (state.draftConfig.tour?.steps ?? []).map((step) =>
            step.localId === localId ? { ...step, ...patch } : step,
          ),
        },
      },
      isDirty: true,
    }));
    get()._scheduleAutosave();
  },

  removeTourStep(localId) {
    set((state) => ({
      draftConfig: {
        ...state.draftConfig,
        tour: {
          ...state.draftConfig.tour,
          steps: (state.draftConfig.tour?.steps ?? [])
            .filter((s) => s.localId !== localId)
            .map((s, i) => ({ ...s, order: i })),
        },
      },
      selectedTourStepLocalId:
        state.selectedTourStepLocalId === localId ? null : state.selectedTourStepLocalId,
      isDirty: true,
    }));
    get()._scheduleAutosave();
  },

  reorderTourSteps(fromIndex, toIndex) {
    set((state) => {
      const steps = [...(state.draftConfig.tour?.steps ?? [])];
      const [moved] = steps.splice(fromIndex, 1);
      steps.splice(toIndex, 0, moved);
      return {
        draftConfig: {
          ...state.draftConfig,
          tour: { ...state.draftConfig.tour, steps: steps.map((s, i) => ({ ...s, order: i })) },
        },
        isDirty: true,
      };
    });
    get()._scheduleAutosave();
  },

  selectTourStep(localId) {
    set({ selectedTourStepLocalId: localId });
  },

  setCurrentCameraAsStep(localId, cameraState) {
    const { cameraPosition, cameraTarget } = cameraState ?? {};
    set((state) => ({
      draftConfig: {
        ...state.draftConfig,
        tour: {
          ...state.draftConfig.tour,
          steps: (state.draftConfig.tour?.steps ?? []).map((step) =>
            step.localId === localId
              ? { ...step, cameraPosition: cameraPosition ?? step.cameraPosition, cameraTarget: cameraTarget ?? step.cameraTarget }
              : step,
          ),
        },
      },
      isDirty: true,
    }));
    get()._scheduleAutosave();
  },

  // Variant actions

  addColor() {
    const id = `color-${(globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2)).slice(0, 8)}`;
    const newColor = { id, label: "New color", value: "#ffffff", preserveOriginal: false, targetMaterialNames: [] };
    set((state) => ({
      draftConfig: { ...state.draftConfig, colors: [...(state.draftConfig.colors ?? []), newColor] },
      previewColorId: id,
      isDirty: true,
    }));
    get()._scheduleAutosave();
    return id;
  },

  updateColor(id, patch) {
    set((state) => ({
      draftConfig: {
        ...state.draftConfig,
        colors: (state.draftConfig.colors ?? []).map((c) => (c.id === id ? { ...c, ...patch } : c)),
      },
      isDirty: true,
    }));
    get()._scheduleAutosave();
  },

  removeColor(id) {
    set((state) => ({
      draftConfig: {
        ...state.draftConfig,
        colors: (state.draftConfig.colors ?? []).filter((c) => c.id !== id),
        defaultColorId: state.draftConfig.defaultColorId === id ? null : state.draftConfig.defaultColorId,
      },
      previewColorId: state.previewColorId === id ? null : state.previewColorId,
      isDirty: true,
    }));
    get()._scheduleAutosave();
  },

  setDefaultColor(id) {
    set((state) => ({
      draftConfig: { ...state.draftConfig, defaultColorId: id ?? null },
      previewColorId: id ?? null,
      isDirty: true,
    }));
    get()._scheduleAutosave();
  },

  addMaterial() {
    const id = `mat-${(globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2)).slice(0, 8)}`;
    const newMaterial = { id, label: "New material", roughness: 0.5, metalness: 0, preserveOriginal: false, targetMaterialNames: [] };
    set((state) => ({
      draftConfig: { ...state.draftConfig, materials: [...(state.draftConfig.materials ?? []), newMaterial] },
      previewMaterialId: id,
      isDirty: true,
    }));
    get()._scheduleAutosave();
    return id;
  },

  updateMaterial(id, patch) {
    set((state) => ({
      draftConfig: {
        ...state.draftConfig,
        materials: (state.draftConfig.materials ?? []).map((m) => (m.id === id ? { ...m, ...patch } : m)),
      },
      isDirty: true,
    }));
    get()._scheduleAutosave();
  },

  removeMaterial(id) {
    set((state) => ({
      draftConfig: {
        ...state.draftConfig,
        materials: (state.draftConfig.materials ?? []).filter((m) => m.id !== id),
        defaultMaterialId: state.draftConfig.defaultMaterialId === id ? null : state.draftConfig.defaultMaterialId,
      },
      previewMaterialId: state.previewMaterialId === id ? null : state.previewMaterialId,
      isDirty: true,
    }));
    get()._scheduleAutosave();
  },

  setDefaultMaterial(id) {
    set((state) => ({
      draftConfig: { ...state.draftConfig, defaultMaterialId: id ?? null },
      previewMaterialId: id ?? null,
      isDirty: true,
    }));
    get()._scheduleAutosave();
  },

  setPreviewColor(id) {
    set({ previewColorId: id ?? null });
  },

  setPreviewMaterial(id) {
    set({ previewMaterialId: id ?? null });
  },

  resetVariantPreview() {
    const state = get();
    set({
      previewColorId: state.draftConfig.defaultColorId ?? null,
      previewMaterialId: state.draftConfig.defaultMaterialId ?? null,
    });
  },

  triggerValidate() {
    return get()._validateChecklist();
  },

  resetCamera() {
    set((s) => ({ _cameraResetCounter: s._cameraResetCounter + 1 }));
  },

  replayIntro() {
    set((s) => ({ _introReplayCounter: s._introReplayCounter + 1 }));
  },
}));

function getAdminToken() {
  return localStorage.getItem("showroom_admin_token") ?? "";
}
