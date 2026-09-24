import { create } from "zustand";
import { buildAuthHeaders } from "../admin/authHeaders.js";
import { getCsrfToken } from "../admin/csrfToken.js";
import { createFloorAnchor, normalizeVector3Array } from "../canvas/hotspotAnchors.js";
import { createDefaultIntroConfig, resolveIntroConfig } from "../canvas/introPresets.js";
import {
  normalizeGallery,
  removeGalleryItem,
  reorderGallery,
  updateGalleryItem,
  upsertGalleryAsset,
} from "./productGallery.js";

const AUTOSAVE_DELAY_MS = 1500;
// Successive updateConfig() calls closer together than this share one undo
// entry — groups a single slider-drag/keystroke-burst gesture into one step.
const UNDO_COALESCE_MS = 600;
const EDITOR_MODES = ["settings", "view", "asset", "gallery", "variants", "intro", "hotspot", "preview"];
export const ORIGINAL_COLOR_ID = "original";
const ORIGINAL_COLOR = {
  id: ORIGINAL_COLOR_ID,
  label: "Original",
  value: null,
  preserveOriginal: true,
  targetMaterialNames: [],
  system: true,
};

function createEmptyConfig(name = "") {
  return {
    name,
    slug: "",
    description: "",
    modelAssetId: null,
    thumbnailAssetId: null,
    environmentConfig: null,
    backgroundConfig: { mode: "legacy" },
    floorConfig: null,
    lightingConfig: null,
    cameraConfig: null,
    introConfig: null,
    viewMode: "orbit",
    productInfo: {},
    gallery: [],
    hotspots: [],
    hotspotNavigation: { enabled: false, showNumbers: true },
    tour: { enabled: false, autoPlay: false, loopMode: "none", steps: [] },
    colors: [createOriginalColor()],
    materials: [],
    defaultColorId: ORIGINAL_COLOR_ID,
    defaultMaterialId: null,
  };
}

