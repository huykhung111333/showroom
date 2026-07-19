import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Html, OrbitControls, TransformControls, useProgress } from "@react-three/drei";
import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowDown, ArrowLeft, ArrowUp, Box, Camera, ChevronDown, Crosshair, Copy, Ellipsis, Eye, EyeOff, Grid3X3, HelpCircle, Image, ImagePlus, Lightbulb, Lock, Maximize2, Minimize2, MousePointer2, Move, Package, Pencil, Plus, Redo2, RefreshCw, RotateCcw, Ruler, Save, Search, Send, Scale, Star, Trash2, Undo2, Unlock, Upload, X } from "lucide-react";
import { Box3, Mesh, Plane, Raycaster, Vector3, PCFShadowMap } from "three";
import { AdminError, ConfirmDialog, InfoHint, useToast } from "./AdminCommon";
import {
  cancelUpload,
  completeUpload,
  createProductDraft,
  createUpload,
  getShowroomEditorData,
  loadAdminAssets,
  loadAdminEnvironments,
  loadAdminProducts,
  listShowroomReviews,
  loadUploadCapabilities,
  patchShowroomDraft,
  publishShowroomEditor,
  setShowroomStatus,
  submitShowroomReview,
  uploadAssetFile,
  validateShowroomEditor,
} from "./adminApi";
import { canPublishDirect, canSubmitForReview, findActiveReview, findLastResolvedReview } from "./editor/publishReviewLogic";
import { createLocalCaptureRecord, createLocalCaptureRepository } from "./editor/localCaptureRepository";
import { promoteAllWithApiKey } from "./editor/promoteLocalAsset";
import { buildAssetStorageKey, fileExtension, resolveContentType } from "./assetUploadHelpers";
import { ShowroomV2Scene } from "../showroom-v2/ShowroomV2Scene";
import { SceneWarmupBridge } from "../showroom-v2/SceneWarmupBridge";
import {
  clampSpawnToMovementBounds,
  directionToYawDegrees,
  getEyeHeight,
  getMovementBounds,
  getSpawnPoint,
  normalizeSpawnDirection,
  yawDegreesToDirection,
} from "../showroom-v2/roomGeometry";
import {
  directionToYaw,
  formatVectorSummary,
  MIN_PLACEMENT_SCALE,
  placementModelKey,
  publishActionLabelKey,
  recoveryKey,
  roundTransform,
  upsertAsset,
  vec3OrDefault,
} from "./showroomEditorHelpers";
import {
  classifySceneHealth,
  createActiveRenderSample,
  createDefaultEditorDisplay,
  formatMetric,
  nextEditorViewMode,
  normalizeEditorDisplay,
  uniqueVisibleModelUrls,
  updateActiveRenderSample,
  visibleEditorPlacements,
} from "../showroom-v2/scenePerformance";
import { resolvePlacementRoleState } from "../showroom-v2/placementRole";
import {
  CANVAS_TOOLS,
  TRANSFORM_TOOL_MODES,
  boundsEqual,
  getOverlappingPlacementCandidates,
  resolveCanvasShortcut,
  shouldClearSelectionFromPointer,
} from "../showroom-v2/editorInteraction";
import {
  CEILING_LIGHT_TYPES,
  MAX_CEILING_LIGHTS,
  autoDistributeCeilingLights,
  ceilingHeightFromRoom,
  createCeilingLight,
  duplicateCeilingLight,
  normalizeCeilingLights,
  removeCeilingLight,
  targetFromBounds,
  updateCeilingLight,
} from "../showroom-v2/ceilingLights";
import { LightingPanel, KelvinPicker } from "./showroom-editor/LightingPanel";
import {
  addWaypoint,
  analyzeWaypointGraph,
  connectWaypoints,
  disconnectWaypoints,
  findReferencingWaypoints,
  normalizeNavigationConfig,
  removeWaypoint,
  setEntryWaypoint,
  setNavigationMode,
  updateWaypoint,
  WAYPOINT_MARKER_SHAPES,
} from "../showroom-v2/waypointNavigation";
import { EditorCameraController } from "./showroom-editor/cameraControls";
import { WaypointsPanel } from "./showroom-editor/WaypointsPanel";
import { useShowroomEditorStore } from "../stores/useShowroomEditorStore";
import { displayGalleryTitle, findPendingLocalCaptureIds, hasPendingLocalCaptures, normalizeGallery, prettyAssetTitle } from "../stores/mediaGallery.js";
import { FpsCounter } from "../canvas/FpsCounter";
import { ORBIT_MAX_POLAR_ANGLE } from "../canvas/orbitConstants";

const AUTOSAVE_MS = 1200;
const UP_AXIS = Object.freeze(new Vector3(0, 1, 0));


