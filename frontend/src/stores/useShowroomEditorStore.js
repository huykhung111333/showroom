import { create } from "zustand";
import {
  normalizeGallery,
  removeGalleryItem,
  reorderGallery,
  updateGalleryItem,
  upsertGalleryAsset,
} from "./mediaGallery.js";
import { normalizePlacementIdentities } from "../showroom-v2/placementIdentity.js";
import {
  DEFAULT_AMBIENT_GROUND_COLOR,
  DEFAULT_AMBIENT_INTENSITY,
  DEFAULT_AMBIENT_SKY_COLOR,
  DEFAULT_DIR_INTENSITY,
  DEFAULT_FILL_LIGHT_COLOR,
  DEFAULT_FILL_LIGHT_INTENSITY,
  DEFAULT_FILL_LIGHT_POSITION,
  DEFAULT_KEY_LIGHT_COLOR,
  DEFAULT_KEY_LIGHT_POSITION,
  DEFAULT_STUDIO_ENVIRONMENT_INTENSITY,
  RENDERER_EXPOSURE,
  SHOWROOM_VIEWER_FOV,
} from "../canvas/sceneRenderDefaults.js";
import { DEFAULT_EXTERIOR_CONFIG, normalizeExteriorConfig } from "../showroom-v2/windowExteriorConfig.js";
import { getShowroomLookPreset } from "../admin/showroom-editor/showroomLookPresets.js";

// Mirrors just the two draft fields a captured-viewport image can occupy
// (thumbnailAssetId, gallery) — see markSaved's preserveDraftConfig branch
// and ShowroomEditorPage.jsx's saveDraft for why this needs to be tracked
// separately from draftConfig itself.
function captureFieldsSnapshot(config) {
  return {
    lastSyncedThumbnailAssetId: config?.thumbnailAssetId ?? null,
    lastSyncedGallery: normalizeGallery(config?.gallery),
  };
}

const DEFAULT_CONFIG = {
  name: "",
  slug: "",
  description: "",
  spaceType: "INFINITE_STUDIO",
  templateId: null,
  thumbnailAssetId: null,
  gallery: [],
  roomConfig: {
    width: 12,
    depth: 12,
    height: 4,
    wallColor: "#f3f4f6",
    floorColor: "#ffffff",
    floorRoughness: 0.9,
    floorPattern: "solid",
    floorGridColor: "#64748b",
    floorGridSize: 1,
    walkSpeed: 3,
    eyeHeight: 1.7,
    lookSensitivity: 1,
    collisionDefault: true,
    spawnPoint: { position: [0, 0, 6], direction: [0, 0, -1] },
  },
  environmentConfig: { id: null, showBackground: false, intensity: 1, backgroundBlurriness: 0.35 },
  exteriorConfig: DEFAULT_EXTERIOR_CONFIG,
  lightingConfig: {
    renderProfile: "studio-v2",
    ambientEnabled: true,
    ambientIntensity: DEFAULT_AMBIENT_INTENSITY,
    ambientSkyColor: DEFAULT_AMBIENT_SKY_COLOR,
    ambientGroundColor: DEFAULT_AMBIENT_GROUND_COLOR,
    dirEnabled: true,
    dirIntensity: DEFAULT_DIR_INTENSITY,
    dirColor: DEFAULT_KEY_LIGHT_COLOR,
    dirPosition: [...DEFAULT_KEY_LIGHT_POSITION],
    fillEnabled: true,
    fillIntensity: DEFAULT_FILL_LIGHT_INTENSITY,
    fillColor: DEFAULT_FILL_LIGHT_COLOR,
    fillPosition: [...DEFAULT_FILL_LIGHT_POSITION],
    shadowEnabled: true,
    exposure: RENDERER_EXPOSURE,
    studioEnvironmentIntensity: DEFAULT_STUDIO_ENVIRONMENT_INTENSITY,
    ceilingIntensityScale: 1,
    ceilingLights: [],
  },
  startCamera: { position: [0, 2, 8], target: [0, 1, 0], fov: SHOWROOM_VIEWER_FOV },
  placements: [],
  uiConfig: { showProductList: true, allowScreenshot: true, allowFullscreen: true, allowHideUi: true },
};