export const useProductEditorStore = create((set, get) => ({
  // Remote data
  productId: null,
  productMeta: null,
  adminApiKey: null,
  draftPreviewToken: null,
  publishedConfigSnapshot: null,

  // Working copy
  draftConfig: createEmptyConfig(),

  // UI state
  editorMode: "asset",
  // The last authoring workspace before entering the transient preview. This is
  // session-only UI state; it deliberately never becomes part of the draft
  // snapshot.
  previewReturnMode: null,
  inspectorTab: "product",
  editorFocusRequest: null,
  canvasFocusMode: false,
  selectedHotspotLocalId: null,
  selectedTourStepLocalId: null,
  hotspotPlacementMode: "idle", // idle | surface | floor
  movingHotspotLocalId: null, // localId of the hotspot being re-anchored via move-mode
  hotspotPreviewRequest: null,
  hotspotAnchorStatus: {},
  currentCameraState: null,
  modelFrame: null,
  modelMaterialOptions: [],
  activeModelStatus: {
    assetId: null,
    modelUrl: null,
    status: "idle", // idle | loading | ready | failed — see reportActiveModelStatus
  },
  selectedMaterialTargetName: null,
  experienceTransformTool: "translate",
  experienceCameraSafetyStatus: "idle",
  previewColorId: null,
  previewMaterialId: null,
  undoToast: null,

  // Autosave
  isDirty: false,
  autosaveStatus: "idle", // idle | saving | saved | error | conflict
  lastSavedAt: null,
  _autosaveTimer: null,
  // Server-confirmed ProductDraft.revision (optimistic concurrency, T8). Sent as
  // baseRevision on save; a 409 means another client advanced it and this save
  // must not clobber theirs.
  draftRevision: null,
  // Monotonic editor-session id, bumped on every init(). A save captures it at
  // dispatch and only mutates state if it still matches — so an in-flight save
  // from a previous session (a different product, OR the SAME product reloaded)
  // can never apply its result to the current session. productId is not enough:
  // navigating A -> B -> A returns to the same productId but a new session.
  _editorGeneration: 0,
  // Monotonic edit counter, bumped whenever an edit schedules a save. A save
  // captures this value when it dispatches; if it has advanced by the time the
  // response lands, the operator edited mid-flight and the save must NOT mark
  // those newer edits as saved (lost-update guard). See _persistOnce.
  editRevision: 0,
  // Single-flight guard: the promise of the currently-running save chain, or
  // null. Concurrent autosave/flush callers await the same chain so two PATCHes
  // never race (out-of-order responses cannot clobber newer state).
  _savePromise: null,

  // Publish checklist
  checklist: null,
  checklistValidating: false,

  // Per-hotspot click analytics (T4.3), count-only. Keyed by hotspot localId/id.
  hotspotClickCounts: {},

  // One session-only command history for every persisted draft mutation.
  _draftUndoStack: [],
  _draftRedoStack: [],
  // Timestamp of the last updateConfig() call, used to coalesce a burst of
  // rapid calls (slider drag, fast typing) into a single undo entry.
  _lastConfigEditAt: null,

  // Camera reset trigger (increment to request a reset in the canvas)
  _cameraResetCounter: 0,

  // Intro animation replay trigger (increment to replay intro in the canvas)
  _introReplayCounter: 0,

  // Actions

  init(productId, productMeta, draftSnapshot, publishedConfigSnapshot, checklist, productSlug, draftPreviewToken = null, adminApiKey = null, hotspotClickCounts = {}, draftRevision = null) {
    const base = draftSnapshot && typeof draftSnapshot === "object"
      ? { ...createEmptyConfig(productMeta?.name), ...draftSnapshot }
      : createEmptyConfig(productMeta?.name);
    base.gallery = normalizeGallery(base.gallery);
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
    base.colors = normalizeColors(base.colors);
    base.hotspotNavigation = {
      enabled: base.hotspotNavigation?.enabled === true,
      showNumbers: base.hotspotNavigation?.showNumbers !== false,
    };
    if (base.defaultColorId && !base.colors.some((color) => color.id === base.defaultColorId)) {
      base.defaultColorId = ORIGINAL_COLOR_ID;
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
    const newInspectorTab = isFirstLoad ? (newMode === "asset" ? "product" : "selection") : state.inspectorTab;

    set({
      productId,
      productMeta,
      adminApiKey,
      draftPreviewToken,
      draftConfig: base,
      publishedConfigSnapshot: publishedConfigSnapshot ?? null,
      checklist: checklist ?? null,
      checklistValidating: false,
      hotspotClickCounts: hotspotClickCounts && typeof hotspotClickCounts === "object" ? hotspotClickCounts : {},
      editorMode: newMode,
      previewReturnMode: isFirstLoad ? null : state.previewReturnMode,
      inspectorTab: newInspectorTab,
      editorFocusRequest: null,
      canvasFocusMode: false,
      modelFrame: null,
      isDirty: false,
      autosaveStatus: "idle",
      lastSavedAt: null,
      _autosaveTimer: null,
      editRevision: 0,
      _savePromise: null,
      draftRevision: typeof draftRevision === "number" ? draftRevision : null,
      // New editing session — any save still in flight from the previous one is
      // now stale and must not apply its result (see _persistOnce).
      _editorGeneration: (state._editorGeneration ?? 0) + 1,
      currentCameraState: null,
      selectedHotspotLocalId: null,
      selectedTourStepLocalId: null,
      hotspotPlacementMode: "idle",
      movingHotspotLocalId: null,
      hotspotPreviewRequest: null,
      hotspotAnchorStatus: {},
      modelMaterialOptions: [],
      activeModelStatus: {
        assetId: base.modelAssetId ?? null,
        modelUrl: base.modelUrl ?? productMeta?.modelUrl ?? null,
        status: base.modelAssetId || base.modelUrl || productMeta?.modelUrl ? "ready" : "idle",
      },
      selectedMaterialTargetName: null,
      experienceTransformTool: "translate",
      experienceCameraSafetyStatus: "idle",
      previewColorId: base.defaultColorId ?? null,
      previewMaterialId: base.defaultMaterialId ?? null,
      undoToast: null,
      _draftUndoStack: [],
      _draftRedoStack: [],
      _lastConfigEditAt: null,
    });
  },

  setEditorMode(mode) {
    if (!EDITOR_MODES.includes(mode)) return;
    const state = get();
    const clearHotspotTool = mode === "hotspot"
      ? {}
      : {
          hotspotPlacementMode: "idle",
          movingHotspotLocalId: null,
          ...(mode === "preview" ? {} : { selectedHotspotLocalId: null }),
        };
    if (mode === "preview") {
      set({
        editorMode: "preview",
        previewReturnMode: state.editorMode === "preview" ? state.previewReturnMode : state.editorMode,
        ...clearHotspotTool,
      });
      return;
    }
    set({ editorMode: mode, previewReturnMode: null, ...clearHotspotTool });
  },

  exitPreview() {
    const state = get();
    if (state.editorMode !== "preview") return;
    const nextMode = EDITOR_MODES.includes(state.previewReturnMode) && state.previewReturnMode !== "preview"
      ? state.previewReturnMode
      : "settings";
    set({ editorMode: nextMode, previewReturnMode: null });
  },

  setInspectorTab(tab) {
    if (["selection", "product", "publish"].includes(tab)) set({ inspectorTab: tab });
  },

  requestEditorFocus(target) {
    if (!target) return;
    set({ editorFocusRequest: { target, nonce: Date.now() } });
  },

  clearEditorFocusRequest() {
    set({ editorFocusRequest: null });
  },

  async prepareForDraftReset() {
    const state = get();
    if (state._autosaveTimer) clearTimeout(state._autosaveTimer);
    set({ _autosaveTimer: null });
    // If a save already reached the server, let it settle before the reset
    // request. The reset then becomes the final ordered write and cannot be
    // overwritten by an older autosave completing afterward.
    if (state._savePromise) {
      try {
        await state._savePromise;
      } catch {
        // Revert remains a recovery path even when the preceding save failed.
      }
    }
  },

  // Conflict recovery (T8): a 409 from _persistOnce sets autosaveStatus to
  // "conflict" and stops autosaving. The editor UI offers exactly two ways
  // out, mirroring ShowroomEditorPage's reloadLatestDraft/keepMyChanges.
  async reloadLatestDraft() {
    const state = get();
    if (!state.productId) return { ok: false };
    try {
      const data = await get()._fetchEditorData(state.productId, state.adminApiKey);
      get().init(
        data.product.id,
        { name: data.product.name, status: data.product.status, modelUrl: data.product.modelUrl ?? null, publishedAt: data.product.publishedAt ?? null },
        data.draft?.configSnapshot ?? null,
        data.publishedConfig ?? null,
        data.checklist ?? null,
        data.product.slug ?? null,
        data.draft?.previewToken ?? null,
        state.adminApiKey,
        data.hotspotClickCounts ?? {},
        data.draft?.revision ?? null,
      );
      return { ok: true };
    } catch {
      return { ok: false };
    }
  },

  async keepChangesAfterConflict() {
    const state = get();
    if (!state.productId) return { ok: false };
    try {
      const data = await get()._fetchEditorData(state.productId, state.adminApiKey);
      // Re-arm with the server's current revision; keep the local draftConfig
      // exactly as-is (it is not touched here) and mark it dirty so the next
      // autosave persists it under the fresh baseRevision instead of the
      // stale one that just 409'd.
      set({
        draftRevision: typeof data.draft?.revision === "number" ? data.draft.revision : null,
        isDirty: true,
        autosaveStatus: "idle",
      });
      return get()._triggerImmediateSave();
    } catch {
      return { ok: false };
    }
  },

  async _fetchEditorData(productId, adminApiKey) {
    const apiBase = (import.meta.env?.VITE_API_BASE_URL ?? "").replace(/\/+$/, "");
    const response = await fetch(`${apiBase}/api/admin/products/${encodeURIComponent(productId)}/editor`, {
      headers: buildAuthHeaders({ method: "GET", adminApiKey, hasBody: false, csrfToken: getCsrfToken() }),
      credentials: "include",
    });
    if (!response.ok) throw new Error(`Fetch failed: ${response.status}`);
    return response.json();
  },

  toggleCanvasFocusMode() {
    set((state) => ({ canvasFocusMode: !state.canvasFocusMode }));
  },

  // options.undo === false records the change (still dirty, still
  // autosaved) without touching undo/redo history — for synthetic fix-ups
  // like VariantsPanel's target auto-reconciliation, which the user did not
  // ask for and which would otherwise silently consume an undo slot.
  updateConfig(partial, options = {}) {
    const trackUndo = options.undo !== false;
    set((state) => {
      // Coalesce rapid-fire calls (a slider or text input firing on every
      // tick) into a single undo entry: only start a new checkpoint once
      // more than UNDO_COALESCE_MS has passed since the last updateConfig
      // call. Without this, dragging one slider from end to end burns
      // dozens of the 50-entry undo cap on a single user gesture.
      const now = Date.now();
      const coalesce = Boolean(state._lastConfigEditAt) && now - state._lastConfigEditAt < UNDO_COALESCE_MS;
      return {
        draftConfig: { ...state.draftConfig, ...partial },
        isDirty: true,
        _draftUndoStack: !trackUndo || coalesce
          ? state._draftUndoStack
          : [...state._draftUndoStack, state.draftConfig].slice(-50),
        _draftRedoStack: trackUndo ? [] : state._draftRedoStack,
        _lastConfigEditAt: trackUndo ? now : state._lastConfigEditAt,
      };
    });
    get()._scheduleAutosave();
  },

  undoDraft() {
    const state = get();
    const entry = state._draftUndoStack.at(-1);
    if (!entry) return;
    const previous = entry.config ?? entry;
    const label = entry.label ?? "history.editProduct";
    set({
      draftConfig: previous,
      isDirty: true,
      _draftUndoStack: state._draftUndoStack.slice(0, -1),
      _draftRedoStack: [{ config: state.draftConfig, label }, ...state._draftRedoStack].slice(0, 50),
      undoToast: null,
    });
    get()._scheduleAutosave();
  },

  redoDraft() {
    const state = get();
    const entry = state._draftRedoStack[0];
    if (!entry) return;
    const next = entry.config ?? entry;
    const label = entry.label ?? "history.editProduct";
    set({
      draftConfig: next,
      isDirty: true,
      _draftUndoStack: pushDraftUndo(state._draftUndoStack, state.draftConfig, label),
      _draftRedoStack: state._draftRedoStack.slice(1),
      undoToast: null,
    });
    get()._scheduleAutosave();
  },

  setChecklist(checklist) {
    set({ checklist, checklistValidating: false });
  },

  setChecklistValidating(validating) {
    set({ checklistValidating: Boolean(validating) });
  },

  setCurrentCameraState(cameraState) {
    set({ currentCameraState: cameraState ?? null });
  },

  setExperienceTransformTool(tool) {
    if (["translate", "rotate", "scale"].includes(tool)) set({ experienceTransformTool: tool });
  },

  setExperienceCameraSafetyStatus(status) {
    if (["idle", "ready", "constrained", "warning", "custom"].includes(status)) {
      set({ experienceCameraSafetyStatus: status });
    }
  },

  setModelFrame(frame) {
    set({ modelFrame: frame ?? null });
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

  selectModelAsset(asset) {
    const modelUrl = asset?.publicUrl ?? null;
    const nextAssetId = asset?.id ?? null;
    set((state) => {
      const modelChanged = (state.draftConfig.modelAssetId ?? null) !== nextAssetId;
      const nextConfig = {
        ...state.draftConfig,
        modelAssetId: nextAssetId,
        modelKey: asset?.key ?? null,
        modelUrl,
      };

      if (modelChanged) {
        nextConfig.colors = [createOriginalColor()];
        nextConfig.materials = [];
        nextConfig.defaultColorId = ORIGINAL_COLOR_ID;
        nextConfig.defaultMaterialId = null;
      }

      return {
        draftConfig: nextConfig,
        activeModelStatus: {
          assetId: nextAssetId,
          modelUrl,
          status: modelUrl ? "loading" : "failed",
        },
        modelMaterialOptions: [],
        modelFrame: null,
        selectedMaterialTargetName: null,
        previewColorId: modelChanged ? ORIGINAL_COLOR_ID : state.previewColorId,
        previewMaterialId: modelChanged ? null : state.previewMaterialId,
        isDirty: true,
        _draftUndoStack: [...state._draftUndoStack, state.draftConfig].slice(-50),
        _draftRedoStack: [],
      };
    });
    get()._scheduleAutosave();
  },

  // Read-only mirror of the Product scene lifecycle controller's verdict for
  // the active model (owned by ProductEditorCanvas/useProductSceneLifecycle,
  // see tasks/product-scene-lifecycle-architecture-plan.md). The store no
  // longer decides model readiness itself — no starting/downloading/
  // preparing/warming phases, no race between this store and the scene
  // preparation reducer. AssetPanel/HotspotMarker read this purely to display
  // the controller's current answer, never to gate rendering.
  reportActiveModelStatus({ assetId, modelUrl, status }) {
    set((state) => {
      const currentUrl = state.draftConfig.modelUrl ?? null;
      if (modelUrl && currentUrl && modelUrl !== currentUrl) return {};
      return {
        activeModelStatus: {
          assetId: assetId ?? state.activeModelStatus.assetId,
          modelUrl: modelUrl ?? state.activeModelStatus.modelUrl,
          status,
        },
      };
    });
  },

  setSelectedMaterialTarget(name) {
    set((state) => {
      const next = name && state.modelMaterialOptions.some((option) => option.name === name)
        ? name
        : null;
      return { selectedMaterialTargetName: next };
    });
  },

  addGalleryImage(asset) {
    set((state) => ({
      draftConfig: {
        ...state.draftConfig,
        gallery: upsertGalleryAsset(state.draftConfig.gallery, asset),
      },
      isDirty: true,
      _draftUndoStack: [...state._draftUndoStack, state.draftConfig].slice(-50),
      _draftRedoStack: [],
    }));
    get()._scheduleAutosave();
  },

  updateGalleryImage(id, patch) {
    set((state) => ({
      draftConfig: {
        ...state.draftConfig,
        gallery: updateGalleryItem(state.draftConfig.gallery, id, patch),
      },
      isDirty: true,
      _draftUndoStack: [...state._draftUndoStack, state.draftConfig].slice(-50),
      _draftRedoStack: [],
    }));
    get()._scheduleAutosave();
  },

  removeGalleryImage(id) {
    set((state) => {
      const current = normalizeGallery(state.draftConfig.gallery);
      const removed = current.find((item) => item.id === id);
      const nextGallery = removeGalleryItem(current, id);
      return {
        draftConfig: {
          ...state.draftConfig,
          gallery: nextGallery,
          thumbnailAssetId:
            removed?.assetId && state.draftConfig.thumbnailAssetId === removed.assetId
              ? null
              : state.draftConfig.thumbnailAssetId,
        },
        isDirty: true,
        _draftUndoStack: [...state._draftUndoStack, state.draftConfig].slice(-50),
        _draftRedoStack: [],
        undoToast: { labelKey: "undoToast.mediaDeleted", nonce: Date.now() },
      };
    });
    get()._scheduleAutosave();
  },

  reorderGalleryImage(fromIndex, toIndex) {
    set((state) => ({
      draftConfig: {
        ...state.draftConfig,
        gallery: reorderGallery(state.draftConfig.gallery, fromIndex, toIndex),
      },
      isDirty: true,
      _draftUndoStack: [...state._draftUndoStack, state.draftConfig].slice(-50),
      _draftRedoStack: [],
    }));
    get()._scheduleAutosave();
  },

  setDefaultGalleryImage(id) {
    set((state) => {
      const item = normalizeGallery(state.draftConfig.gallery).find((entry) => entry.id === id);
      return {
        draftConfig: {
          ...state.draftConfig,
          thumbnailAssetId: item?.assetId || null,
        },
        isDirty: true,
        _draftUndoStack: [...state._draftUndoStack, state.draftConfig].slice(-50),
        _draftRedoStack: [],
      };
    });
    get()._scheduleAutosave();
  },

  setThumbnailAsset(assetId) {
    set((state) => ({
      draftConfig: {
        ...state.draftConfig,
        thumbnailAssetId: assetId ?? null,
      },
      isDirty: true,
      _draftUndoStack: [...state._draftUndoStack, state.draftConfig].slice(-50),
      _draftRedoStack: [],
    }));
    get()._scheduleAutosave();
  },

  clearThumbnailAsset() {
    get().setThumbnailAsset(null);
  },

  // Autosave internals

  _scheduleAutosave() {
    const state = get();
    if (state._autosaveTimer) clearTimeout(state._autosaveTimer);
    // Every edit that schedules a save advances the revision. A save in flight
    // that dispatched at an older revision therefore knows it is now stale.
    const timer = setTimeout(() => get()._doAutosave(), AUTOSAVE_DELAY_MS);
    set({ _autosaveTimer: timer, editRevision: state.editRevision + 1 });
  },

  _triggerImmediateSave() {
    const state = get();
    if (state._autosaveTimer) {
      clearTimeout(state._autosaveTimer);
      set({ _autosaveTimer: null });
    }
    return get()._doAutosave();
  },

  // Public entry point for both debounced autosave and immediate flush
  // (publish/navigation). Funnels through a single-flight loop so at most one
  // PATCH is in flight at a time and the LATEST draft is always the one left
  // persisted — concurrent callers await the same running chain.
  async _doAutosave() {
    if (get()._savePromise) return get()._savePromise;
    // Bind this chain to the product it started on. init() (a product switch)
    // resets _savePromise, so a save for the NEW product can start while this
    // one is still resolving — this chain must stop persisting once the editor
    // has moved on, and must not clear a guard it no longer owns.
    const ownerGeneration = get()._editorGeneration;
    const promise = (async () => {
      let result = { ok: true, skipped: true };
      // Loop: an edit that landed while a save was in flight leaves isDirty
      // true, so we save again with the newer draft instead of clobbering it.
      // Require a (truthy) productId — a null product would skip forever — and
      // the same editor session we started on; stop once init() opened a new one.
      while (get().isDirty && get().productId && get()._editorGeneration === ownerGeneration) {
        result = await get()._persistOnce();
        if (!result.ok) break;
      }
      return result;
    })();
    set({ _savePromise: promise });
    try {
      return await promise;
    } finally {
      // Only release the single-flight guard if it is still OURS. After a
      // product switch a newer save may now own _savePromise; clearing it here
      // would let a second concurrent save start for that product (duplicate
      // PATCH with the same baseRevision → false 409).
      if (get()._savePromise === promise) set({ _savePromise: null });
    }
  },

  // One PATCH of the current draft. Captures editRevision at dispatch; if it
  // advanced by the time the response lands, newer edits exist and we keep the
  // draft dirty (the loop persists them) rather than falsely marking it saved.
  async _persistOnce() {
    const state = get();
    if (!state.isDirty || !state.productId) return { ok: true, skipped: true };
    const dispatchedRevision = state.editRevision;
    const dispatchedProductId = state.productId;
    const dispatchedGeneration = state._editorGeneration;
    const dispatchedConfig = state.draftConfig;
    const baseRevision = state.draftRevision;
    set({ autosaveStatus: "saving", _autosaveTimer: null });
    const apiBase = (import.meta.env?.VITE_API_BASE_URL ?? "").replace(/\/+$/, "");
    // init() opened a new editor session while this save was in flight — a
    // different product OR the same product reloaded (A -> B -> A). Its result
    // belongs to a session we've left, so applying it would clobber the current
    // one (false "saved", wrong draftRevision). Discard it entirely. Keyed on
    // the session generation, not productId, which repeats across A -> B -> A.
    const superseded = () => get()._editorGeneration !== dispatchedGeneration;
    try {
      const response = await fetch(`${apiBase}/api/admin/products/${dispatchedProductId}/draft`, {
        method: "PATCH",
        headers: buildAuthHeaders({
          method: "PATCH",
          adminApiKey: state.adminApiKey,
          hasBody: true,
          csrfToken: getCsrfToken(),
        }),
        credentials: "include",
        body: JSON.stringify({
          config: dispatchedConfig,
          // Optimistic concurrency (T8): only send once we know the server
          // revision. A stale save is rejected instead of clobbering.
          ...(typeof baseRevision === "number" ? { baseRevision } : {}),
        }),
      });
      if (superseded()) return { ok: false, superseded: true };
      if (response.status === 409) {
        // Another client advanced the draft. Surface a conflict and stop —
        // never silently overwrite the newer server draft.
        set({ autosaveStatus: "conflict" });
        return { ok: false, conflict: true };
      }
      if (!response.ok) throw new Error(`Autosave failed: ${response.status}`);
      const result = await response.json().catch(() => ({}));
      if (superseded()) return { ok: false, superseded: true };
      const nextRevision = typeof result?.revision === "number" ? { draftRevision: result.revision } : {};
      const editedSinceDispatch = get().editRevision !== dispatchedRevision;
      if (editedSinceDispatch) {
        // Operator edited while this request was in flight. Record progress but
        // stay dirty and "saving" so the loop persists the newest draft next.
        set({ autosaveStatus: "saving", lastSavedAt: new Date(), ...nextRevision });
      } else {
        set({ autosaveStatus: "saved", isDirty: false, lastSavedAt: new Date(), ...nextRevision });
      }
      get()._validateChecklist();
      return { ok: true };
    } catch {
      // A failure for a product we've since navigated away from must not flip
      // the new product into an error state either.
      if (superseded()) return { ok: false, superseded: true };
      set({ autosaveStatus: "error" });
      return { ok: false };
    }
  },

  async _validateChecklist() {
    const state = get();
    if (!state.productId) return;
    const validationGeneration = state._editorGeneration;
    // A save may start this request just before init() loads another product.
    // Only the editor session that dispatched it may receive its result or have
    // its loading indicator cleared; otherwise A's late validation can replace
    // B's publish-readiness state.
    const isCurrentSession = () => get()._editorGeneration === validationGeneration;
    const apiBase = (import.meta.env?.VITE_API_BASE_URL ?? "").replace(/\/+$/, "");
    set({ checklistValidating: true });
    try {
      const res = await fetch(`${apiBase}/api/admin/products/${state.productId}/validate`, {
        method: "POST",
        headers: buildAuthHeaders({
          method: "POST",
          adminApiKey: state.adminApiKey,
          csrfToken: getCsrfToken(),
        }),
        credentials: "include",
      });
      if (!res.ok) return;
      const result = await res.json();
      if (isCurrentSession()) set({ checklist: result });
    } catch {
      // Silently ignore - checklist stays stale until next save or publish.
    } finally {
      if (isCurrentSession()) set({ checklistValidating: false });
    }
  },

  // Hotspot actions

  addHotspot(position) {
    const localId = `hs-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const markerPosition = normalizeVector3Array([position.x, position.y, position.z]);
    const normal = normalizeVector3Array(position.normal, [0, 1, 0]);
    const anchorMode = position.anchorMode ?? "surface";
    const anchor = position.anchor ?? (
      anchorMode === "floor"
        ? createFloorAnchor({ position: markerPosition, normal })
        : null
    );
    const cameraPosition = computeHotspotCameraPosition(markerPosition, normal);
    const displayOrder = get().draftConfig.hotspots.length;
    const newHotspot = {
      localId,
      displayOrder,
      markerPosition,
      cameraPosition,
      target: markerPosition,
      marker: {
        position: markerPosition,
        normal,
        anchorMode,
        anchor,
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
        customized: false,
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
    set((s) => ({
      draftConfig: { ...s.draftConfig, hotspots: [...s.draftConfig.hotspots, newHotspot] },
      selectedHotspotLocalId: localId,
      hotspotPlacementMode: "idle",
      movingHotspotLocalId: null,
      isDirty: true,
      _draftUndoStack: pushDraftUndo(s._draftUndoStack, s.draftConfig, "history.addAnnotation"),
      _draftRedoStack: [],
    }));
    get()._scheduleAutosave();
    return localId;
  },

  updateHotspot(localId, patch, options = {}) {
    const trackUndo = options.undo !== false;
    const silent = options.silent === true;
    set((state) => ({
      draftConfig: {
        ...state.draftConfig,
        hotspots: state.draftConfig.hotspots.map((hs) =>
          getHotspotIdentity(hs) === localId ? { ...hs, ...patch } : hs,
        ),
      },
      isDirty: silent ? state.isDirty : true,
      _draftUndoStack: trackUndo
        ? pushDraftUndo(state._draftUndoStack, state.draftConfig, "history.editAnnotation")
        : state._draftUndoStack,
      _draftRedoStack: trackUndo ? [] : state._draftRedoStack,
    }));
    if (!silent) get()._scheduleAutosave();
  },

  removeHotspot(localId) {
    set((s) => ({
      draftConfig: {
        ...s.draftConfig,
        hotspots: s.draftConfig.hotspots
          .filter((hs) => getHotspotIdentity(hs) !== localId)
          .map((hotspot, displayOrder) => ({ ...hotspot, displayOrder })),
      },
      selectedHotspotLocalId:
        s.selectedHotspotLocalId === localId ? null : s.selectedHotspotLocalId,
      isDirty: true,
      _draftUndoStack: pushDraftUndo(s._draftUndoStack, s.draftConfig, "history.deleteAnnotation"),
      _draftRedoStack: [],
      undoToast: { labelKey: "undoToast.annotationDeleted", nonce: Date.now() },
    }));
    get()._scheduleAutosave();
  },

  reorderHotspots(fromIndex, toIndex) {
    const state = get();
    const before = state.draftConfig.hotspots;
    if (
      fromIndex === toIndex ||
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= before.length ||
      toIndex >= before.length
    ) return;
    const hotspots = [...before];
    const [moved] = hotspots.splice(fromIndex, 1);
    hotspots.splice(toIndex, 0, moved);
    const orderedHotspots = hotspots.map((hotspot, displayOrder) => ({ ...hotspot, displayOrder }));
    set((s) => ({
      draftConfig: { ...s.draftConfig, hotspots: orderedHotspots },
      isDirty: true,
      _draftUndoStack: pushDraftUndo(s._draftUndoStack, s.draftConfig, "history.reorderAnnotations"),
      _draftRedoStack: [],
    }));
    get()._scheduleAutosave();
  },

  duplicateHotspot(localId) {
    const before = get().draftConfig.hotspots;
    const index = before.findIndex((hs) => getHotspotIdentity(hs) === localId);
    if (index === -1) return null;
    const newLocalId = `hs-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const clone = structuredClone(before[index]);
    clone.localId = newLocalId;
    delete clone.id;
    clone.title = clone.title ? `${clone.title} copy` : "New Hotspot";
    const hotspots = [...before];
    hotspots.splice(index + 1, 0, clone);
    const orderedHotspots = hotspots.map((hotspot, displayOrder) => ({ ...hotspot, displayOrder }));
    set((s) => ({
      draftConfig: { ...s.draftConfig, hotspots: orderedHotspots },
      selectedHotspotLocalId: newLocalId,
      hotspotPlacementMode: "idle",
      isDirty: true,
      _draftUndoStack: pushDraftUndo(s._draftUndoStack, s.draftConfig, "history.duplicateAnnotation"),
      _draftRedoStack: [],
    }));
    get()._scheduleAutosave();
    return newLocalId;
  },

  selectHotspot(localId) {
    set({
      selectedHotspotLocalId: localId,
      hotspotPlacementMode: "idle",
      movingHotspotLocalId: null,
      ...(localId ? { inspectorTab: "selection" } : {}),
    });
  },

  setHotspotPlacementMode(mode) {
    const next = ["idle", "surface", "floor"].includes(mode) ? mode : "idle";
    set({ hotspotPlacementMode: next, movingHotspotLocalId: null });
  },

  // Move-mode: after selecting a hotspot the user clicks the model to re-anchor it.
  startMovingHotspot(localId) {
    if (!localId) return;
    set({ movingHotspotLocalId: localId, selectedHotspotLocalId: localId, hotspotPlacementMode: "idle" });
  },

  stopMovingHotspot() {
    set({ movingHotspotLocalId: null });
  },

  // Re-anchor an existing hotspot to a fresh surface hit while preserving its
  // identity, title, marker style, action, etc. Mirrors addHotspot's geometry
  // math (camera framing follows the new point) but patches in place - unless
  // the admin already captured a custom focus, which is left untouched.
  repositionHotspot(localId, placement) {
    if (!localId || !placement) return;
    const before = get().draftConfig.hotspots;
    if (!before.some((hs) => getHotspotIdentity(hs) === localId)) return;
    const markerPosition = normalizeVector3Array([placement.x, placement.y, placement.z]);
    const normal = normalizeVector3Array(placement.normal, [0, 1, 0]);
    const cameraPosition = computeHotspotCameraPosition(markerPosition, normal);
    set((s) => ({
      draftConfig: {
        ...s.draftConfig,
        hotspots: s.draftConfig.hotspots.map((hs) => {
          if (getHotspotIdentity(hs) !== localId) return hs;
          // A manually-captured focus (see setFocusFromCurrentCamera) is a
          // deliberately composed shot - position and target were chosen
          // together, so re-anchoring the marker must not recompute either
          // half of it. Only auto-computed focus follows the marker.
          const isCustomized = hs.focus?.customized === true;
          return {
            ...hs,
            markerPosition,
            ...(isCustomized ? {} : { cameraPosition, target: markerPosition }),
            marker: {
              ...(hs.marker ?? {}),
              position: markerPosition,
              normal,
              anchorMode: "surface",
              anchor: placement.anchor ?? null,
              objectName: placement.objectName ?? hs.marker?.objectName ?? null,
              materialName: placement.materialName ?? hs.marker?.materialName ?? null,
            },
            focus: isCustomized
              ? (hs.focus ?? {})
              : { ...(hs.focus ?? {}), cameraPosition, target: markerPosition },
          };
        }),
      },
      selectedHotspotLocalId: localId,
      movingHotspotLocalId: null,
      isDirty: true,
      _draftUndoStack: pushDraftUndo(s._draftUndoStack, s.draftConfig, "history.moveAnnotation"),
      _draftRedoStack: [],
    }));
    get()._scheduleAutosave();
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

  setSelectedHotspotFocusFromCurrentCamera() {
    const state = get();
    return get().setHotspotFocusFromCurrentCamera(state.selectedHotspotLocalId, state.currentCameraState);
  },

  setHotspotFocusFromCurrentCamera(localId, cameraState = get().currentCameraState) {
    if (!localId || !Array.isArray(cameraState?.position)) return false;
    const before = get().draftConfig.hotspots;
    let didUpdate = false;
    const nextHotspots = before.map((hotspot) => {
      if (getHotspotIdentity(hotspot) !== localId) return hotspot;
      didUpdate = true;
      const markerPosition = hotspot.marker?.position ?? hotspot.markerPosition ?? hotspot.target ?? [0, 0, 0];
      return {
        ...hotspot,
        focus: {
          ...(hotspot.focus ?? {}),
          enabled: true,
          cameraPosition: [...cameraState.position],
          target: Array.isArray(cameraState.target) ? [...cameraState.target] : markerPosition,
          customized: true,
        },
      };
    });
    if (!didUpdate) return false;
    set((state) => ({
      draftConfig: { ...state.draftConfig, hotspots: nextHotspots },
      isDirty: true,
      _draftUndoStack: pushDraftUndo(state._draftUndoStack, state.draftConfig, "history.setAnnotationCamera"),
      _draftRedoStack: [],
    }));
    get()._scheduleAutosave();
    return true;
  },

  setHotspotAnchorStatus(localId, status) {
    if (!localId) return;
    set((state) => {
      const current = state.hotspotAnchorStatus?.[localId];
      if (
        current?.resolved === status?.resolved &&
        current?.reason === status?.reason &&
        current?.type === status?.type
      ) {
        return {};
      }
      return {
        hotspotAnchorStatus: {
          ...(state.hotspotAnchorStatus ?? {}),
          [localId]: status,
        },
      };
    });
  },

  undoHotspot() {
    get().undoDraft();
  },

  redoHotspot() {
    get().redoDraft();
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

  addColor(label = "New color") {
    const id = `color-${(globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2)).slice(0, 8)}`;
    const newColor = { id, label, value: "#ffffff", preserveOriginal: false, targetMaterialNames: [] };
    set((state) => ({
      draftConfig: { ...state.draftConfig, colors: [...normalizeColors(state.draftConfig.colors), newColor] },
      previewColorId: id,
      isDirty: true,
      _draftUndoStack: [...state._draftUndoStack, state.draftConfig].slice(-50),
      _draftRedoStack: [],
    }));
    get()._scheduleAutosave();
    return id;
  },

  updateColor(id, patch) {
    if (id === ORIGINAL_COLOR_ID) return;
    set((state) => ({
      draftConfig: {
        ...state.draftConfig,
        colors: normalizeColors(state.draftConfig.colors).map((c) => (c.id === id ? { ...c, ...patch } : c)),
      },
      isDirty: true,
      _draftUndoStack: [...state._draftUndoStack, state.draftConfig].slice(-50),
      _draftRedoStack: [],
    }));
    get()._scheduleAutosave();
  },

  removeColor(id) {
    if (id === ORIGINAL_COLOR_ID) return;
    set((state) => ({
      draftConfig: {
        ...state.draftConfig,
        colors: normalizeColors(state.draftConfig.colors).filter((c) => c.id !== id),
        defaultColorId: state.draftConfig.defaultColorId === id ? null : state.draftConfig.defaultColorId,
      },
      previewColorId: state.previewColorId === id ? null : state.previewColorId,
      isDirty: true,
      _draftUndoStack: [...state._draftUndoStack, state.draftConfig].slice(-50),
      _draftRedoStack: [],
      undoToast: { labelKey: "undoToast.variantDeleted", nonce: Date.now() },
    }));
    get()._scheduleAutosave();
  },

  setDefaultColor(id) {
    set((state) => ({
      draftConfig: { ...state.draftConfig, defaultColorId: id ?? null },
      previewColorId: id ?? null,
      isDirty: true,
      _draftUndoStack: [...state._draftUndoStack, state.draftConfig].slice(-50),
      _draftRedoStack: [],
    }));
    get()._scheduleAutosave();
  },

  addMaterial(label = "New material") {
    const id = `mat-${(globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2)).slice(0, 8)}`;
    const newMaterial = { id, label, roughness: 0.5, metalness: 0, preserveOriginal: false, targetMaterialNames: [] };
    set((state) => ({
      draftConfig: { ...state.draftConfig, materials: [...(state.draftConfig.materials ?? []), newMaterial] },
      previewMaterialId: id,
      isDirty: true,
      _draftUndoStack: [...state._draftUndoStack, state.draftConfig].slice(-50),
      _draftRedoStack: [],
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
      _draftUndoStack: [...state._draftUndoStack, state.draftConfig].slice(-50),
      _draftRedoStack: [],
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
      _draftUndoStack: [...state._draftUndoStack, state.draftConfig].slice(-50),
      _draftRedoStack: [],
      undoToast: { labelKey: "undoToast.variantDeleted", nonce: Date.now() },
    }));
    get()._scheduleAutosave();
  },

  setDefaultMaterial(id) {
    set((state) => ({
      draftConfig: { ...state.draftConfig, defaultMaterialId: id ?? null },
      previewMaterialId: id ?? null,
      isDirty: true,
      _draftUndoStack: [...state._draftUndoStack, state.draftConfig].slice(-50),
      _draftRedoStack: [],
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

  dismissUndoToast() {
    set({ undoToast: null });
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

function createOriginalColor() {
  return { ...ORIGINAL_COLOR, targetMaterialNames: [] };
}

function normalizeColors(colors) {
  const entries = Array.isArray(colors) ? colors : [];
  const withoutOriginal = entries.filter((color) => color?.id !== ORIGINAL_COLOR_ID);
  return [createOriginalColor(), ...withoutOriginal];
}

function pushDraftUndo(stack, config, label) {
  return [...(stack ?? []), { config, label }].slice(-50);
}

function getHotspotIdentity(hotspot) {
  return hotspot?.localId ?? hotspot?.id;
}

// Default camera framing for a newly-placed (or re-anchored) hotspot: offset
// from the marker along its normal by a single uniform distance on all three
// axes. FRAMING_DISTANCE = 2.8 reproduces the exact same result the old
// front-facing-only formula gave (it added 0.8*normal to every axis, then an
// unconditional +2 to Z alone) - but because this offsets Z through the
// normal like the other axes instead of a flat Z bias, it also frames
// hotspots correctly on every other face, including the back, where the old
// formula pulled the camera toward/through the model instead of away from it.
export const HOTSPOT_FRAMING_DISTANCE = 2.8;
export function computeHotspotCameraPosition(markerPosition, normal) {
  return [
    markerPosition[0] + normal[0] * HOTSPOT_FRAMING_DISTANCE,
    markerPosition[1] + Math.max(0.5, normal[1] * HOTSPOT_FRAMING_DISTANCE),
    markerPosition[2] + normal[2] * HOTSPOT_FRAMING_DISTANCE,
  ];
}