export function ShowroomEditorPage({ showroomId, adminApiKey, onNavigate, onSessionExpired, me }) {
  const { t } = useTranslation("showroomEditor");
  const toast = useToast();
  const [loadState, setLoadState] = useState({ loading: true, error: null });
  const [conflict, setConflict] = useState(false);
  const [conflictBusy, setConflictBusy] = useState(false);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [confirmUnpublish, setConfirmUnpublish] = useState(false);
  const [assets, setAssets] = useState([]);
  const [environments, setEnvironments] = useState([]);
  const [linkedProducts, setLinkedProducts] = useState([]);
  const [linkedProductsAssetId, setLinkedProductsAssetId] = useState(null);
  const [productsLoading, setProductsLoading] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const [publishing, setPublishing] = useState(false);
  const [reviews, setReviews] = useState([]);
  const permissions = me?.permissions;
  const directPublishAllowed = canPublishDirect(permissions);
  const submitForReviewAllowed = !directPublishAllowed && canSubmitForReview(permissions);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(Boolean(document.fullscreenElement));
  const [leftPanelTab, setLeftPanelTab] = useState("scene");
  const [selectedMediaAssetId, setSelectedMediaAssetId] = useState(null);
  const [checklistLoading, setChecklistLoading] = useState(false);
  const [editorDisplay, setEditorDisplay] = useState(createDefaultEditorDisplay);
  const [viewportOptions, setViewportOptions] = useState({ isolateSelected: false });
  const [requestedCanvasTool, setRequestedCanvasTool] = useState(CANVAS_TOOLS.SELECT);
  const [modifierState, setModifierState] = useState({ altKey: false, spaceKey: false, rightMouse: false, dragging: false });
  const [transformDragging, setTransformDragging] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [coachDismissed, setCoachDismissed] = useState(() => {
    try {
      return window.localStorage.getItem("showroom-editor-canvas-coach-dismissed") === "1";
    } catch {
      return false;
    }
  });
  const [transformMode, setTransformMode] = useState("translate");
  const [sceneMetrics, setSceneMetrics] = useState({ fps: null, p95FrameTimeMs: null, drawCalls: 0, triangles: 0, textures: 0, geometries: 0, renderer: "unknown" });
  const [resourceProgress, setResourceProgress] = useState({ active: false, errors: [], item: "", loaded: 0, progress: 100, total: 0 });
  const [loadedModelUrls, setLoadedModelUrls] = useState([]);
  // Only ever latched true by SceneWarmupBridge once it finishes warming up
  // the GPU (shader compile / texture upload / shadow maps) for a load cycle
  // that has already completed — never reset directly. Combined with the live
  // combinedLoading value below to derive the actual "safe to reveal" state,
  // so a later load cycle (e.g. adding an asset mid-session) re-hides the
  // canvas immediately without needing an effect to reset this flag.
  const [warmedUp, setWarmedUp] = useState(false);
  const [boundsByPlacementId, setBoundsByPlacementId] = useState({});
  const [spawnObject, setSpawnObject] = useState(null);
  const [selectedLightObject, setSelectedLightObject] = useState(null);
  const [selectedWaypointObject, setSelectedWaypointObject] = useState(null);
  const [placingLightOnSurface, setPlacingLightOnSurface] = useState(false);
  const [placingWaypoint, setPlacingWaypoint] = useState(false);
  const [selectedWaypointId, setSelectedWaypointId] = useState(null);
  const [selectedLightId, setSelectedLightId] = useState(null);
  const [lightAimPlacementId, setLightAimPlacementId] = useState(null);
  const [hoveredWaypointId, setHoveredWaypointId] = useState(null);
  const autosaveRef = useRef(null);

  const invalidateCanvasRef = useRef(null);
  const objectRefs = useRef(new Map());
  const modelRefs = useRef(new Map());
  const orbitRef = useRef(null);
  const pointerIntentRef = useRef(null);
  const spawnRef = useRef(null);
  const viewportRef = useRef(null);
  const raycastApiRef = useRef(null);
  const clickRaycasterRef = useRef(null);
  const suppressMissedRef = useRef(false);
  const placingLightTypeRef = useRef(null);
  // Holds captured-viewport blobs locally (see localCaptureRepository.js) until a
  // save preflight promotes them to real uploaded Assets — never persisted across
  // reloads, only released on unmount.
  const captureRepoRef = useRef(null);
  if (!captureRepoRef.current) captureRepoRef.current = createLocalCaptureRepository();
  // promotionState: null | { phase: "promoting"|"done", total, succeeded, failed: [{localId, error, assetId}] }
  const [promotionState, setPromotionState] = useState(null);

  useEffect(() => () => captureRepoRef.current?.revokeAll(), []);

  const config = useShowroomEditorStore((state) => state.draftConfig);
  const draftVersion = useShowroomEditorStore((state) => state.draftVersion);
  const checklist = useShowroomEditorStore((state) => state.checklist);
  const selectedPlacementId = useShowroomEditorStore((state) => state.selectedPlacementId);
  const hoveredPlacementId = useShowroomEditorStore((state) => state.hoveredPlacementId);
  // Ref used to detect selection changes during render (avoids useEffect + setState cascade).
  const prevSelectionRef = useRef(selectedPlacementId);
  const isDirty = useShowroomEditorStore((state) => state.isDirty);
  const autosaveStatus = useShowroomEditorStore((state) => state.autosaveStatus);
  const showroomStoreId = useShowroomEditorStore((state) => state.showroomId);
  const showroomMeta = useShowroomEditorStore((state) => state.showroomMeta);
  const undoCount = useShowroomEditorStore((state) => state.undoStack.length);
  const redoCount = useShowroomEditorStore((state) => state.redoStack.length);
  const initEditor = useShowroomEditorStore((state) => state.init);
  const markSaved = useShowroomEditorStore((state) => state.markSaved);
  const setChecklist = useShowroomEditorStore((state) => state.setChecklist);
  const setAutosaveStatus = useShowroomEditorStore((state) => state.setAutosaveStatus);
  const updateConfig = useShowroomEditorStore((state) => state.updateConfig);
  const updateRoomConfig = useShowroomEditorStore((state) => state.updateRoomConfig);
  const updateEnvironmentConfig = useShowroomEditorStore((state) => state.updateEnvironmentConfig);
  const updateLightingConfig = useShowroomEditorStore((state) => state.updateLightingConfig);
  const addGalleryImage = useShowroomEditorStore((state) => state.addGalleryImage);
  const updateGalleryImage = useShowroomEditorStore((state) => state.updateGalleryImage);
  const removeGalleryImage = useShowroomEditorStore((state) => state.removeGalleryImage);
  const reorderGalleryImage = useShowroomEditorStore((state) => state.reorderGalleryImage);
  const setDefaultGalleryImage = useShowroomEditorStore((state) => state.setDefaultGalleryImage);
  const setThumbnailAsset = useShowroomEditorStore((state) => state.setThumbnailAsset);
  const clearThumbnailAsset = useShowroomEditorStore((state) => state.clearThumbnailAsset);
  const resolveLocalCapture = useShowroomEditorStore((state) => state.resolveLocalCapture);
  const addPlacement = useShowroomEditorStore((state) => state.addPlacement);
  const duplicatePlacement = useShowroomEditorStore((state) => state.duplicatePlacement);
  const removePlacement = useShowroomEditorStore((state) => state.removePlacement);
  const selectPlacement = useShowroomEditorStore((state) => state.selectPlacement);
  const setHoveredPlacement = useShowroomEditorStore((state) => state.setHoveredPlacement);
  const updatePlacement = useShowroomEditorStore((state) => state.updatePlacement);
  const undo = useShowroomEditorStore((state) => state.undo);
  const redo = useShowroomEditorStore((state) => state.redo);
  const placements = useMemo(() => config.placements ?? [], [config.placements]);
  const canvasPlacements = useMemo(
    () => visibleEditorPlacements(placements, {
      isolateSelected: viewportOptions.isolateSelected,
      selectedPlacementId,
    }),
    [placements, selectedPlacementId, viewportOptions.isolateSelected],
  );
  const selectedPlacement = useMemo(
    () => placements.find((placement) => placement.id === selectedPlacementId) ?? null,
    [placements, selectedPlacementId],
  );
  // Reset to translate mode when selection changes (synchronous during render
  // via ref comparison — avoids cascading renders from useEffect + setState).
  if (prevSelectionRef.current !== selectedPlacementId) {
    prevSelectionRef.current = selectedPlacementId;
    if (transformMode !== "translate") setTransformMode("translate");
  }
  const selectedObject = selectedPlacement ? objectRefs.current.get(selectedPlacement.id) : null;
  const selectedModel = selectedPlacement ? modelRefs.current.get(selectedPlacement.id) : null;
  const expectedModelUrls = useMemo(() => uniqueVisibleModelUrls(canvasPlacements), [canvasPlacements]);
  const loadedModelUrlSet = useMemo(() => new Set(loadedModelUrls), [loadedModelUrls]);
  const loadedCriticalAssets = expectedModelUrls.filter((url) => loadedModelUrlSet.has(url)).length;
  const assetLoading = expectedModelUrls.length > 0 && loadedCriticalAssets < expectedModelUrls.length;
  const combinedLoading = assetLoading || resourceProgress.active;
  const sceneReady = warmedUp && !combinedLoading;
  const loadingPercent = expectedModelUrls.length > 0
    ? Math.min(100, Math.round((loadedCriticalAssets / expectedModelUrls.length) * 100))
    : Math.round(resourceProgress.progress ?? 100);
  const display = useMemo(() => normalizeEditorDisplay(editorDisplay), [editorDisplay]);
  const readyEnvironments = useMemo(
    () => environments.filter((environment) => environment.status === "PUBLIC" && environment.hdrReady === true && environment.hdrPublicUrl),
    [environments],
  );
  const selectedEnvironment = useMemo(
    () => readyEnvironments.find((environment) => environment.id === config.environmentConfig?.id) ?? null,
    [config.environmentConfig?.id, readyEnvironments],
  );
  const navigation = useMemo(() => normalizeNavigationConfig(config.roomConfig?.navigation), [config.roomConfig?.navigation]);
  const waypointMovementBounds = useMemo(
    () => getMovementBounds(config.spaceType, config.roomConfig, true),
    [config.roomConfig, config.spaceType],
  );
  const navigationAnalysis = useMemo(
    () => analyzeWaypointGraph(navigation, waypointMovementBounds),
    [navigation, waypointMovementBounds],
  );
  const selectedWaypoint = useMemo(
    () => navigation.waypoints.find((waypoint) => waypoint.id === selectedWaypointId) ?? null,
    [navigation.waypoints, selectedWaypointId],
  );
  const ceilingLights = useMemo(() => normalizeCeilingLights(config.lightingConfig?.ceilingLights), [config.lightingConfig?.ceilingLights]);
  const selectedLight = useMemo(
    () => ceilingLights.find((light) => light.id === selectedLightId) ?? null,
    [ceilingLights, selectedLightId],
  );
  const activeCanvasTool = !selectedPlacement && TRANSFORM_TOOL_MODES[requestedCanvasTool]
    ? CANVAS_TOOLS.SELECT
    : requestedCanvasTool;
  const activeTransformMode = TRANSFORM_TOOL_MODES[activeCanvasTool] ?? null;
  const cameraNavigationActive = activeCanvasTool === CANVAS_TOOLS.CAMERA || modifierState.rightMouse;
  const canvasHint = useMemo(() => {
    if (placingLightOnSurface) return t("canvasHints.placingLight");
    if (placingWaypoint) return t("canvasHints.placingWaypoint");
    if (activeCanvasTool === CANVAS_TOOLS.CAMERA) return t("canvasHints.cameraTool");
    if (selectedLight) return t("canvasHints.selectedLight");
    if (selectedWaypoint) return t("canvasHints.selectedWaypoint");
    if (selectedPlacement) return selectedPlacement.editorLocked
      ? t("canvasHints.lockedPlacementSelected")
      : t("canvasHints.selectedPlacement");
    return t("canvasHints.defaultHint");
  }, [activeCanvasTool, placingLightOnSurface, placingWaypoint, selectedLight, selectedPlacement, selectedWaypoint, t]);
  const viewportInteractionClass = [
    activeCanvasTool === CANVAS_TOOLS.CAMERA ? "is-camera-tool" : "",
    placingWaypoint ? "is-placing-waypoint" : "",
    placingLightOnSurface ? "is-placing-light" : "",
    modifierState.altKey ? "is-orbit-modifier" : "",
    modifierState.spaceKey ? "is-pan-modifier" : "",
    modifierState.dragging ? "is-dragging-camera" : "",
    hoveredPlacementId && activeCanvasTool !== CANVAS_TOOLS.CAMERA ? "is-hovering-placement" : "",
  ].filter(Boolean).join(" ");
  const sceneConfig = useMemo(() => ({
    ...config,
    environmentConfig: {
      ...(config.environmentConfig ?? {}),
      hdrUrl: selectedEnvironment?.hdrUrl ?? config.environmentConfig?.hdrUrl ?? null,
      hdrPublicUrl: selectedEnvironment?.hdrPublicUrl ?? null,
      hdrReady: Boolean(selectedEnvironment),
      name: selectedEnvironment?.name ?? config.environmentConfig?.name ?? null,
    },
  }), [config, selectedEnvironment]);
  const spawnPoint = useMemo(() => getSpawnPoint(config.roomConfig), [config.roomConfig]);
  const eyeHeight = getEyeHeight(config.roomConfig);
  const sceneHealth = useMemo(
    () => classifySceneHealth({
      drawCalls: sceneMetrics.drawCalls,
      placements: placements.filter((placement) => placement.visible !== false).length,
      textures: sceneMetrics.textures,
      triangles: sceneMetrics.triangles,
    }),
    [placements, sceneMetrics.drawCalls, sceneMetrics.textures, sceneMetrics.triangles],
  );
  const navigationStatusText = `${t("shell.navigationLabel")}: ${navigation.mode === "guided_waypoints" ? t("shell.guided") : t("waypoints.freeRoam")}`;
  const publishStatusText = `${t("shell.publishLabel")}: ${checklist?.valid ? t("shell.ready") : t("shell.issues")}`;
  const sceneStatusText = `${t("shell.sceneLabel")}: ${sceneHealth.label}`;
  const canvasVersionKey = useMemo(
    () => JSON.stringify({
      hoveredPlacementId,
      placements: canvasPlacements.map((placement) => [
        placement.id,
        placement.visible,
        placement.position,
        placement.rotation,
        placement.scale,
        placement.editorLocked,
        placementModelKey(placement),
      ]),
      environmentConfig: sceneConfig.environmentConfig,
      lightingConfig: config.lightingConfig,
      roomConfig: config.roomConfig,
      selectedPlacementId,
      spaceType: config.spaceType,
      editorDisplay: display,
      viewportOptions,
    }),
    [canvasPlacements, config.lightingConfig, config.roomConfig, config.spaceType, display, hoveredPlacementId, sceneConfig.environmentConfig, selectedPlacementId, viewportOptions],
  );

  const invalidateCanvas = useCallback(() => {
    invalidateCanvasRef.current?.();
  }, []);

  useEffect(() => {
    invalidateCanvas();
  }, [canvasVersionKey, invalidateCanvas]);

  const handleSceneReady = useCallback(() => setWarmedUp(true), []);

  useEffect(() => {
    function syncFullscreen() {
      setIsFullscreen(Boolean(document.fullscreenElement));
    }
    document.addEventListener("fullscreenchange", syncFullscreen);
    return () => document.removeEventListener("fullscreenchange", syncFullscreen);
  }, []);

  const refreshChecklist = useCallback(async ({ showLoading = true } = {}) => {
    if (!showroomId) return null;
    if (showLoading) setChecklistLoading(true);
    try {
      const nextChecklist = await validateShowroomEditor(showroomId, adminApiKey);
      setChecklist(nextChecklist);
      return nextChecklist;
    } catch (error) {
      setSaveError(error);
      return null;
    } finally {
      if (showLoading) setChecklistLoading(false);
    }
  }, [adminApiKey, setChecklist, showroomId]);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const [editorData, modelAssets, imageAssets, environmentItems] = await Promise.all([
          getShowroomEditorData(showroomId, adminApiKey, { signal: controller.signal }),
          loadAdminAssets(adminApiKey, { kind: "MODEL", status: "READY", signal: controller.signal }),
          loadAdminAssets(adminApiKey, { kind: "IMAGE", status: "READY", excludePreviewOutputs: true, signal: controller.signal }),
          loadAdminEnvironments(adminApiKey, { signal: controller.signal }).catch((error) => {
            if (error.name !== "AbortError") toast?.(t("toasts.environmentPresetsFailedToLoad"));
            return [];
          }),
        ]);
        initEditor(showroomId, editorData.showroom, editorData.draft, editorData.checklist);
        // Restore any draft snapshot stashed before a session-expiry re-login.
        try {
          const recovered = window.sessionStorage.getItem(recoveryKey(showroomId));
          if (recovered) {
            window.sessionStorage.removeItem(recoveryKey(showroomId));
            updateConfig(JSON.parse(recovered), "restore_recovered_changes");
            toast?.(t("toasts.restoredUnsavedChanges"));
          }
        } catch {
          // Ignore corrupt/unavailable recovery snapshots.
        }
        setAssets([...modelAssets, ...imageAssets]);
        setEnvironments(environmentItems);
        setLoadState({ loading: false, error: null });
        void refreshChecklist();
      } catch (error) {
        if (error.name !== "AbortError") setLoadState({ loading: false, error });
      }
    }
    load();
    return () => controller.abort();
  }, [adminApiKey, initEditor, refreshChecklist, showroomId, t, toast, updateConfig]);

  useEffect(() => {
    if (!showroomId || !submitForReviewAllowed) return undefined;
    let active = true;
    listShowroomReviews(showroomId, adminApiKey)
      .then((list) => { if (active) setReviews(Array.isArray(list) ? list : []); })
      .catch(() => {});
    return () => { active = false; };
  }, [showroomId, adminApiKey, submitForReviewAllowed]);

  useEffect(() => {
    if (!selectedPlacement?.assetId) return;
    const controller = new AbortController();
    loadAdminProducts(adminApiKey, {
      status: "PUBLISHED",
      assetId: selectedPlacement.assetId,
      signal: controller.signal,
    })
      .then((products) => {
        setLinkedProducts(products);
        setLinkedProductsAssetId(selectedPlacement.assetId);
      })
      .catch(() => {
        setLinkedProducts([]);
        setLinkedProductsAssetId(selectedPlacement.assetId);
      });
    return () => controller.abort();
  }, [adminApiKey, selectedPlacement?.assetId]);

  useEffect(() => {
    // Pause autosave while a conflict or session-expiry is pending so we do not
    // hammer the server with the same stale/unauthorized request.
    if (!isDirty || conflict || sessionExpired) return;
    if (autosaveRef.current) window.clearTimeout(autosaveRef.current);
    autosaveRef.current = window.setTimeout(() => {
      void saveDraft(false, { auto: true });
    }, AUTOSAVE_MS);
    return () => window.clearTimeout(autosaveRef.current);
  }, [isDirty, config, conflict, sessionExpired]); // eslint-disable-line react-hooks/exhaustive-deps

  // `auto: true` marks the ambient autosave timer specifically (see the
  // useEffect below) — every other caller (Save button, Publish, Submit for
  // review, Retry-promotion) is a deliberate user action and must keep the
  // default `auto: false`, which always fully promotes a pending capture.
  // Autosave, by contrast, must never silently upload a capture the visitor
  // hasn't committed to — see the plan's Context for why (a captured image
  // only stays local for ~1.2s otherwise, which is too short to matter for
  // "try a few angles, keep one").
  async function saveDraft(showToast = true, { auto = false } = {}) {
    if (!showroomStoreId) return false;
    // Never let two PATCHes for this draft be in flight at once — an
    // in-flight autosave (which may be about to send reverted capture
    // fields) racing an explicit Save (sending the real, promoted fields)
    // could otherwise land out of order and stomp the real value back to
    // the reverted one.
    if (useShowroomEditorStore.getState().autosaveStatus === "saving") return false;

    const liveConfig = useShowroomEditorStore.getState().draftConfig;
    const pendingCapture = auto && hasPendingLocalCaptures(liveConfig);

    let bodyConfig;
    if (pendingCapture) {
      // Autosave must not promote/upload a capture the visitor hasn't
      // committed to (see saveDraft's doc comment) — send the last
      // server-confirmed thumbnail/gallery instead of the live local-*
      // placeholder, which patchShowroomDraft would 400 on anyway.
      const { lastSyncedThumbnailAssetId, lastSyncedGallery } = useShowroomEditorStore.getState();
      bodyConfig = { ...liveConfig, thumbnailAssetId: lastSyncedThumbnailAssetId, gallery: lastSyncedGallery };
    } else {
      // Upload any not-yet-uploaded captures still referenced by the draft —
      // patchShowroomDraft 400s on a thumbnailAssetId/gallery assetId that
      // isn't a real READY asset, so local-* placeholders must be resolved
      // before this can proceed.
      const preflight = await resolvePendingLocalCaptures();
      if (!preflight.ok) return false;
      // Re-read after the preflight — it may have rewritten local-*
      // placeholder ids to real asset ids via resolveLocalCapture, and
      // `liveConfig` (read before the preflight ran) would now be stale.
      bodyConfig = useShowroomEditorStore.getState().draftConfig;
    }

    // Capture the edit revision at dispatch so a stale response cannot clobber
    // edits made while this save is in flight (see store.markSaved).
    const dispatchedRevision = useShowroomEditorStore.getState().editRevision;
    setAutosaveStatus("saving");
    setSaveError(null);
    try {
      const body = await patchShowroomDraft(showroomStoreId, bodyConfig, draftVersion, adminApiKey);
      markSaved(body, dispatchedRevision, { preserveDraftConfig: pendingCapture });
      if (showToast) toast?.(t("toasts.showroomSaved"));
      return true;
    } catch (error) {
      if (error.status === 401) {
        handleSessionExpired();
        return false;
      }
      if (error.status === 409) {
        setAutosaveStatus("conflict");
        setConflict(true);
        return false;
      }
      setAutosaveStatus("error");
      setSaveError(error);
      return false;
    }
  }

  // Persist the in-memory draft before the session-expiry prompt so nothing is
  // lost when the operator re-authenticates.
  function handleSessionExpired() {
    try {
      window.sessionStorage.setItem(
        recoveryKey(showroomId),
        JSON.stringify(useShowroomEditorStore.getState().draftConfig),
      );
    } catch {
      // Best effort; the store keeps the draft in memory regardless.
    }
    setSessionExpired(true);
  }

  async function reloadLatestDraft() {
    setConflictBusy(true);
    try {
      const editorData = await getShowroomEditorData(showroomId, adminApiKey);
      initEditor(showroomId, editorData.showroom, editorData.draft, editorData.checklist);
      setConflict(false);
      setAutosaveStatus("idle");
    } catch (error) {
      setSaveError(error);
    } finally {
      setConflictBusy(false);
    }
  }

  async function keepMyChanges() {
    setConflictBusy(true);
    try {
      const preflight = await resolvePendingLocalCaptures();
      if (!preflight.ok) return;
      const editorData = await getShowroomEditorData(showroomId, adminApiKey);
      const latestVersion = editorData.draft?.version ?? draftVersion;
      const dispatchedRevision = useShowroomEditorStore.getState().editRevision;
      const latestConfig = useShowroomEditorStore.getState().draftConfig;
      const body = await patchShowroomDraft(showroomStoreId, latestConfig, latestVersion, adminApiKey);
      markSaved(body, dispatchedRevision);
      setConflict(false);
      toast?.(t("toasts.yourChangesWereKept"));
    } catch (error) {
      if (error.status === 401) handleSessionExpired();
      else setSaveError(error);
    } finally {
      setConflictBusy(false);
    }
  }

  async function changeStatus(status) {
    setPublishing(true);
    setSaveError(null);
    try {
      const updated = await setShowroomStatus(showroomId, status, adminApiKey);
      initEditor(showroomId, updated, updated.draft, checklist);
      toast?.(status === "DRAFT" ? t("toasts.showroomUnpublished") : status === "UNLISTED" ? t("toasts.showroomUnlisted") : t("toasts.showroomUpdated"));
    } catch (error) {
      if (error.status === 401) handleSessionExpired();
      else setSaveError(error);
    } finally {
      setPublishing(false);
    }
  }

  async function publish() {
    setPublishing(true);
    setSaveError(null);
    try {
      if (isDirty && !(await saveDraft(false))) return;
      const checklist = await validateShowroomEditor(showroomId, adminApiKey);
      setChecklist(checklist);
      if (!checklist.valid) {
        setSaveError(new Error(checklist.errors.map((item) => item.message).join("; ")));
        return;
      }
      const updated = await publishShowroomEditor(showroomId, adminApiKey);
      initEditor(showroomId, updated, updated.draft, checklist);
      toast?.(t("toasts.showroomPublished"));
    } catch (error) {
      if (error.status === 401) handleSessionExpired();
      else setSaveError(error);
    } finally {
      setPublishing(false);
    }
  }

  async function submitForReview() {
    setPublishing(true);
    setSaveError(null);
    try {
      if (isDirty && !(await saveDraft(false))) return;
      const freshChecklist = await validateShowroomEditor(showroomId, adminApiKey);
      setChecklist(freshChecklist);
      if (!freshChecklist.valid) {
        setSaveError(new Error(freshChecklist.errors.map((item) => item.message).join("; ")));
        return;
      }
      const review = await submitShowroomReview(showroomId, undefined, adminApiKey);
      setReviews((prev) => [...prev, review]);
      toast?.(t("toasts.reviewSubmitted"));
    } catch (error) {
      if (error.status === 401) handleSessionExpired();
      else setSaveError(error);
    } finally {
      setPublishing(false);
    }
  }

  const setTransformFromObject = useCallback(() => {
    if (!selectedPlacement || selectedPlacement.editorLocked) return;
    const object = objectRefs.current.get(selectedPlacement.id);
    if (!object) return;
    updatePlacement(selectedPlacement.id, {
      position: object.position.toArray(),
      rotation: [object.rotation.x, object.rotation.y, object.rotation.z],
      scale: object.scale.toArray(),
    }, "transform_placement");
  }, [selectedPlacement, updatePlacement]);

  const setSpawnFromObject = useCallback(() => {
    const object = spawnRef.current;
    if (!object) return;
    const nextSpawn = clampSpawnToMovementBounds({
      ...spawnPoint,
      position: [roundTransform(object.position.x), 0, roundTransform(object.position.z)],
    }, config.spaceType, config.roomConfig, true);
    object.position.set(nextSpawn.position[0], 0, nextSpawn.position[2]);
    updateRoomConfig({ spawnPoint: nextSpawn }, "move_spawn_point");
  }, [config.roomConfig, config.spaceType, spawnPoint, updateRoomConfig]);

  const placeSelectedOnFloor = useCallback(() => {
    if (!selectedPlacement || selectedPlacement.editorLocked || !selectedObject || !selectedModel) return;
    const box = computeObjectBox(selectedModel);
    if (!box) return;
    const nextY = selectedObject.position.y - box.min.y;
    updatePlacement(selectedPlacement.id, {
      position: [
        selectedObject.position.x,
        roundTransform(nextY),
        selectedObject.position.z,
      ],
    }, "place_placement_on_floor");
  }, [selectedModel, selectedObject, selectedPlacement, updatePlacement]);

  const toggleFullscreen = useCallback(async () => {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
      return;
    }
    await viewportRef.current?.requestFullscreen?.();
  }, []);

  function previewUrl() {
    const token = showroomMeta?.draft?.previewToken;
    const slug = token ? showroomId : (config.slug || showroomId);
    // /showrooms/:id is now the lightweight public Detail page, not the 3D
    // viewer - point straight at /enter so "open preview" still lands
    // directly in the live 3D preview like before.
    return `/showrooms/${encodeURIComponent(slug)}/enter${token ? `?preview=${encodeURIComponent(token)}` : ""}`;
  }

  const back = useCallback(() => {
    if (isDirty || autosaveStatus === "saving") {
      setConfirmLeave(true);
      return;
    }
    onNavigate("/admin/showrooms");
  }, [autosaveStatus, isDirty, onNavigate]);

  const refreshLinkedProducts = useCallback(async () => {
    if (!selectedPlacement?.assetId) return;
    setProductsLoading(true);
    try {
      setLinkedProducts(await loadAdminProducts(adminApiKey, {
        status: "PUBLISHED",
        assetId: selectedPlacement.assetId,
      }));
      setLinkedProductsAssetId(selectedPlacement.assetId);
    } catch (error) {
      setSaveError(error);
    } finally {
      setProductsLoading(false);
    }
  }, [adminApiKey, selectedPlacement]);

  const createProductForPlacement = useCallback(async () => {
    if (!selectedPlacement?.assetId) return;
    const suggestedName = selectedPlacement.instanceLabel || selectedPlacement.asset?.metadata?.name || t("createProduct.newProductDefaultName");
    const name = window.prompt(t("createProduct.productNamePrompt"), suggestedName);
    if (!name?.trim()) return;

    const popup = window.open("about:blank", "_blank");
    if (!popup) {
      setSaveError(new Error(t("createProduct.popupBlocked")));
      return;
    }
    popup.document.title = t("createProduct.creatingProduct");
    popup.document.body.textContent = t("createProduct.creatingProduct");

    try {
      const created = await createProductDraft(name.trim(), adminApiKey, {
        modelAssetId: selectedPlacement.assetId,
      });
      popup.location.href = `${created.editorUrl}?closeOnPublish=1`;
    } catch (error) {
      popup.close();
      setSaveError(error);
    }
  }, [adminApiKey, selectedPlacement, t]);

  // Shared by both capture buttons (thumbnail + gallery) — grabs whatever the
  // editor viewport's WebGL canvas currently has drawn and stashes it LOCALLY
  // (see localCaptureRepository.js) instead of uploading it right away. A
  // capture that's never actually kept in the saved draft should never touch
  // R2/Postgres — see resolvePendingLocalCaptures for where the real upload
  // finally happens, right before the draft is saved. Callers decide what to do
  // with the placeholder (setThumbnailAsset vs addGalleryImage) so the two
  // buttons stay independent instead of one silently doing both.
  const captureViewportImage = useCallback(async (nameSuffix) => {
    const canvas = viewportRef.current?.querySelector?.("canvas");
    if (!canvas) {
      throw new Error(t("thumbnailPanel.captureCanvasMissing"));
    }
    invalidateCanvas();
    await waitForNextAnimationFrame();
    await waitForNextAnimationFrame();
    const blob = await canvasToBlob(canvas, "image/png", 0.92);
    const filename = `${config.slug || showroomId || "showroom"}-${nameSuffix}.png`;
    const displayName = `${config.name || showroomMeta?.name || showroomId || "Showroom"} ${nameSuffix}`;
    const localId = `local-capture-${crypto.randomUUID()}`;
    const record = captureRepoRef.current.save(createLocalCaptureRecord(localId, blob, filename));
    const placeholder = {
      id: localId,
      kind: "IMAGE",
      status: "LOCAL",
      publicUrl: record.objectUrl,
      metadata: { name: displayName },
    };
    // So ThumbnailPanel's `assets.find(a => a.id === thumbnailAssetId)` preview
    // lookup resolves immediately, same as for a real uploaded asset.
    setAssets((current) => upsertAsset(current, placeholder));
    return placeholder;
  }, [config.name, config.slug, invalidateCanvas, showroomId, showroomMeta?.name, t]);

  const handleCaptureThumbnail = useCallback(async () => {
    try {
      const placeholder = await captureViewportImage("thumbnail");
      setThumbnailAsset(placeholder.id);
      toast?.(t("toasts.thumbnailCaptured"));
    } catch (error) {
      setSaveError(error);
    }
  }, [captureViewportImage, setThumbnailAsset, t, toast]);

  const handleCaptureGalleryImage = useCallback(async () => {
    try {
      const placeholder = await captureViewportImage("gallery-image");
      addGalleryImage(placeholder);
      toast?.(t("toasts.mediaImageCaptured"));
    } catch (error) {
      setSaveError(error);
    }
  }, [addGalleryImage, captureViewportImage, t, toast]);

  // Save preflight: finds every not-yet-uploaded local capture still referenced
  // by the draft (as thumbnailAssetId and/or a gallery item's assetId — a single
  // capture can be both, deduped via localIds), uploads each for real, and
  // rewrites the draft's references to the resulting Asset ids. Returns
  // { ok: true } when there was nothing to do or everything promoted; { ok:
  // false, failed } when at least one upload failed, in which case the caller
  // must not proceed to patchShowroomDraft (a local-* id would 400) — the
  // promotion banner's Retry button re-runs this same saga for just the
  // failures, reusing the partial assetId so a retry doesn't re-upload from
  // scratch.
  const resolvePendingLocalCaptures = useCallback(async (retryFailed) => {
    const store = useShowroomEditorStore.getState();
    let items;
    if (retryFailed) {
      items = retryFailed.map((f) => {
        const record = captureRepoRef.current?.get(f.localId);
        return record ? { localAsset: record, previousAssetId: f.assetId } : null;
      }).filter(Boolean);
    } else {
      const localIds = findPendingLocalCaptureIds(store.draftConfig);
      items = [...localIds].map((localId) => {
        const record = captureRepoRef.current?.get(localId);
        return record ? { localAsset: record } : null;
      }).filter(Boolean);
    }

    if (items.length === 0) return { ok: true };

    setPromotionState({ phase: "promoting", total: items.length, succeeded: 0, failed: [] });
    const results = await promoteAllWithApiKey(items, adminApiKey);
    const succeeded = results.filter((r) => !r.error);
    const failed = results.filter((r) => r.error);
    setPromotionState({ phase: "done", total: items.length, succeeded: succeeded.length, failed });

    for (const s of succeeded) {
      resolveLocalCapture(s.localId, s.result);
      setAssets((current) => upsertAsset(current.filter((a) => a.id !== s.localId), s.result));
      captureRepoRef.current?.delete(s.localId);
    }
    if (failed.length === 0) setPromotionState(null);

    return { ok: failed.length === 0, failed };
  }, [adminApiKey, resolveLocalCapture]);

  const handleRetryPromotion = useCallback(async () => {
    if (!promotionState?.failed?.length) return;
    const preflight = await resolvePendingLocalCaptures(promotionState.failed);
    if (preflight.ok) await saveDraft();
  }, [promotionState, resolvePendingLocalCaptures]); // eslint-disable-line react-hooks/exhaustive-deps -- saveDraft is defined below and stable across renders like every other handler here

  const handleToggleLock = useCallback((id, editorLocked) => {
    updatePlacement(id, { editorLocked }, editorLocked ? "lock_placement" : "unlock_placement");
  }, [updatePlacement]);

  const handleToggleVisible = useCallback((id, visible) => {
    updatePlacement(id, { visible }, "toggle_placement");
  }, [updatePlacement]);

  const handlePlacementPatch = useCallback((patch) => {
    if (selectedPlacement) updatePlacement(selectedPlacement.id, patch);
  }, [selectedPlacement, updatePlacement]);

  const handleUnlockPlacement = useCallback(() => {
    if (selectedPlacement) updatePlacement(selectedPlacement.id, { editorLocked: false }, "unlock_placement");
  }, [selectedPlacement, updatePlacement]);

  const clearEditorSelection = useCallback(() => {
    setSelectedWaypointId(null);
    setSelectedLightId(null);
    selectPlacement(null);
  }, [selectPlacement]);

  const setCanvasTool = useCallback((tool) => {
    setRequestedCanvasTool(tool);
    if (TRANSFORM_TOOL_MODES[tool]) setTransformMode(TRANSFORM_TOOL_MODES[tool]);
  }, []);

  const dismissCoachMark = useCallback(() => {
    setCoachDismissed(true);
    try {
      window.localStorage.setItem("showroom-editor-canvas-coach-dismissed", "1");
    } catch {
      // Non-critical; the hint can reappear if storage is unavailable.
    }
  }, []);

  const focusWaypoint = useCallback((waypointId) => {
    if (!orbitRef.current) return;
    const waypoint = navigation.waypoints.find((w) => w.id === waypointId);
    if (!waypoint) return;
    const controls = orbitRef.current;
    const target = new Vector3(waypoint.position[0], 0.35, waypoint.position[2]);
    const direction = controls.object.position.clone().sub(controls.target || new Vector3()).normalize();
    if (!Number.isFinite(direction.length()) || direction.length() === 0) direction.set(1, 0.65, 1).normalize();
    controls.target.copy(target);
    controls.object.position.copy(target).add(direction.multiplyScalar(5));
    controls.update();
    invalidateCanvas();
  }, [invalidateCanvas, navigation.waypoints]);

  const focusPlacementById = useCallback((placementId) => {
    if (!orbitRef.current) return;
    const object = objectRefs.current.get(placementId);
    if (!object) return;
    const model = modelRefs.current.get(placementId) || object;
    const controls = orbitRef.current;
    const camera = controls.object;
    const box = computeObjectBox(model);
    const center = box ? box.getCenter(new Vector3()) : object.getWorldPosition(new Vector3());
    const size = box ? Math.max(1, box.getSize(new Vector3()).length()) : 3;
    const direction = camera.position.clone().sub(controls.target || new Vector3()).normalize();
    if (!Number.isFinite(direction.length()) || direction.length() === 0) direction.set(1, 0.7, 1).normalize();
    controls.target.copy(center);
    camera.position.copy(center).add(direction.multiplyScalar(Math.max(4, size * 1.4)));
    controls.update();
    invalidateCanvas();
  }, [invalidateCanvas]);

  const focusLightById = useCallback((lightId) => {
    if (!orbitRef.current) return;
    const light = ceilingLights.find((item) => item.id === lightId);
    if (!light) return;
    const controls = orbitRef.current;
    const target = new Vector3(light.position[0], light.position[1], light.position[2]);
    const direction = controls.object.position.clone().sub(controls.target || new Vector3()).normalize();
    if (!Number.isFinite(direction.length()) || direction.length() === 0) direction.set(1, 0.6, 1).normalize();
    controls.target.copy(target);
    controls.object.position.copy(target).add(direction.multiplyScalar(4));
    controls.update();
    invalidateCanvas();
  }, [ceilingLights, invalidateCanvas]);

  const handleSelectPlacement = useCallback((placementId) => {
    setSelectedWaypointId(null);
    setSelectedLightId(null);
    if (placementId) setLightAimPlacementId(placementId);
    selectPlacement(placementId);
  }, [selectPlacement]);

  // Placement hit-proxies are padded AABBs (see HIT_PROXY_PADDING) so they can
  // overlap when items sit close together; a click can then land on a
  // neighbor's proxy instead of the model actually under the cursor even
  // though nothing visually covers it. Disambiguate using the real model
  // geometry, but only when the click's intersection list actually contains
  // more than one candidate proxy — the common, non-overlapping case returns
  // immediately with no extra raycasting.
  const resolveClickedPlacement = useCallback((placementId, event) => {
    const candidates = getOverlappingPlacementCandidates(event?.intersections);
    if (candidates.length < 2 || !event?.ray) return placementId;
    if (!clickRaycasterRef.current) clickRaycasterRef.current = new Raycaster();
    const raycaster = clickRaycasterRef.current;
    raycaster.ray.copy(event.ray);
    let bestId = null;
    let bestDistance = Infinity;
    for (const candidateId of candidates) {
      const hit = raycastRealGeometry(raycaster, modelRefs.current.get(candidateId));
      if (hit && hit.distance < bestDistance) {
        bestDistance = hit.distance;
        bestId = candidateId;
      }
    }
    return bestId ?? placementId;
  }, []);

  const handleCanvasPlacementClick = useCallback((placementId, event) => {
    if (activeCanvasTool === CANVAS_TOOLS.CAMERA || modifierState.dragging) return;
    if (placingLightOnSurface) return;
    handleSelectPlacement(resolveClickedPlacement(placementId, event));
  }, [activeCanvasTool, handleSelectPlacement, modifierState.dragging, placingLightOnSurface, resolveClickedPlacement]);

  const handlePlacementDoubleClick = useCallback((placementId, event) => {
    const resolvedId = resolveClickedPlacement(placementId, event);
    handleSelectPlacement(resolvedId);
    focusPlacementById(resolvedId);
  }, [focusPlacementById, handleSelectPlacement, resolveClickedPlacement]);

  const handleSelectWaypoint = useCallback((waypointId) => {
    selectPlacement(null);
    setSelectedLightId(null);
    setSelectedWaypointId(waypointId);
    focusWaypoint(waypointId);
  }, [focusWaypoint, selectPlacement]);

  const handleSelectLight = useCallback((lightId) => {
    selectPlacement(null);
    setSelectedWaypointId(null);
    setSelectedLightId(lightId);
    if (lightId) {
      setLeftPanelTab("lighting");
      focusLightById(lightId);
    }
  }, [focusLightById, selectPlacement]);

  const handleSelectLightNoFocus = useCallback((lightId) => {
    selectPlacement(null);
    setSelectedWaypointId(null);
    setSelectedLightId(lightId);
  }, [selectPlacement]);

  const handleStartPlaceLightOnSurface = useCallback((type) => {
    placingLightTypeRef.current = type;
    setPlacingLightOnSurface(true);
    clearEditorSelection();
  }, [clearEditorSelection]);

  const handlePlaceLightAtPoint = useCallback((point) => {
    const type = placingLightTypeRef.current ?? CEILING_LIGHT_TYPES.PANEL;
    const nextLight = createCeilingLight(type, {
      patch: { position: [point.x, point.y - 0.02, point.z] },
    });
    const nextLights = normalizeCeilingLights([...(ceilingLights ?? []), nextLight]);
    updateLightingConfig({ ceilingLights: nextLights });
    setLeftPanelTab("lighting");
    handleSelectLightNoFocus(nextLight.id);
    invalidateCanvas();
    setPlacingLightOnSurface(false);
    placingLightTypeRef.current = null;
  }, [ceilingLights, handleSelectLightNoFocus, invalidateCanvas, updateLightingConfig]);

  const handleRaycastReady = useCallback((api) => {
    raycastApiRef.current = api;
  }, []);

  const handleAddCeilingLight = useCallback((type) => {
    if (ceilingLights.length >= MAX_CEILING_LIGHTS) return;
    const nextLight = createCeilingLight(type, { roomConfig: config.roomConfig });
    const nextLights = normalizeCeilingLights([...(ceilingLights ?? []), nextLight]);
    updateLightingConfig({ ceilingLights: nextLights });
    setLeftPanelTab("lighting");
    handleSelectLight(nextLight.id);
    invalidateCanvas();
  }, [ceilingLights, config.roomConfig, handleSelectLight, invalidateCanvas, updateLightingConfig]);

  const handleUpdateCeilingLight = useCallback((lightId, patch) => {
    updateLightingConfig({ ceilingLights: updateCeilingLight(ceilingLights, lightId, patch) });
    invalidateCanvas();
  }, [ceilingLights, invalidateCanvas, updateLightingConfig]);

  const setTransformFromLight = useCallback(() => {
    if (!selectedLightObject || !selectedLightId) return;
    const { x, y, z } = selectedLightObject.position;
    handleUpdateCeilingLight(selectedLightId, { position: [x, y, z] });
  }, [handleUpdateCeilingLight, selectedLightId, selectedLightObject]);

  const handleRemoveCeilingLight = useCallback((lightId) => {
    updateLightingConfig({ ceilingLights: removeCeilingLight(ceilingLights, lightId) });
    if (selectedLightId === lightId) setSelectedLightId(null);
    invalidateCanvas();
  }, [ceilingLights, invalidateCanvas, selectedLightId, updateLightingConfig]);

  const handleDuplicateCeilingLight = useCallback((lightId) => {
    const nextLights = duplicateCeilingLight(ceilingLights, lightId);
    if (nextLights.length === ceilingLights.length) return;
    const newLight = nextLights[nextLights.length - 1];
    updateLightingConfig({ ceilingLights: nextLights });
    if (newLight) handleSelectLight(newLight.id);
    invalidateCanvas();
  }, [ceilingLights, handleSelectLight, invalidateCanvas, updateLightingConfig]);

  const handleAutoDistribute = useCallback((count, type) => {
    const nextLights = autoDistributeCeilingLights(count, type, config.roomConfig);
    updateLightingConfig({ ceilingLights: nextLights });
    setSelectedLightId(null);
    invalidateCanvas();
  }, [config.roomConfig, invalidateCanvas, updateLightingConfig]);

  const handleAttachLightToCeiling = useCallback((lightId) => {
    const light = ceilingLights.find((item) => item.id === lightId);
    if (!light) return;
    const [lx, , lz] = light.position;
    const y = ceilingHeightFromRoom(config.roomConfig);
    handleUpdateCeilingLight(lightId, { position: [lx, y, lz] });
  }, [ceilingLights, config.roomConfig, handleUpdateCeilingLight]);

  const handleCenterLightInView = useCallback((lightId) => {
    if (!orbitRef.current) return;
    const { x, z } = orbitRef.current.target;
    const y = ceilingHeightFromRoom(config.roomConfig);
    handleUpdateCeilingLight(lightId, { position: [x, y, z] });
  }, [config.roomConfig, handleUpdateCeilingLight]);

  const handleAimLightAtSelectedProduct = useCallback((lightId) => {
    const placementId = selectedPlacementId ?? lightAimPlacementId;
    if (!placementId) return;
    const bounds = boundsByPlacementId[placementId];
    handleUpdateCeilingLight(lightId, { target: targetFromBounds(bounds) });
  }, [boundsByPlacementId, handleUpdateCeilingLight, lightAimPlacementId, selectedPlacementId]);

  const handleCanvasPointerDown = useCallback((event) => {
    pointerIntentRef.current = {
      altKey: Boolean(event.altKey || modifierState.altKey),
      button: event.button,
      cameraTool: activeCanvasTool === CANVAS_TOOLS.CAMERA,
      clientX: event.clientX,
      clientY: event.clientY,
      rightMouse: Boolean(modifierState.rightMouse || event.button === 2),
      spaceKey: Boolean(modifierState.spaceKey),
      targetType: "background",
    };
  }, [activeCanvasTool, modifierState.altKey, modifierState.rightMouse, modifierState.spaceKey]);

  const handleCanvasPointerUp = useCallback((event) => {
    if (!pointerIntentRef.current) return;
    const down = pointerIntentRef.current;
    down.lastUp = { clientX: event.clientX, clientY: event.clientY };
    if (placingLightOnSurface && event.button === 0 && !modifierState.dragging) {
      const dx = event.clientX - down.clientX;
      const dy = event.clientY - down.clientY;
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) {
        const rect = event.currentTarget.getBoundingClientRect();
        const ndcX = ((event.clientX - rect.left) / rect.width) * 2 - 1;
        const ndcY = -((event.clientY - rect.top) / rect.height) * 2 + 1;
        const ceilingY = ceilingHeightFromRoom(config.roomConfig);
        const hit = raycastApiRef.current?.raycastCeilingPlane(ndcX, ndcY, ceilingY);
        if (hit) {
          const bounds = getMovementBounds(config.spaceType, config.roomConfig, true);
          if (bounds) {
            hit.point.x = Math.max(bounds.minX, Math.min(bounds.maxX, hit.point.x));
            hit.point.z = Math.max(bounds.minZ, Math.min(bounds.maxZ, hit.point.z));
          }
          handlePlaceLightAtPoint(hit.point);
          suppressMissedRef.current = true;
        } else {
          toast?.(t("toasts.couldNotFindCeilingPoint"));
        }
      }
    }
  }, [config.roomConfig, config.spaceType, handlePlaceLightAtPoint, modifierState.dragging, placingLightOnSurface, t, toast]);

  const handlePointerMissed = useCallback((event) => {
    if (suppressMissedRef.current) {
      suppressMissedRef.current = false;
      pointerIntentRef.current = null;
      return;
    }
    if (placingLightOnSurface) {
      pointerIntentRef.current = null;
      return;
    }
    const pointerDown = pointerIntentRef.current ?? {
      altKey: Boolean(event.altKey || modifierState.altKey),
      button: event.button,
      cameraTool: activeCanvasTool === CANVAS_TOOLS.CAMERA,
      clientX: event.clientX,
      clientY: event.clientY,
      rightMouse: Boolean(modifierState.rightMouse || event.button === 2),
      spaceKey: Boolean(modifierState.spaceKey),
      targetType: "background",
    };
    const pointerUp = pointerDown.lastUp ?? { clientX: event.clientX, clientY: event.clientY };
    if (shouldClearSelectionFromPointer(pointerDown, pointerUp) && !modifierState.dragging) clearEditorSelection();
    pointerIntentRef.current = null;
  }, [activeCanvasTool, clearEditorSelection, modifierState.altKey, modifierState.dragging, modifierState.rightMouse, modifierState.spaceKey, placingLightOnSurface]);

  const handleBrowseAssets = useCallback(() => setLeftPanelTab("assets"), []);

  const handleCanvasInvalidateReady = useCallback((invalidate) => {
    invalidateCanvasRef.current = invalidate;
  }, []);

  const handleSceneMetrics = useCallback((metrics) => {
    setSceneMetrics(metrics);
  }, []);

  const handleResourceProgress = useCallback((progress) => {
    setResourceProgress(progress);
  }, []);

  const focusSelectedPlacement = useCallback(() => {
    if (!selectedPlacementId) return;
    focusPlacementById(selectedPlacementId);
  }, [focusPlacementById, selectedPlacementId]);

  const focusSelectedCanvasItem = useCallback(() => {
    if (selectedLight) {
      focusLightById(selectedLight.id);
      return;
    }
    if (selectedWaypoint) {
      focusWaypoint(selectedWaypoint.id);
      return;
    }
    focusSelectedPlacement();
  }, [focusLightById, focusSelectedPlacement, focusWaypoint, selectedLight, selectedWaypoint]);

  useEffect(() => {
    function handleKeyDown(event) {
      const shortcut = resolveCanvasShortcut(event, { cameraNavigationActive });
      if (!shortcut) return;
      if (shortcut.action !== "camera-key") event.preventDefault();
      if (shortcut.action === "tool") {
        setCanvasTool(shortcut.tool);
      } else if (shortcut.action === "focus") {
        focusSelectedCanvasItem();
      } else if (shortcut.action === "escape") {
        if (placingLightOnSurface) {
          setPlacingLightOnSurface(false);
          placingLightTypeRef.current = null;
        } else if (placingWaypoint) {
          setPlacingWaypoint(false);
        } else if (activeCanvasTool === CANVAS_TOOLS.CAMERA) {
          setCanvasTool(CANVAS_TOOLS.SELECT);
        } else {
          clearEditorSelection();
        }
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activeCanvasTool, cameraNavigationActive, clearEditorSelection, focusSelectedCanvasItem, placingLightOnSurface, placingWaypoint, setCanvasTool]);

  const resetCameraView = useCallback(() => {
    if (!orbitRef.current) return;
    const controls = orbitRef.current;
    controls.target.set(0, 0, 0);
    controls.object.position.fromArray(config.startCamera?.position ?? [5, 4, 7]);
    controls.object.fov = config.startCamera?.fov ?? 50;
    controls.object.updateProjectionMatrix();
    controls.update();
    invalidateCanvas();
  }, [config.startCamera?.fov, config.startCamera?.position, invalidateCanvas]);

  const setCameraView = useCallback((view) => {
    if (!orbitRef.current) return;
    const controls = orbitRef.current;
    const distance = Math.max(8, (config.roomConfig?.visitorRadius ?? config.roomConfig?.width ?? 8) * 1.1);
    const positions = {
      front: [0, Math.max(2.5, distance * 0.35), distance],
      right: [distance, Math.max(2.5, distance * 0.35), 0],
      top: [0.001, distance, 0.001],
    };
    controls.target.set(0, 0, 0);
    controls.object.position.fromArray(positions[view] ?? positions.front);
    controls.object.lookAt(controls.target);
    controls.update();
    invalidateCanvas();
  }, [config.roomConfig?.visitorRadius, config.roomConfig?.width, invalidateCanvas]);

  const previewFromSpawn = useCallback(() => {
    if (!orbitRef.current) return;
    const controls = orbitRef.current;
    const position = [
      spawnPoint.position[0],
      spawnPoint.position[1] + eyeHeight,
      spawnPoint.position[2],
    ];
    const target = [
      position[0] + spawnPoint.direction[0],
      position[1] + spawnPoint.direction[1],
      position[2] + spawnPoint.direction[2],
    ];
    controls.object.position.fromArray(position);
    controls.target.fromArray(target);
    controls.update();
    invalidateCanvas();
  }, [eyeHeight, invalidateCanvas, spawnPoint]);

  const previewFromWaypoint = useCallback((waypointId) => {
    if (!orbitRef.current) return;
    const waypoint = navigation.waypoints.find((w) => w.id === waypointId);
    if (!waypoint) return;
    const direction = yawDegreesToDirection(waypoint.facingYaw ?? 0);
    const controls = orbitRef.current;
    const position = [waypoint.position[0], waypoint.position[1] + eyeHeight, waypoint.position[2]];
    const target = [position[0] + direction[0], position[1] + direction[1], position[2] + direction[2]];
    controls.object.position.fromArray(position);
    controls.target.fromArray(target);
    controls.update();
    invalidateCanvas();
  }, [eyeHeight, invalidateCanvas, navigation.waypoints]);

  const armWaypointPlacement = useCallback(() => {
    setCanvasTool(CANVAS_TOOLS.SELECT);
    setPlacingWaypoint(true);
  }, [setCanvasTool]);

  const cancelWaypointPlacement = useCallback(() => {
    setPlacingWaypoint(false);
  }, []);

  const handlePlaceWaypointAt = useCallback((position) => {
    updateRoomConfig({
      navigation: addWaypoint(navigation, {
        position,
        facingYaw: 0,
        label: t("waypoints.defaultWaypointLabel", { count: navigation.waypoints.length + 1 }),
      }),
    }, "add_waypoint");
    setPlacingWaypoint(false);
  }, [navigation, t, updateRoomConfig]);

  const handleUpdateWaypoint = useCallback((waypointId, patch) => {
    updateRoomConfig({ navigation: updateWaypoint(navigation, waypointId, patch) }, "update_waypoint");
  }, [navigation, updateRoomConfig]);

  const setTransformFromWaypoint = useCallback(() => {
    if (!selectedWaypointObject || !selectedWaypointId) return;
    const { x, z } = selectedWaypointObject.position;
    handleUpdateWaypoint(selectedWaypointId, { position: [roundTransform(x), 0, roundTransform(z)] });
  }, [handleUpdateWaypoint, selectedWaypointId, selectedWaypointObject]);

  // Pairs with "Preview from waypoint": after that jumps the camera to the
  // waypoint and the operator orbits to a better-looking direction, this reads
  // the camera's current horizontal look direction back into facingYaw — same
  // idea as setSpawnFromCamera for the free-roam spawn point.
  const setWaypointFacingFromCamera = useCallback(() => {
    if (!orbitRef.current || !selectedWaypointId) return;
    const camera = orbitRef.current.object;
    const direction = new Vector3();
    camera.getWorldDirection(direction);
    const facingYaw = directionToYawDegrees([direction.x, 0, direction.z]);
    handleUpdateWaypoint(selectedWaypointId, { facingYaw });
  }, [handleUpdateWaypoint, selectedWaypointId]);

  const handleSetNavigationMode = useCallback((mode) => {
    if (mode !== "free_roam") {
      spawnRef.current = null;
      setSpawnObject(null);
    } else {
      setSelectedWaypointId(null);
    }
    updateRoomConfig({ navigation: setNavigationMode(navigation, mode) }, "set_navigation_mode");
  }, [navigation, updateRoomConfig]);

  const handleSetEntryWaypoint = useCallback((waypointId) => {
    updateRoomConfig({ navigation: setEntryWaypoint(navigation, waypointId) }, "set_entry_waypoint");
  }, [navigation, updateRoomConfig]);

  const handleConnectWaypoints = useCallback((fromId, toId, options) => {
    updateRoomConfig({ navigation: connectWaypoints(navigation, fromId, toId, options) }, "connect_waypoints");
  }, [navigation, updateRoomConfig]);

  const handleDisconnectWaypoints = useCallback((fromId, toId, options) => {
    updateRoomConfig({ navigation: disconnectWaypoints(navigation, fromId, toId, options) }, "disconnect_waypoints");
  }, [navigation, updateRoomConfig]);

  // Shift-click a second waypoint marker while one is already selected to toggle a
  // two-way connection between them, instead of switching the selection — lets an
  // operator chain "select A, shift-click B, shift-click C..." to wire up a path
  // without leaving the 3D viewport for the Inspector's connection checklist.
  const handleWaypointMarkerClick = useCallback((waypointId, event) => {
    if (activeCanvasTool === CANVAS_TOOLS.CAMERA || modifierState.dragging) return;
    if (event?.shiftKey && selectedWaypointId && selectedWaypointId !== waypointId && navigation.mode === "guided_waypoints") {
      const from = navigation.waypoints.find((w) => w.id === selectedWaypointId);
      if (from?.connectsTo.includes(waypointId)) handleDisconnectWaypoints(selectedWaypointId, waypointId);
      else handleConnectWaypoints(selectedWaypointId, waypointId);
      return;
    }
    handleSelectWaypoint(waypointId);
  }, [activeCanvasTool, handleConnectWaypoints, handleDisconnectWaypoints, handleSelectWaypoint, modifierState.dragging, navigation.mode, navigation.waypoints, selectedWaypointId]);

  const waypointReferences = useCallback((waypointId) => findReferencingWaypoints(navigation, waypointId), [navigation]);

  const handleRemoveWaypoint = useCallback((waypointId) => {
    if (selectedWaypointId === waypointId) setSelectedWaypointId(null);
    updateRoomConfig({ navigation: removeWaypoint(navigation, waypointId) }, "remove_waypoint");
  }, [navigation, selectedWaypointId, updateRoomConfig]);

  const setSpawnFromCamera = useCallback(() => {
    if (!orbitRef.current) return;
    const camera = orbitRef.current.object;
    const direction = new Vector3();
    camera.getWorldDirection(direction);
    direction.y = 0;
    if (direction.lengthSq() < 0.0001) direction.set(0, 0, -1);
    direction.normalize();
    const nextSpawn = clampSpawnToMovementBounds({
      position: [roundTransform(camera.position.x), 0, roundTransform(camera.position.z)],
      direction: [roundTransform(direction.x), 0, roundTransform(direction.z)],
    }, config.spaceType, config.roomConfig, true);
    updateRoomConfig({ spawnPoint: nextSpawn }, "set_spawn_point");
    invalidateCanvas();
  }, [config.roomConfig, config.spaceType, invalidateCanvas, updateRoomConfig]);

  const handleSpawnPatch = useCallback((patch) => {
    const nextSpawn = clampSpawnToMovementBounds({
      ...spawnPoint,
      ...patch,
      direction: patch.direction ? normalizeSpawnDirection(patch.direction) : spawnPoint.direction,
    }, config.spaceType, config.roomConfig, true);
    updateRoomConfig({ spawnPoint: nextSpawn }, "update_spawn_point");
  }, [config.roomConfig, config.spaceType, spawnPoint, updateRoomConfig]);

  const handleEyeHeightChange = useCallback((eyeHeightValue) => {
    const next = Math.max(1, Math.min(2.2, Number(eyeHeightValue) || 1.7));
    updateRoomConfig({ eyeHeight: roundTransform(next) }, "update_eye_height");
  }, [updateRoomConfig]);

  const toggleIsolateSelected = useCallback(() => {
    setViewportOptions((current) => ({ ...current, isolateSelected: !current.isolateSelected }));
  }, []);

  const toggleEditorDisplayFlag = useCallback((flag) => {
    setEditorDisplay((current) => normalizeEditorDisplay({ ...current, [flag]: !normalizeEditorDisplay(current)[flag] }));
  }, []);

  const cycleEditorViewMode = useCallback(() => {
    setEditorDisplay((current) => ({ ...normalizeEditorDisplay(current), mode: nextEditorViewMode(normalizeEditorDisplay(current).mode) }));
  }, []);

  const handlePlacementObjectRef = useCallback((id, object) => {
    if (object) objectRefs.current.set(id, object);
    else objectRefs.current.delete(id);
  }, []);

  const handlePlacementModelRef = useCallback((id, object) => {
    if (object) modelRefs.current.set(id, object);
    else modelRefs.current.delete(id);
  }, []);

  const handlePlacementModelLoad = useCallback((url) => {
    if (url) {
      setLoadedModelUrls((current) => current.includes(url) ? current : [...current, url]);
    }
    invalidateCanvas();
  }, [invalidateCanvas]);

  const handlePlacementBounds = useCallback((id, bounds) => {
    if (!id || !bounds) return;
    setBoundsByPlacementId((current) => {
      if (boundsEqual(current[id], bounds)) return current;
      return { ...current, [id]: bounds };
    });
  }, []);

  if (loadState.loading) {
    return <div className="v2-editor-loading"><p className="admin-muted">{t("shell.loadingEditor")}</p></div>;
  }

  if (loadState.error) {
    return (
      <div className="v2-editor-loading">
        <AdminError error={loadState.error} />
        <button type="button" className="v2-toolbar-btn" onClick={() => onNavigate("/admin/showrooms")}>{t("shell.back")}</button>
      </div>
    );
  }

  return (
    <div className="v2-editor-shell">
      {confirmLeave && (
        <ConfirmDialog
          title={t("shell.leaveWithoutSavingTitle")}
          description={t("shell.leaveWithoutSavingDescription")}
          confirmLabel={t("shell.leave")}
          confirmVariant="danger"
          onConfirm={() => onNavigate("/admin/showrooms")}
          onCancel={() => setConfirmLeave(false)}
        />
      )}
      {conflict && (
        <div className="admin-modal-overlay" role="dialog" aria-modal="true" aria-label={t("shell.showroomChangedElsewhere")}>
          <div className="admin-dialog">
            <div className="admin-dialog-inner">
              <h3 className="admin-dialog-title">{t("shell.showroomChangedElsewhere")}</h3>
              <p className="admin-dialog-desc">
                {t("shell.conflictDescription")}
              </p>
              <div className="admin-dialog-actions">
                <button type="button" disabled={conflictBusy} onClick={reloadLatestDraft}>
                  {t("shell.reloadLatest")}
                </button>
                <button type="button" className="v2-toolbar-btn--danger" disabled={conflictBusy} onClick={keepMyChanges}>
                  {t("shell.keepMyChanges")}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {confirmUnpublish && (
        <ConfirmDialog
          title={t("shell.unpublishTitle")}
          description={t("shell.unpublishDescription")}
          confirmLabel={t("shell.unpublish")}
          confirmVariant="danger"
          onConfirm={() => { setConfirmUnpublish(false); changeStatus("DRAFT"); }}
          onCancel={() => setConfirmUnpublish(false)}
        />
      )}
      {sessionExpired && (
        <ConfirmDialog
          title={t("shell.sessionExpiredTitle")}
          description={t("shell.sessionExpiredDescription")}
          confirmLabel={t("shell.signInAgain")}
          onConfirm={() => (onSessionExpired ? onSessionExpired() : onNavigate("/admin"))}
          onCancel={() => setSessionExpired(false)}
        />
      )}
      <header className="v2-editor-topbar">
        <div className="v2-topbar-left">
          <button type="button" className="v2-toolbar-btn" onClick={back}><ArrowLeft size={15} /> {t("shell.back")}</button>
          <span className={`v2-save-status v2-save-status--${autosaveStatus === "saving" ? "saving" : autosaveStatus === "conflict" ? "conflict" : isDirty ? "dirty" : "saved"}`}>
            {autosaveStatus === "saving"
              ? t("shell.savingEllipsis")
              : autosaveStatus === "conflict"
                ? t("shell.versionConflict")
                : isDirty
                  // Autosave deliberately never promotes a pending capture (see
                  // saveDraft) — while draftConfig still references one, the
                  // generic "unsaved changes" message would be misleading since
                  // autosave otherwise silently keeps everything else in sync.
                  ? (hasPendingLocalCaptures(config) ? t("shell.unsavedCapture") : t("shell.unsavedChanges"))
                  : t("shell.saved")}
          </span>
        </div>

        <div className="v2-editor-title">
          <strong>{config.name || t("shell.untitledShowroom")}</strong>
        </div>

        <div className="v2-topbar-right">
          <div className="v2-workspace-status" aria-label={t("shell.workspaceStatus")}>
            <button
              type="button"
              className="v2-workspace-chip"
              aria-label={`${navigationStatusText}. ${t("shell.openVisitorMovementSettings")}`}
              onClick={() => {
                clearEditorSelection();
                setLeftPanelTab("waypoints");
              }}
            >
              {navigationStatusText}
            </button>
            <button
              type="button"
              className={`v2-workspace-chip v2-workspace-chip--${checklist?.valid ? "success" : "warning"}`}
              aria-label={`${publishStatusText}. ${t("shell.openPublishReadiness")}`}
              title={checklist?.valid ? t("shell.publishReadyTitle") : t("shell.publishNotReadyTitle")}
              onClick={clearEditorSelection}
            >
              {publishStatusText}
            </button>
            <button
              type="button"
              className={`v2-workspace-chip v2-workspace-chip--${sceneHealth.level}`}
              aria-label={`${sceneStatusText}. ${t("shell.openPerformanceStatus")}`}
              title={t("shell.sceneHealthTitle")}
              onClick={clearEditorSelection}
            >
              {sceneStatusText}
            </button>
          </div>
          <a className="v2-toolbar-btn" href={previewUrl()} target="_blank" rel="noreferrer" title={t("shell.previewTitle")}>{t("shell.preview")}</a>
          <button type="button" className="v2-toolbar-btn" onClick={() => saveDraft(true)} disabled={autosaveStatus === "saving"} title={t("shell.saveTitle")}>
            <Save size={15} /> {t("shell.save")}
          </button>
          {["PUBLISHED", "UNLISTED"].includes(showroomMeta?.status) && (
            <button type="button" className="v2-toolbar-btn" onClick={() => setConfirmUnpublish(true)} disabled={publishing} title={t("shell.unpublishTitleAction")}>
              <EyeOff size={15} /> {t("shell.unpublish")}
            </button>
          )}
          {submitForReviewAllowed ? (
            (() => {
              const activeReview = findActiveReview(reviews);
              const lastResolvedReview = !activeReview ? findLastResolvedReview(reviews) : null;
              if (activeReview) {
                return (
                  <span className="v2-toolbar-btn" role="status">
                    {activeReview.status === "STALE" ? t("shell.reviewStale") : t("shell.reviewPending")}
                  </span>
                );
              }
              return (
                <>
                  <button type="button" className="v2-toolbar-btn v2-toolbar-btn--primary" onClick={submitForReview} disabled={publishing} title={t("shell.publishTitleAction")}>
                    <Send size={15} /> {publishing ? t("shell.publishingEllipsis") : t("shell.submitForReview")}
                  </button>
                  {lastResolvedReview?.status === "REJECTED" && (
                    <span className="v2-toolbar-btn" role="alert">{t("shell.reviewRejected")}</span>
                  )}
                </>
              );
            })()
          ) : (
            directPublishAllowed && (
              <button type="button" className="v2-toolbar-btn v2-toolbar-btn--primary" onClick={publish} disabled={publishing} title={t("shell.publishTitleAction")}>
                <Send size={15} /> {publishing ? t("shell.publishingEllipsis") : t(publishActionLabelKey(showroomMeta?.status))}
              </button>
            )
          )}
        </div>
      </header>

      {saveError && (
        <div className="v2-save-error" role="alert">
          <AdminError error={saveError} />
          <button type="button" className="v2-save-error-dismiss" onClick={() => setSaveError(null)} aria-label={t("shell.dismissError")}>x</button>
        </div>
      )}

      {promotionState && (
        <div className="v2-promotion-banner" role="status">
          {promotionState.phase === "promoting" ? (
            <span>{t("shell.promotionUploading", { count: promotionState.total })}</span>
          ) : (
            <>
              <span>
                {t("shell.promotionResult", { succeeded: promotionState.succeeded, total: promotionState.total })}
                {promotionState.failed.length > 0 && t("shell.promotionFailedSuffix", { count: promotionState.failed.length })}
              </span>
              {promotionState.failed.length > 0 && (
                <button type="button" className="v2-toolbar-btn" onClick={handleRetryPromotion}>
                  {t("shell.promotionRetry")}
                </button>
              )}
              <button
                type="button"
                className="v2-save-error-dismiss"
                aria-label={t("shell.promotionDismiss")}
                onClick={() => setPromotionState(null)}
              >x</button>
            </>
          )}
        </div>
      )}

      <div className="v2-body">
        <aside className="v2-sidebar" aria-label={t("shell.showroomAssetsAndScene")}>
          <ScenePanel
            adminApiKey={adminApiKey}
            assets={assets}
            gallery={config.gallery}
            thumbnailAssetId={config.thumbnailAssetId}
            tab={leftPanelTab}
            onTabChange={setLeftPanelTab}
            onAssetsChange={setAssets}
            onClearThumbnailAsset={clearThumbnailAsset}
            onCaptureThumbnail={handleCaptureThumbnail}
            placements={placements}
            selectedPlacementId={selectedPlacementId}
            onAddAsset={addPlacement}
            onDuplicate={duplicatePlacement}
            onRemove={removePlacement}
            onSelect={handleSelectPlacement}
            onToggleLock={handleToggleLock}
            onToggleVisible={handleToggleVisible}
            navigation={navigation}
            navigationAnalysis={navigationAnalysis}
            placingWaypoint={placingWaypoint}
            selectedWaypointId={selectedWaypointId}
            onArmWaypointPlacement={armWaypointPlacement}
            onCancelWaypointPlacement={cancelWaypointPlacement}
            onSelectWaypoint={handleSelectWaypoint}
            onHoverWaypoint={setHoveredWaypointId}
            onRemoveWaypoint={handleRemoveWaypoint}
            getWaypointReferences={waypointReferences}
            onEyeHeight={handleEyeHeightChange}
            onPreviewFromSpawn={previewFromSpawn}
            onRoom={updateRoomConfig}
            onSetNavigationMode={handleSetNavigationMode}
            onSetSpawnFromCamera={setSpawnFromCamera}
            onSpawn={handleSpawnPatch}
            roomConfig={config.roomConfig}
            ceilingLights={ceilingLights}
            lightingConfig={config.lightingConfig}
            selectedLightId={selectedLightId}
            onLighting={updateLightingConfig}
            onAddLight={handleAddCeilingLight}
            onSelectLight={handleSelectLightNoFocus}
            onUpdateLight={handleUpdateCeilingLight}
            onRemoveLight={handleRemoveCeilingLight}
            onDuplicateLight={handleDuplicateCeilingLight}
            onAutoDistribute={handleAutoDistribute}
            onPlaceOnSurface={handleStartPlaceLightOnSurface}
            placingOnSurface={placingLightOnSurface}
          />
        </aside>
        <main className={`v2-viewport ${viewportInteractionClass}`} ref={viewportRef}>
          <FloatingCanvasToolbar
            activeTool={activeCanvasTool}
            canFocusSelected={Boolean(selectedPlacement || selectedWaypoint || selectedLight)}
            canRedo={redoCount > 0}
            canUndo={undoCount > 0}
            canUseSelectionTools={Boolean(selectedPlacement)}
            display={display}
            isolateSelected={viewportOptions.isolateSelected}
            isFullscreen={isFullscreen}
            shortcutsOpen={shortcutsOpen}
            transformMode={transformMode}
            onCycleViewMode={cycleEditorViewMode}
            onFocusSelected={focusSelectedCanvasItem}
            onFullscreen={toggleFullscreen}
            onIsolateSelected={toggleIsolateSelected}
            onRedo={redo}
            onResetView={resetCameraView}
            onSetTool={setCanvasTool}
            onToggleShortcuts={() => setShortcutsOpen((value) => !value)}
            onToggleBounds={() => toggleEditorDisplayFlag("bounds")}
            onToggleGrid={() => toggleEditorDisplayFlag("grid")}
            onToggleHelpers={() => toggleEditorDisplayFlag("helpers")}
            onUndo={undo}
          />
          <div className="v2-editor-fps" title={t("shell.fpsTitle")}>
            <FpsCounter fps={sceneMetrics.fps} measureWhenMissing={false} />
          </div>
          {/* Rendered outside <Canvas> so useProgress() Zustand updates don't
              fire synchronously inside R3F's fiber tree and trigger React 19's
              "update during render" warning. useProgress is a global store. */}
          <CanvasResourceBridge onProgress={handleResourceProgress} />
          <Canvas
            dpr={1}
            frameloop="demand"
            gl={{ antialias: true, alpha: false, preserveDrawingBuffer: true }}
            shadows={{ type: PCFShadowMap }}
            camera={{ position: config.startCamera?.position ?? [5, 4, 7], fov: config.startCamera?.fov ?? 50 }}
            onPointerDown={handleCanvasPointerDown}
            onPointerMissed={handlePointerMissed}
            onPointerUp={handleCanvasPointerUp}
          >
            <CanvasPerformanceBridge
              versionKey={canvasVersionKey}
              onInvalidateReady={handleCanvasInvalidateReady}
              onMetrics={handleSceneMetrics}
            />
            <SceneWarmupBridge active={combinedLoading} invalidate={invalidateCanvas} onReady={handleSceneReady} />
            <RaycastBridge onReady={handleRaycastReady} />
            <ShowroomV2Scene
              boundsByPlacementId={boundsByPlacementId}
              editorDisplay={display}
              showroom={sceneConfig}
              placements={canvasPlacements}
              mode="editor"
              selectedPlacementId={selectedPlacementId}
              selectedLightId={selectedLightId}
              hoveredPlacementId={hoveredPlacementId}
              showLightHelpers={leftPanelTab === "lighting"}
              onLightClick={(lightId) => {
                if (activeCanvasTool !== CANVAS_TOOLS.CAMERA && !modifierState.dragging) handleSelectLight(lightId);
              }}
              onPlacementBounds={handlePlacementBounds}
              onPlacementClick={handleCanvasPlacementClick}
              onPlacementDoubleClick={handlePlacementDoubleClick}
              onPlacementHover={setHoveredPlacement}
              onPlacementModelLoad={handlePlacementModelLoad}
              onPlacementObjectRef={handlePlacementObjectRef}
              onPlacementModelRef={handlePlacementModelRef}
            >
              {selectedObject && !selectedPlacement?.editorLocked && activeTransformMode && (
                <TransformControls
                  object={selectedObject}
                  mode={activeTransformMode}
                  onChange={invalidateCanvas}
                  onObjectChange={invalidateCanvas}
                  onMouseDown={() => {
                    setTransformDragging(true);
                    setModifierState((current) => ({ ...current, dragging: true }));
                    if (orbitRef.current) orbitRef.current.enabled = false;
                  }}
                  onMouseUp={() => {
                    setTransformDragging(false);
                    setModifierState((current) => ({ ...current, dragging: false }));
                    if (orbitRef.current) orbitRef.current.enabled = true;
                    setTransformFromObject();
                    invalidateCanvas();
                  }}
                />
              )}
              {navigation.mode === "free_roam" && (
                <SpawnPointGizmo
                  direction={spawnPoint.direction}
                  eyeHeight={eyeHeight}
                  onObjectRef={(object) => {
                    spawnRef.current = object;
                    setSpawnObject((current) => current === object ? current : object);
                  }}
                  onSelect={clearEditorSelection}
                  position={spawnPoint.position}
                />
              )}
              {navigation.mode === "free_roam" && spawnObject && !selectedPlacement && !selectedWaypoint && (
                <TransformControls
                  object={spawnObject}
                  mode="translate"
                  showY={false}
                  onChange={() => {
                    if (spawnRef.current) spawnRef.current.position.y = 0;
                    invalidateCanvas();
                  }}
                  onObjectChange={() => {
                    if (spawnRef.current) spawnRef.current.position.y = 0;
                    invalidateCanvas();
                  }}
                  onMouseDown={() => {
                    setTransformDragging(true);
                    setModifierState((current) => ({ ...current, dragging: true }));
                    if (orbitRef.current) orbitRef.current.enabled = false;
                  }}
                  onMouseUp={() => {
                    setTransformDragging(false);
                    setModifierState((current) => ({ ...current, dragging: false }));
                    if (orbitRef.current) orbitRef.current.enabled = true;
                    setSpawnFromObject();
                    invalidateCanvas();
                  }}
                />
              )}
              {selectedLight && !selectedPlacement && !selectedWaypoint && (
                <LightGizmoAnchor
                  key={selectedLightId}
                  position={selectedLight.position}
                  onRef={(obj) => setSelectedLightObject((cur) => cur === obj ? cur : obj)}
                />
              )}
              {selectedLightObject && !selectedPlacement && !selectedWaypoint && (
                <TransformControls
                  object={selectedLightObject}
                  mode="translate"
                  onChange={invalidateCanvas}
                  onObjectChange={invalidateCanvas}
                  onMouseDown={() => {
                    setTransformDragging(true);
                    setModifierState((current) => ({ ...current, dragging: true }));
                    if (orbitRef.current) orbitRef.current.enabled = false;
                  }}
                  onMouseUp={() => {
                    setTransformDragging(false);
                    setModifierState((current) => ({ ...current, dragging: false }));
                    if (orbitRef.current) orbitRef.current.enabled = true;
                    setTransformFromLight();
                    invalidateCanvas();
                  }}
                />
              )}
              {selectedWaypoint && !selectedPlacement && !selectedLight && (
                <WaypointGizmoAnchor
                  key={selectedWaypointId}
                  position={selectedWaypoint.position}
                  onRef={(obj) => setSelectedWaypointObject((cur) => cur === obj ? cur : obj)}
                />
              )}
              {selectedWaypointObject && !selectedPlacement && !selectedLight && (
                <TransformControls
                  object={selectedWaypointObject}
                  mode="translate"
                  showY={false}
                  onChange={invalidateCanvas}
                  onObjectChange={() => {
                    selectedWaypointObject.position.y = 0;
                    invalidateCanvas();
                  }}
                  onMouseDown={() => {
                    setTransformDragging(true);
                    setModifierState((current) => ({ ...current, dragging: true }));
                    if (orbitRef.current) orbitRef.current.enabled = false;
                  }}
                  onMouseUp={() => {
                    setTransformDragging(false);
                    setModifierState((current) => ({ ...current, dragging: false }));
                    if (orbitRef.current) orbitRef.current.enabled = true;
                    setTransformFromWaypoint();
                    invalidateCanvas();
                  }}
                />
              )}
              {(leftPanelTab === "waypoints" && navigation.mode === "guided_waypoints"
                ? navigation.waypoints
                : selectedWaypoint ? [selectedWaypoint] : []
              ).map((waypoint) => (
                <EditorWaypointMarker
                  key={waypoint.id}
                  waypoint={waypoint}
                  active={navigation.mode === "guided_waypoints"}
                  highlighted={waypoint.id === hoveredWaypointId}
                  navigation={navigation}
                  warning={
                    navigationAnalysis.unreachableIds.includes(waypoint.id) ||
                    navigationAnalysis.outOfBoundsIds.includes(waypoint.id)
                  }
                  selected={waypoint.id === selectedWaypointId}
                  onSelect={(event) => handleWaypointMarkerClick(waypoint.id, event)}
                />
              ))}
              {leftPanelTab === "waypoints" && navigation.mode === "guided_waypoints" && (
                <EditorWaypointConnections
                  active={navigation.mode === "guided_waypoints"}
                  highlightedWaypointId={hoveredWaypointId ?? selectedWaypointId}
                  invalidEdges={navigationAnalysis.invalidEdges}
                  unreachableIds={navigationAnalysis.unreachableIds}
                  waypoints={navigation.waypoints}
                />
              )}
              {placingWaypoint && (
                <mesh
                  name="waypoint-floor-catcher"
                  rotation={[-Math.PI / 2, 0, 0]}
                  position={[0, 0.01, 0]}
                  onClick={(event) => {
                    event.stopPropagation();
                    handlePlaceWaypointAt([roundTransform(event.point.x), 0, roundTransform(event.point.z)]);
                  }}
                >
                  <planeGeometry args={[400, 400]} />
                  <meshBasicMaterial transparent opacity={0} depthWrite={false} />
                </mesh>
              )}
            </ShowroomV2Scene>
            <OrbitControls
              ref={orbitRef}
              makeDefault
              maxPolarAngle={ORBIT_MAX_POLAR_ANGLE}
              onChange={invalidateCanvas}
            />
            <EditorCameraController
              activeTool={activeCanvasTool}
              disabled={transformDragging}
              modifierState={modifierState}
              onGestureChange={setModifierState}
              orbitRef={orbitRef}
            />
          </Canvas>
          {!coachDismissed && (
            <div className="v2-canvas-coach" role="note">
              <span>{t("shell.coachMarkHint")}</span>
              <button type="button" onClick={dismissCoachMark}>{t("shell.dismiss")}</button>
            </div>
          )}
          {!sceneReady && placements.length > 0 && (
            <CanvasAssetLoadingOverlay
              errors={resourceProgress.errors}
              loaded={loadedCriticalAssets}
              percent={loadingPercent}
              total={expectedModelUrls.length}
            />
          )}
          {sceneReady && <ViewGizmo onReset={resetCameraView} onView={setCameraView} />}
          <CanvasGuidance
            empty={placements.length === 0}
            onBrowseAssets={handleBrowseAssets}
          />
          <div className="v2-statusbar" tabIndex={0} aria-label={t("shell.statusBar")}>
            <span className="v2-statusbar-item v2-statusbar-item--hint">{canvasHint}</span>
            <span className="v2-statusbar-sep" />
            <span>{t("shell.placementsCount", { count: placements.length })}</span>
            <span className="v2-statusbar-sep" />
            <span className={`v2-statusbar-item v2-scene-health v2-scene-health--${sceneHealth.level}`}>{sceneHealth.label}</span>
            <span className="v2-statusbar-sep" />
            <span>{t("shell.callsCount", { count: sceneMetrics.drawCalls })}</span>
            <span>{t("shell.trisCount", { count: formatMetric(sceneMetrics.triangles) })}</span>
            <span>{t("shell.texturesCount", { count: sceneMetrics.textures })}</span>
            <span className="v2-statusbar-sep" />
            <span>{sceneMetrics.p95FrameTimeMs == null ? t("shell.msDash") : t("shell.msP95", { value: sceneMetrics.p95FrameTimeMs })}</span>
            <span className="v2-statusbar-sep" />
            <span className="v2-statusbar-item v2-statusbar-item--highlight">{display.mode}</span>
            <span>{display.grid ? t("shell.grid") : t("shell.noGrid")}</span>
            <span>{display.bounds ? t("shell.bounds") : t("shell.noBounds")}</span>
            <span className="v2-statusbar-sep" />
            <span>{combinedLoading ? t("shell.loadingCount", { loaded: loadedCriticalAssets, total: expectedModelUrls.length }) : t("shell.assetsReady")}</span>
            <span className="v2-statusbar-sep" />
            <span>{config.spaceType?.replaceAll("_", " ")}</span>
          </div>
        </main>
        <aside className="v2-inspector" aria-label={t("shell.showroomInspector")}>
          {leftPanelTab === "media" ? (
            <MediaGalleryInspector
              adminApiKey={adminApiKey}
              assets={assets}
              gallery={config.gallery}
              thumbnailAssetId={config.thumbnailAssetId}
              selectedAssetId={selectedMediaAssetId}
              onAddGalleryImage={addGalleryImage}
              onAssetsChange={setAssets}
              onCaptureGalleryImage={handleCaptureGalleryImage}
              onRemoveGalleryImage={removeGalleryImage}
              onReorderGalleryImage={reorderGalleryImage}
              onSelectMediaAsset={setSelectedMediaAssetId}
              onSetDefaultGalleryImage={setDefaultGalleryImage}
              onSetThumbnailAsset={setThumbnailAsset}
              onUpdateGalleryImage={updateGalleryImage}
            />
          ) : (
            <Inspector
              config={config}
              placement={selectedPlacement}
              waypoint={selectedWaypoint}
              light={selectedLight}
              linkedProducts={selectedPlacement?.assetId === linkedProductsAssetId ? linkedProducts : []}
              productsLoading={productsLoading}
              checklist={checklist}
              checklistLoading={checklistLoading}
              onConfig={updateConfig}
              onRoom={updateRoomConfig}
              environments={readyEnvironments}
              onEnvironment={updateEnvironmentConfig}
              onUpdateCeilingLight={handleUpdateCeilingLight}
              onRemoveCeilingLight={handleRemoveCeilingLight}
              onAttachLightToCeiling={handleAttachLightToCeiling}
              onCenterLightInView={handleCenterLightInView}
              onAimLightAtSelectedProduct={handleAimLightAtSelectedProduct}
              onPlacement={handlePlacementPatch}
              onWaypoint={handleUpdateWaypoint}
              onSetEntryWaypoint={handleSetEntryWaypoint}
              onConnectWaypoints={handleConnectWaypoints}
              onDisconnectWaypoints={handleDisconnectWaypoints}
              onRemoveWaypoint={handleRemoveWaypoint}
              getWaypointReferences={waypointReferences}
              onSelectWaypoint={handleSelectWaypoint}
              onPreviewFromWaypoint={previewFromWaypoint}
              onSetWaypointFacingFromCamera={setWaypointFacingFromCamera}
              onUnlockPlacement={handleUnlockPlacement}
              onCreateProduct={createProductForPlacement}
              onRefreshProducts={refreshLinkedProducts}
              onPlaceOnFloor={placeSelectedOnFloor}
              canPlaceOnFloor={Boolean(selectedPlacement && !selectedPlacement.editorLocked && selectedObject && selectedModel)}
              canAimLightAtSelectedProduct={Boolean((selectedPlacementId ?? lightAimPlacementId) && boundsByPlacementId[selectedPlacementId ?? lightAimPlacementId])}
              autoBounds={boundsByPlacementId[selectedPlacementId]}
            />
          )}
        </aside>
      </div>
    </div>
  );
}

function CanvasPerformanceBridge({ onInvalidateReady, onMetrics, versionKey }) {
  const { gl, invalidate } = useThree();
  const sampleRef = useRef(createActiveRenderSample());
  const idleTimerRef = useRef(null);
  const lastRendererMetricsRef = useRef(null);

  useEffect(() => {
    onInvalidateReady?.(invalidate);
    invalidate();
    return () => onInvalidateReady?.(null);
  }, [invalidate, onInvalidateReady]);

  useEffect(() => {
    invalidate();
  }, [invalidate, versionKey]);

  useEffect(() => {
    const markIdle = () => {
      sampleRef.current = createActiveRenderSample();
      if (lastRendererMetricsRef.current) {
        onMetrics?.({ ...lastRendererMetricsRef.current, fps: null, p95FrameTimeMs: null });
      }
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") markIdle();
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    };
  }, [onMetrics]);

  useFrame(() => {
    const timing = updateActiveRenderSample(sampleRef.current, performance.now());
    sampleRef.current = timing.sample;
    const renderer = readRenderer(gl);
    const rendererMetrics = {
      drawCalls: gl.info.render.calls,
      geometries: gl.info.memory.geometries,
      renderer,
      textures: gl.info.memory.textures,
      triangles: gl.info.render.triangles,
    };
    lastRendererMetricsRef.current = rendererMetrics;

    if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    idleTimerRef.current = window.setTimeout(() => {
      sampleRef.current = createActiveRenderSample();
      onMetrics?.({ ...lastRendererMetricsRef.current, fps: null, p95FrameTimeMs: null });
    }, 750);

    if (timing.metrics) onMetrics?.({ ...rendererMetrics, ...timing.metrics });
  });

  return null;
}

function CanvasResourceBridge({ onProgress }) {
  const progress = useProgress();
  useEffect(() => {
    onProgress?.({
      active: Boolean(progress.active),
      errors: progress.errors ?? [],
      item: progress.item ?? "",
      loaded: progress.loaded ?? 0,
      progress: progress.progress ?? 100,
      total: progress.total ?? 0,
    });
  }, [onProgress, progress.active, progress.errors, progress.item, progress.loaded, progress.progress, progress.total]);
  return null;
}

function SpawnPointGizmo({ direction, eyeHeight, onObjectRef, onSelect, position }) {
  const { t } = useTranslation("showroomEditor");
  const ref = useRef(null);
  const yaw = directionToYaw(direction);
  useEffect(() => {
    if (!ref.current) return;
    ref.current.position.set(position[0], 0, position[2]);
  }, [position]);
  return (
    <group
      name="showroom-spawn-point"
      ref={(object) => {
        ref.current = object;
        onObjectRef?.(object);
      }}
      position={[position[0], 0, position[2]]}
      onClick={(event) => {
        event.stopPropagation();
        onSelect?.();
      }}
    >
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.035, 0]}>
        <ringGeometry args={[0.32, 0.42, 40]} />
        <meshBasicMaterial color="#22c55e" transparent opacity={0.9} depthWrite={false} />
      </mesh>
      <group rotation={[0, yaw, 0]} position={[0, 0.08, 0]}>
        <mesh position={[0, 0, -0.42]}>
          <boxGeometry args={[0.08, 0.05, 0.72]} />
          <meshBasicMaterial color="#22c55e" />
        </mesh>
        <mesh position={[0, 0, -0.86]} rotation={[Math.PI / 2, 0, 0]}>
          <coneGeometry args={[0.16, 0.28, 24]} />
          <meshBasicMaterial color="#22c55e" />
        </mesh>
      </group>
      <mesh position={[0, eyeHeight / 2, 0]}>
        <cylinderGeometry args={[0.018, 0.018, eyeHeight, 10]} />
        <meshBasicMaterial color="#16a34a" transparent opacity={0.75} />
      </mesh>
      <mesh position={[0, eyeHeight, 0]}>
        <sphereGeometry args={[0.09, 18, 10]} />
        <meshBasicMaterial color="#22c55e" />
      </mesh>
      <Html center position={[0, eyeHeight + 0.35, 0]} distanceFactor={10}>
        <span className="v2-placement-canvas-badge v2-placement-canvas-badge--spawn">{t("waypoints.spawnBadge")}</span>
      </Html>
    </group>
  );
}

function RaycastBridge({ onReady }) {
  const { camera } = useThree();
  useEffect(() => {
    const raycaster = new Raycaster();
    const plane = new Plane();
    const planePoint = new Vector3();
    const api = {
      // Procedural rooms (BlankRoom/InfiniteStudio) have no real ceiling
      // mesh to raycast against, so "click to place on ceiling" intersects
      // the click ray with a virtual horizontal plane at ceiling height
      // instead. This also sidesteps the studio-backdrop skybox sphere,
      // which used to get hit by mistake when no closer geometry existed.
      raycastCeilingPlane(ndcX, ndcY, ceilingY) {
        raycaster.setFromCamera({ x: ndcX, y: ndcY }, camera);
        plane.setFromNormalAndCoplanarPoint(UP_AXIS, planePoint.set(0, ceilingY, 0));
        const point = new Vector3();
        return raycaster.ray.intersectPlane(plane, point) ? { point } : null;
      },
    };
    onReady?.(api);
    return () => onReady?.(null);
  }, [camera, onReady]);
  return null;
}

function LightGizmoAnchor({ position, onRef }) {
  // Use a stable callback ref (fires during R3F's commit, not useEffect) so the
  // object is already parented in the scene when onRef is called. useEffect-based
  // notification can fire after strict-mode cleanup removes the object from the
  // scene, causing TransformControls to warn "must be part of the scene graph".
  const onRefRef = useRef(onRef);
  useLayoutEffect(() => {
    onRefRef.current = onRef;
  }, [onRef]);
  const handleRef = useCallback((obj) => {
    onRefRef.current?.(obj ?? null);
  }, []);
  return <object3D ref={handleRef} position={[position[0], position[1], position[2]]} />;
}

// Same stable-callback-ref pattern as LightGizmoAnchor. Waypoints are always
// floor-level, so only x/z from `position` are used — the TransformControls
// binding forces y back to 0 on every drag via onObjectChange.
function WaypointGizmoAnchor({ position, onRef }) {
  const onRefRef = useRef(onRef);
  useLayoutEffect(() => {
    onRefRef.current = onRef;
  }, [onRef]);
  const handleRef = useCallback((obj) => {
    onRefRef.current?.(obj ?? null);
  }, []);
  return <object3D ref={handleRef} position={[position[0], 0, position[2]]} />;
}

function EditorWaypointConnections({ active, highlightedWaypointId, invalidEdges, unreachableIds, waypoints }) {
  const byId = new Map(waypoints.map((waypoint) => [waypoint.id, waypoint]));
  const invalidKeys = new Set(invalidEdges.map((edge) => `${edge.fromId}:${edge.toId}`));
  const unreachableSet = new Set(unreachableIds);
  const rendered = new Set();
  const segments = [];
  for (const waypoint of waypoints) {
    for (const targetId of waypoint.connectsTo ?? []) {
      const target = byId.get(targetId);
      if (!target) continue;
      const reverseKey = `${targetId}:${waypoint.id}`;
      const forwardKey = `${waypoint.id}:${targetId}`;
      const twoWay = target.connectsTo?.includes(waypoint.id);
      if (twoWay && rendered.has(reverseKey)) continue;
      rendered.add(forwardKey);
      segments.push({
        key: forwardKey,
        from: waypoint,
        target,
        twoWay,
        warning: invalidKeys.has(forwardKey) || unreachableSet.has(waypoint.id) || unreachableSet.has(target.id),
        highlighted: highlightedWaypointId === waypoint.id || highlightedWaypointId === target.id,
      });
    }
  }

  return (
    <>
      {segments.map((segment) => {
        const color = segment.warning ? "#f59e0b" : segment.highlighted ? "#93c5fd" : active ? "#64748b" : "#475569";
        const opacity = segment.highlighted ? 0.95 : active ? 0.55 : 0.28;
        const from = [segment.from.position[0], 0.055, segment.from.position[2]];
        const to = [segment.target.position[0], 0.055, segment.target.position[2]];
        const mid = [(from[0] + to[0]) / 2, 0.09, (from[2] + to[2]) / 2];
        const yaw = Math.atan2(to[0] - from[0], to[2] - from[2]);
        return (
          <group key={segment.key}>
            <line>
              <bufferGeometry>
                <bufferAttribute
                  attach="attributes-position"
                  args={[new Float32Array([...from, ...to]), 3]}
                />
              </bufferGeometry>
              <lineBasicMaterial color={color} transparent opacity={opacity} />
            </line>
            {!segment.twoWay && (
              <mesh position={mid} rotation={[Math.PI / 2, 0, -yaw]}>
                <coneGeometry args={[0.09, 0.18, 18]} />
                <meshBasicMaterial color={color} transparent opacity={opacity} />
              </mesh>
            )}
          </group>
        );
      })}
    </>
  );
}

function EditorWaypointMarker({ active, highlighted, navigation, onSelect, selected, warning, waypoint }) {
  const { t } = useTranslation("showroomEditor");
  // Selected/highlighted/warning are editor UI states, not decorative choices,
  // so they always override the admin's chosen marker color — only the
  // resting color reflects navigation.markerColor.
  const color = warning ? "#f59e0b" : selected || highlighted ? "#93c5fd" : navigation?.markerColor || "#facc15";
  const shape = navigation?.markerShape || WAYPOINT_MARKER_SHAPES.ORB;
  const opacity = selected || highlighted ? 1 : active ? 0.75 : 0.4;
  return (
    <group
      name={`showroom-waypoint-${waypoint.id}`}
      position={[waypoint.position[0], 0, waypoint.position[2]]}
      onClick={(event) => {
        event.stopPropagation();
        onSelect?.(event);
      }}
    >
      {/* Invisible, generously-sized click target — the visible ring/sphere below
          are too small to hit reliably once the camera is more than a couple
          meters away, and unlike placements a waypoint has no model bounds to
          pad, so this is just a fixed radius rather than createPaddedBounds. */}
      <mesh visible={false} position={[0, 0.18, 0]}>
        <sphereGeometry args={[0.42, 8, 6]} />
        <meshBasicMaterial visible={false} />
      </mesh>
      {/* Entry accent — always this fixed white ring regardless of the chosen
          marker color/shape, so the tour's start point stays identifiable no
          matter how the rest of the markers are customized. */}
      {waypoint.isEntry && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.012, 0]}>
          <ringGeometry args={[0.4, 0.46, 40]} />
          <meshBasicMaterial color="#ffffff" transparent opacity={0.85} depthWrite={false} />
        </mesh>
      )}
      {(selected || highlighted) && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
          <ringGeometry args={[0.3, 0.34, 40]} />
          <meshBasicMaterial color="#93c5fd" transparent opacity={0.7} depthWrite={false} />
        </mesh>
      )}
      {/* Facing-direction indicator — without this there is no way to tell which
          way a waypoint looks except reading the raw Facing yaw number or hitting
          Preview, unlike the spawn point which has an always-visible arrow. This
          is a functional readout, not the customizable "shape", so it always
          renders as a cone regardless of navigation.markerShape. */}
      <group rotation={[0, ((waypoint.facingYaw ?? 0) * Math.PI) / 180, 0]}>
        <mesh position={[0, 0.03, -0.45]} rotation={[Math.PI / 2, 0, 0]}>
          <coneGeometry args={[0.09, 0.22, 20]} />
          <meshBasicMaterial color={color} transparent opacity={opacity} depthWrite={false} />
        </mesh>
      </group>
      {shape === WAYPOINT_MARKER_SHAPES.RING ? (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]}>
          <ringGeometry args={[0.16, 0.22, 32]} />
          <meshBasicMaterial color={color} transparent opacity={opacity} depthWrite={false} />
        </mesh>
      ) : shape === WAYPOINT_MARKER_SHAPES.DIAMOND ? (
        <mesh position={[0, 0.3, 0]}>
          <octahedronGeometry args={[0.13, 0]} />
          <meshBasicMaterial color={color} transparent opacity={opacity} />
        </mesh>
      ) : (
        <mesh position={[0, 0.3, 0]}>
          <sphereGeometry args={[0.09, 18, 12]} />
          <meshBasicMaterial color={color} transparent opacity={opacity} />
        </mesh>
      )}
      <Html center position={[0, 0.55, 0]} distanceFactor={10}>
        <span className={`v2-placement-canvas-badge${warning ? " v2-placement-canvas-badge--warning" : ""}`}>
          {waypoint.label || t("waypoints.waypointLabel")}{waypoint.isEntry ? t("waypointInspector.entrySuffix") : ""}
        </span>
      </Html>
    </group>
  );
}