// Consecutive edits with the same command label within this window collapse into
// a single undo entry, so typing a name/number does not evict transform history
// from the 50-entry cap. Transform commits use distinct labels and never coalesce.
const COALESCE_MS = 500;

function clone(value) {
  return value == null ? value : structuredClone(value);
}

function normalizeConfig(config) {
  const source = { ...clone(DEFAULT_CONFIG), ...(config && typeof config === "object" ? clone(config) : {}) };
  return {
    ...source,
    thumbnailAssetId: source.thumbnailAssetId ?? null,
    exteriorConfig: normalizeExteriorConfig(source.exteriorConfig),
    gallery: normalizeGallery(source.gallery),
    placements: normalizePlacementIdentities(source.placements),
  };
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

// A readiness result belongs to a concrete server draft revision. Any local
// editing command invalidates that conclusion immediately; retaining the old
// error list would make it look current when it is not. The next successful
// revision-bound validation replaces this small, explicit "needs checking"
// state.
function markChecklistStale(checklist) {
  return {
    ...(checklist ?? {}),
    valid: false,
    errors: [],
    warnings: [],
    stale: true,
  };
}

function normalizeChecklist(checklist) {
  return checklist ? { ...checklist, stale: false } : null;
}

export const useShowroomEditorStore = create((set, get) => ({
  showroomId: null,
  showroomMeta: null,
  draftConfig: normalizeConfig(),
  draftVersion: null,
  checklist: null,
  // Last server-confirmed thumbnailAssetId/gallery — see markSaved's
  // preserveDraftConfig option and captureFieldsSnapshot() above.
  lastSyncedThumbnailAssetId: null,
  lastSyncedGallery: [],
  selectedPlacementId: null,
  // Ordered selection keeps a primary item for the existing inspector while
  // enabling additive/range selection without making selection an edit.
  selectedPlacementIds: [],
  placementClipboard: [],
  hoveredPlacementId: null,
  isDirty: false,
  autosaveStatus: "idle",
  lastSavedAt: null,
  // Monotonic counter bumped on every editing command (and undo/redo). A save
  // captures this value when it is dispatched; if it advances before the save
  // resolves, the response is stale and must not clobber the newer local edits.
  editRevision: 0,
  lastCommandAt: 0,
  undoStack: [],
  redoStack: [],

  init(showroomId, showroom, draft, checklist) {
    const config = normalizeConfig(draft?.configSnapshot ?? showroom?.draft?.configSnapshot);
    set({
      showroomId,
      showroomMeta: showroom ?? null,
      draftConfig: config,
      draftVersion: draft?.version ?? showroom?.draft?.version ?? null,
      checklist: normalizeChecklist(checklist),
      selectedPlacementId: null,
      selectedPlacementIds: [],
      placementClipboard: [],
      hoveredPlacementId: null,
      isDirty: false,
      autosaveStatus: "idle",
      lastSavedAt: null,
      editRevision: 0,
      lastCommandAt: 0,
      undoStack: [],
      redoStack: [],
      ...captureFieldsSnapshot(config),
    });
  },

  setChecklist(checklist, { expectedEditRevision = null, expectedDraftVersion = null } = {}) {
    set((state) => {
      // A validation request can finish after another edit or save. Never let
      // that response certify a newer local draft just because it arrived late.
      if (expectedEditRevision != null && expectedEditRevision !== state.editRevision) return state;
      if (
        expectedDraftVersion != null
        && state.draftVersion != null
        && String(expectedDraftVersion) !== String(state.draftVersion)
      ) return state;
      return { checklist: normalizeChecklist(checklist) };
    });
  },

  // `preserveDraftConfig`: used after an autosave that deliberately sent
  // thumbnailAssetId/gallery reverted to their last-synced value (because a
  // captured-viewport image is still local-only and the backend rejects a
  // local-* placeholder id — see ShowroomEditorPage.jsx's saveDraft). In that
  // case the live draftConfig is intentionally AHEAD of what was just sent,
  // so this must not overwrite it — same shape as the editedSinceDispatch
  // branch below, forced regardless of whether a real edit race happened.
  markSaved({ version, checklist, configSnapshot }, dispatchedRevision = null, { preserveDraftConfig = false } = {}) {
    set((state) => {
      const editedSinceDispatch = dispatchedRevision != null && dispatchedRevision !== state.editRevision;
      if (editedSinceDispatch || preserveDraftConfig) {
        // The operator edited while this save was in flight (or the caller
        // explicitly asked to preserve local state). Adopt the server
        // version/checklist so the next save is not a conflict, but keep the
        // newer local draftConfig and stay dirty so autosave persists it.
        return {
          draftVersion: version ?? state.draftVersion,
          checklist: checklist ? normalizeChecklist(checklist) : state.checklist,
          isDirty: true,
          autosaveStatus: "idle",
        };
      }
      const nextConfig = configSnapshot ? normalizeConfig(configSnapshot) : state.draftConfig;
      return {
        draftVersion: version ?? state.draftVersion,
        checklist: checklist ? normalizeChecklist(checklist) : state.checklist,
        draftConfig: nextConfig,
        isDirty: false,
        autosaveStatus: "saved",
        lastSavedAt: new Date(),
        ...(configSnapshot ? captureFieldsSnapshot(nextConfig) : {}),
      };
    });
  },

  setAutosaveStatus(status) {
    set({ autosaveStatus: status });
  },

  updateConfig(patch, label = "update_showroom") {
    pushCommand(set, label, (state) => ({
      draftConfig: normalizeConfig({ ...state.draftConfig, ...clone(patch) }),
    }));
  },

  addGalleryImage(asset) {
    if (asset?.kind && asset.kind !== "IMAGE") return;
    pushCommand(set, "add_showroom_gallery_image", (state) => {
      const nextGallery = upsertGalleryAsset(state.draftConfig.gallery, asset);
      const nextThumbnailAssetId = state.draftConfig.thumbnailAssetId || asset?.id || null;
      return {
        draftConfig: {
          ...state.draftConfig,
          gallery: nextGallery,
          thumbnailAssetId: nextThumbnailAssetId,
        },
      };
    });
  },

  updateGalleryImage(id, patch) {
    pushCommand(set, "update_showroom_gallery_image", (state) => ({
      draftConfig: {
        ...state.draftConfig,
        gallery: updateGalleryItem(state.draftConfig.gallery, id, patch),
      },
    }));
  },

  removeGalleryImage(id) {
    pushCommand(set, "remove_showroom_gallery_image", (state) => {
      const current = normalizeGallery(state.draftConfig.gallery);
      const removed = current.find((item) => item.id === id);
      const clearsThumbnail = removed?.assetId && removed.assetId === state.draftConfig.thumbnailAssetId;
      return {
        draftConfig: {
          ...state.draftConfig,
          gallery: removeGalleryItem(current, id),
          thumbnailAssetId: clearsThumbnail ? null : state.draftConfig.thumbnailAssetId,
        },
      };
    });
  },

  reorderGalleryImage(fromIndex, toIndex) {
    pushCommand(set, "reorder_showroom_gallery_image", (state) => ({
      draftConfig: {
        ...state.draftConfig,
        gallery: reorderGallery(state.draftConfig.gallery, fromIndex, toIndex),
      },
    }));
  },

  setDefaultGalleryImage(id) {
    const item = normalizeGallery(get().draftConfig.gallery).find((entry) => entry.id === id);
    if (!item?.assetId) return;
    pushCommand(set, "set_showroom_thumbnail", (state) => ({
      draftConfig: {
        ...state.draftConfig,
        thumbnailAssetId: item.assetId,
      },
    }));
  },

  setThumbnailAsset(assetId) {
    pushCommand(set, "set_showroom_thumbnail", (state) => ({
      draftConfig: {
        ...state.draftConfig,
        thumbnailAssetId: assetId ?? null,
      },
    }));
  },

  clearThumbnailAsset() {
    pushCommand(set, "set_showroom_thumbnail", (state) => ({
      draftConfig: {
        ...state.draftConfig,
        thumbnailAssetId: null,
      },
    }));
  },

  // Swaps every reference to a locally-held (not-yet-uploaded) capture's
  // placeholder id for the real, promoted Asset — called once a save preflight
  // finishes uploading it. Patches identity fields only (assetId/key/url) so any
  // title/description/altText the user already typed on the pending gallery item
  // survives the swap. A single command (not two) so undo/redo treats "capture
  // resolved to a real asset" as one atomic step.
  resolveLocalCapture(localId, realAsset) {
    pushCommand(set, "resolve_local_capture", (state) => {
      const gallery = normalizeGallery(state.draftConfig.gallery).map((item) =>
        item.assetId === localId
          ? {
            ...item,
            assetId: realAsset.id,
            key: realAsset.key ?? item.key,
            url: realAsset.publicUrl ?? realAsset.url ?? item.url,
          }
          : item
      );
      const thumbnailAssetId = state.draftConfig.thumbnailAssetId === localId
        ? realAsset.id
        : state.draftConfig.thumbnailAssetId;
      return {
        draftConfig: {
          ...state.draftConfig,
          gallery,
          thumbnailAssetId,
        },
      };
    });
  },

  updateRoomConfig(patch, label = "update_room") {
    pushCommand(set, label, (state) => ({
      draftConfig: {
        ...state.draftConfig,
        roomConfig: { ...(state.draftConfig.roomConfig ?? {}), ...clone(patch) },
      },
    }));
  },

  updateLightingConfig(patch, label = "update_lighting", options) {
    pushCommand(set, label, (state) => ({
      draftConfig: {
        ...state.draftConfig,
        lightingConfig: { ...(state.draftConfig.lightingConfig ?? {}), ...clone(patch) },
      },
    }), options);
  },

  updateEnvironmentConfig(patch) {
    pushCommand(set, "update_environment", (state) => ({
      draftConfig: {
        ...state.draftConfig,
        environmentConfig: { ...(state.draftConfig.environmentConfig ?? {}), ...clone(patch) },
      },
    }));
  },

  applyLookPreset(presetId) {
    const preset = getShowroomLookPreset(presetId);
    if (!preset) return false;
    pushCommand(set, "apply_look_preset", (state) => ({
      draftConfig: {
        ...state.draftConfig,
        roomConfig: { ...(state.draftConfig.roomConfig ?? {}), ...clone(preset.roomConfig) },
        // A preset changes only the environment presentation. It never assigns
        // a catalog Environment id, so it cannot introduce a cross-tenant or
        // non-READY asset reference into an otherwise valid draft.
        environmentConfig: { ...(state.draftConfig.environmentConfig ?? {}), ...clone(preset.environmentConfig) },
        lightingConfig: { ...(state.draftConfig.lightingConfig ?? {}), ...clone(preset.lightingConfig) },
      },
    }));
    return true;
  },

  updateExteriorConfig(patch, label = "update_window_exterior") {
    pushCommand(set, label, (state) => ({
      draftConfig: {
        ...state.draftConfig,
        exteriorConfig: normalizeExteriorConfig({ ...(state.draftConfig.exteriorConfig ?? {}), ...clone(patch) }),
      },
    }));
  },

  addPlacement(asset, { position: requestedPosition = [0, 0, 0] } = {}) {
    const isImage = asset.kind === "IMAGE";
    const position = Array.isArray(requestedPosition) && requestedPosition.length === 3
      ? requestedPosition.map((value, index) => Number.isFinite(value) ? value : [0, 0, 0][index])
      : [0, 0, 0];
    const placement = {
      id: localId(),
      localId: localId(),
      assetId: asset.id,
      asset,
      modelUrl: asset.publicUrl,
      linkedProductId: null,
      instanceLabel: asset.metadata?.name || asset.key?.split("/").at(-1) || (isImage ? "Image" : "Product"),
      position,
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      visible: true,
      isInteractive: isImage ? false : true,
      isRoomShell: false,
      editorLocked: false,
      displayOrder: get().draftConfig.placements.length,
      focusCamera: null,
      labelConfig: null,
      overrides: null,
    };
    pushCommand(set, "add_placement", (state) => ({
      draftConfig: {
        ...state.draftConfig,
        placements: [...(state.draftConfig.placements ?? []), placement],
      },
      selectedPlacementId: placement.id,
      selectedPlacementIds: [placement.id],
    }));
  },

  updatePlacement(id, patch, label = "update_placement") {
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
    pushCommand(set, "remove_placement", (state) => ({
      draftConfig: {
        ...state.draftConfig,
        placements: (state.draftConfig.placements ?? []).filter((placement) => placement.id !== id),
      },
      selectedPlacementId: state.selectedPlacementId === id
        ? state.selectedPlacementIds.find((placementId) => placementId !== id) ?? null
        : state.selectedPlacementId,
      selectedPlacementIds: state.selectedPlacementIds.filter((placementId) => placementId !== id),
    }));
  },

  duplicatePlacement(id) {
    get().duplicatePlacements([id]);
  },

  updatePlacements(patches, label = "update_placements") {
    const patchMap = patches && typeof patches === "object" ? patches : {};
    if (Object.keys(patchMap).length === 0) return;
    pushCommand(set, label, (state) => ({
      draftConfig: {
        ...state.draftConfig,
        placements: (state.draftConfig.placements ?? []).map((placement) => {
          const patch = patchMap[placement.id];
          if (!patch) return placement;
          const allowedPatch = placement.editorLocked ? filterLockedPlacementPatch(patch) : patch;
          return { ...placement, ...clone(allowedPatch) };
        }),
      },
    }), { coalesce: false });
  },

  duplicatePlacements(ids) {
    const sources = placementSources(get().draftConfig.placements, ids);
    if (sources.length === 0) return;
    const duplicates = duplicatePlacementSources(sources);
    pushCommand(set, "duplicate_placements", (state) => ({
      draftConfig: {
        ...state.draftConfig,
        placements: [...(state.draftConfig.placements ?? []), ...duplicates],
      },
      selectedPlacementId: duplicates.at(-1).id,
      selectedPlacementIds: duplicates.map((placement) => placement.id),
    }));
  },

  removePlacements(ids) {
    const selected = new Set(ids ?? []);
    if (selected.size === 0) return;
    pushCommand(set, "remove_placements", (state) => {
      const selectedPlacementIds = state.selectedPlacementIds.filter((id) => !selected.has(id));
      return {
        draftConfig: {
          ...state.draftConfig,
          placements: (state.draftConfig.placements ?? []).filter((placement) => !selected.has(placement.id)),
        },
        selectedPlacementIds,
        selectedPlacementId: selected.has(state.selectedPlacementId)
          ? selectedPlacementIds.at(-1) ?? null
          : state.selectedPlacementId,
      };
    });
  },

  copyPlacements(ids) {
    const sources = placementSources(get().draftConfig.placements, ids);
    set({ placementClipboard: sources.map(copyablePlacement) });
  },

  pastePlacements() {
    const copies = get().placementClipboard;
    if (!Array.isArray(copies) || copies.length === 0) return;
    const duplicates = duplicatePlacementSources(copies, { suffix: " copy", offset: 0.8 });
    pushCommand(set, "paste_placements", (state) => ({
      draftConfig: {
        ...state.draftConfig,
        placements: [...(state.draftConfig.placements ?? []), ...duplicates],
      },
      selectedPlacementId: duplicates.at(-1).id,
      selectedPlacementIds: duplicates.map((placement) => placement.id),
    }));
  },

  selectPlacement(id, { additive = false, rangeIds = null } = {}) {
    set((state) => {
      if (!id) return { selectedPlacementId: null, selectedPlacementIds: [] };
      if (Array.isArray(rangeIds) && rangeIds.length > 0) {
        const ids = [...new Set(rangeIds)];
        return { selectedPlacementId: id, selectedPlacementIds: ids };
      }
      if (!additive) return { selectedPlacementId: id, selectedPlacementIds: [id] };
      const selected = state.selectedPlacementIds.includes(id);
      const next = selected
        ? state.selectedPlacementIds.filter((placementId) => placementId !== id)
        : [...state.selectedPlacementIds, id];
      return {
        selectedPlacementId: selected
          ? (state.selectedPlacementId === id ? next.at(-1) ?? null : state.selectedPlacementId)
          : id,
        selectedPlacementIds: next,
      };
    });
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
      editRevision: state.editRevision + 1,
      checklist: markChecklistStale(state.checklist),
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
      editRevision: state.editRevision + 1,
      checklist: markChecklistStale(state.checklist),
    });
  },
}));