const CANVAS_TOOL_BUTTONS = [
  { tool: CANVAS_TOOLS.SELECT, Icon: MousePointer2, titleKey: "canvasToolbar.selectTool" },
  { tool: CANVAS_TOOLS.MOVE, Icon: Move, titleKey: "canvasToolbar.moveTool", requiresSelection: true },
  { tool: CANVAS_TOOLS.ROTATE, Icon: RotateCcw, titleKey: "canvasToolbar.rotateTool", requiresSelection: true },
  { tool: CANVAS_TOOLS.SCALE, Icon: Scale, titleKey: "canvasToolbar.scaleTool", requiresSelection: true },
  { tool: CANVAS_TOOLS.CAMERA, Icon: Camera, titleKey: "canvasToolbar.cameraTool" },
];

const FloatingCanvasToolbar = memo(function FloatingCanvasToolbar({
  activeTool,
  canFocusSelected,
  canRedo,
  canUndo,
  canUseSelectionTools,
  display,
  isolateSelected,
  isFullscreen,
  shortcutsOpen,
  transformMode,
  onCycleViewMode,
  onFocusSelected,
  onFullscreen,
  onIsolateSelected,
  onRedo,
  onResetView,
  onSetTool,
  onToggleShortcuts,
  onToggleBounds,
  onToggleGrid,
  onToggleHelpers,
  onUndo,
}) {
  const { t } = useTranslation("showroomEditor");
  return (
    <div className="v2-floating-toolbar" role="toolbar" aria-label={t("canvasToolbar.canvasTools")}>
      <button type="button" className="v2-floating-tool v2-floating-tool--command" disabled={!canUndo} onClick={onUndo} title={t("canvasToolbar.undo")} aria-label={t("canvasToolbar.undo")}>
        <Undo2 size={15} aria-hidden="true" />
      </button>
      <button type="button" className="v2-floating-tool v2-floating-tool--command" disabled={!canRedo} onClick={onRedo} title={t("canvasToolbar.redo")} aria-label={t("canvasToolbar.redo")}>
        <Redo2 size={15} aria-hidden="true" />
      </button>
      <span className="v2-floating-toolbar-sep" aria-hidden="true" />
      {CANVAS_TOOL_BUTTONS.map(({ tool, Icon, titleKey, requiresSelection }) => {
        const title = t(titleKey);
        return (
          <button
            key={tool}
            type="button"
            className={`v2-floating-tool v2-floating-tool--tool${activeTool === tool ? " is-active" : ""}`}
            disabled={requiresSelection && !canUseSelectionTools}
            onClick={() => onSetTool(tool)}
            title={title}
            aria-label={title}
            aria-pressed={activeTool === tool || Boolean(TRANSFORM_TOOL_MODES[tool] && transformMode === TRANSFORM_TOOL_MODES[tool])}
          >
            <Icon size={15} aria-hidden="true" />
          </button>
        );
      })}
      <span className="v2-floating-toolbar-sep" aria-hidden="true" />
      <button
        type="button"
        className="v2-floating-tool v2-floating-tool--view-mode"
        onClick={onCycleViewMode}
        title={t("canvasToolbar.cycleViewportTitle")}
        aria-label={t("canvasToolbar.viewportModeLabel", { mode: display.mode })}
      >
        <span>{display.mode}</span>
        <ChevronDown size={12} aria-hidden="true" />
      </button>
      <button
        type="button"
        className={`v2-floating-tool v2-floating-tool--toggle${display.grid ? " is-active" : ""}`}
        onClick={onToggleGrid}
        title={t("canvasToolbar.toggleGridTitle")}
        aria-label={t("canvasToolbar.toggleGrid")}
      >
        <Grid3X3 size={15} aria-hidden="true" />
      </button>
      <button
        type="button"
        className={`v2-floating-tool v2-floating-tool--toggle${display.bounds ? " is-active" : ""}`}
        onClick={onToggleBounds}
        title={t("canvasToolbar.toggleBoundsTitle")}
        aria-label={t("canvasToolbar.toggleBounds")}
      >
        <Ruler size={15} aria-hidden="true" />
      </button>
      <button
        type="button"
        className={`v2-floating-tool v2-floating-tool--toggle${display.helpers ? " is-active" : ""}`}
        onClick={onToggleHelpers}
        title={t("canvasToolbar.toggleHelpersTitle")}
        aria-label={t("canvasToolbar.toggleHelpers")}
      >
        <MousePointer2 size={15} aria-hidden="true" />
      </button>
      <span className="v2-floating-toolbar-sep" aria-hidden="true" />
      <button
        type="button"
        className="v2-floating-tool v2-floating-tool--command"
        onClick={onResetView}
        title={t("canvasToolbar.resetView")}
        aria-label={t("canvasToolbar.resetView")}
      >
        <RefreshCw size={15} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="v2-floating-tool v2-floating-tool--command"
        disabled={!canFocusSelected}
        onClick={onFocusSelected}
        title={t("canvasToolbar.focusSelected")}
        aria-label={t("canvasToolbar.focusSelected")}
      >
        <Box size={15} aria-hidden="true" />
      </button>
      <button
        type="button"
        className={`v2-floating-tool v2-floating-tool--toggle${isolateSelected ? " is-active" : ""}`}
        disabled={!canUseSelectionTools}
        onClick={onIsolateSelected}
        title={t("canvasToolbar.isolateSelectedTitle")}
        aria-label={t("canvasToolbar.isolateSelected")}
      >
        <Eye size={15} aria-hidden="true" />
      </button>
      <span className="v2-floating-toolbar-sep" aria-hidden="true" />
      <button
        type="button"
        className="v2-floating-tool v2-floating-tool--command"
        onClick={onFullscreen}
        title={isFullscreen ? t("canvasToolbar.exitFullscreen") : t("canvasToolbar.fullscreen")}
        aria-label={isFullscreen ? t("canvasToolbar.exitFullscreen") : t("canvasToolbar.fullscreen")}
      >
        {isFullscreen ? <Minimize2 size={15} aria-hidden="true" /> : <Maximize2 size={15} aria-hidden="true" />}
      </button>
      <button
        type="button"
        className={`v2-floating-tool v2-floating-tool--command${shortcutsOpen ? " is-active" : ""}`}
        onClick={onToggleShortcuts}
        title={t("canvasToolbar.keyboardShortcuts")}
        aria-label={t("canvasToolbar.keyboardShortcuts")}
        aria-expanded={shortcutsOpen}
      >
        <HelpCircle size={15} aria-hidden="true" />
      </button>
      {shortcutsOpen && <CanvasShortcutsPopover />}
    </div>
  );
});

function CanvasShortcutsPopover() {
  const { t } = useTranslation("showroomEditor");
  return (
    <div className="v2-canvas-shortcuts" role="dialog" aria-label={t("canvasToolbar.canvasShortcuts")}>
      <strong>{t("canvasToolbar.canvasControls")}</strong>
      <dl>
        <div><dt>{t("canvasToolbar.shortcutClick")}</dt><dd>{t("canvasToolbar.shortcutSelectProduct")}</dd></div>
        <div><dt>{t("canvasToolbar.shortcutSpaceDrag")}</dt><dd>{t("canvasToolbar.shortcutPanCamera")}</dd></div>
        <div><dt>{t("canvasToolbar.shortcutAltDrag")}</dt><dd>{t("canvasToolbar.shortcutOrbitCamera")}</dd></div>
        <div><dt>{t("canvasToolbar.shortcutMiddleDrag")}</dt><dd>{t("canvasToolbar.shortcutPanCamera")}</dd></div>
        <div><dt>{t("canvasToolbar.shortcutScroll")}</dt><dd>{t("canvasToolbar.shortcutZoom")}</dd></div>
        <div><dt>{t("canvasToolbar.shortcutF")}</dt><dd>{t("canvasToolbar.focusSelected")}</dd></div>
        <div><dt>{t("canvasToolbar.shortcutVWER")}</dt><dd>{t("canvasToolbar.shortcutVWERAction")}</dd></div>
        <div><dt>{t("canvasToolbar.shortcutCEsc")}</dt><dd>{t("canvasToolbar.shortcutCEscAction")}</dd></div>
      </dl>
    </div>
  );
}