function commandState(state) {
  return {
    draftConfig: clone(state.draftConfig),
    selectedPlacementId: state.selectedPlacementId,
    selectedPlacementIds: [...state.selectedPlacementIds],
  };
}

function placementSources(placements, ids) {
  const selected = new Set(ids ?? []);
  return (placements ?? []).filter((placement) => selected.has(placement.id));
}

function copyablePlacement(placement) {
  // Clipboard is internal, ephemeral authoring state. Keep only the placement
  // contract we already validate/save; never invent a public URL as identity.
  const copy = clone(placement);
  delete copy.id;
  delete copy.localId;
  return copy;
}

function duplicatePlacementSources(sources, { suffix = " copy", offset = 0.6 } = {}) {
  return sources.map((source, index) => ({
    ...copyablePlacement(source),
    id: localId(),
    localId: localId(),
    instanceLabel: `${source.instanceLabel ?? "Placement"}${suffix}`,
    position: [
      (source.position?.[0] ?? 0) + offset * (index + 1),
      source.position?.[1] ?? 0,
      (source.position?.[2] ?? 0) + offset * (index + 1),
    ],
  }));
}

function pushCommand(set, label, mutate, { coalesce: allowCoalesce = true } = {}) {
  set((state) => {
    const before = commandState(state);
    const changed = mutate(state);
    const afterState = { ...state, ...changed };
    const after = commandState(afterState);
    const now = Date.now();
    const last = state.undoStack.at(-1);
    // Merge into the previous entry when it is the same field burst: same label,
    // nothing was undone in between, and it happened within the coalesce window.
    // This keeps the original `before` so one undo reverts the whole burst.
    const coalesce =
      allowCoalesce &&
      last != null &&
      last.label === label &&
      state.redoStack.length === 0 &&
      now - state.lastCommandAt <= COALESCE_MS;
    const undoStack = coalesce
      ? [...state.undoStack.slice(0, -1), { ...last, after }]
      : [...state.undoStack, { label, before, after }].slice(-50);
    return {
      ...changed,
      undoStack,
      redoStack: [],
      isDirty: true,
      autosaveStatus: "idle",
      editRevision: state.editRevision + 1,
      lastCommandAt: now,
      checklist: markChecklistStale(state.checklist),
    };
  });
}