function CanvasAssetLoadingOverlay({ errors, loaded, percent, total }) {
  const { t } = useTranslation("showroomEditor");
  const pct = Math.max(0, Math.min(100, percent));
  const totalCount = total || 0;

  let phase = t("canvasToolbar.initialisingScene");
  if (totalCount > 0 && pct === 0) phase = t("canvasToolbar.preparingAssets");
  else if (pct > 0 && pct < 100) phase = t("canvasToolbar.loading3dModels");
  else if (pct >= 100) phase = t("canvasToolbar.finalising");

  return (
    <div className="v2-canvas-asset-loading" role="status" aria-label={t("canvasToolbar.loading3dAssets")}>
      <div className="v2-cal-spinner" aria-hidden="true" />
      <div className="v2-cal-text">
        <strong>{phase}</strong>
        {totalCount > 0 && (
          <span>{t("canvasToolbar.percentReady", { pct, loaded, total: totalCount })}</span>
        )}
      </div>
      <progress
        className="v2-cal-progress"
        max="100"
        value={pct}
        aria-valuenow={pct}
        aria-valuemin="0"
        aria-valuemax="100"
      />
      {errors?.length > 0 && (
        <small className="v2-cal-error">⚠️ {t("canvasToolbar.assetsFailedToLoad", { count: errors.length })}</small>
      )}
    </div>
  );
}

const ViewGizmo = memo(function ViewGizmo({ onReset, onView }) {
  const { t } = useTranslation("showroomEditor");
  return (
    <div className="v2-view-gizmo" aria-label={t("canvasToolbar.viewOrientationControls")}>
      <button type="button" className="v2-view-gizmo-axis v2-view-gizmo-axis--y" onClick={() => onView("top")} aria-label={t("canvasToolbar.topView")}>Y</button>
      <div>
        <button type="button" className="v2-view-gizmo-axis v2-view-gizmo-axis--x" onClick={() => onView("right")} aria-label={t("canvasToolbar.rightView")}>X</button>
        <button type="button" className="v2-view-gizmo-home" onClick={onReset} aria-label={t("canvasToolbar.resetView")}>•</button>
        <button type="button" className="v2-view-gizmo-axis v2-view-gizmo-axis--z" onClick={() => onView("front")} aria-label={t("canvasToolbar.frontView")}>Z</button>
      </div>
    </div>
  );
});

const CanvasGuidance = memo(function CanvasGuidance({ empty, onBrowseAssets }) {
  const { t } = useTranslation("showroomEditor");
  if (empty) {
    return (
      <div className="v2-canvas-empty">
        <div className="v2-canvas-empty-icon"><Box size={22} /></div>
        <strong>{t("canvasToolbar.startBuildingShowroom")}</strong>
        <span>{t("canvasToolbar.addModelFromLibraryHint")}</span>
        <button type="button" className="v2-toolbar-btn v2-toolbar-btn--primary" onClick={onBrowseAssets}>
          <Plus size={14} /> {t("canvasToolbar.browseAssets")}
        </button>
      </div>
    );
  }
  return (
    <div className="v2-canvas-hint" aria-hidden="true">
      {t("canvasToolbar.dragToOrbit")} <span /> {t("canvasToolbar.scrollToZoom")} <span /> {t("canvasToolbar.clickObjectToSelect")}
    </div>
  );
});

const ScenePanel = memo(function ScenePanel({
  adminApiKey,
  assets,
  gallery,
  thumbnailAssetId,
  tab,
  onTabChange,
  placements,
  selectedPlacementId,
  onAddAsset,
  onAssetsChange,
  onClearThumbnailAsset,
  onCaptureThumbnail,
  onDuplicate,
  onRemove,
  onSelect,
  onToggleLock,
  onToggleVisible,
  navigation,
  navigationAnalysis,
  placingWaypoint,
  selectedWaypointId,
  onArmWaypointPlacement,
  onCancelWaypointPlacement,
  onSelectWaypoint,
  onHoverWaypoint,
  onRemoveWaypoint,
  getWaypointReferences,
  onEyeHeight,
  onPreviewFromSpawn,
  onRoom,
  onSetNavigationMode,
  onSetSpawnFromCamera,
  onSpawn,
  roomConfig,
  ceilingLights,
  lightingConfig,
  selectedLightId,
  onLighting,
  onAddLight,
  onSelectLight,
  onUpdateLight,
  onRemoveLight,
  onDuplicateLight,
  onAutoDistribute,
  onPlaceOnSurface,
  placingOnSurface,
}) {
  const { t } = useTranslation("showroomEditor");
  const [query, setQuery] = useState("");
  const [placementFilter, setPlacementFilter] = useState("all");
  const [assetFilter, setAssetFilter] = useState("all");
  const [assetUploadBusy, setAssetUploadBusy] = useState(false);
  const [lightboxSrc, setLightboxSrc] = useState(null);
  const normalizedQuery = query.trim().toLowerCase();
  const usedAssetIds = useMemo(() => new Set(placements.map((placement) => placement.assetId)), [placements]);
  const assetPreviewById = useMemo(() => {
    const map = new Map();
    for (const asset of assets) map.set(asset.id, asset.previewImage?.publicUrl ?? null);
    return map;
  }, [assets]);
  // Feeds ThumbnailPanel's current-selection preview lookup only (not a
  // pickable list) — must also match a pending capture's LOCAL placeholder
  // (see localCaptureRepository.js) so the preview doesn't go blank while
  // autosave is deliberately holding off on promoting it. MediaGalleryInspector
  // has its own separate READY-only imageAssets for the actual "pick an
  // existing image" library list, which correctly excludes local placeholders.
  const imageAssets = useMemo(
    () => assets.filter((asset) => asset.kind === "IMAGE" && (asset.status === "READY" || asset.status === "LOCAL")),
    [assets],
  );
  const filteredAssets = useMemo(() => {
    return assets
      .filter((asset) => {
        if (assetFilter === "model") return asset.kind === "MODEL";
        if (assetFilter === "image") return asset.kind === "IMAGE";
        if (assetFilter === "preview") return Boolean(asset.previewImage?.publicUrl);
        if (assetFilter === "no-preview") return !asset.previewImage?.publicUrl;
        if (assetFilter === "used") return usedAssetIds.has(asset.id);
        if (assetFilter === "unused") return !usedAssetIds.has(asset.id);
        return true;
      })
      .filter((asset) => `${asset.key} ${asset.metadata?.name ?? ""}`.toLowerCase().includes(normalizedQuery));
  }, [assets, normalizedQuery, assetFilter, usedAssetIds]);
  const filteredPlacements = useMemo(() => {
    return placements
      .filter((placement) => {
        if (placementFilter === "product") return Boolean(placement.linkedProductId);
        if (placementFilter === "decoration") return placement.isInteractive === false;
        if (placementFilter === "locked") return Boolean(placement.editorLocked);
        if (placementFilter === "hidden") return placement.visible === false;
        return true;
      })
      .filter((placement) =>
        `${placement.instanceLabel ?? ""} ${placement.asset?.key ?? ""}`.toLowerCase().includes(normalizedQuery),
      );
  }, [placements, normalizedQuery, placementFilter]);
  const showSearch = tab === "scene" ? placements.length > 0 : tab === "assets" ? assets.length > 0 : false;
  const resetFilters = () => {
    setQuery("");
    setPlacementFilter("all");
    setAssetFilter("all");
  };

  return (
    <div className="v2-panel">
      <div className="v2-panel-tabs" role="tablist" aria-label={t("scenePanel.editorPanels")}>
        {[
          ["scene", Box, "scenePanel.sceneTab"],
          ["assets", Plus, "scenePanel.assetsTab"],
          ["media", Image, "scenePanel.mediaTab"],
          ["waypoints", Move, "scenePanel.navigationTab"],
          ["lighting", Lightbulb, "scenePanel.lightsTab"],
        ].map(([tabId, Icon, titleKey], index) => {
          const disabled = tabId === "scene" && assetUploadBusy;
          const title = disabled ? t("scenePanel.finishOrCancelUpload") : t(titleKey);
          return (
            <button
              key={tabId}
              id={`v2-panel-tab-${tabId}`}
              type="button"
              role="tab"
              aria-controls="v2-panel-content"
              aria-selected={tab === tabId}
              aria-label={title}
              tabIndex={tab === tabId ? 0 : -1}
              className={tab === tabId ? "active" : ""}
              disabled={disabled}
              title={title}
              onClick={() => { onTabChange(tabId); resetFilters(); }}
              onKeyDown={(event) => handlePanelTabKeyDown(event, index)}
            >
              <Icon size={16} aria-hidden="true" />
            </button>
          );
        })}
      </div>
      <div id="v2-panel-content" className="v2-panel-content" role="tabpanel" aria-labelledby={`v2-panel-tab-${tab}`}>
      {tab === "lighting" ? (
        <LightingPanel
          ceilingLights={ceilingLights}
          lightingConfig={lightingConfig}
          roomConfig={roomConfig}
          selectedLightId={selectedLightId}
          onLighting={onLighting}
          onAddLight={onAddLight}
          onSelectLight={onSelectLight}
          onUpdateLight={onUpdateLight}
          onRemoveLight={onRemoveLight}
          onDuplicateLight={onDuplicateLight}
          onAutoDistribute={onAutoDistribute}
          onPlaceOnSurface={onPlaceOnSurface}
          placingOnSurface={placingOnSurface}
        />
      ) : tab === "waypoints" ? (
        <WaypointsPanel
          analysis={navigationAnalysis}
          navigation={navigation}
          roomConfig={roomConfig}
          placing={placingWaypoint}
          selectedWaypointId={selectedWaypointId}
          onArmPlacement={onArmWaypointPlacement}
          onCancelPlacement={onCancelWaypointPlacement}
          onEyeHeight={onEyeHeight}
          onSelect={onSelectWaypoint}
          onHover={onHoverWaypoint}
          onRemove={onRemoveWaypoint}
          getReferences={getWaypointReferences}
          onPreviewFromSpawn={onPreviewFromSpawn}
          onRoom={onRoom}
          onSetMode={onSetNavigationMode}
          onSetSpawnFromCamera={onSetSpawnFromCamera}
          onSpawn={onSpawn}
        />
      ) : tab === "media" ? (
        <ThumbnailPanel
          assets={imageAssets}
          gallery={gallery}
          thumbnailAssetId={thumbnailAssetId}
          onClearThumbnailAsset={onClearThumbnailAsset}
          onCaptureThumbnail={onCaptureThumbnail}
        />
      ) : tab === "scene" ? (
        <div className="v2-outliner">
          <button
            type="button"
            className={`v2-tree-root${selectedPlacementId == null ? " selected" : ""}`}
            onClick={() => onSelect(null)}
          >
            <Box size={15} />
            <span>
              <strong>{t("scenePanel.showroom")}</strong>
              <small>{t("scenePanel.generalSettings")}</small>
            </span>
          </button>
          <div className="v2-tree-heading"><span>{t("scenePanel.placementsCount", { count: placements.length })}</span></div>
          {showSearch && (
            <div className="v2-panel-search-row">
              <label className="v2-panel-search">
                <Search size={13} aria-hidden="true" />
                <input
                  type="search"
                  name="placement-search"
                  aria-label={t("scenePanel.searchPlacements")}
                  placeholder={t("scenePanel.searchPlacementsPlaceholder")}
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </label>
              <select
                className="v2-panel-filter"
                name="placement-filter"
                aria-label={t("scenePanel.filterPlacements")}
                value={placementFilter}
                onChange={(event) => setPlacementFilter(event.target.value)}
              >
                <option value="all">{t("scenePanel.all")}</option>
                <option value="product">{t("scenePanel.products")}</option>
                <option value="decoration">{t("scenePanel.decorations")}</option>
                <option value="locked">{t("scenePanel.locked")}</option>
                <option value="hidden">{t("scenePanel.hidden")}</option>
              </select>
            </div>
          )}
          {filteredPlacements.map((placement) => {
            const placementPreviewUrl = assetPreviewById.get(placement.assetId) ?? null;
            return (
            <div key={placement.id} className={`v2-tree-row${selectedPlacementId === placement.id ? " selected" : ""}${placement.editorLocked ? " v2-tree-row--locked" : ""}`}>
              <span className="v2-tree-select-group">
                <button
                  type="button"
                  className="v2-tree-thumb-btn"
                  disabled={!placementPreviewUrl}
                  onClick={() => setLightboxSrc(placementPreviewUrl)}
                  aria-label={t("mediaPanel.viewLarge")}
                >
                  <AssetPreviewThumb url={placementPreviewUrl} />
                </button>
                <button type="button" className="v2-tree-select" onClick={() => onSelect(placement.id)}>
                  <span className="v2-tree-select-info">
                    <span className="v2-tree-label" title={placement.instanceLabel || placement.asset?.key}>
                      {placement.instanceLabel || placement.asset?.key}
                    </span>
                    <span className="v2-tree-meta">
                      {placement.asset?.kind === "IMAGE"
                        ? <span className="v2-placement-badge v2-placement-badge--background"><Image size={10} /> {t("scenePanel.image")}</span>
                        : placement.isInteractive === false
                        ? <span className="v2-placement-badge v2-placement-badge--background"><Image size={10} /> {t("scenePanel.decoration")}</span>
                        : <span className={`v2-placement-badge ${placement.linkedProductId ? "v2-placement-badge--interactive" : "v2-placement-badge--warn"}`}><Package size={10} /> {placement.linkedProductId ? t("scenePanel.product") : t("scenePanel.noProduct")}</span>}
                      {placement.editorLocked && <span className="v2-placement-badge v2-placement-badge--lock"><Lock size={10} /> {t("scenePanel.lockedBadge")}</span>}
                    </span>
                  </span>
                </button>
              </span>
              <button
                type="button"
                aria-label={placement.visible === false ? t("scenePanel.showPlacement") : t("scenePanel.hidePlacement")}
                title={placement.visible === false ? t("scenePanel.hiddenFromVisitors") : t("scenePanel.visibleToVisitors")}
                onClick={() => onToggleVisible(placement.id, placement.visible === false)}
              >
                {placement.visible === false ? <EyeOff size={13} /> : <Eye size={13} />}
              </button>
              <button
                type="button"
                aria-label={placement.editorLocked ? t("scenePanel.unlockPlacement") : t("scenePanel.lockPlacement")}
                title={placement.editorLocked ? t("scenePanel.unlockPlacement") : t("scenePanel.lockPlacement")}
                onClick={() => onToggleLock(placement.id, !placement.editorLocked)}
              >
                {placement.editorLocked ? <Lock size={13} /> : <Unlock size={13} />}
              </button>
              <PlacementActionMenu
                placementLabel={placement.instanceLabel || placement.asset?.key || t("scenePanel.placementFallback")}
                onDuplicate={() => onDuplicate(placement.id)}
                onRemove={() => onRemove(placement.id)}
              />
            </div>
            );
          })}
          {placements.length === 0 && (
            <div className="v2-panel-empty">
              <Box size={20} />
              <strong>{t("scenePanel.noPlacementsYet")}</strong>
              <span>{t("scenePanel.addAssetHint")}</span>
              <button type="button" className="v2-toolbar-btn" onClick={() => onTabChange("assets")}>
                <Plus size={13} /> {t("canvasToolbar.browseAssets")}
              </button>
            </div>
          )}
          {placements.length > 0 && filteredPlacements.length === 0 && (
            <p className="v2-panel-msg">
              {query ? t("scenePanel.noPlacementsMatchQuery", { query }) : t("scenePanel.noPlacementsMatchFilter")}
            </p>
          )}
        </div>
      ) : (
        <>
          <ShowroomAssetUpload
            adminApiKey={adminApiKey}
            onBusyChange={setAssetUploadBusy}
            onUploaded={(asset) => {
              onAssetsChange((current) => upsertAsset(current, asset));
              onAddAsset(asset);
              onTabChange("scene");
            }}
          />
          {showSearch && (
            <div className="v2-panel-search-row">
              <label className="v2-panel-search">
                <Search size={13} aria-hidden="true" />
                <input
                  type="search"
                  name="asset-search"
                  aria-label={t("scenePanel.searchAssets")}
                  placeholder={t("scenePanel.searchAssetsPlaceholder")}
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </label>
              <select
                className="v2-panel-filter"
                name="asset-filter"
                aria-label={t("scenePanel.filterAssets")}
                value={assetFilter}
                onChange={(event) => setAssetFilter(event.target.value)}
              >
                <option value="all">{t("scenePanel.all")}</option>
                <option value="model">{t("scenePanel.model")}</option>
                <option value="image">{t("scenePanel.image")}</option>
                <option value="used">{t("scenePanel.usedInScene")}</option>
                <option value="unused">{t("scenePanel.notUsed")}</option>
                <option value="preview">{t("scenePanel.withPreview")}</option>
                <option value="no-preview">{t("scenePanel.noPreview")}</option>
              </select>
            </div>
          )}
          <ul className="v2-product-list">
            {filteredAssets.map((asset) => (
              <li key={asset.id} className="v2-library-item">
                <button
                  type="button"
                  className="v2-tree-thumb-btn"
                  disabled={!assetPreviewById.get(asset.id)}
                  onClick={() => setLightboxSrc(assetPreviewById.get(asset.id) ?? null)}
                  aria-label={t("mediaPanel.viewLarge")}
                >
                  <AssetPreviewThumb url={assetPreviewById.get(asset.id) ?? null} />
                </button>
                <div className="v2-library-meta">
                  <strong title={asset.metadata?.name || asset.key}>{asset.metadata?.name || asset.key?.split("/").at(-1)}</strong>
                  <span className="v2-library-badges">
                    <span className="v2-placement-badge v2-placement-badge--background">
                      {asset.kind === "IMAGE" ? <Image size={10} /> : <Box size={10} />} {asset.kind === "IMAGE" ? t("scenePanel.image") : t("scenePanel.model")}
                    </span>
                    <span className={`v2-placement-badge ${asset.status === "READY" ? "v2-placement-badge--interactive" : "v2-placement-badge--warn"}`}>
                      {asset.status}
                    </span>
                  </span>
                </div>
                <button
                  type="button"
                  className="v2-toolbar-btn v2-toolbar-btn--primary"
                  onClick={() => { onAddAsset(asset); onTabChange("scene"); }}
                  aria-label={asset.kind === "IMAGE" ? t("scenePanel.addImage") : t("scenePanel.add")}
                  title={asset.kind === "IMAGE" ? t("scenePanel.addImage") : t("scenePanel.add")}
                >
                  {asset.kind === "IMAGE" ? <ImagePlus size={14} /> : <Plus size={14} />}
                </button>
              </li>
            ))}
            {assets.length > 0 && filteredAssets.length === 0 && (
              <li key="asset-empty-filtered" className="v2-panel-msg">
                {query ? t("scenePanel.noAssetsMatchQuery", { query }) : t("scenePanel.noAssetsMatchFilter")}
              </li>
            )}
            {assets.length === 0 && <li key="asset-empty-all" className="v2-panel-msg">{t("scenePanel.noReadyAssetsFound")}</li>}
          </ul>
        </>
      )}
      </div>
      <ImageLightbox src={lightboxSrc} onClose={() => setLightboxSrc(null)} />
    </div>
  );
});

function ThumbnailPanel({ assets, gallery, thumbnailAssetId, onClearThumbnailAsset, onCaptureThumbnail }) {
  const { t } = useTranslation("showroomEditor");
  const [lightboxSrc, setLightboxSrc] = useState(null);
  const galleryItems = useMemo(() => normalizeGallery(gallery), [gallery]);
  const selectedAsset = assets.find((asset) => asset.id === thumbnailAssetId) ?? null;
  const selectedGalleryItem = galleryItems.find((item) => item.assetId === thumbnailAssetId) ?? null;
  const selectedPreviewUrl = selectedAsset?.publicUrl ?? selectedGalleryItem?.url ?? null;

  return (
    <div className="v2-media-panel">
      <section className="v2-thumbnail-panel">
        <div className="v2-thumbnail-panel__head">
          <div>
            <strong>{t("mediaPanel.thumbnailTitle")}</strong>
            {!thumbnailAssetId && <small>{t("thumbnailPanel.empty")}</small>}
          </div>
        </div>
        <button
          type="button"
          className={`v2-thumbnail-panel__preview${selectedPreviewUrl ? " is-clickable" : " is-empty"}`}
          disabled={!selectedPreviewUrl}
          onClick={() => setLightboxSrc(selectedPreviewUrl)}
          aria-label={selectedPreviewUrl ? t("mediaPanel.viewLarge") : undefined}
        >
          {selectedPreviewUrl ? <img src={selectedPreviewUrl} alt="" /> : <Image size={18} />}
          {!selectedPreviewUrl && <span>{t("thumbnailPanel.previewFallback")}</span>}
        </button>
        <div className="v2-thumbnail-panel__actions">
          <button type="button" className="v2-toolbar-btn" onClick={onCaptureThumbnail}>
            <Camera size={13} /> {t("thumbnailPanel.capture")}
          </button>
          <button type="button" className="v2-toolbar-btn v2-toolbar-btn--danger" disabled={!thumbnailAssetId} onClick={onClearThumbnailAsset}>
            <Trash2 size={13} /> {t("thumbnailPanel.clear")}
          </button>
        </div>
      </section>
      <div className="v2-media-hint" role="note">
        <Image size={14} />
        <span>{t("mediaPanel.libraryMovedHint")}</span>
      </div>
      <ImageLightbox src={lightboxSrc} onClose={() => setLightboxSrc(null)} />
    </div>
  );
}

function MediaLibrarySection({
  adminApiKey,
  assets,
  thumbnailAssetId,
  galleryAssetIds,
  onAddGalleryImage,
  onSetThumbnailAsset,
  onAssetsChange,
  onSelectMediaAsset,
  onPreview,
}) {
  const { t } = useTranslation("showroomEditor");
  const [query, setQuery] = useState("");
  const [unusedOnly, setUnusedOnly] = useState(false);
  const normalizedQuery = query.trim().toLowerCase();
  const filteredAssets = useMemo(() => {
    return assets
      // Gallery members stay in the list (they render a "View in gallery"
      // action that re-selects the existing row) so adding an image is not a
      // dead end. A pure thumbnail pick that is NOT also in the gallery is
      // still hidden — it already shows with its own badge in the panel above.
      .filter((asset) => galleryAssetIds.has(asset.id) || asset.id !== thumbnailAssetId)
      .filter((asset) => !unusedOnly || (asset.referencedBy?.length ?? 0) === 0)
      .filter((asset) =>
        `${asset.metadata?.name ?? ""} ${asset.key ?? ""}`.toLowerCase().includes(normalizedQuery),
      );
  }, [assets, normalizedQuery, thumbnailAssetId, galleryAssetIds, unusedOnly]);

  return (
    <section className="v2-media-section">
      <div className="v2-media-section__head">
        <div>
          <strong>{t("mediaPanel.libraryTitle")}</strong>
          <small>{t("mediaPanel.libraryHint")}</small>
        </div>
      </div>
      <ShowroomAssetUpload
        adminApiKey={adminApiKey}
        allowedKinds={["IMAGE"]}
        onBusyChange={() => {}}
        onUploaded={(asset) => {
          onAssetsChange((current) => upsertAsset(current, asset));
          onAddGalleryImage(asset);
        }}
      />
      <label className="v2-panel-search">
        <Search size={13} aria-hidden="true" />
        <input
          type="search"
          aria-label={t("mediaPanel.searchImages")}
          placeholder={t("mediaPanel.searchImagesPlaceholder")}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      <label className="v2-toggle v2-toggle--compact">
        <input type="checkbox" checked={unusedOnly} onChange={(event) => setUnusedOnly(event.target.checked)} />
        <span>{t("mediaPanel.unusedOnly")}</span>
      </label>
      <div className="v2-media-library v2-media-library--compact" role="list" aria-label={t("thumbnailPanel.library")}>
        {filteredAssets.map((asset) => {
          // "used elsewhere" means referenced by some OTHER showroom, product,
          // environment, etc. anywhere in the org (this showroom's own gallery
          // membership is surfaced via the "View in gallery" action instead).
          const usedElsewhere = (asset.referencedBy?.length ?? 0) > 0;
          const inGallery = galleryAssetIds.has(asset.id);
          return (
            <div className="v2-media-library__item" role="listitem" key={asset.id}>
              <button
                type="button"
                className="v2-media-library__thumb"
                disabled={!asset.publicUrl}
                onClick={() => onPreview(asset.publicUrl)}
                aria-label={t("mediaPanel.viewLarge")}
              >
                <AssetPreviewThumb url={asset.publicUrl ?? null} />
              </button>
              <span className="v2-media-library__title" title={asset.metadata?.name || asset.key}>
                {prettyAssetTitle(asset) || asset.id}
              </span>
              <span className="v2-media-library__status">
                {usedElsewhere ? t("mediaPanel.usedElsewhere") : t("mediaPanel.unused")}
              </span>
              <div className="v2-media-library__actions">
                {inGallery ? (
                  <button
                    type="button"
                    className="v2-toolbar-btn"
                    title={t("mediaPanel.viewInGallery")}
                    aria-label={t("mediaPanel.viewInGallery")}
                    onClick={() => onSelectMediaAsset(asset.id)}
                  >
                    <Eye size={13} />
                  </button>
                ) : (
                  <button
                    type="button"
                    className="v2-toolbar-btn"
                    title={t("mediaPanel.addToGallery")}
                    aria-label={t("mediaPanel.addToGallery")}
                    onClick={() => {
                      onAddGalleryImage(asset);
                      onSelectMediaAsset(asset.id);
                    }}
                  >
                    <ImagePlus size={13} />
                  </button>
                )}
                <button
                  type="button"
                  className="v2-toolbar-btn"
                  title={t("mediaPanel.useAsThumbnail")}
                  aria-label={t("mediaPanel.useAsThumbnail")}
                  onClick={() => onSetThumbnailAsset(asset.id)}
                >
                  <Star size={13} />
                </button>
              </div>
            </div>
          );
        })}
        {assets.length > 0 && filteredAssets.length === 0 && (
          <p className="v2-panel-msg">{t("scenePanel.noAssetsMatchQuery", { query })}</p>
        )}
        {assets.length === 0 && <p className="v2-panel-msg">{t("thumbnailPanel.noImages")}</p>}
      </div>
    </section>
  );
}

function GalleryItemEditModal({ item, onChange, onClose }) {
  const { t } = useTranslation("showroomEditor");
  const titleInputRef = useRef(null);

  useEffect(() => {
    titleInputRef.current?.focus();
    function handleKeyDown(event) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return (
    <div className="v2-gallery-edit-overlay" onClick={onClose}>
      <div
        className="v2-gallery-edit-modal"
        role="dialog"
        aria-modal="true"
        aria-label={t("mediaPanel.editItemTitle")}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="v2-gallery-edit-modal__head">
          {item.url ? (
            <img className="v2-gallery-edit-modal__thumb" src={item.url} alt="" />
          ) : (
            <span className="v2-gallery-edit-modal__thumb v2-gallery-edit-modal__thumb--empty"><Image size={14} /></span>
          )}
          <strong className="v2-gallery-edit-modal__title">{t("mediaPanel.editItemTitle")}</strong>
          <button type="button" className="v2-toolbar-btn v2-gallery-edit-modal__close" onClick={onClose} aria-label={t("mediaPanel.closeEditor")}>
            <X size={14} />
          </button>
        </div>
        <div className="v2-media-gallery-item__fields">
          <label>
            <span>{t("mediaPanel.titleLabel")}</span>
            <input
              ref={titleInputRef}
              value={displayGalleryTitle(item)}
              onChange={(event) => onChange({ title: event.target.value })}
              placeholder={t("mediaPanel.titlePlaceholder")}
            />
          </label>
          <label>
            <span>{t("mediaPanel.descriptionLabel")}</span>
            <textarea
              rows={3}
              value={item.description}
              onChange={(event) => onChange({ description: event.target.value })}
              placeholder={t("mediaPanel.descriptionPlaceholder")}
            />
          </label>
          <label>
            <span>{t("mediaPanel.altTextLabel")}</span>
            <input
              value={item.altText}
              onChange={(event) => onChange({ altText: event.target.value })}
              placeholder={t("mediaPanel.altTextPlaceholder")}
            />
          </label>
        </div>
      </div>
    </div>
  );
}

function ImageLightbox({ src, onClose }) {
  useEffect(() => {
    if (!src) return undefined;
    function handleKeyDown(event) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [src, onClose]);

  if (!src) return null;
  return (
    <div className="v2-lightbox" role="dialog" aria-modal="true" onClick={onClose}>
      <img src={src} alt="" onClick={(event) => event.stopPropagation()} />
    </div>
  );
}

function MediaGalleryInspector({
  adminApiKey,
  assets,
  gallery,
  thumbnailAssetId,
  selectedAssetId,
  onAddGalleryImage,
  onAssetsChange,
  onCaptureGalleryImage,
  onRemoveGalleryImage,
  onReorderGalleryImage,
  onSelectMediaAsset,
  onSetDefaultGalleryImage,
  onSetThumbnailAsset,
  onUpdateGalleryImage,
}) {
  const { t } = useTranslation("showroomEditor");
  const galleryItems = useMemo(() => normalizeGallery(gallery), [gallery]);
  const itemRefs = useRef(new Map());
  const [editingItemId, setEditingItemId] = useState(null);
  const [lightboxSrc, setLightboxSrc] = useState(null);
  const editingItem = galleryItems.find((item) => item.id === editingItemId) ?? null;
  const imageAssets = useMemo(
    () => assets.filter((asset) => asset.kind === "IMAGE" && asset.status === "READY"),
    [assets],
  );
  const galleryAssetIds = useMemo(
    () => new Set(galleryItems.map((item) => item.assetId).filter(Boolean)),
    [galleryItems],
  );

  useEffect(() => {
    if (!selectedAssetId) return;
    itemRefs.current.get(selectedAssetId)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [selectedAssetId, galleryItems]);

  return (
    <div className="v2-panel v2-media-editor-scroll">
      <div className="v2-inspector-heading-row">
        <div>
          <h2 className="v2-inspector-title">{t("mediaPanel.galleryTitle")}</h2>
          <div className="v2-inspector-heading-row__meta">
            <p>{t("mediaPanel.galleryCount", { count: galleryItems.length })}</p>
            <button type="button" className="v2-toolbar-btn" onClick={onCaptureGalleryImage}>
              <Camera size={13} /> {t("mediaPanel.captureImage")}
            </button>
          </div>
        </div>
      </div>
      {galleryItems.length === 0 ? (
        <div className="v2-panel-empty v2-media-gallery-empty">
          <Image size={20} />
          <strong>{t("mediaPanel.emptyGalleryTitle")}</strong>
          <span>{t("mediaPanel.emptyGalleryHint")}</span>
        </div>
      ) : (
        <ol className="v2-media-gallery-list v2-media-gallery-list--compact">
          {galleryItems.map((item, index) => {
            const isThumbnail = item.assetId && item.assetId === thumbnailAssetId;
            const isSelected = item.assetId && item.assetId === selectedAssetId;
            return (
              <li
                key={item.id}
                ref={(el) => {
                  if (!item.assetId) return;
                  if (el) itemRefs.current.set(item.assetId, el);
                  else itemRefs.current.delete(item.assetId);
                }}
                className={`v2-media-gallery-row${isThumbnail ? " is-thumbnail" : ""}${isSelected ? " is-selected" : ""}`}
              >
                <button
                  type="button"
                  className="v2-media-gallery-row__thumb"
                  disabled={!item.url}
                  onClick={() => setLightboxSrc(item.url)}
                  aria-label={t("mediaPanel.viewLarge")}
                >
                  {item.url ? <img src={item.url} alt="" loading="lazy" /> : <Image size={14} />}
                </button>
                <span className="v2-media-gallery-row__title" title={displayGalleryTitle(item)}>
                  {displayGalleryTitle(item)}
                </span>
                {isThumbnail && (
                  <span className="v2-media-gallery-row__badge" title={t("mediaPanel.thumbnailBadge")}>
                    <Star size={10} />
                  </span>
                )}
                <div className="v2-media-gallery-row__actions" aria-label={t("mediaPanel.galleryItemActions")}>
                  <button type="button" className="v2-toolbar-btn" disabled={index === 0} onClick={() => onReorderGalleryImage(index, index - 1)} aria-label={t("mediaPanel.moveUp")} title={t("mediaPanel.moveUp")}>
                    <ArrowUp size={12} />
                  </button>
                  <button type="button" className="v2-toolbar-btn" disabled={index === galleryItems.length - 1} onClick={() => onReorderGalleryImage(index, index + 1)} aria-label={t("mediaPanel.moveDown")} title={t("mediaPanel.moveDown")}>
                    <ArrowDown size={12} />
                  </button>
                  <button type="button" className="v2-toolbar-btn" disabled={!item.assetId || isThumbnail} onClick={() => onSetDefaultGalleryImage(item.id)} aria-label={t("mediaPanel.setThumbnail")} title={t("mediaPanel.setThumbnail")}>
                    <Star size={12} />
                  </button>
                  <button type="button" className="v2-toolbar-btn" onClick={() => setEditingItemId(item.id)} aria-label={t("mediaPanel.editItem")} title={t("mediaPanel.editItem")}>
                    <Pencil size={12} />
                  </button>
                  <button type="button" className="v2-toolbar-btn v2-toolbar-btn--danger" onClick={() => onRemoveGalleryImage(item.id)} aria-label={t("scenePanel.remove")} title={t("scenePanel.remove")}>
                    <Trash2 size={12} />
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      )}

      <MediaLibrarySection
        adminApiKey={adminApiKey}
        assets={imageAssets}
        thumbnailAssetId={thumbnailAssetId}
        galleryAssetIds={galleryAssetIds}
        onAddGalleryImage={onAddGalleryImage}
        onSetThumbnailAsset={onSetThumbnailAsset}
        onAssetsChange={onAssetsChange}
        onSelectMediaAsset={onSelectMediaAsset}
        onPreview={setLightboxSrc}
      />

      {editingItem && (
        <GalleryItemEditModal
          item={editingItem}
          onChange={(patch) => onUpdateGalleryImage(editingItem.id, patch)}
          onClose={() => setEditingItemId(null)}
        />
      )}
      <ImageLightbox src={lightboxSrc} onClose={() => setLightboxSrc(null)} />
    </div>
  );
}

function AssetPreviewThumb({ url }) {
  const { t } = useTranslation("showroomEditor");
  const [failedUrl, setFailedUrl] = useState(null);
  if (!url || failedUrl === url) {
    return (
      <span className="v2-tree-thumb v2-tree-thumb--empty" role="img" aria-label={t("mediaPanel.previewUnavailable")} title={t("mediaPanel.previewUnavailable")}>
        <Image size={14} />
      </span>
    );
  }
  return <img className="v2-tree-thumb" src={url} alt="" loading="lazy" onError={() => setFailedUrl(url)} />;
}

function PlacementActionMenu({ placementLabel, onDuplicate, onRemove }) {
  const { t } = useTranslation("showroomEditor");
  const [open, setOpen] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const rootRef = useRef(null);
  const triggerRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    function closeOnOutside(event) {
      if (!rootRef.current?.contains(event.target)) setOpen(false);
    }
    function closeOnEscape(event) {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    }
    document.addEventListener("pointerdown", closeOnOutside);
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutside);
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  function run(action) {
    setOpen(false);
    action();
  }

  return (
    <div className="v2-row-menu" ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        aria-label={t("scenePanel.moreActionsFor", { label: placementLabel })}
        aria-expanded={open}
        aria-haspopup="menu"
        title={t("scenePanel.moreActions")}
        onClick={() => setOpen((value) => !value)}
      >
        <Ellipsis size={15} />
      </button>
      {open && (
        <div className="v2-row-menu-popover" role="menu">
          <button type="button" role="menuitem" onClick={() => run(onDuplicate)}>
            <Copy size={13} /> {t("scenePanel.duplicate")}
          </button>
          <button type="button" role="menuitem" className="danger" onClick={() => { setOpen(false); setConfirmRemove(true); }}>
            <Trash2 size={13} /> {t("scenePanel.remove")}
          </button>
        </div>
      )}
      {confirmRemove && (
        <ConfirmDialog
          title={t("scenePanel.removePlacementTitle")}
          description={t("scenePanel.removePlacementDescription", { label: placementLabel })}
          confirmLabel={t("scenePanel.remove")}
          confirmVariant="danger"
          onConfirm={() => { setConfirmRemove(false); onRemove(); }}
          onCancel={() => setConfirmRemove(false)}
        />
      )}
    </div>
  );
}

const UPLOAD_KIND_RULES = {
  MODEL: { extensions: [".glb", ".gltf"], accept: ".glb,.gltf", labelKey: "assetUpload.modelKind", typesLabelKey: "assetUpload.modelTypesLabel", dropSubKey: "assetUpload.modelDropSub" },
  IMAGE: { extensions: [".png", ".jpg", ".jpeg", ".webp"], accept: ".png,.jpg,.jpeg,.webp", labelKey: "assetUpload.imageKind", typesLabelKey: "assetUpload.imageTypesLabel", dropSubKey: "assetUpload.imageDropSub" },
};

// With no kind toggle in the UI, the kind is inferred from the file's own
// extension once one is picked/dropped — extensions never overlap between
// MODEL and IMAGE, so this is unambiguous.
function detectKindFromFilename(filename, allowedKinds) {
  const extension = fileExtension(filename);
  return allowedKinds.find((candidate) => UPLOAD_KIND_RULES[candidate].extensions.includes(extension)) ?? null;
}

function ShowroomAssetUpload({ adminApiKey, allowedKinds = ["MODEL", "IMAGE"], onBusyChange, onUploaded }) {
  const { t } = useTranslation("showroomEditor");
  const inputRef = useRef(null);
  const controllerRef = useRef(null);
  const pendingAssetIdRef = useRef(null);
  const isMultiKind = allowedKinds.length > 1;
  const [kind, setKind] = useState(isMultiKind ? null : allowedKinds[0] ?? "IMAGE");
  const [capabilities, setCapabilities] = useState(null);
  const [dragging, setDragging] = useState(false);
  const [upload, setUpload] = useState({
    file: null,
    phase: "idle",
    progress: 0,
    asset: null,
    error: null,
  });
  const kindRules = kind ? UPLOAD_KIND_RULES[kind] : null;
  const combinedAccept = allowedKinds.map((candidate) => UPLOAD_KIND_RULES[candidate].accept).join(",");

  useEffect(() => {
    const controller = new AbortController();
    loadUploadCapabilities(adminApiKey, { signal: controller.signal })
      .then(setCapabilities)
      .catch((error) => {
        if (error.name !== "AbortError") setUpload((current) => ({ ...current, error }));
      });
    return () => controller.abort();
  }, [adminApiKey]);

  const busy = ["creating", "uploading", "validating"].includes(upload.phase);

  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);

  // Guards against an upload left in-flight on the server (asset created,
  // file never finished) if this panel unmounts mid-upload, e.g. the user
  // switches tabs or closes the editor before the upload settles.
  useEffect(() => {
    return () => {
      controllerRef.current?.abort();
      const pendingAssetId = pendingAssetIdRef.current;
      if (pendingAssetId) {
        cancelUpload(pendingAssetId, adminApiKey).catch(() => {});
      }
    };
  }, [adminApiKey]);

  const uploadUnavailable = Boolean(capabilities && !capabilities.directUpload);
  const dropzoneDisabled = busy || uploadUnavailable;
  const extension = upload.file ? fileExtension(upload.file.name) : "";
  const invalidType = Boolean(upload.file && !kindRules.extensions.includes(extension));
  const tooLarge = Boolean(
    upload.file &&
    capabilities?.maxBytesByKind?.[kind] &&
    upload.file.size > capabilities.maxBytesByKind[kind],
  );

  function selectFile(file) {
    if (!file) return;
    if (isMultiKind) setKind(detectKindFromFilename(file.name, allowedKinds) ?? allowedKinds[0]);
    setUpload({ file, phase: "idle", progress: 0, asset: null, error: null });
  }

  async function startUpload() {
    if (!upload.file || invalidType || tooLarge || busy || !capabilities?.directUpload) return;
    const file = upload.file;
    const extension = fileExtension(file.name);
    const key = buildAssetStorageKey(kind, file.name);
    const controller = new AbortController();
    controllerRef.current = controller;

    setUpload((current) => ({ ...current, phase: "creating", progress: 0, asset: null, error: null }));
    try {
      const prepared = await createUpload({
        key,
        kind,
        filename: file.name,
        declaredSizeBytes: file.size,
        declaredContentType: resolveContentType(file, extension),
        name: file.name.slice(0, -extension.length) || (kind === "IMAGE" ? "Image" : "Model"),
      }, adminApiKey);
      pendingAssetIdRef.current = prepared.asset.id;
      setUpload((current) => ({ ...current, phase: "uploading", asset: prepared.asset }));
      await uploadAssetFile(prepared.upload, file, {
        signal: controller.signal,
        onProgress: (progress) => setUpload((current) => ({ ...current, progress })),
      });
      setUpload((current) => ({ ...current, phase: "validating", progress: 100 }));
      const completed = await completeUpload(prepared.asset.id, adminApiKey);
      pendingAssetIdRef.current = null;
      if (completed.status !== "READY") {
        setUpload((current) => ({ ...current, phase: "invalid", asset: completed }));
        return;
      }
      setUpload({ file: null, phase: "ready", progress: 100, asset: completed, error: null });
      onUploaded(completed);
    } catch (error) {
      if (error.name !== "AbortError") {
        setUpload((current) => ({ ...current, phase: "failed", error }));
      }
    } finally {
      controllerRef.current = null;
    }
  }

  async function cancel() {
    controllerRef.current?.abort();
    const assetId = upload.asset?.id;
    if (!assetId) {
      pendingAssetIdRef.current = null;
      setUpload({ file: null, phase: "cancelled", progress: 0, asset: null, error: null });
      return;
    }
    try {
      const asset = await cancelUpload(assetId, adminApiKey);
      pendingAssetIdRef.current = null;
      setUpload({ file: null, phase: "cancelled", progress: 0, asset, error: null });
    } catch (error) {
      setUpload((current) => ({ ...current, phase: "failed", error }));
    }
  }

  return (
    <section
      className="v2-inline-upload"
      aria-label={kindRules ? t("assetUpload.uploadLocalKind", { kind: t(kindRules.labelKey) }) : t("assetUpload.uploadLocalAny")}
    >
      <div
        className={`v2-dropzone${dragging ? " v2-dropzone--over" : ""}${dropzoneDisabled ? " v2-dropzone--disabled" : ""}`}
        role="button"
        tabIndex={dropzoneDisabled ? -1 : 0}
        aria-disabled={dropzoneDisabled}
        onClick={() => !dropzoneDisabled && inputRef.current?.click()}
        onKeyDown={(event) => {
          if (!dropzoneDisabled && (event.key === "Enter" || event.key === " ")) inputRef.current?.click();
        }}
        onDragOver={(event) => { event.preventDefault(); if (!dropzoneDisabled) setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          if (!dropzoneDisabled) selectFile(event.dataTransfer.files?.[0]);
        }}
      >
        <Upload size={20} />
        <strong>
          {upload.file
            ? upload.file.name
            : kindRules
            ? t("assetUpload.dropLocalKind", { kind: t(kindRules.labelKey) })
            : t("assetUpload.dropLocalAny")}
        </strong>
        <span className="v2-dropzone-sub">{kindRules ? t(kindRules.dropSubKey) : t("assetUpload.combinedTypesSub")}</span>
        <input
          ref={inputRef}
          hidden
          type="file"
          accept={kindRules ? kindRules.accept : combinedAccept}
          disabled={dropzoneDisabled}
          onChange={(event) => {
            selectFile(event.target.files?.[0]);
            event.target.value = "";
          }}
        />
      </div>
      {uploadUnavailable && (
        <div className="v2-upload-unavailable">
          <span>{t("assetUpload.directUploadUnavailable", { provider: capabilities.provider })}</span>
          <a className="v2-toolbar-btn" href="/admin/assets/upload" target="_blank" rel="noreferrer">
            {t("assetUpload.openAssetUpload")}
          </a>
        </div>
      )}
      {invalidType && (
        <p className="v2-panel-msg v2-panel-msg--error">
          {t("assetUpload.chooseFileType", { types: kindRules ? t(kindRules.typesLabelKey) : t("assetUpload.combinedTypesLabel") })}
        </p>
      )}
      {tooLarge && <p className="v2-panel-msg v2-panel-msg--error">{t("assetUpload.exceedsSizeLimit", { kind: kind === "IMAGE" ? t("scenePanel.image").toLowerCase() : t("scenePanel.model").toLowerCase() })}</p>}
      {upload.error && <AdminError error={upload.error} />}
      {busy && <progress max="100" value={upload.progress} />}
      {upload.file && (
        <div className="v2-inline-upload-actions">
          <button type="button" className="v2-toolbar-btn" disabled={invalidType || tooLarge || busy || !capabilities?.directUpload} onClick={startUpload}>
            {busy ? `${upload.phase}…` : kind === "IMAGE" ? t("assetUpload.uploadImage") : t("assetUpload.uploadAndAdd")}
          </button>
          <button type="button" className="v2-toolbar-btn" onClick={busy ? cancel : () => setUpload({ file: null, phase: "idle", progress: 0, asset: null, error: null })}>
            {busy ? t("assetUpload.cancel") : t("assetUpload.clear")}
          </button>
        </div>
      )}
      {upload.phase === "invalid" && (
        <div className="v2-upload-unavailable v2-panel-msg--error">
          <span>
            {upload.asset?.validationErrors?.length
              ? t("assetUpload.validationFailed", { messages: upload.asset.validationErrors.map((item) => item.message).join("; ") })
              : t("assetUpload.uploadCompletedValidationFailed")}
          </span>
          {upload.asset?.id && (
            <a
              className="v2-toolbar-btn"
              href={`/admin/assets/${encodeURIComponent(upload.asset.id)}/edit`}
              target="_blank"
              rel="noreferrer"
            >
              {t("assetUpload.openAsset")}
            </a>
          )}
        </div>
      )}
    </section>
  );
}

const Inspector = memo(function Inspector({
  config,
  light,
  placement,
  waypoint,
  linkedProducts,
  productsLoading,
  checklist,
  checklistLoading,
  environments = [],
  onConfig,
  onEnvironment,
  onRoom,
  onUpdateCeilingLight,
  onRemoveCeilingLight,
  onAttachLightToCeiling,
  onCenterLightInView,
  onAimLightAtSelectedProduct,
  onPlacement,
  onWaypoint,
  onSetEntryWaypoint,
  onConnectWaypoints,
  onDisconnectWaypoints,
  onRemoveWaypoint,
  getWaypointReferences,
  onSelectWaypoint,
  onPreviewFromWaypoint,
  onSetWaypointFacingFromCamera,
  onUnlockPlacement,
  onPlaceOnFloor,
  onCreateProduct,
  onRefreshProducts,
  canPlaceOnFloor,
  canAimLightAtSelectedProduct,
  autoBounds,
}) {
  const { t } = useTranslation("showroomEditor");
  const [openSections, setOpenSections] = useState({
    identity: true,
    product: true,
    transform: true,
  });

  function toggleSection(id) {
    setOpenSections((current) => ({ ...current, [id]: !current[id] }));
  }

  const roomSummary = config.spaceType === "BOUNDED_ROOM"
    ? t("inspector.boundedRoomSummary", { width: config.roomConfig?.width ?? 12, depth: config.roomConfig?.depth ?? 12, height: config.roomConfig?.height ?? 4 })
    : t("inspector.infiniteStudioSummary", { radius: config.roomConfig?.visitorRadius ?? 50 });
  const placementLocked = Boolean(placement?.editorLocked);
  const placementRole = resolvePlacementRoleState(placement, { locked: placementLocked });
  const isImagePlacement = placementRole.isImagePlacement;
  const roleSummary = t(`inspector.role.${placementRole.summaryKey}`);
  const navigation = normalizeNavigationConfig(config.roomConfig?.navigation);
  const environmentConfig = config.environmentConfig ?? {};
  const selectedEnvironment = environments.find((environment) => environment.id === environmentConfig.id) ?? null;
  const environmentSummary = environmentConfig.id
    ? selectedEnvironment?.name ?? t("inspector.environmentMissing", { name: environmentConfig.name ?? environmentConfig.id })
    : t("inspector.noHdr");
  if (light) {
    return (
      <div className="v2-panel">
        <h2 className="v2-inspector-title">{t("inspector.lightInspector")}</h2>
        <LightInspector
          canAimAtSelectedProduct={canAimLightAtSelectedProduct}
          light={light}
          onAimAtSelectedProduct={() => onAimLightAtSelectedProduct(light.id)}
          onAttachToCeiling={() => onAttachLightToCeiling(light.id)}
          onCenterInView={() => onCenterLightInView(light.id)}
          onRemove={() => onRemoveCeilingLight(light.id)}
          onUpdate={(patch) => onUpdateCeilingLight(light.id, patch)}
        />
      </div>
    );
  }

  if (!waypoint && !placement) {
    return (
      <div className="v2-panel">
        <h2 className="v2-inspector-title">{t("inspector.showroomInspector")}</h2>
        <ShowroomInspector
          checklist={checklist}
          checklistLoading={checklistLoading}
          config={config}
          environmentConfig={environmentConfig}
          environmentSummary={environmentSummary}
          environments={environments}
          onConfig={onConfig}
          onEnvironment={onEnvironment}
          onRoom={onRoom}
          roomSummary={roomSummary}
          selectedEnvironment={selectedEnvironment}
        />
      </div>
    );
  }

  return (
    <div className="v2-panel">
      <h2 className="v2-inspector-title">
        {waypoint ? t("inspector.waypointInspector") : placement?.instanceLabel || t("inspector.placementInspector")}
      </h2>
      {waypoint ? (
        <WaypointInspector
          allWaypoints={navigation.waypoints}
          getReferences={getWaypointReferences}
          onConnect={onConnectWaypoints}
          onDisconnect={onDisconnectWaypoints}
          onPreview={onPreviewFromWaypoint}
          onRemove={onRemoveWaypoint}
          onSetFacingFromCamera={onSetWaypointFacingFromCamera}
          onSelect={onSelectWaypoint}
          onSetEntry={onSetEntryWaypoint}
          onUpdate={onWaypoint}
          waypoint={waypoint}
        />
      ) : (
        <>
          <InspectorSection
            id="identity"
            title={t("inspector.identityAndRole")}
            summary={roleSummary}
            open={openSections.identity}
            onToggle={toggleSection}
          >
            <Field label={t("inspector.label")} value={placement.instanceLabel ?? ""} disabled={placementLocked} onChange={(instanceLabel) => onPlacement({ instanceLabel })} />
            <label className="v2-prop-group">
              <span>
                {t("inspector.placementRole")}
                <InfoHint text={isImagePlacement
                  ? t("inspector.imagePlacementRoleHint")
                  : t("inspector.placementRoleHint")} />
              </span>
              <select
                value={placementRole.value}
                disabled={placementRole.disabled}
                onChange={(event) => {
                  const role = event.target.value;
                  if (role === "ROOM_SHELL") {
                    onPlacement({ isRoomShell: true, isInteractive: false, linkedProductId: null });
                    onRoom({ floorVisible: false, wallsVisible: false });
                    return;
                  }
                  const decoration = role === "DECORATION";
                  onPlacement(decoration
                    ? { isRoomShell: false, isInteractive: false, linkedProductId: null }
                    : { isRoomShell: false, isInteractive: true });
                }}
              >
                <option value="PRODUCT">{t("inspector.productModal")}</option>
                <option value="DECORATION">{t("inspector.decorationOnly")}</option>
                {placementRole.canBeRoomShell && <option value="ROOM_SHELL">{t("inspector.role.roomShell")}</option>}
              </select>
            </label>
          </InspectorSection>
          {placement.isInteractive !== false && (
            <InspectorSection
              id="product"
              title={t("inspector.productLink")}
              summary={placement.linkedProductId ? t("inspector.linked") : t("inspector.noProductLinked")}
              tone={placement.linkedProductId ? "success" : "warning"}
              open={openSections.product}
              onToggle={toggleSection}
            >
              <div className="v2-product-link-row">
                <label className="v2-prop-group">
                  <span>{t("inspector.productModal")}</span>
                  <select value={placement.linkedProductId ?? ""} disabled={placementLocked} onChange={(event) => onPlacement({ linkedProductId: event.target.value || null })}>
                    <option value="">{t("inspector.noModal")}</option>
                    {linkedProducts.map((product) => (
                      <option key={product.id} value={product.id}>{product.name}</option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  className="v2-icon-btn"
                  aria-label={t("inspector.refreshPublishedProducts")}
                  title={t("inspector.refreshPublishedProducts")}
                  disabled={productsLoading || placementLocked}
                  onClick={onRefreshProducts}
                >
                  <RefreshCw size={14} className={productsLoading ? "v2-spin" : ""} />
                </button>
              </div>
              {linkedProducts.length === 0 && (
                <div className="v2-panel-msg">
                  <p>{t("inspector.noPublishedProductUsesModel")}</p>
                  <button type="button" className="v2-toolbar-btn" disabled={placementLocked} onClick={onCreateProduct}>
                    <Plus size={13} /> {t("inspector.createProductFromAsset")}
                  </button>
                </div>
              )}
            </InspectorSection>
          )}
          {placement.editorLocked ? (
            <LockedTransformSummary placement={placement} onUnlock={onUnlockPlacement} />
          ) : (
            <InspectorSection
              id="transform"
              title={t("inspector.transform")}
              summary={t("inspector.posSummary", { position: formatVectorSummary(placement.position) })}
              open={openSections.transform}
              onToggle={toggleSection}
            >
              <VectorField
                label={t("inspector.position")}
                value={placement.position}
                onChange={(position) => onPlacement({ position })}
                hint={t("inspector.positionHint")}
              />
              <button type="button" className="v2-toolbar-btn v2-toolbar-btn--wide" disabled={!canPlaceOnFloor} onClick={onPlaceOnFloor}>
                {t("inspector.placeOnFloor")}
              </button>
              <VectorField
                label={t("inspector.rotation")}
                value={placement.rotation}
                step={0.05}
                onChange={(rotation) => onPlacement({ rotation })}
                hint={t("inspector.rotationHint")}
              />
              <VectorField
                label={t("inspector.scale")}
                value={placement.scale}
                step={0.05}
                min={MIN_PLACEMENT_SCALE}
                onChange={(scale) => onPlacement({ scale })}
                hint={t("inspector.scaleHint")}
                validationMessage={t("inspector.scaleError", { min: MIN_PLACEMENT_SCALE })}
              />
            </InspectorSection>
          )}
          {!placement.editorLocked && (
            <InspectorSection
              id="bounds"
              title={t("inspector.boundingBox")}
              summary={placement.overrides?.boundsOverride ? t("inspector.custom") : t("inspector.auto")}
              open={openSections.bounds}
              onToggle={toggleSection}
            >
              <label className="v2-toggle v2-toggle--compact">
                <input
                  type="checkbox"
                  checked={Boolean(placement.overrides?.boundsOverride)}
                  onChange={(event) => {
                    const boundsOverride = event.target.checked
                      ? {
                          center: vec3OrDefault(autoBounds?.center, [0, 0.9, 0]),
                          size: vec3OrDefault(autoBounds?.size, [1.2, 1.8, 1.2]),
                        }
                      : null;
                    onPlacement({ overrides: { ...(placement.overrides ?? {}), boundsOverride } });
                  }}
                />
                {t("inspector.customBoundingBox")}
                <InfoHint text={t("inspector.customBoundingBoxHint")} />
              </label>
              {placement.overrides?.boundsOverride && (
                <>
                  <VectorField
                    label={t("inspector.center")}
                    value={placement.overrides.boundsOverride.center}
                    step={0.05}
                    onChange={(center) => onPlacement({ overrides: { ...(placement.overrides ?? {}), boundsOverride: { ...placement.overrides.boundsOverride, center } } })}
                    hint={t("inspector.centerHint")}
                  />
                  <VectorField
                    label={t("inspector.size")}
                    value={placement.overrides.boundsOverride.size}
                    step={0.05}
                    onChange={(size) => onPlacement({ overrides: { ...(placement.overrides ?? {}), boundsOverride: { ...placement.overrides.boundsOverride, size } } })}
                    hint={t("inspector.sizeHint")}
                  />
                </>
              )}
            </InspectorSection>
          )}
        </>
      )}
    </div>
  );
});

function ShowroomInspector({
  checklist,
  checklistLoading,
  config,
  environmentConfig,
  environmentSummary,
  environments,
  onConfig,
  onEnvironment,
  onRoom,
  roomSummary,
  selectedEnvironment,
}) {
  const { t } = useTranslation("showroomEditor");
  return (
    <div className="v2-showroom-inspector">
      <section className="v2-inspector-card v2-inspector-card--primary">
        <header>
          <span>
            <strong>{t("showroomInspector.overview")}</strong>
            <small>{config.slug || t("showroomInspector.nameAndSlug")}</small>
          </span>
        </header>
        <Field label={t("showroomInspector.name")} value={config.name} onChange={(name) => onConfig({ name })} />
        <Field label={t("showroomInspector.slug")} value={config.slug} onChange={(slug) => onConfig({ slug })} />
      </section>

      <section className="v2-inspector-card">
        <header>
          <span>
            <strong>{t("showroomInspector.space")}</strong>
            <small>{roomSummary}</small>
          </span>
        </header>
        <label className="v2-prop-group">
          <span>
            {t("showroomInspector.spaceType")}
            <InfoHint text={t("showroomInspector.spaceTypeHint")} />
          </span>
          <select name="space-type" value={config.spaceType ?? "INFINITE_STUDIO"} onChange={(event) => onConfig({ spaceType: event.target.value })}>
            <option value="INFINITE_STUDIO">{t("showroomInspector.infiniteStudio")}</option>
            <option value="BOUNDED_ROOM">{t("showroomInspector.boundedRoom")}</option>
          </select>
        </label>
        {config.spaceType === "BOUNDED_ROOM" ? (
          <>
            <div className="v2-compact-field-grid">
              <NumberField label={t("showroomInspector.width")} min={1} value={config.roomConfig?.width ?? 12} onChange={(width) => onRoom({ width })} />
              <NumberField label={t("showroomInspector.depth")} min={1} value={config.roomConfig?.depth ?? 12} onChange={(depth) => onRoom({ depth })} />
              <NumberField label={t("showroomInspector.height")} min={1} value={config.roomConfig?.height ?? 4} onChange={(height) => onRoom({ height })} />
            </div>
            <label className="v2-toggle v2-toggle--compact">
              <input
                type="checkbox"
                name="show-walls"
                checked={config.roomConfig?.wallsVisible !== false}
                onChange={(event) => onRoom({ wallsVisible: event.target.checked })}
              />
              {t("showroomInspector.showWalls")}
              <InfoHint text={t("showroomInspector.showWallsHint")} />
            </label>
          </>
        ) : (
          <>
            <div className="v2-compact-field-grid">
              <NumberField
                label={t("showroomInspector.visitorRadius")}
                min={0.5}
                value={config.roomConfig?.visitorRadius ?? 50}
                onChange={(visitorRadius) => onRoom({ visitorRadius })}
                hint={t("showroomInspector.visitorRadiusHint")}
              />
              <NumberField
                label={t("showroomInspector.workspaceRadius")}
                min={0.5}
                value={config.roomConfig?.workspaceRadius ?? 80}
                onChange={(workspaceRadius) => onRoom({ workspaceRadius })}
                hint={t("showroomInspector.workspaceRadiusHint")}
              />
            </div>
            <label className="v2-prop-group">
              <span>
                {t("showroomInspector.visitorAreaShape")}
                <InfoHint text={t("showroomInspector.visitorAreaShapeHint")} />
              </span>
              <select
                name="visitor-area-shape"
                value={config.roomConfig?.visitorShape ?? "square"}
                onChange={(event) => onRoom({ visitorShape: event.target.value })}
              >
                <option value="square">{t("showroomInspector.square")}</option>
                <option value="circle">{t("showroomInspector.circle")}</option>
              </select>
            </label>
          </>
        )}
      </section>

      <section className="v2-inspector-card">
        <header>
          <span>
            <strong>{t("showroomInspector.floor")}</strong>
            <small>{config.roomConfig?.floorPattern === "grid" ? t("showroomInspector.gridLines") : t("showroomInspector.solidColor")}</small>
          </span>
        </header>
        <label className="v2-toggle v2-toggle--compact">
          <input
            type="checkbox"
            name="show-floor"
            checked={config.roomConfig?.floorVisible !== false}
            onChange={(event) => onRoom({ floorVisible: event.target.checked })}
          />
          {t("showroomInspector.showFloor")}
          <InfoHint text={t("showroomInspector.showFloorHint")} />
        </label>
        <label className="v2-prop-group v2-color-row">
          <span>{t("showroomInspector.floorColor")}</span>
          <input
            type="color"
            name="floor-color"
            value={config.roomConfig?.floorColor ?? "#ffffff"}
            onChange={(event) => onRoom({ floorColor: event.target.value })}
          />
        </label>
        <label className="v2-prop-group">
          <span>
            {t("showroomInspector.finish")}
            <InfoHint text={t("showroomInspector.finishHint")} />
          </span>
          <input
            type="range" min={0} max={1} step={0.05}
            name="floor-roughness"
            value={config.roomConfig?.floorRoughness ?? 0.9}
            onChange={(event) => onRoom({ floorRoughness: Number(event.target.value) })}
          />
        </label>
        <label className="v2-prop-group">
          <span>{t("showroomInspector.pattern")}</span>
          <select
            name="floor-pattern"
            value={config.roomConfig?.floorPattern === "grid" ? "grid" : "solid"}
            onChange={(event) => onRoom({ floorPattern: event.target.value })}
          >
            <option value="solid">{t("showroomInspector.solidColor")}</option>
            <option value="grid">{t("showroomInspector.gridLines")}</option>
          </select>
        </label>
        {config.roomConfig?.floorPattern === "grid" && (
          <div className="v2-compact-field-grid">
            <label className="v2-prop-group v2-color-row">
              <span>{t("showroomInspector.gridColor")}</span>
              <input
                type="color"
                name="floor-grid-color"
                value={config.roomConfig?.floorGridColor ?? "#64748b"}
                onChange={(event) => onRoom({ floorGridColor: event.target.value })}
              />
            </label>
            <NumberField
              label={t("showroomInspector.cellSize")}
              min={0.1}
              step={0.1}
              value={config.roomConfig?.floorGridSize ?? 1}
              onChange={(floorGridSize) => onRoom({ floorGridSize })}
            />
          </div>
        )}
      </section>

      <section className="v2-inspector-card">
        <header>
          <span>
            <strong>{t("showroomInspector.environment")}</strong>
            <small>{environmentSummary}</small>
          </span>
        </header>
        <label className="v2-prop-group">
          <span>
            {t("showroomInspector.hdrPreset")}
            <InfoHint text={t("showroomInspector.hdrPresetHint")} />
          </span>
          <select
            name="environment-id"
            value={selectedEnvironment?.id ?? ""}
            onChange={(event) => {
              const nextEnvironment = environments.find((environment) => environment.id === event.target.value) ?? null;
              onEnvironment({
                id: nextEnvironment?.id ?? null,
                name: nextEnvironment?.name ?? null,
                showBackground: environmentConfig.showBackground ?? false,
                intensity: environmentConfig.intensity ?? 1,
                backgroundBlurriness: environmentConfig.backgroundBlurriness ?? 0.35,
              });
            }}
          >
            <option value="">{t("inspector.noHdr")}</option>
            {environmentConfig.id && !selectedEnvironment && (
              <option value="" disabled>{t("inspector.environmentMissing", { name: environmentConfig.name ?? environmentConfig.id })}</option>
            )}
            {environments.map((environment) => (
              <option key={environment.id} value={environment.id}>{environment.name}</option>
            ))}
          </select>
        </label>
        <label className="v2-toggle v2-toggle--compact">
          <input
            type="checkbox"
            name="show-environment-background"
            checked={Boolean(selectedEnvironment) && environmentConfig.showBackground === true}
            disabled={!selectedEnvironment}
            onChange={(event) => onEnvironment({ showBackground: event.target.checked })}
          />
          {t("showroomInspector.showHdrImage")}
          <InfoHint text={t("showroomInspector.showHdrImageHint")} />
        </label>
        <div className="v2-compact-field-grid">
          <NumberField
            label={t("showroomInspector.intensity")}
            min={0} max={3}
            value={environmentConfig.intensity ?? 1}
            step={0.05}
            disabled={!selectedEnvironment}
            onChange={(intensity) => onEnvironment({ intensity })}
            hint={t("showroomInspector.intensityHint")}
          />
          <NumberField
            label={t("showroomInspector.blur")}
            min={0} max={1}
            value={environmentConfig.backgroundBlurriness ?? 0.35}
            step={0.05}
            disabled={!selectedEnvironment}
            onChange={(backgroundBlurriness) => onEnvironment({ backgroundBlurriness })}
            hint={t("showroomInspector.blurHint")}
          />
        </div>
      </section>

      <section className={`v2-inspector-card v2-inspector-card--${checklist?.valid ? "success" : "warning"}`}>
        <header>
          <span>
            <strong>{t("showroomInspector.publishReadiness")}</strong>
            <small>{checklistLoading ? t("showroomInspector.checkingEllipsis") : checklist?.valid ? t("showroomInspector.readyToPublish") : t("showroomInspector.blockingIssuesCount", { count: checklist?.errors?.length ?? 0 })}</small>
          </span>
        </header>
        <PublishReadinessSummary checklist={checklist} loading={checklistLoading} />
      </section>
    </div>
  );
}

function LightInspector({
  canAimAtSelectedProduct,
  light,
  onAimAtSelectedProduct,
  onAttachToCeiling,
  onCenterInView,
  onRemove,
  onUpdate,
}) {
  const { t } = useTranslation("showroomEditor");
  const [openSections, setOpenSections] = useState({
    "light-identity": true,
    "light-position": true,
    "light-quality": true,
    "light-actions": true,
  });
  const [confirmDelete, setConfirmDelete] = useState(false);
  function toggleSection(id) {
    setOpenSections((current) => ({ ...current, [id]: !current[id] }));
  }
  const updateVector = (key, index, value) => {
    const vector = Array.isArray(light[key]) ? [...light[key]] : [0, 0, 0];
    vector[index] = Number(value);
    onUpdate({ [key]: vector });
  };
  return (
    <div className="v2-light-inspector">
      <InspectorSection id="light-identity" title={t("lightInspector.identity")} summary={light.enabled ? t("lightInspector.enabled") : t("lightInspector.disabled")} open={openSections["light-identity"]} onToggle={toggleSection}>
        <Field label={t("inspector.label")} value={light.label} onChange={(label) => onUpdate({ label })} />
        <label className="v2-prop-group">
          <span>{t("lightInspector.type")}</span>
          <select value={light.type} onChange={(event) => onUpdate({ type: event.target.value })}>
            <option value={CEILING_LIGHT_TYPES.PANEL}>{t("lightInspector.panelLight")}</option>
            <option value={CEILING_LIGHT_TYPES.SPOT}>{t("lightInspector.spotlight")}</option>
          </select>
        </label>
        <label className="v2-toggle">
          <input type="checkbox" checked={light.enabled} onChange={(event) => onUpdate({ enabled: event.target.checked })} />
          {t("lightInspector.enabled")}
        </label>
      </InspectorSection>

      <InspectorSection id="light-position" title={t("lightInspector.position")} summary={formatVectorSummary(light.position)} open={openSections["light-position"]} onToggle={toggleSection}>
        <div className="v2-compact-field-grid">
          <NumberField label="X" value={light.position[0]} step={0.1} onChange={(value) => updateVector("position", 0, value)} />
          <NumberField label="Y" value={light.position[1]} step={0.1} onChange={(value) => updateVector("position", 1, value)} />
          <NumberField label="Z" value={light.position[2]} step={0.1} onChange={(value) => updateVector("position", 2, value)} />
        </div>
        <div className="v2-compact-field-grid">
          <button type="button" className="v2-toolbar-btn" onClick={onCenterInView} title={t("lightInspector.centerInViewTitle")}>
            <Crosshair size={13} /> {t("lightInspector.centerInView")}
          </button>
          <button type="button" className="v2-toolbar-btn" onClick={onAttachToCeiling} title={t("lightInspector.attachToCeilingTitle")}>
            {t("lightInspector.attachToCeiling")}
          </button>
        </div>
      </InspectorSection>

      <InspectorSection id="light-quality" title={t("lightInspector.light")} summary={t("lightInspector.intensitySummary", { value: light.intensity })} open={openSections["light-quality"]} onToggle={toggleSection}>
        <label className="v2-prop-group v2-color-row">
          <span>{t("lightInspector.color")}</span>
          <input type="color" value={light.color} onChange={(event) => onUpdate({ color: event.target.value })} />
        </label>
        <KelvinPicker color={light.color} onUpdate={onUpdate} />
        <NumberField label={t("lightInspector.intensity")} value={light.intensity} step={0.1} onChange={(intensity) => onUpdate({ intensity })} />
        {light.type === CEILING_LIGHT_TYPES.PANEL ? (
          <>
            <div className="v2-compact-field-grid">
              <NumberField label={t("lightInspector.width")} value={light.width} step={0.1} onChange={(width) => onUpdate({ width })} />
              <NumberField label={t("lightInspector.height")} value={light.height} step={0.1} onChange={(height) => onUpdate({ height })} />
            </div>
            <NumberField
              label={t("lightInspector.yaw")}
              value={light.rotation?.[1] ?? 0}
              step={0.05}
              onChange={(yaw) => onUpdate({ rotation: [light.rotation?.[0] ?? Math.PI / 2, yaw, light.rotation?.[2] ?? 0] })}
              hint={t("lightInspector.yawHint")}
            />
          </>
        ) : (
          <>
            <div className="v2-compact-field-grid">
              <NumberField label={t("lightInspector.targetX")} value={light.target[0]} step={0.1} onChange={(value) => updateVector("target", 0, value)} />
              <NumberField label={t("lightInspector.targetY")} value={light.target[1]} step={0.1} onChange={(value) => updateVector("target", 1, value)} />
              <NumberField label={t("lightInspector.targetZ")} value={light.target[2]} step={0.1} onChange={(value) => updateVector("target", 2, value)} />
            </div>
            <div className="v2-compact-field-grid">
              <NumberField
                label={t("lightInspector.angle")}
                value={light.angle}
                step={0.05}
                onChange={(angle) => onUpdate({ angle })}
                hint={t("lightInspector.angleHint")}
              />
              <NumberField
                label={t("lightInspector.penumbra")}
                value={light.penumbra}
                step={0.05}
                onChange={(penumbra) => onUpdate({ penumbra })}
                hint={t("lightInspector.penumbraHint")}
              />
              <NumberField
                label={t("lightInspector.distance")}
                value={light.distance}
                step={0.5}
                onChange={(distance) => onUpdate({ distance })}
                hint={t("lightInspector.distanceHint")}
              />
            </div>
            <label className="v2-toggle">
              <input type="checkbox" checked={light.castShadow === true} onChange={(event) => onUpdate({ castShadow: event.target.checked })} />
              {t("lightInspector.castShadow")}
            </label>
            <button type="button" className="v2-toolbar-btn v2-toolbar-btn--wide" disabled={!canAimAtSelectedProduct} onClick={onAimAtSelectedProduct}>
              {t("lightInspector.aimAtSelectedProduct")}
            </button>
          </>
        )}
      </InspectorSection>

      <InspectorSection id="light-actions" title={t("lightInspector.actions")} summary={t("lightInspector.editorHelperOnly")} open={openSections["light-actions"]} onToggle={toggleSection}>
        <p className="v2-panel-msg">{t("lightInspector.markerVisibleOnlyInEditor")}</p>
        <button type="button" className="v2-toolbar-btn v2-toolbar-btn--wide v2-toolbar-btn--danger" onClick={() => setConfirmDelete(true)}>
          <Trash2 size={13} /> {t("lightInspector.deleteLight")}
        </button>
      </InspectorSection>
      {confirmDelete && (
        <ConfirmDialog
          title={t("lightInspector.deleteLightTitle")}
          description={t("lightInspector.deleteLightDescription", { label: light.label })}
          confirmLabel={t("lightInspector.delete")}
          confirmVariant="danger"
          onConfirm={() => { setConfirmDelete(false); onRemove(); }}
          onCancel={() => setConfirmDelete(false)}
        />
      )}
    </div>
  );
}

function WaypointInspector({
  allWaypoints,
  getReferences,
  onConnect,
  onDisconnect,
  onPreview,
  onRemove,
  onSelect,
  onSetEntry,
  onSetFacingFromCamera,
  onUpdate,
  waypoint,
}) {
  const { t } = useTranslation("showroomEditor");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const others = allWaypoints.filter((item) => item.id !== waypoint.id);
  const references = getReferences(waypoint.id);

  function toggleConnection(targetId, connected) {
    if (connected) onDisconnect(waypoint.id, targetId);
    else onConnect(waypoint.id, targetId);
  }

  function remove() {
    setConfirmDelete(false);
    onRemove(waypoint.id);
  }

  return (
    <>
      <InspectorSection id="waypoint-identity" title={t("waypointInspector.waypoint")} summary={waypoint.isEntry ? t("waypointInspector.entryPoint") : t("waypointInspector.navigationPoint")} open onToggle={() => {}}>
        <Field label={t("inspector.label")} value={waypoint.label ?? ""} onChange={(label) => onUpdate(waypoint.id, { label })} />
        <label className="v2-toggle">
          <input
            type="checkbox"
            checked={Boolean(waypoint.isEntry)}
            onChange={() => onSetEntry(waypoint.id)}
          />
          {t("waypointInspector.entryWaypoint")}
          <InfoHint text={t("waypointInspector.entryWaypointHint")} />
        </label>
      </InspectorSection>
      <InspectorSection id="waypoint-position" title={t("waypointInspector.positionAndFacing")} summary={formatVectorSummary(waypoint.position)} open onToggle={() => {}}>
        <div className="v2-compact-field-grid">
          <NumberField label="X" value={waypoint.position[0]} onChange={(x) => onUpdate(waypoint.id, { position: [x, waypoint.position[1], waypoint.position[2]] })} />
          <NumberField label="Z" value={waypoint.position[2]} onChange={(z) => onUpdate(waypoint.id, { position: [waypoint.position[0], waypoint.position[1], z] })} />
          <NumberField
            label={t("waypointInspector.facingYaw")}
            value={waypoint.facingYaw ?? 0}
            step={1}
            onChange={(facingYaw) => onUpdate(waypoint.id, { facingYaw })}
            hint={t("waypointInspector.facingYawHint")}
          />
        </div>
        <button type="button" className="v2-toolbar-btn v2-toolbar-btn--wide" onClick={() => onPreview(waypoint.id)}>
          {t("waypointInspector.previewFromWaypoint")}
        </button>
        <button
          type="button"
          className="v2-toolbar-btn v2-toolbar-btn--wide"
          onClick={onSetFacingFromCamera}
          title={t("waypointInspector.setFacingFromCameraTitle")}
        >
          <Camera size={13} /> {t("waypointInspector.setFacingFromCamera")}
        </button>
      </InspectorSection>
      <InspectorSection id="waypoint-connections" title={t("waypointInspector.connections")} summary={t("waypointInspector.outgoingCount", { count: waypoint.connectsTo.length })} open onToggle={() => {}}>
        {others.length === 0 && <p className="v2-panel-msg">{t("waypointInspector.addAnotherWaypointHint")}</p>}
        {others.map((other) => {
          const connected = waypoint.connectsTo.includes(other.id);
          const twoWay = other.connectsTo.includes(waypoint.id);
          return (
            <label key={other.id} className="v2-toggle v2-waypoint-connection-row">
              <input type="checkbox" checked={connected} onChange={() => toggleConnection(other.id, connected)} />
              <button type="button" className="v2-waypoint-link-button" onClick={() => onSelect(other.id)}>
                {other.label || t("waypoints.waypointLabel")}
              </button>
              {connected && (
                <button
                  type="button"
                  aria-label={t("waypointInspector.toggleOneWay")}
                  title={twoWay ? t("waypointInspector.twoWayTitle") : t("waypointInspector.oneWayTitle")}
                  onClick={(event) => {
                    event.preventDefault();
                    if (twoWay) onDisconnect(other.id, waypoint.id, { bothWays: false });
                    else onConnect(other.id, waypoint.id, { oneWay: true });
                  }}
                >
                  {twoWay ? <Unlock size={12} /> : <Lock size={12} />}
                </button>
              )}
            </label>
          );
        })}
      </InspectorSection>
      <InspectorSection id="waypoint-actions" title={t("waypointInspector.actions")} summary={references.length > 0 ? t("waypointInspector.incomingConnectionsCount", { count: references.length }) : t("waypointInspector.noIncomingConnections")} open onToggle={() => {}}>
        <button type="button" className="v2-toolbar-btn v2-toolbar-btn--danger v2-toolbar-btn--wide" onClick={() => setConfirmDelete(true)}>
          <Trash2 size={13} /> {t("waypointInspector.deleteWaypoint")}
        </button>
      </InspectorSection>
      {confirmDelete && (
        <ConfirmDialog
          title={t("waypoints.removeWaypointTitle")}
          description={
            references.length > 0
              ? t("waypoints.removeWaypointDescriptionWithRefs", { count: references.length, names: references.map((item) => item.label || item.id).join(", ") })
              : t("waypointInspector.noIncomingConnectionsDescription")
          }
          confirmLabel={t("waypoints.remove")}
          confirmVariant="danger"
          onConfirm={remove}
          onCancel={() => setConfirmDelete(false)}
        />
      )}
    </>
  );
}

function InspectorSection({ id, title, summary, tone, open, onToggle, children }) {
  const contentId = `v2-inspector-${id}`;
  return (
    <section className={`v2-inspector-group${open ? " is-open" : ""}`}>
      <button
        type="button"
        className="v2-inspector-group-header"
        aria-expanded={open}
        aria-controls={contentId}
        onClick={() => onToggle(id)}
      >
        <span>
          <strong>{title}</strong>
          <small className={tone ? `is-${tone}` : ""}>{summary}</small>
        </span>
        <ChevronDown size={15} />
      </button>
      {open && <div className="v2-inspector-group-body" id={contentId}>{children}</div>}
    </section>
  );
}

function LockedTransformSummary({ placement, onUnlock }) {
  const { t } = useTranslation("showroomEditor");
  return (
    <section className="v2-inspector-group v2-locked-transform">
      <div className="v2-locked-transform-header">
        <span>
          <strong>{t("inspector.placementHeading")}</strong>
          <small><Lock size={11} /> {t("scenePanel.lockedBadge")}</small>
        </span>
        <button type="button" className="v2-toolbar-btn" onClick={onUnlock}>
          <Unlock size={13} /> {t("scenePanel.unlockPlacement")}
        </button>
      </div>
      <dl>
        <div><dt>{t("inspector.position")}</dt><dd>{formatVectorSummary(placement.position)}</dd></div>
        <div><dt>{t("inspector.rotation")}</dt><dd>{formatVectorSummary(placement.rotation)}</dd></div>
        <div><dt>{t("inspector.scale")}</dt><dd>{formatVectorSummary(placement.scale)}</dd></div>
      </dl>
    </section>
  );
}

function Field({ label, value, onChange, disabled = false }) {
  const fieldId = useId();
  return (
    <label className="v2-prop-group" htmlFor={fieldId}>
      <span>{label}</span>
      <input id={fieldId} name={fieldId} value={value ?? ""} disabled={disabled} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

function NumberField({ label, value, onChange, step = 0.1, min, max, disabled = false, hint }) {
  const fieldId = useId();
  return (
    <label className="v2-prop-group" htmlFor={fieldId}>
      <span>{label}{hint && <InfoHint text={hint} />}</span>
      <input id={fieldId} name={fieldId} type="number" step={step} min={min} max={max} disabled={disabled} value={value ?? 0} onChange={(event) => onChange(Number(event.target.value))} />
    </label>
  );
}

function handlePanelTabKeyDown(event) {
  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
  const tabs = [...event.currentTarget.parentElement.querySelectorAll('[role="tab"]:not(:disabled)')];
  if (tabs.length === 0) return;
  event.preventDefault();
  const enabledIndex = Math.max(0, tabs.indexOf(event.currentTarget));
  const nextIndex = event.key === "Home"
    ? 0
    : event.key === "End"
      ? tabs.length - 1
      : event.key === "ArrowRight"
        ? (enabledIndex + 1) % tabs.length
        : (enabledIndex - 1 + tabs.length) % tabs.length;
  tabs[nextIndex].focus();
  tabs[nextIndex].click();
}

function VectorField({ label, value = [0, 0, 0], onChange, step = 0.1, min, max, disabled = false, hint, validationMessage }) {
  const vector = Array.isArray(value) ? value : [0, 0, 0];
  const fieldId = useId();
  const [invalidAxes, setInvalidAxes] = useState({});
  const errorId = `${fieldId}-error`;
  return (
    <fieldset className="v2-inspector-section">
      <legend>{label}{hint && <InfoHint text={hint} />}</legend>
      {["X", "Y", "Z"].map((axis, index) => (
        <label key={axis} className="v2-prop-group" htmlFor={`${fieldId}-${axis.toLowerCase()}`}>
          <span>{axis}</span>
          <VectorAxisInput
            key={`${axis}-${Number(vector[index] ?? 0)}`}
            id={`${fieldId}-${axis.toLowerCase()}`}
            name={`${fieldId}-${axis.toLowerCase()}`}
            disabled={disabled}
            step={step}
            min={min}
            max={max}
            value={Number(vector[index] ?? 0)}
            describedBy={validationMessage ? errorId : undefined}
            onValidityChange={(invalid) => setInvalidAxes((current) => ({ ...current, [index]: invalid }))}
            onCommit={(numericValue) => {
              const next = [...vector];
              next[index] = numericValue;
              onChange(next);
            }}
          />
        </label>
      ))}
      {validationMessage && Object.values(invalidAxes).some(Boolean) && (
        <p id={errorId} className="v2-field-error" role="alert">{validationMessage}</p>
      )}
    </fieldset>
  );
}

function VectorAxisInput({ describedBy, disabled, id, max, min, name, onCommit, onValidityChange, step, value }) {
  const [draftValue, setDraftValue] = useState(String(value));
  const [invalid, setInvalid] = useState(false);

  const reportValidity = (nextInvalid) => {
    setInvalid(nextInvalid);
    onValidityChange(nextInvalid);
  };

  return (
    <input
      id={id}
      name={name}
      type="number"
      disabled={disabled}
      step={step}
      min={min}
      max={max}
      value={draftValue}
      aria-invalid={invalid}
      aria-describedby={invalid ? describedBy : undefined}
      onChange={(event) => {
        const rawValue = event.target.value;
        const numericValue = Number(rawValue);
        const valid = rawValue.trim() !== ""
          && Number.isFinite(numericValue)
          && (min == null || numericValue >= min)
          && (max == null || numericValue <= max);
        setDraftValue(rawValue);
        reportValidity(!valid);
        if (valid) onCommit(numericValue);
      }}
      onBlur={() => {
        if (!invalid) return;
        setDraftValue(String(value));
        reportValidity(false);
      }}
    />
  );
}

function PublishReadinessSummary({ checklist, loading = false }) {
  const { t } = useTranslation("showroomEditor");
  if (loading && !checklist) return <p className="admin-muted v2-publish-summary-note">{t("publishReadiness.checkingReadiness")}</p>;
  if (!checklist) return <p className="admin-muted v2-publish-summary-note">{t("publishReadiness.notCheckedYet")}</p>;

  const errors = checklist.errors ?? [];
  const warnings = checklist.warnings ?? [];
  const visibleIssues = [...errors.map((item) => ({ ...item, severity: "error" })), ...warnings.map((item) => ({ ...item, severity: "warning" }))].slice(0, 4);
  const remainingCount = Math.max(0, errors.length + warnings.length - visibleIssues.length);

  if (checklist.valid) {
    return (
      <div className="v2-publish-summary v2-publish-summary--ready">
        <span>{t("shell.ready")}</span>
        <p>{t("publishReadiness.allChecksPassed")}</p>
      </div>
    );
  }

  return (
    <div className="v2-publish-summary">
      <div className="v2-publish-summary-row">
        <span>{t("publishReadiness.blockingCount", { count: errors.length })}</span>
        {warnings.length > 0 && <small>{t("publishReadiness.warningCount", { count: warnings.length })}</small>}
      </div>
      <ul className="v2-publish-issue-list">
        {visibleIssues.map((item) => (
          <li key={`${item.severity}-${item.code}-${item.field}-${item.message}`} className={`is-${item.severity}`} title={item.message}>
            {item.message}
          </li>
        ))}
      </ul>
      {remainingCount > 0 && <p className="v2-publish-summary-note">{t("publishReadiness.moreIssuesCount", { count: remainingCount })}</p>}
    </div>
  );
}

// Bypasses the per-instance `mesh.raycast = noop` override that Model applies
// in editor mode (that override exists so RaycastBridge's ceiling raycasts
// aren't blocked by product meshes — see ShowroomV2Scene.jsx), by invoking
// the real Mesh.prototype method directly. Used only to disambiguate an
// already-detected proxy overlap, never on every pointer move.
function raycastRealGeometry(raycaster, root) {
  if (!root) return null;
  const intersects = [];
  root.traverse((child) => {
    if (child.isMesh) Mesh.prototype.raycast.call(child, raycaster, intersects);
  });
  if (!intersects.length) return null;
  intersects.sort((a, b) => a.distance - b.distance);
  return intersects[0];
}

function computeObjectBox(object) {
  if (!object) return null;
  object.updateWorldMatrix?.(true, true);
  const box = new Box3().setFromObject(object);
  return box.isEmpty() ? null : box;
}

function readRenderer(gl) {
  const context = gl.getContext?.();
  if (!context) return "unknown";
  const debug = context.getExtension?.("WEBGL_debug_renderer_info");
  if (!debug) return context.getParameter(context.RENDERER) || "unknown";
  return context.getParameter(debug.UNMASKED_RENDERER_WEBGL) || "unknown";
}

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Canvas capture failed."));
      }, type, quality);
    } catch (error) {
      reject(error);
    }
  });
}

function waitForNextAnimationFrame() {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}
