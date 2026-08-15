import { Canvas } from "@react-three/fiber";
import { OrbitControls, TransformControls, useEnvironment, useGLTF, useTexture } from "@react-three/drei";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Raycaster, Vector3 } from "three";
import "../showroom-v2/showroomV2.css";
import { SHADOW_MAP_TYPE } from "../canvas/sceneRenderDefaults";
import { useShowroomQuality } from "../quality/useShowroomQuality";
import { useShowroomSceneLifecycle } from "../quality/useShowroomSceneLifecycle";
import { ScenePreparationCoordinator } from "../scene-preparation/ScenePreparationCoordinator";
import { withRetryCacheBuster } from "../scene-preparation/resourceRetryUrl";
import { mergeSceneMetrics } from "../showroom-v2/sceneMetrics";
import { AdminError, useToast } from "./AdminCommon";
import {
  createProductDraft,
  getShowroomEditorData,
  loadAdminAssets,
  loadAdminEnvironments,
  loadAdminProducts,
  listShowroomReviews,
  validateShowroomEditor,
} from "./adminApi";
import { canPublishDirect, canSubmitForReview } from "./editor/publishReviewLogic";
import { ShowroomV2Scene } from "../showroom-v2/ShowroomV2Scene";
import { SceneWarmupBridge } from "../showroom-v2/SceneWarmupBridge";
import { ShowroomPostProcessing } from "../showroom-v2/ShowroomPostProcessing";
import {
  clampSpawnToMovementBounds,
  getEyeHeight,
  getMovementBounds,
  getSpawnPoint,
  normalizeSpawnDirection,
} from "../showroom-v2/roomGeometry";
import {
  placementModelKey,
  recoveryKey,
  roundTransform,
} from "./showroomEditorHelpers";
import {
  classifySceneHealth,
  createDefaultEditorDisplay,
  formatMetric,
  nextEditorViewMode,
  normalizeEditorDisplay,
  uniqueVisibleModelUrls,
  visibleEditorPlacements,
} from "../showroom-v2/scenePerformance";
import {
  CANVAS_TOOLS,
  TRANSFORM_TOOL_MODES,
  boundsEqual,
  getOverlappingPlacementCandidates,
  shouldClearSelectionFromPointer,
} from "../showroom-v2/editorInteraction";
import {
  CEILING_LIGHT_TYPES,
  MAX_CEILING_LIGHTS,
  MAX_SHADOW_SPOTLIGHTS,
  attachCeilingLightToCeiling,
  autoDistributeCeilingLights,
  ceilingHeightFromRoom,
  createCeilingLight,
  duplicateCeilingLight,
  normalizeCeilingLights,
  removeCeilingLight,
  targetFromBounds,
  updateCeilingLight,
} from "../showroom-v2/ceilingLights";
import {
  createStudioLightingConfig,
  LEGACY_LIGHTING_PROFILE,
  normalizeLightingProfile,
  resolveShowroomLightingRuntime,
} from "../showroom-v2/showroomLightingRuntime";
import {
  LOCAL_LIGHT_TYPES,
  MAX_LOCAL_LIGHTS,
  createLocalLight,
  duplicateLocalLight,
  normalizeLocalLights,
  removeLocalLight,
  updateLocalLight,
} from "../showroom-v2/localLights";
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
  yawPitchToDirection,
} from "../showroom-v2/waypointNavigation";
import { EditorCameraController, WaypointPreviewCameraController } from "./showroom-editor/cameraControls";
import { createWaypointPreviewPose } from "./showroom-editor/waypointPreview";
import {
  CeilingLightPlacementController,
  CeilingLightPlacementToolbar,
} from "./showroom-editor/CeilingLightPlacementController";
import { useShowroomDraftActions, useShowroomDraftState } from "./showroom-editor/useShowroomDraftController";
import { useLocalCapturePromotion } from "./showroom-editor/useLocalCapturePromotion";
import { derivePendingWorkState } from "./showroom-editor/pendingWorkState";
import { resolveReadinessIssueTarget } from "./showroom-editor/publishReadiness";
import { useShowroomAssetQuery } from "./showroom-editor/useShowroomAssetQuery";
import { resolvePlacementAtView } from "./showroom-editor/placementAtView";
import { CreateProductDialog } from "./showroom-editor/CreateProductDialog";
import { commandToCanvasTool, resolveEditorCommandShortcut } from "./showroom-editor/editorCommands";
import { normalizeTransformSnap, snapPlacementTransformPatch } from "./showroom-editor/transformSnap";
import { alignPlacementPatches, distributePlacementPatches } from "./showroom-editor/batchLayout";
import { DEFAULT_EDITOR_LAYOUT, EDITOR_LAYOUT_STORAGE_KEY, clampWidth, normalizeEditorLayout } from "./showroom-editor/editorLayoutState";
import { EditorDialogs } from "./showroom-editor/EditorDialogs";
import { PromotionBanner } from "./showroom-editor/PromotionBanner";
import { EditorTopbar } from "./showroom-editor/EditorTopbar";
import { computeObjectBox, raycastRealGeometry } from "./showroom-editor/canvasGeometryUtils";
import {
  CanvasPerformanceBridge,
  CanvasResourceBridge,
  EditorWaypointConnections,
  EditorWaypointMarker,
  LightGizmoAnchor,
  SpawnPointGizmo,
  WaypointGizmoAnchor,
} from "./showroom-editor/CanvasBridges";
import {
  CanvasAssetLoadingOverlay,
  CanvasSceneRecoveryNotice,
  CanvasGuidance,
  FloatingCanvasToolbar,
  ViewGizmo,
} from "./showroom-editor/CanvasToolbarOverlays";
import { ScenePanel } from "./showroom-editor/ScenePanel";
import { MediaGalleryInspector } from "./showroom-editor/MediaGalleryInspector";
import { Inspector } from "./showroom-editor/Inspector";
import { useShowroomEditorStore } from "../stores/useShowroomEditorStore";
import { hasPendingLocalCaptures } from "../stores/mediaGallery";
import { FpsCounter } from "../canvas/FpsCounter";
import { recordShowroomEditorEvent } from "../monitoring";
import { ORBIT_MAX_POLAR_ANGLE } from "../canvas/orbitConstants";

const AUTOSAVE_MS = 1200;
const TRANSFORM_SNAP_STORAGE_KEY = "showroom-editor-transform-snap";

function loadTransformSnapPreference() {
  try {
    return normalizeTransformSnap(JSON.parse(window.localStorage.getItem(TRANSFORM_SNAP_STORAGE_KEY) ?? "null"));
  } catch {
    return normalizeTransformSnap(null);
  }
}

function loadEditorLayoutPreference() {
  try {
    return normalizeEditorLayout(JSON.parse(window.localStorage.getItem(EDITOR_LAYOUT_STORAGE_KEY) ?? "null"));
  } catch {
    return DEFAULT_EDITOR_LAYOUT;
  }
}


export function ShowroomEditorPage({
  showroomId,
  adminApiKey,
  onDocumentTitleChange,
  onNavigate,
  onSessionExpired,
  me,
}) {
  const { t } = useTranslation("showroomEditor");
  const toast = useToast();
  const [qualityPreviewTier, setQualityPreviewTier] = useState("auto");
  const quality = useShowroomQuality({ previewTier: qualityPreviewTier });
  const [loadState, setLoadState] = useState({ loading: true, error: null });
  // Called early (no dependencies) so its setters — setSaveError in
  // particular — are available to refreshChecklist below. The matching
  // orchestration functions (saveDraft/publish/etc.) are assembled later,
  // once resolvePendingLocalCaptures exists — see useShowroomDraftController.js.
  const draftState = useShowroomDraftState();
  const { conflict, conflictBusy, sessionExpired, setSessionExpired, saveError, setSaveError, publishing, reviews, setReviews } = draftState;
  const [confirmUnpublish, setConfirmUnpublish] = useState(false);
  const [unpublishBusy, setUnpublishBusy] = useState(false);
  const [assets, setAssets] = useState([]);
  const sceneAssetQuery = useShowroomAssetQuery(adminApiKey, { enabled: Boolean(showroomId) });
  const [environments, setEnvironments] = useState([]);
  const [linkedProducts, setLinkedProducts] = useState([]);
  const [linkedProductsAssetId, setLinkedProductsAssetId] = useState(null);
  const [productsLoading, setProductsLoading] = useState(false);
  const [productCreateContext, setProductCreateContext] = useState(null);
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
  const [transformSnap, setTransformSnap] = useState(loadTransformSnapPreference);
  const [transformSnapBypassed, setTransformSnapBypassed] = useState(false);
  const [editorLayout, setEditorLayout] = useState(loadEditorLayoutPreference);
  const [panelActivity, setPanelActivity] = useState({ left: false, right: false });
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [visitorPreviewActive, setVisitorPreviewActive] = useState(false);
  const [coachDismissed, setCoachDismissed] = useState(() => {
    try {
      return window.localStorage.getItem("showroom-editor-canvas-coach-dismissed") === "1";
    } catch {
      return false;
    }
  });
  const [transformMode, setTransformMode] = useState("translate");
  const [sceneMetrics, setSceneMetrics] = useState({
    drawCalls: 0,
    fps: null,
    geometries: 0,
    p95FrameTimeMs: null,
    renderer: "unknown",
    textures: 0,
    triangles: 0,
  });
  const [resourceProgressState, setResourceProgressState] = useState({ generation: null, active: false, errors: [], item: "", loaded: 0, progress: 100, total: 0 });
  const [loadedModelsState, setLoadedModelsState] = useState({ generation: null, urls: [] });
  // Only ever latched true by SceneWarmupBridge once it finishes warming up
  // the GPU (shader compile / texture upload / shadow maps) for a load cycle
  // that has already completed — never reset directly. Combined with the live
  // combinedLoading value below to derive the actual "safe to reveal" state,
  // so a later load cycle (e.g. adding an asset mid-session) re-hides the
  // canvas immediately without needing an effect to reset this flag.
  const [warmedUpGeneration, setWarmedUpGeneration] = useState(null);
  const [boundsByPlacementId, setBoundsByPlacementId] = useState({});
  const [spawnObject, setSpawnObject] = useState(null);
  const [selectedLightObject, setSelectedLightObject] = useState(null);
  const [selectedWaypointObject, setSelectedWaypointObject] = useState(null);
  const [placingLightOnSurface, setPlacingLightOnSurface] = useState(false);
  const [placingLightType, setPlacingLightType] = useState(CEILING_LIGHT_TYPES.PANEL);
  const [lightPlacementSnapEnabled, setLightPlacementSnapEnabled] = useState(true);
  const [lightPlacementSnapStep, setLightPlacementSnapStep] = useState(0.5);
  const [lightingPreview, setLightingPreview] = useState({ showroomId: null, config: null });
  const [distributionPreview, setDistributionPreview] = useState({ showroomId: null, lights: null });
  const [placingWaypoint, setPlacingWaypoint] = useState(false);
  const [selectedWaypointId, setSelectedWaypointId] = useState(null);
  const [waypointPreviewId, setWaypointPreviewId] = useState(null);
  const [selectedLightId, setSelectedLightId] = useState(null);
  const [selectedLightKind, setSelectedLightKind] = useState(null);
  const [lightAimPlacementId, setLightAimPlacementId] = useState(null);
  const [hoveredWaypointId, setHoveredWaypointId] = useState(null);
  const autosaveRef = useRef(null);

  const invalidateCanvasRef = useRef(null);
  const objectRefs = useRef(new Map());
  const modelRefs = useRef(new Map());
  const orbitRef = useRef(null);
  const cancelWaypointPreviewRef = useRef(() => {});
  const waypointPreviewPoseRef = useRef(null);
  const waypointPreviewRestoreRef = useRef(null);
  const visitorPreviewRestoreRef = useRef(null);
  const editorOpenedAtRef = useRef(null);
  const pointerIntentRef = useRef(null);
  const spawnRef = useRef(null);
  const viewportRef = useRef(null);
  const clickRaycasterRef = useRef(null);
  const editorLayoutRef = useRef(editorLayout);
  const panelActivityTimersRef = useRef({ left: null, right: null });
  const panelActivityInitializedRef = useRef({ left: false, right: false });

  const config = useShowroomEditorStore((state) => state.draftConfig);
  const draftVersion = useShowroomEditorStore((state) => state.draftVersion);
  const checklist = useShowroomEditorStore((state) => state.checklist);
  const selectedPlacementId = useShowroomEditorStore((state) => state.selectedPlacementId);
  const selectedPlacementIds = useShowroomEditorStore((state) => state.selectedPlacementIds);
  const hoveredPlacementId = useShowroomEditorStore((state) => state.hoveredPlacementId);
  // Ref used to detect selection changes during render (avoids useEffect + setState cascade).
  const prevSelectionRef = useRef(selectedPlacementId);
  const isDirty = useShowroomEditorStore((state) => state.isDirty);
  const autosaveStatus = useShowroomEditorStore((state) => state.autosaveStatus);
  const showroomMeta = useShowroomEditorStore((state) => state.showroomMeta);
  const pendingWork = useMemo(
    () => derivePendingWorkState({
      autosaveStatus,
      conflict,
      hasPendingCapture: hasPendingLocalCaptures(config),
      isDirty,
      sessionExpired,
    }),
    [autosaveStatus, config, conflict, isDirty, sessionExpired],
  );
  useEffect(() => {
    onDocumentTitleChange?.(!loadState.loading && !loadState.error ? showroomMeta?.name : null);
  }, [loadState.error, loadState.loading, onDocumentTitleChange, showroomMeta?.name]);
  const undoCount = useShowroomEditorStore((state) => state.undoStack.length);
  const redoCount = useShowroomEditorStore((state) => state.redoStack.length);
  const initEditor = useShowroomEditorStore((state) => state.init);
  const setChecklist = useShowroomEditorStore((state) => state.setChecklist);
  const updateConfig = useShowroomEditorStore((state) => state.updateConfig);
  const updateRoomConfig = useShowroomEditorStore((state) => state.updateRoomConfig);
  const updateEnvironmentConfig = useShowroomEditorStore((state) => state.updateEnvironmentConfig);
  const updateExteriorConfig = useShowroomEditorStore((state) => state.updateExteriorConfig);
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
  const duplicatePlacements = useShowroomEditorStore((state) => state.duplicatePlacements);
  const removePlacement = useShowroomEditorStore((state) => state.removePlacement);
  const removePlacements = useShowroomEditorStore((state) => state.removePlacements);
  const copyPlacements = useShowroomEditorStore((state) => state.copyPlacements);
  const pastePlacements = useShowroomEditorStore((state) => state.pastePlacements);
  const selectPlacement = useShowroomEditorStore((state) => state.selectPlacement);
  const setHoveredPlacement = useShowroomEditorStore((state) => state.setHoveredPlacement);
  const updatePlacement = useShowroomEditorStore((state) => state.updatePlacement);
  const updatePlacements = useShowroomEditorStore((state) => state.updatePlacements);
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
  // Pre-existing pattern; see the capture-repo-ref comment above for why
  // react-hooks/refs newly flags it after the X3 extraction.
  // eslint-disable-next-line react-hooks/refs
  if (prevSelectionRef.current !== selectedPlacementId) {
    // eslint-disable-next-line react-hooks/refs
    prevSelectionRef.current = selectedPlacementId;
    if (transformMode !== "translate") setTransformMode("translate");
  }
  // eslint-disable-next-line react-hooks/refs -- pre-existing, see above
  const selectedObject = selectedPlacement ? objectRefs.current.get(selectedPlacement.id) : null;
  // eslint-disable-next-line react-hooks/refs -- pre-existing, see above
  const selectedModel = selectedPlacement ? modelRefs.current.get(selectedPlacement.id) : null;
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
  const localLights = useMemo(
    () => normalizeLocalLights(config.lightingConfig?.localLights),
    [config.lightingConfig?.localLights],
  );
  const isLegacyLighting = normalizeLightingProfile(config.lightingConfig?.renderProfile) === LEGACY_LIGHTING_PROFILE;
  const previewModernLighting = isLegacyLighting
    && lightingPreview.showroomId === showroomId
    && Boolean(lightingPreview.config);
  const previewDistributionLights = distributionPreview.showroomId === showroomId
    && Array.isArray(distributionPreview.lights)
    ? distributionPreview.lights
    : null;
  const renderedLightingConfig = useMemo(
    () => {
      const profileConfig = previewModernLighting
        ? lightingPreview.config
        : config.lightingConfig;
      return previewDistributionLights
        ? { ...profileConfig, ceilingLights: previewDistributionLights }
        : profileConfig;
    },
    [
      config.lightingConfig,
      lightingPreview.config,
      previewDistributionLights,
      previewModernLighting,
    ],
  );
  const lightingRuntime = useMemo(
    () => resolveShowroomLightingRuntime(renderedLightingConfig),
    [renderedLightingConfig],
  );
  const selectedCeilingLight = useMemo(
    () => selectedLightKind !== "local"
      ? ceilingLights.find((light) => light.id === selectedLightId) ?? null
      : null,
    [ceilingLights, selectedLightId, selectedLightKind],
  );
  const selectedLocalLight = useMemo(
    () => selectedLightKind === "local"
      ? localLights.find((light) => light.id === selectedLightId) ?? null
      : null,
    [localLights, selectedLightId, selectedLightKind],
  );
  const selectedLight = selectedCeilingLight ?? selectedLocalLight;
  const signalPanelActivity = useCallback((side) => {
    const collapsed = side === "left"
      ? editorLayoutRef.current.leftCollapsed
      : editorLayoutRef.current.rightCollapsed;
    if (!collapsed) return;

    const existingTimer = panelActivityTimersRef.current[side];
    if (existingTimer) window.clearTimeout(existingTimer);
    setPanelActivity((current) => ({ ...current, [side]: true }));
    panelActivityTimersRef.current[side] = window.setTimeout(() => {
      setPanelActivity((current) => ({ ...current, [side]: false }));
      panelActivityTimersRef.current[side] = null;
    }, 1800);
  }, []);

  useEffect(() => {
    if (!panelActivityInitializedRef.current.left) {
      panelActivityInitializedRef.current.left = true;
      return;
    }
    signalPanelActivity("left");
  }, [assets.length, config.gallery?.length, leftPanelTab, placements.length, selectedPlacementId, signalPanelActivity]);

  useEffect(() => {
    if (!panelActivityInitializedRef.current.right) {
      panelActivityInitializedRef.current.right = true;
      return;
    }
    signalPanelActivity("right");
  }, [config, leftPanelTab, selectedLightId, selectedLightKind, selectedPlacementId, selectedWaypointId, signalPanelActivity]);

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
    lightingConfig: renderedLightingConfig,
    environmentConfig: {
      ...(config.environmentConfig ?? {}),
      hdrUrl: selectedEnvironment?.hdrUrl ?? config.environmentConfig?.hdrUrl ?? null,
      hdrPublicUrl: selectedEnvironment?.hdrPublicUrl ?? null,
      hdrReady: Boolean(selectedEnvironment),
      name: selectedEnvironment?.name ?? config.environmentConfig?.name ?? null,
    },
  }), [config, renderedLightingConfig, selectedEnvironment]);

  // The editor shares the viewer's generation-scoped lifecycle instead of
  // treating drei's global progress singleton as readiness. A model or HDR
  // that never settles now reaches a bounded, recoverable state.
  const sourceModelUrls = useMemo(() => uniqueVisibleModelUrls(canvasPlacements), [canvasPlacements]);
  const sourceEnvironmentUrl = sceneConfig.environmentConfig?.hdrReady === false
    ? null
    : sceneConfig.environmentConfig?.hdrPublicUrl ?? null;
  const sceneManifest = useMemo(() => [
    ...sourceModelUrls.map((url, index) => ({ id: `model:${index}`, url, required: true, canDegrade: false })),
    ...(sourceEnvironmentUrl ? [{ id: "environment", url: sourceEnvironmentUrl, required: true, canDegrade: true }] : []),
  ], [sourceEnvironmentUrl, sourceModelUrls]);
  const sceneGeneration = useMemo(
    () => `${showroomId}:${JSON.stringify(sceneManifest.map((item) => [item.id, item.url]))}`,
    [sceneManifest, showroomId],
  );
  const addAssetAtView = useCallback((asset) => {
    const camera = orbitRef.current?.object;
    const direction = new Vector3(0, -0.35, -1);
    camera?.getWorldDirection?.(direction);
    const position = resolvePlacementAtView({
      cameraPosition: camera?.position?.toArray?.(),
      cameraDirection: direction.toArray(),
      cameraTarget: orbitRef.current?.target?.toArray?.(),
      movementBounds: waypointMovementBounds,
      placements,
      boundsByPlacementId,
    });
    addPlacement(asset, { position });
    if (placements.length === 0) {
      recordShowroomEditorEvent("showroom_editor.first_asset_placed", { source: "asset_library", result: "succeeded" });
    }
  }, [addPlacement, boundsByPlacementId, placements, waypointMovementBounds]);
  const resourceProgress = useMemo(
    () => resourceProgressState.generation === sceneGeneration
      ? resourceProgressState
      : { active: false, errors: [], item: "", loaded: 0, progress: 100, total: 0 },
    [resourceProgressState, sceneGeneration],
  );
  const loadedModelUrls = useMemo(
    () => loadedModelsState.generation === sceneGeneration ? loadedModelsState.urls : [],
    [loadedModelsState, sceneGeneration],
  );
  const warmedUp = warmedUpGeneration === sceneGeneration;
  const lifecycle = useShowroomSceneLifecycle({
    generation: sceneGeneration,
    manifest: sceneManifest,
    timeouts: Object.fromEntries(sceneManifest.map((item) => [item.id, item.id === "environment" ? 12_000 : 30_000])),
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(TRANSFORM_SNAP_STORAGE_KEY, JSON.stringify(transformSnap));
    } catch {
      // A blocked storage preference must not prevent authoring.
    }
  }, [transformSnap]);

  useEffect(() => {
    try {
      window.localStorage.setItem(EDITOR_LAYOUT_STORAGE_KEY, JSON.stringify(editorLayout));
    } catch {
      // Layout preferences are non-critical.
    }
  }, [editorLayout]);

  useEffect(() => {
    editorLayoutRef.current = editorLayout;
  }, [editorLayout]);

  useEffect(() => () => {
    Object.values(panelActivityTimersRef.current).forEach((timer) => {
      if (timer) window.clearTimeout(timer);
    });
  }, []);

  useEffect(() => {
    const updateBypass = (event) => setTransformSnapBypassed(Boolean(event.shiftKey));
    const clearBypass = () => setTransformSnapBypassed(false);
    window.addEventListener("keydown", updateBypass);
    window.addEventListener("keyup", updateBypass);
    window.addEventListener("blur", clearBypass);
    return () => {
      window.removeEventListener("keydown", updateBypass);
      window.removeEventListener("keyup", updateBypass);
      window.removeEventListener("blur", clearBypass);
    };
  }, []);
  const lifecycleState = lifecycle.state;
  const resourceIdBySourceUrl = useMemo(
    () => new Map(sceneManifest.map((item) => [item.url, item.id])),
    [sceneManifest],
  );
  const runtimePlacements = useMemo(() => canvasPlacements.map((placement) => {
    const sourceUrl = placement.modelUrl || placement.asset?.publicUrl || null;
    const resourceId = sourceUrl ? resourceIdBySourceUrl.get(sourceUrl) : null;
    const attempt = resourceId ? lifecycleState.attempts[resourceId] ?? 0 : 0;
    if (!sourceUrl || attempt === 0) return placement;
    const retryUrl = withRetryCacheBuster(sourceUrl, attempt);
    return {
      ...placement,
      modelUrl: retryUrl,
      asset: placement.asset ? { ...placement.asset, publicUrl: retryUrl } : placement.asset,
    };
  }), [canvasPlacements, lifecycleState.attempts, resourceIdBySourceUrl]);
  const runtimeEnvironmentUrl = sourceEnvironmentUrl
    ? withRetryCacheBuster(sourceEnvironmentUrl, lifecycleState.attempts.environment ?? 0)
    : null;
  // A failed/timed-out HDR must not keep a suspense promise alive forever.
  // Temporarily remove it from the runtime scene so the default studio light
  // can render and the operator can retry the exact resource from the notice.
  const environmentUnavailable = ["failed", "timed_out"].includes(lifecycleState.resources.environment);
  const runtimeSceneConfig = useMemo(() => ({
    ...sceneConfig,
    environmentConfig: {
      ...sceneConfig.environmentConfig,
      hdrReady: environmentUnavailable ? false : sceneConfig.environmentConfig?.hdrReady,
      hdrPublicUrl: environmentUnavailable ? null : runtimeEnvironmentUrl,
    },
  }), [environmentUnavailable, runtimeEnvironmentUrl, sceneConfig]);
  const expectedModelUrls = useMemo(() => uniqueVisibleModelUrls(runtimePlacements), [runtimePlacements]);
  const resourceIdByRuntimeUrl = useMemo(() => {
    const ids = new Map();
    for (const sourceUrl of sourceModelUrls) {
      const id = resourceIdBySourceUrl.get(sourceUrl);
      ids.set(withRetryCacheBuster(sourceUrl, lifecycleState.attempts[id] ?? 0), id);
    }
    if (sourceEnvironmentUrl) ids.set(runtimeEnvironmentUrl, "environment");
    return ids;
  }, [lifecycleState.attempts, resourceIdBySourceUrl, runtimeEnvironmentUrl, sourceEnvironmentUrl, sourceModelUrls]);
  const loadedModelUrlSet = useMemo(() => new Set(loadedModelUrls), [loadedModelUrls]);
  const loadedCriticalAssets = expectedModelUrls.filter((url) => loadedModelUrlSet.has(url)).length;
  const hasUnreportedModelLoads = expectedModelUrls.length > 0 && loadedCriticalAssets < expectedModelUrls.length;
  const assetLoading = hasUnreportedModelLoads && resourceProgress.active;
  const hasTrackedResources = sceneManifest.length > 0;
  const lifecycleLoading = hasTrackedResources && ["loading", "assembled"].includes(lifecycleState.status);
  const lifecycleFailed = hasTrackedResources && lifecycleState.status === "failed";
  const combinedLoading = lifecycleLoading || assetLoading || (!warmedUp && resourceProgress.active);
  // Decorations with no fetchable model (for example an incomplete placement
  // surfaced by readiness validation) do not have a warm-up resource. They
  // must not hide normal camera/view controls forever merely because there is
  // nothing for SceneWarmupBridge to report ready.
  const sceneReady = !hasTrackedResources || (warmedUp && !combinedLoading && !lifecycleFailed);
  const loadingPercent = expectedModelUrls.length > 0
    ? Math.min(100, Math.round((loadedCriticalAssets / expectedModelUrls.length) * 100))
    : Math.round(resourceProgress.progress ?? 100);

  const handlePreviewModernLighting = useCallback(() => {
    setLightingPreview({
      showroomId,
      config: createStudioLightingConfig(config.lightingConfig),
    });
    invalidateCanvasRef.current?.();
  }, [config.lightingConfig, showroomId]);

  const handleCancelModernLightingPreview = useCallback(() => {
    setLightingPreview({ showroomId: null, config: null });
    invalidateCanvasRef.current?.();
  }, []);

  const handleUpdateModernLightingPreview = useCallback((patch) => {
    setLightingPreview((current) => {
      if (current.showroomId !== showroomId || !current.config) return current;
      return {
        ...current,
        config: {
          ...current.config,
          ...patch,
        },
      };
    });
    invalidateCanvasRef.current?.();
  }, [showroomId]);

  const handleApplyModernLighting = useCallback(() => {
    updateLightingConfig(
      previewModernLighting
        ? lightingPreview.config
        : createStudioLightingConfig(config.lightingConfig),
    );
    setLightingPreview({ showroomId: null, config: null });
    invalidateCanvasRef.current?.();
  }, [
    config.lightingConfig,
    lightingPreview.config,
    previewModernLighting,
    updateLightingConfig,
  ]);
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
  const publishStatusText = `${t("shell.publishLabel")}: ${checklist?.valid && !checklist?.stale ? t("shell.ready") : t("shell.issues")}`;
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
      exteriorConfig: sceneConfig.exteriorConfig,
      lightingConfig: config.lightingConfig,
      roomConfig: config.roomConfig,
      selectedPlacementId,
      spaceType: config.spaceType,
      editorDisplay: display,
      viewportOptions,
    }),
    [canvasPlacements, config.lightingConfig, config.roomConfig, config.spaceType, display, hoveredPlacementId, sceneConfig.environmentConfig, sceneConfig.exteriorConfig, selectedPlacementId, viewportOptions],
  );
  // R3F treats renderer/camera configuration as imperative store updates.
  // Keep these structural props referentially stable during ordinary editor
  // state changes (selection, bounds reports, asset paging), otherwise a
  // dense scene can repeatedly reconfigure the Canvas and recurse through
  // its resize subscription.
  const canvasDpr = useMemo(() => [1, quality.dpr], [quality.dpr]);
  const canvasGl = useMemo(() => ({
    antialias: true,
    alpha: false,
    preserveDrawingBuffer: true,
    toneMappingExposure: lightingRuntime.exposure,
  }), [lightingRuntime.exposure]);
  const canvasShadows = useMemo(
    () => (lightingRuntime.shadowsEnabled && quality.shadowEnabled ? { type: SHADOW_MAP_TYPE } : false),
    [lightingRuntime.shadowsEnabled, quality.shadowEnabled],
  );
  const canvasCamera = useMemo(() => ({
    position: config.startCamera?.position ?? [5, 4, 7],
    fov: config.startCamera?.fov ?? 50,
  }), [config.startCamera?.fov, config.startCamera?.position]);

  const invalidateCanvas = useCallback(() => {
    invalidateCanvasRef.current?.();
  }, []);

  useEffect(() => {
    invalidateCanvas();
  }, [canvasVersionKey, invalidateCanvas]);

  const handleSceneReady = useCallback(() => {
    setWarmedUpGeneration((current) => current === sceneGeneration ? current : sceneGeneration);
    if (hasTrackedResources) lifecycle.completeRendererPreparation("ready");
    recordShowroomEditorEvent("showroom_editor.ready", { result: "succeeded" });
    if (editorOpenedAtRef.current != null) {
      recordShowroomEditorEvent("showroom_editor.task_duration", { action: "open_to_ready", result: "succeeded" }, performance.now() - editorOpenedAtRef.current);
    }
  }, [hasTrackedResources, lifecycle, sceneGeneration]);

  useEffect(() => {
    function syncFullscreen() {
      setIsFullscreen(Boolean(document.fullscreenElement));
    }
    document.addEventListener("fullscreenchange", syncFullscreen);
    return () => document.removeEventListener("fullscreenchange", syncFullscreen);
  }, []);

  const refreshChecklist = useCallback(async ({ showLoading = true } = {}) => {
    if (!showroomId) return null;
    const validationState = useShowroomEditorStore.getState();
    if (showLoading) setChecklistLoading(true);
    try {
      const nextChecklist = await validateShowroomEditor(showroomId, adminApiKey);
      setChecklist(nextChecklist, {
        expectedEditRevision: validationState.editRevision,
        expectedDraftVersion: validationState.draftVersion,
      });
      recordShowroomEditorEvent("showroom_editor.validation", { source: "readiness", result: nextChecklist.valid ? "succeeded" : "failed", reason: nextChecklist.valid ? "valid" : "invalid" });
      return nextChecklist;
    } catch (error) {
      recordShowroomEditorEvent("showroom_editor.validation", { source: "readiness", result: "failed", reason: error?.status === 401 ? "session" : "request" });
      setSaveError(error);
      return null;
    } finally {
      if (showLoading) setChecklistLoading(false);
    }
  }, [adminApiKey, setChecklist, setSaveError, showroomId]);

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
        editorOpenedAtRef.current = performance.now();
        recordShowroomEditorEvent("showroom_editor.opened", { result: "succeeded" });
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
  }, [showroomId, adminApiKey, submitForReviewAllowed, setReviews]);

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

  const setTransformFromObject = useCallback(() => {
    if (!selectedPlacement || selectedPlacement.editorLocked) return;
    const object = objectRefs.current.get(selectedPlacement.id);
    if (!object) return;
    updatePlacement(selectedPlacement.id, snapPlacementTransformPatch({
      position: object.position.toArray(),
      rotation: [object.rotation.x, object.rotation.y, object.rotation.z],
      scale: object.scale.toArray(),
    }, transformSnap, { bypass: transformSnapBypassed }), "transform_placement");
  }, [selectedPlacement, transformSnap, transformSnapBypassed, updatePlacement]);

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
    if (!pendingWork.canLeaveSafely) {
      setConfirmLeave(true);
      return;
    }
    onNavigate("/admin/showrooms");
  }, [onNavigate, pendingWork.canLeaveSafely]);

  // Browser reload/close bypasses the app router. Only arm the native prompt
  // while something can still be lost, so a clean editor never nags users.
  useEffect(() => {
    if (pendingWork.canLeaveSafely) return undefined;
    const warnBeforeUnload = (event) => {
      event.preventDefault();
      event.returnValue = "";
      return "";
    };
    window.addEventListener("beforeunload", warnBeforeUnload);
    return () => window.removeEventListener("beforeunload", warnBeforeUnload);
  }, [pendingWork.canLeaveSafely]);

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
  }, [adminApiKey, selectedPlacement, setSaveError]);

  const openProductCreateDialog = useCallback(() => {
    if (!selectedPlacement?.assetId) return;
    const suggestedName = selectedPlacement.instanceLabel || selectedPlacement.asset?.metadata?.name || t("createProduct.newProductDefaultName");
    setProductCreateContext({ assetId: selectedPlacement.assetId, initialName: suggestedName });
  }, [selectedPlacement, t]);

  // X3 (MAINT-001): local-capture/promotion saga — see
  // showroom-editor/useLocalCapturePromotion.js. Called here (same position
  // as the original inline code) since it needs config/showroomMeta/
  // invalidateCanvas/the store setters above, all already assigned by now.
  const {
    promotionState,
    setPromotionState,
    handleCaptureThumbnail,
    handleCaptureGalleryImage,
    resolvePendingLocalCaptures,
  } = useLocalCapturePromotion({
    viewportRef,
    invalidateCanvas,
    config,
    showroomId,
    showroomMeta,
    adminApiKey,
    toast,
    t,
    setSaveError,
    setAssets,
    setThumbnailAsset,
    addGalleryImage,
    resolveLocalCapture,
  });

  // X3 (MAINT-001): save/publish/review network orchestration — see
  // showroom-editor/useShowroomDraftController.js. Called here (rather than
  // alongside useShowroomDraftState above) because it needs
  // resolvePendingLocalCaptures, which isn't assigned until now.
  const {
    saveDraft,
    reloadLatestDraft,
    keepMyChanges,
    changeStatus,
    publish,
    restoreDraftRevision,
    submitForReview,
  } = useShowroomDraftActions(draftState, { showroomId, adminApiKey, toast, t, resolvePendingLocalCaptures });

  const discardAndUnpublish = useCallback(async () => {
    setUnpublishBusy(true);
    try {
      const changed = await changeStatus("DRAFT");
      if (changed) setConfirmUnpublish(false);
    } finally {
      setUnpublishBusy(false);
    }
  }, [changeStatus]);

  const saveAndUnpublish = useCallback(async () => {
    setUnpublishBusy(true);
    try {
      const saved = await saveDraft(false);
      if (!saved) {
        // A conflict/session failure needs its dedicated recovery dialog, not
        // a destructive-status dialog layered on top of it.
        setConfirmUnpublish(false);
        return;
      }
      const changed = await changeStatus("DRAFT");
      if (changed) setConfirmUnpublish(false);
    } finally {
      setUnpublishBusy(false);
    }
  }, [changeStatus, saveDraft]);

  useEffect(() => {
    // Pause autosave while a conflict or session-expiry is pending so we do not
    // hammer the server with the same stale/unauthorized request. Positioned
    // after useShowroomDraftActions (not with the other effects above) since
    // it needs saveDraft, which isn't assigned until here.
    if (!isDirty || conflict || sessionExpired) return;
    if (autosaveRef.current) window.clearTimeout(autosaveRef.current);
    autosaveRef.current = window.setTimeout(() => {
      void saveDraft(false, { auto: true });
    }, AUTOSAVE_MS);
    return () => window.clearTimeout(autosaveRef.current);
  }, [isDirty, config, conflict, sessionExpired]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleRetryPromotion = useCallback(async () => {
    if (!promotionState?.failed?.length) return;
    const preflight = await resolvePendingLocalCaptures(promotionState.failed);
    if (preflight.ok) await saveDraft();
  }, [promotionState, resolvePendingLocalCaptures, saveDraft]);

  const handleToggleLock = useCallback((id, editorLocked) => {
    updatePlacement(id, { editorLocked }, editorLocked ? "lock_placement" : "unlock_placement");
  }, [updatePlacement]);

  const handleToggleVisible = useCallback((id, visible) => {
    updatePlacement(id, { visible }, "toggle_placement");
  }, [updatePlacement]);

  const handlePlacementPatch = useCallback((patch) => {
    if (selectedPlacement) updatePlacement(
      selectedPlacement.id,
      snapPlacementTransformPatch(patch, transformSnap, { bypass: transformSnapBypassed }),
    );
  }, [selectedPlacement, transformSnap, transformSnapBypassed, updatePlacement]);

  const selectedPlacements = useMemo(
    () => placements.filter((placement) => selectedPlacementIds.includes(placement.id)),
    [placements, selectedPlacementIds],
  );
  const applyBatchLayout = useCallback((operation, axis, edge = "center") => {
    const patches = operation === "distribute"
      ? distributePlacementPatches(selectedPlacements, boundsByPlacementId, axis)
      : alignPlacementPatches(selectedPlacements, boundsByPlacementId, axis, edge);
    updatePlacements(patches, `${operation}_placements_${axis}_${edge}`);
  }, [boundsByPlacementId, selectedPlacements, updatePlacements]);

  const handleUnlockPlacement = useCallback(() => {
    if (selectedPlacement) updatePlacement(selectedPlacement.id, { editorLocked: false }, "unlock_placement");
  }, [selectedPlacement, updatePlacement]);

  const clearEditorSelection = useCallback(() => {
    setSelectedWaypointId(null);
    setSelectedLightId(null);
    setSelectedLightKind(null);
    setSelectedLightObject(null);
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

  const focusLightById = useCallback((lightId, lightKind = "ceiling") => {
    if (!orbitRef.current) return;
    const lights = lightKind === "local" ? localLights : ceilingLights;
    const light = lights.find((item) => item.id === lightId);
    if (!light) return;
    const controls = orbitRef.current;
    const target = new Vector3(light.position[0], light.position[1], light.position[2]);
    const direction = controls.object.position.clone().sub(controls.target || new Vector3()).normalize();
    if (!Number.isFinite(direction.length()) || direction.length() === 0) direction.set(1, 0.6, 1).normalize();
    controls.target.copy(target);
    controls.object.position.copy(target).add(direction.multiplyScalar(4));
    controls.update();
    invalidateCanvas();
  }, [ceilingLights, invalidateCanvas, localLights]);

  const handleSelectPlacement = useCallback((placementId, event) => {
    if (waypointPreviewId) cancelWaypointPreviewRef.current(false);
    setLeftPanelTab("scene");
    setSelectedWaypointId(null);
    setSelectedLightId(null);
    setSelectedLightKind(null);
    setSelectedLightObject(null);
    if (placementId) setLightAimPlacementId(placementId);
    const additive = Boolean(event?.ctrlKey || event?.metaKey);
    const anchorIndex = placements.findIndex((placement) => placement.id === selectedPlacementId);
    const targetIndex = placements.findIndex((placement) => placement.id === placementId);
    const rangeIds = event?.shiftKey && anchorIndex >= 0 && targetIndex >= 0
      ? placements.slice(Math.min(anchorIndex, targetIndex), Math.max(anchorIndex, targetIndex) + 1).map((placement) => placement.id)
      : null;
    selectPlacement(placementId, { additive, rangeIds });
  }, [placements, selectPlacement, selectedPlacementId, waypointPreviewId]);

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
    if (visitorPreviewActive) return;
    if (activeCanvasTool === CANVAS_TOOLS.CAMERA || modifierState.dragging) return;
    if (placingLightOnSurface) return;
    handleSelectPlacement(resolveClickedPlacement(placementId, event));
  }, [activeCanvasTool, handleSelectPlacement, modifierState.dragging, placingLightOnSurface, resolveClickedPlacement, visitorPreviewActive]);

  const handlePlacementDoubleClick = useCallback((placementId, event) => {
    if (visitorPreviewActive) return;
    const resolvedId = resolveClickedPlacement(placementId, event);
    handleSelectPlacement(resolvedId);
    focusPlacementById(resolvedId);
  }, [focusPlacementById, handleSelectPlacement, resolveClickedPlacement, visitorPreviewActive]);

  const handleSelectWaypoint = useCallback((waypointId) => {
    if (waypointPreviewId && waypointId !== waypointPreviewId) cancelWaypointPreviewRef.current(false);
    setLeftPanelTab("waypoints");
    selectPlacement(null);
    setSelectedLightId(null);
    setSelectedLightKind(null);
    setSelectedLightObject(null);
    setSelectedWaypointId(waypointId);
    focusWaypoint(waypointId);
  }, [focusWaypoint, selectPlacement, waypointPreviewId]);

  const handleSelectLight = useCallback((lightId, lightKind = "ceiling") => {
    if (waypointPreviewId) cancelWaypointPreviewRef.current(false);
    setLeftPanelTab("lighting");
    selectPlacement(null);
    setSelectedWaypointId(null);
    setSelectedLightObject(null);
    setSelectedLightId(lightId);
    setSelectedLightKind(lightId ? lightKind : null);
    if (lightId) {
      setLeftPanelTab("lighting");
      focusLightById(lightId, lightKind);
    }
  }, [focusLightById, selectPlacement, waypointPreviewId]);

  const handleSelectLightNoFocus = useCallback((lightId, lightKind = "ceiling") => {
    if (waypointPreviewId) cancelWaypointPreviewRef.current(false);
    setLeftPanelTab("lighting");
    selectPlacement(null);
    setSelectedWaypointId(null);
    setSelectedLightObject(null);
    setSelectedLightId(lightId);
    setSelectedLightKind(lightId ? lightKind : null);
  }, [selectPlacement, waypointPreviewId]);

  const handleStartPlaceLightOnSurface = useCallback((type) => {
    setPlacingLightType(type === CEILING_LIGHT_TYPES.SPOT ? CEILING_LIGHT_TYPES.SPOT : CEILING_LIGHT_TYPES.PANEL);
    setPlacingLightOnSurface(true);
    setCanvasTool(CANVAS_TOOLS.SELECT);
    clearEditorSelection();
  }, [clearEditorSelection, setCanvasTool]);

  const stopLightPlacement = useCallback(() => {
    setPlacingLightOnSurface(false);
  }, []);

  const handlePlaceLightAtPoint = useCallback((point) => {
    if (ceilingLights.length >= MAX_CEILING_LIGHTS) {
      stopLightPlacement();
      return;
    }
    const nextLight = createCeilingLight(placingLightType, {
      patch: { position: [point.x, point.y - 0.02, point.z] },
    });
    const nextLights = normalizeCeilingLights([...(ceilingLights ?? []), nextLight]);
    updateLightingConfig(
      { ceilingLights: nextLights },
      "place_ceiling_light",
      { coalesce: false },
    );
    setLeftPanelTab("lighting");
    handleSelectLightNoFocus(nextLight.id);
    invalidateCanvas();
    if (nextLights.length >= MAX_CEILING_LIGHTS) stopLightPlacement();
  }, [ceilingLights, handleSelectLightNoFocus, invalidateCanvas, placingLightType, stopLightPlacement, updateLightingConfig]);

  const handleAddCeilingLight = useCallback((type) => {
    if (ceilingLights.length >= MAX_CEILING_LIGHTS) return;
    const nextLight = createCeilingLight(type, { roomConfig: config.roomConfig });
    const nextLights = normalizeCeilingLights([...(ceilingLights ?? []), nextLight]);
    updateLightingConfig(
      { ceilingLights: nextLights },
      "add_ceiling_light",
      { coalesce: false },
    );
    setLeftPanelTab("lighting");
    handleSelectLight(nextLight.id);
    invalidateCanvas();
  }, [ceilingLights, config.roomConfig, handleSelectLight, invalidateCanvas, updateLightingConfig]);

  const handleUpdateCeilingLight = useCallback((lightId, patch) => {
    if (patch?.castShadow === true) {
      const selectedAlreadyUsesShadow = ceilingLights.some(
        (light) => light.id === lightId && light.type === CEILING_LIGHT_TYPES.SPOT && light.castShadow === true,
      );
      const shadowCount = ceilingLights.filter(
        (light) => light.type === CEILING_LIGHT_TYPES.SPOT && light.castShadow === true,
      ).length;
      if (!selectedAlreadyUsesShadow && shadowCount >= MAX_SHADOW_SPOTLIGHTS) {
        toast?.(t("toasts.shadowBudgetReached", { max: MAX_SHADOW_SPOTLIGHTS }));
        return;
      }
    }
    updateLightingConfig({ ceilingLights: updateCeilingLight(ceilingLights, lightId, patch) });
    invalidateCanvas();
  }, [ceilingLights, invalidateCanvas, t, toast, updateLightingConfig]);

  const handleAddLocalLight = useCallback(() => {
    if (localLights.length >= MAX_LOCAL_LIGHTS) return;
    const target = orbitRef.current?.target ?? new Vector3();
    const nextLight = createLocalLight(LOCAL_LIGHT_TYPES.POINT, {
      position: [target.x, Math.max(0.2, target.y + 1.4), target.z],
    });
    updateLightingConfig(
      { localLights: [...localLights, nextLight] },
      "add_local_light",
    );
    setLeftPanelTab("lighting");
    handleSelectLight(nextLight.id, "local");
    invalidateCanvas();
  }, [handleSelectLight, invalidateCanvas, localLights, updateLightingConfig]);

  const handleUpdateLocalLight = useCallback((lightId, patch) => {
    updateLightingConfig({ localLights: updateLocalLight(localLights, lightId, patch) });
    invalidateCanvas();
  }, [invalidateCanvas, localLights, updateLightingConfig]);

  const handleRemoveLocalLight = useCallback((lightId) => {
    updateLightingConfig({ localLights: removeLocalLight(localLights, lightId) });
    if (selectedLightId === lightId) {
      setSelectedLightId(null);
      setSelectedLightKind(null);
      setSelectedLightObject(null);
    }
    invalidateCanvas();
  }, [invalidateCanvas, localLights, selectedLightId, updateLightingConfig]);

  const handleDuplicateLocalLight = useCallback((lightId) => {
    const nextLights = duplicateLocalLight(localLights, lightId);
    if (nextLights.length === localLights.length) return;
    const newLight = nextLights[nextLights.length - 1];
    updateLightingConfig({ localLights: nextLights });
    if (newLight) handleSelectLight(newLight.id, "local");
    invalidateCanvas();
  }, [handleSelectLight, invalidateCanvas, localLights, updateLightingConfig]);

  const handleUpdateSelectedLight = useCallback((lightId, patch) => {
    if (selectedLightKind === "local") {
      handleUpdateLocalLight(lightId, patch);
      return;
    }
    handleUpdateCeilingLight(lightId, patch);
  }, [handleUpdateCeilingLight, handleUpdateLocalLight, selectedLightKind]);

  const setTransformFromLight = useCallback(() => {
    if (!selectedLightObject || !selectedLightId) return;
    const { x, y, z } = selectedLightObject.position;
    handleUpdateSelectedLight(selectedLightId, { position: [x, y, z] });
  }, [handleUpdateSelectedLight, selectedLightId, selectedLightObject]);

  const handleRemoveCeilingLight = useCallback((lightId) => {
    updateLightingConfig({ ceilingLights: removeCeilingLight(ceilingLights, lightId) });
    if (selectedLightId === lightId) {
      setSelectedLightId(null);
      setSelectedLightKind(null);
      setSelectedLightObject(null);
    }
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

  const handleRemoveSelectedLight = useCallback((lightId) => {
    if (selectedLightKind === "local") {
      handleRemoveLocalLight(lightId);
      return;
    }
    handleRemoveCeilingLight(lightId);
  }, [handleRemoveCeilingLight, handleRemoveLocalLight, selectedLightKind]);

  const handleAutoDistribute = useCallback((count, type) => {
    const nextLights = previewDistributionLights
      ?? autoDistributeCeilingLights(count, type, config.roomConfig);
    if (nextLights.length === 0) return;
    updateLightingConfig({ ceilingLights: nextLights });
    setDistributionPreview({ showroomId: null, lights: null });
    setSelectedLightId(null);
    setSelectedLightKind(null);
    setSelectedLightObject(null);
    invalidateCanvas();
  }, [
    config.roomConfig,
    invalidateCanvas,
    previewDistributionLights,
    updateLightingConfig,
  ]);

  const handlePreviewAutoDistribute = useCallback((count, type) => {
    const nextLights = autoDistributeCeilingLights(count, type, config.roomConfig);
    if (nextLights.length === 0) return;
    setDistributionPreview({ showroomId, lights: nextLights });
    invalidateCanvas();
  }, [config.roomConfig, invalidateCanvas, showroomId]);

  const handleCancelAutoDistribute = useCallback(() => {
    setDistributionPreview({ showroomId: null, lights: null });
    invalidateCanvas();
  }, [invalidateCanvas]);

  const handleAttachLightToCeiling = useCallback((lightId) => {
    const light = ceilingLights.find((item) => item.id === lightId);
    if (!light) return;
    const [lx, , lz] = light.position;
    const y = ceilingHeightFromRoom(config.roomConfig);
    handleUpdateCeilingLight(lightId, { position: [lx, y, lz] });
  }, [ceilingLights, config.roomConfig, handleUpdateCeilingLight]);

  const handleAttachAllLightsToCeiling = useCallback(() => {
    updateLightingConfig({
      ceilingLights: ceilingLights.map((light) => attachCeilingLightToCeiling(light, config.roomConfig)),
    });
    invalidateCanvas();
  }, [ceilingLights, config.roomConfig, invalidateCanvas, updateLightingConfig]);

  const handleCenterLightInView = useCallback((lightId) => {
    if (!orbitRef.current) return;
    const { x, z } = orbitRef.current.target;
    const localLight = localLights.find((light) => light.id === lightId);
    const y = localLight?.position?.[1] ?? ceilingHeightFromRoom(config.roomConfig);
    handleUpdateSelectedLight(lightId, { position: [x, y, z] });
  }, [config.roomConfig, handleUpdateSelectedLight, localLights]);

  const handleAimLightAtSelectedProduct = useCallback((lightId) => {
    const placementId = selectedPlacementId ?? lightAimPlacementId;
    if (!placementId) return;
    const bounds = boundsByPlacementId[placementId];
    handleUpdateCeilingLight(lightId, { target: targetFromBounds(bounds) });
  }, [boundsByPlacementId, handleUpdateCeilingLight, lightAimPlacementId, selectedPlacementId]);

  const handleCanvasPointerDown = useCallback((event) => {
    if (visitorPreviewActive) return;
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
  }, [activeCanvasTool, modifierState.altKey, modifierState.rightMouse, modifierState.spaceKey, visitorPreviewActive]);

  const handleCanvasPointerUp = useCallback((event) => {
    if (!pointerIntentRef.current) return;
    pointerIntentRef.current.lastUp = { clientX: event.clientX, clientY: event.clientY };
  }, []);

  const handlePointerMissed = useCallback((event) => {
    if (visitorPreviewActive) return;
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
  }, [activeCanvasTool, clearEditorSelection, modifierState.altKey, modifierState.dragging, modifierState.rightMouse, modifierState.spaceKey, placingLightOnSurface, visitorPreviewActive]);

  const handleBrowseAssets = useCallback(() => {
    cancelWaypointPreviewRef.current(false);
    setLeftPanelTab("assets");
  }, []);

  const toggleEditorPanel = useCallback((side) => {
    const key = side === "left" ? "leftCollapsed" : "rightCollapsed";
    setEditorLayout((current) => ({ ...current, [key]: !current[key] }));
  }, []);

  const resizeEditorPanel = useCallback((side, delta) => {
    const key = side === "left" ? "leftWidth" : "rightWidth";
    setEditorLayout((current) => ({ ...current, [key]: clampWidth(current[key] + delta, current[key]) }));
  }, []);

  const handleCanvasInvalidateReady = useCallback((invalidate) => {
    invalidateCanvasRef.current = invalidate;
  }, []);

  const handleSceneMetrics = useCallback((metrics) => {
    setSceneMetrics((current) => mergeSceneMetrics(current, metrics));
  }, []);
  const handleResourceProgress = useCallback((progress) => {
    setResourceProgressState((current) => {
      const next = { generation: sceneGeneration, ...progress };
      const sameErrors = current.errors.length === next.errors.length
        && current.errors.every((error, index) => error === next.errors[index]);
      if (
        current.generation === next.generation
        && current.active === next.active
        && current.item === next.item
        && current.loaded === next.loaded
        && current.progress === next.progress
        && current.total === next.total
        && sameErrors
      ) return current;
      return next;
    });
  }, [sceneGeneration]);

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

  const executeEditorCommand = useCallback((commandId) => {
    // Window key events may land after Zustand has committed an undo/redo but
    // before React has replaced this callback's closure. Read selection from
    // the store at command time so rapid keyboard sequences never operate on
    // the previous render's selection.
    const currentEditorState = useShowroomEditorStore.getState();
    const currentSelectedPlacementIds = currentEditorState.selectedPlacementIds;
    const currentSelectedPlacement = currentEditorState.draftConfig.placements?.find(
      (placement) => placement.id === currentEditorState.selectedPlacementId,
    );
    const tool = commandToCanvasTool(commandId);
    if (tool) {
      if (TRANSFORM_TOOL_MODES[tool] && !currentSelectedPlacement) return false;
      setCanvasTool(tool);
      return true;
    }
    if (commandId === "save") {
      void saveDraft();
      return true;
    }
    if (commandId === "undo") {
      undo();
      return true;
    }
    if (commandId === "redo") {
      redo();
      return true;
    }
    if (commandId === "focus") {
      focusSelectedCanvasItem();
      return true;
    }
    if (commandId === "delete-selected") {
      // Match the outliner action menu: a lock protects transforms, not an
      // intentional remove (which remains recoverable through Undo).
      if (!currentSelectedPlacement) return false;
      removePlacements(currentSelectedPlacementIds);
      return true;
    }
    if (commandId === "duplicate-selected") {
      if (currentSelectedPlacementIds.length === 0) return false;
      duplicatePlacements(currentSelectedPlacementIds);
      return true;
    }
    if (commandId === "copy-selected") {
      if (currentSelectedPlacementIds.length === 0) return false;
      copyPlacements(currentSelectedPlacementIds);
      return true;
    }
    if (commandId === "paste") {
      if (useShowroomEditorStore.getState().placementClipboard.length === 0) return false;
      pastePlacements();
      return true;
    }
    if (commandId === "escape") {
      if (placingLightOnSurface) {
        stopLightPlacement();
      } else if (placingWaypoint) {
        setPlacingWaypoint(false);
      } else if (activeCanvasTool === CANVAS_TOOLS.CAMERA) {
        setCanvasTool(CANVAS_TOOLS.SELECT);
      } else {
        clearEditorSelection();
      }
      return true;
    }
    return false;
  }, [activeCanvasTool, clearEditorSelection, copyPlacements, duplicatePlacements, focusSelectedCanvasItem, pastePlacements, placingLightOnSurface, placingWaypoint, redo, removePlacements, saveDraft, setCanvasTool, stopLightPlacement, undo]);

  // Register the global shortcut listener once. Rebinding it whenever a save,
  // selection, or tool state re-renders creates a small unsubscribe/subscribe
  // gap; a fast Ctrl+Z immediately after Save can otherwise be lost in a
  // production build. The listener reads current state from refs/store below.
  const editorKeyboardContextRef = useRef(null);
  const executeEditorCommandRef = useRef(null);
  useLayoutEffect(() => {
    editorKeyboardContextRef.current = {
      cameraNavigationActive,
      placingLightOnSurface,
      stopLightPlacement,
    };
    executeEditorCommandRef.current = executeEditorCommand;
  }, [cameraNavigationActive, executeEditorCommand, placingLightOnSurface, stopLightPlacement]);

  useEffect(() => {
    function handleKeyDown(event) {
      const context = editorKeyboardContextRef.current;
      const modalOpen = Boolean(document.querySelector('[role="dialog"][aria-modal="true"], dialog[open]'));
      // Dialogs own their keyboard interaction completely. This check must
      // precede the surface-light Enter shortcut as well as normal commands.
      if (modalOpen) return;
      if (
        context?.placingLightOnSurface
        && event.key === "Enter"
        && !event.target?.closest?.("input, textarea, select, [contenteditable='true']")
      ) {
        event.preventDefault();
        context.stopLightPlacement();
        return;
      }
      // Same timing rule as executeEditorCommand: this listener is deliberately
      // global, so resolve eligibility from the current editor state instead
      // of the render that registered the listener.
      const currentEditorState = useShowroomEditorStore.getState();
      const commandId = resolveEditorCommandShortcut(event, {
        cameraNavigationActive: Boolean(context?.cameraNavigationActive),
        canDeleteSelection: Boolean(currentEditorState.selectedPlacementId),
        canCopySelection: currentEditorState.selectedPlacementIds.length > 0,
        canPaste: currentEditorState.placementClipboard.length > 0,
        modalOpen,
      });
      if (!commandId) return;
      if (commandId !== "camera-key") event.preventDefault();
      executeEditorCommandRef.current?.(commandId);
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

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

  // A local-only visitor pass: current unsaved edits are rendered but are never
  // persisted. The external preview link remains available for sharing a
  // server-backed draft with another reviewer.
  const enterVisitorPreview = useCallback(() => {
    if (!orbitRef.current || visitorPreviewActive) return;
    cancelWaypointPreviewRef.current(false);
    const controls = orbitRef.current;
    visitorPreviewRestoreRef.current = {
      activeTool: requestedCanvasTool,
      position: controls.object.position.toArray(),
      target: controls.target.toArray(),
    };
    const entry = navigation.mode === "guided_waypoints"
      ? navigation.waypoints.find((waypoint) => waypoint.isEntry) ?? navigation.waypoints[0]
      : null;
    const position = entry
      ? [entry.position[0], entry.position[1] + eyeHeight, entry.position[2]]
      : [spawnPoint.position[0], spawnPoint.position[1] + eyeHeight, spawnPoint.position[2]];
    const direction = entry
      ? yawPitchToDirection(entry.facingYaw ?? 0, entry.facingPitch ?? 0)
      : spawnPoint.direction;
    controls.object.position.fromArray(position);
    controls.target.set(position[0] + direction[0], position[1] + direction[1], position[2] + direction[2]);
    controls.update();
    setCanvasTool(CANVAS_TOOLS.CAMERA);
    setVisitorPreviewActive(true);
    recordShowroomEditorEvent("showroom_editor.preview_entered", { source: "in_editor", result: "succeeded" });
    invalidateCanvas();
  }, [eyeHeight, invalidateCanvas, navigation.mode, navigation.waypoints, requestedCanvasTool, setCanvasTool, spawnPoint, visitorPreviewActive]);

  const exitVisitorPreview = useCallback(() => {
    const restore = visitorPreviewRestoreRef.current;
    if (restore && orbitRef.current) {
      orbitRef.current.object.position.fromArray(restore.position);
      orbitRef.current.target.fromArray(restore.target);
      orbitRef.current.update();
      setCanvasTool(restore.activeTool);
    }
    visitorPreviewRestoreRef.current = null;
    setVisitorPreviewActive(false);
    invalidateCanvas();
  }, [invalidateCanvas, setCanvasTool]);

  useEffect(() => {
    if (!visitorPreviewActive) return undefined;
    const onKeyDown = (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      exitVisitorPreview();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [exitVisitorPreview, visitorPreviewActive]);

  const startWaypointPreview = useCallback((waypointId) => {
    if (!orbitRef.current) return;
    const waypoint = navigation.waypoints.find((w) => w.id === waypointId);
    if (!waypoint) return;
    const controls = orbitRef.current;
    waypointPreviewRestoreRef.current = {
      position: controls.object.position.toArray(),
      target: controls.target.toArray(),
    };
    waypointPreviewPoseRef.current = createWaypointPreviewPose(waypoint, eyeHeight);
    const pose = waypointPreviewPoseRef.current;
    const direction = yawPitchToDirection(pose.yaw, pose.pitch);
    controls.object.position.fromArray(pose.position);
    controls.target.set(pose.position[0] + direction[0], pose.position[1] + direction[1], pose.position[2] + direction[2]);
    controls.update();
    setWaypointPreviewId(waypointId);
    invalidateCanvas();
  }, [eyeHeight, invalidateCanvas, navigation.waypoints]);

  const cancelWaypointPreview = useCallback((restoreCamera = true) => {
    const restore = waypointPreviewRestoreRef.current;
    if (restoreCamera && restore && orbitRef.current) {
      orbitRef.current.object.position.fromArray(restore.position);
      orbitRef.current.target.fromArray(restore.target);
      orbitRef.current.update();
      invalidateCanvas();
    }
    waypointPreviewPoseRef.current = null;
    waypointPreviewRestoreRef.current = null;
    setWaypointPreviewId(null);
  }, [invalidateCanvas]);

  useEffect(() => {
    cancelWaypointPreviewRef.current = cancelWaypointPreview;
  }, [cancelWaypointPreview]);

  const handleLeftPanelTabChange = useCallback((tab) => {
    if (tab === "waypoints") {
      setSelectedLightId(null);
      setSelectedLightKind(null);
      setSelectedLightObject(null);
    }
    if (tab !== "waypoints" && waypointPreviewId) cancelWaypointPreview(false);
    setLeftPanelTab(tab);
  }, [cancelWaypointPreview, waypointPreviewId]);

  const openPublishReadiness = useCallback(() => {
    clearEditorSelection();
    handleLeftPanelTabChange("scene");
    window.requestAnimationFrame(() => {
      document.getElementById("showroom-publish-readiness")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  }, [clearEditorSelection, handleLeftPanelTabChange]);

  const focusReadinessIssue = useCallback((issue) => {
    const target = resolveReadinessIssueTarget(issue, config);
    if (target.type === "placement" && target.id) {
      handleLeftPanelTabChange("scene");
      handleSelectPlacement(target.id);
      return;
    }
    if (target.type === "waypoint" && target.id) {
      handleLeftPanelTabChange("waypoints");
      handleSelectWaypoint(target.id);
      return;
    }
    if (target.type === "ceiling_light" && target.id) {
      handleLeftPanelTabChange("lighting");
      handleSelectLight(target.id, "ceiling");
      return;
    }
    if (target.type === "local_light" && target.id) {
      handleLeftPanelTabChange("lighting");
      handleSelectLight(target.id, "local");
      return;
    }
    clearEditorSelection();
    handleLeftPanelTabChange(target.type === "media" ? "media" : target.type === "lighting" ? "lighting" : target.type === "waypoints" ? "waypoints" : "scene");
    if (target.type === "showroom") openPublishReadiness();
  }, [clearEditorSelection, config, handleLeftPanelTabChange, handleSelectLight, handleSelectPlacement, handleSelectWaypoint, openPublishReadiness]);

  useEffect(() => {
    if (!waypointPreviewId) return undefined;
    function onKeyDown(event) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      cancelWaypointPreview();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [cancelWaypointPreview, waypointPreviewId]);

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

  const saveWaypointPreview = useCallback(() => {
    const pose = waypointPreviewPoseRef.current;
    if (!pose || !waypointPreviewId) return;
    if (orbitRef.current) {
      const direction = yawPitchToDirection(pose.yaw, pose.pitch);
      orbitRef.current.target.set(
        pose.position[0] + direction[0],
        pose.position[1] + direction[1],
        pose.position[2] + direction[2],
      );
      orbitRef.current.update();
    }
    handleUpdateWaypoint(waypointPreviewId, {
      facingYaw: roundTransform(pose.yaw),
      facingPitch: roundTransform(pose.pitch),
    });
    waypointPreviewPoseRef.current = null;
    waypointPreviewRestoreRef.current = null;
    setWaypointPreviewId(null);
  }, [handleUpdateWaypoint, waypointPreviewId]);

  const setTransformFromWaypoint = useCallback(() => {
    if (!selectedWaypointObject || !selectedWaypointId) return;
    const { x, z } = selectedWaypointObject.position;
    handleUpdateWaypoint(selectedWaypointId, { position: [roundTransform(x), 0, roundTransform(z)] });
  }, [handleUpdateWaypoint, selectedWaypointId, selectedWaypointObject]);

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
      setLoadedModelsState((current) => {
        const urls = current.generation === sceneGeneration ? current.urls : [];
        // GLTF effects and instanced groups may report the same cached model
        // again after an editor parent render. Preserve object identity for a
        // true duplicate so React/R3F does not reconfigure Canvas in a loop.
        if (current.generation === sceneGeneration && urls.includes(url)) return current;
        return { generation: sceneGeneration, urls: [...urls, url] };
      });
      const resourceId = resourceIdByRuntimeUrl.get(url);
      if (resourceId) lifecycle.reportResourceReady(resourceId);
    }
    invalidateCanvas();
  }, [invalidateCanvas, lifecycle, resourceIdByRuntimeUrl, sceneGeneration]);

  const handlePlacementModelError = useCallback((url) => {
    const resourceId = resourceIdByRuntimeUrl.get(url);
    if (resourceId) lifecycle.reportResourceFailed(resourceId, "model_load_failed");
    invalidateCanvas();
  }, [invalidateCanvas, lifecycle, resourceIdByRuntimeUrl]);

  const handleEnvironmentLoad = useCallback((url) => {
    if (url === runtimeEnvironmentUrl) lifecycle.reportResourceReady("environment");
  }, [lifecycle, runtimeEnvironmentUrl]);

  const handleEnvironmentError = useCallback((url) => {
    if (url === runtimeEnvironmentUrl) lifecycle.reportResourceFailed("environment", "environment_load_failed");
  }, [lifecycle, runtimeEnvironmentUrl]);

  const retryFailedSceneAssets = useCallback(() => {
    recordShowroomEditorEvent("showroom_editor.recovery", { action: "scene_retry", result: "started" });
    for (const [resourceId, status] of Object.entries(lifecycleState.resources)) {
      if (!["failed", "timed_out"].includes(status)) continue;
      const sourceUrl = sceneManifest.find((item) => item.id === resourceId)?.url;
      if (resourceId === "environment") useEnvironment.clear?.(sourceUrl);
      else {
        useGLTF.clear?.(sourceUrl);
        useTexture.clear?.(sourceUrl);
      }
      lifecycle.retryResource(resourceId);
    }
    setLoadedModelsState({ generation: sceneGeneration, urls: [] });
    setResourceProgressState({ generation: sceneGeneration, active: false, errors: [], item: "", loaded: 0, progress: 0, total: 0 });
    setWarmedUpGeneration(null);
    invalidateCanvas();
  }, [invalidateCanvas, lifecycle, lifecycleState.resources, sceneGeneration, sceneManifest]);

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
    <div className={`v2-editor-shell${visitorPreviewActive ? " is-visitor-preview" : ""}`}>
      <EditorDialogs
        confirmLeave={confirmLeave}
        onCancelLeave={() => setConfirmLeave(false)}
        onNavigate={onNavigate}
        conflict={conflict}
        conflictBusy={conflictBusy}
        reloadLatestDraft={reloadLatestDraft}
        keepMyChanges={keepMyChanges}
        confirmUnpublish={confirmUnpublish}
        onCancelUnpublish={() => setConfirmUnpublish(false)}
        onDiscardAndUnpublish={discardAndUnpublish}
        onSaveAndUnpublish={saveAndUnpublish}
        pendingWork={pendingWork}
        unpublishBusy={unpublishBusy}
        sessionExpired={sessionExpired}
        onSessionExpired={onSessionExpired}
        onCancelSessionExpired={() => setSessionExpired(false)}
        t={t}
      />
      {productCreateContext && (
        <CreateProductDialog
          assetId={productCreateContext.assetId}
          initialName={productCreateContext.initialName}
          onClose={() => setProductCreateContext(null)}
          onCreate={({ assetId, name }) => createProductDraft(name, adminApiKey, { modelAssetId: assetId })}
        />
      )}
      <EditorTopbar
        back={back}
        autosaveStatus={autosaveStatus}
        isDirty={isDirty}
        config={config}
        navigationStatusText={navigationStatusText}
        publishStatusText={publishStatusText}
        sceneStatusText={sceneStatusText}
        checklist={checklist}
        sceneHealth={sceneHealth}
        clearEditorSelection={clearEditorSelection}
        onOpenReadiness={openPublishReadiness}
        setLeftPanelTab={handleLeftPanelTabChange}
        previewUrl={previewUrl}
        visitorPreviewActive={visitorPreviewActive}
        onToggleVisitorPreview={visitorPreviewActive ? exitVisitorPreview : enterVisitorPreview}
        saveDraft={() => executeEditorCommand("save")}
        showroomMeta={showroomMeta}
        setConfirmUnpublish={setConfirmUnpublish}
        publishing={publishing}
        submitForReviewAllowed={submitForReviewAllowed}
        reviews={reviews}
        submitForReview={submitForReview}
        directPublishAllowed={directPublishAllowed}
        publish={publish}
        t={t}
      />

      {saveError && (
        <div className="v2-save-error" role="alert">
          <AdminError error={saveError} />
          <button type="button" className="v2-save-error-dismiss" onClick={() => setSaveError(null)} aria-label={t("shell.dismissError")}>x</button>
        </div>
      )}

      <PromotionBanner
        promotionState={promotionState}
        onRetry={handleRetryPromotion}
        onDismiss={() => setPromotionState(null)}
        t={t}
      />

      <div
        className={`v2-body${visitorPreviewActive ? " is-visitor-preview" : ""}`}
        style={{ "--v2-sidebar-w": `${editorLayout.leftCollapsed ? 38 : editorLayout.leftWidth}px`, "--v2-inspector-w": `${editorLayout.rightCollapsed ? 38 : editorLayout.rightWidth}px` }}
      >
        <aside className={`v2-sidebar${editorLayout.leftCollapsed ? " is-collapsed" : ""}${panelActivity.left ? " has-activity" : ""}`} aria-label={t("shell.showroomAssetsAndScene")}>
          <PanelToggle side="left" collapsed={editorLayout.leftCollapsed} activity={panelActivity.left} onToggle={() => toggleEditorPanel("left")} t={t} />
          <ScenePanel
            adminApiKey={adminApiKey}
            assets={assets}
            assetQuery={sceneAssetQuery}
            gallery={config.gallery}
            thumbnailAssetId={config.thumbnailAssetId}
            tab={leftPanelTab}
            onTabChange={handleLeftPanelTabChange}
            onAssetsChange={setAssets}
            onClearThumbnailAsset={clearThumbnailAsset}
            onCaptureThumbnail={handleCaptureThumbnail}
            placements={placements}
            selectedPlacementId={selectedPlacementId}
            selectedPlacementIds={selectedPlacementIds}
            onBatchLayout={applyBatchLayout}
            onAddAsset={addAssetAtView}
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
            onEyeHeight={handleEyeHeightChange}
            onPreviewFromSpawn={previewFromSpawn}
            onRoom={updateRoomConfig}
            onSetNavigationMode={handleSetNavigationMode}
            onSetSpawnFromCamera={setSpawnFromCamera}
            onSpawn={handleSpawnPatch}
            roomConfig={config.roomConfig}
            environmentConfig={config.environmentConfig ?? {}}
            environments={readyEnvironments}
            onEnvironment={updateEnvironmentConfig}
            canAutoDistribute={
              config.spaceType === "INFINITE_STUDIO"
              || (
                Number.isFinite(Number(config.roomConfig?.width))
                && Number(config.roomConfig.width) > 0
                && Number.isFinite(Number(config.roomConfig?.depth))
                && Number(config.roomConfig.depth) > 0
              )
            }
            ceilingLights={ceilingLights}
            localLights={localLights}
            lightingConfig={renderedLightingConfig}
            qualityPreviewTier={qualityPreviewTier}
            resolvedQualityTier={quality.tier}
            isLegacyLighting={isLegacyLighting}
            previewModernLighting={previewModernLighting}
            selectedLightId={selectedLightId}
            onLighting={
              previewModernLighting
                ? handleUpdateModernLightingPreview
                : updateLightingConfig
            }
            onQualityPreviewTierChange={setQualityPreviewTier}
            onApplyModernLighting={handleApplyModernLighting}
            onAttachAllToCeiling={handleAttachAllLightsToCeiling}
            onCancelModernLightingPreview={handleCancelModernLightingPreview}
            onPreviewModernLighting={handlePreviewModernLighting}
            onAddLight={handleAddCeilingLight}
            onSelectLight={handleSelectLightNoFocus}
            onSelectLocalLight={(lightId) => handleSelectLightNoFocus(lightId, "local")}
            onUpdateLight={handleUpdateCeilingLight}
            onRemoveLight={handleRemoveCeilingLight}
            onDuplicateLight={handleDuplicateCeilingLight}
            onAddLocalLight={handleAddLocalLight}
            onUpdateLocalLight={handleUpdateLocalLight}
            onRemoveLocalLight={handleRemoveLocalLight}
            onDuplicateLocalLight={handleDuplicateLocalLight}
            onAutoDistribute={handleAutoDistribute}
            onCancelAutoDistribute={handleCancelAutoDistribute}
            onPreviewAutoDistribute={handlePreviewAutoDistribute}
            distributionPreviewActive={Boolean(previewDistributionLights)}
            onPlaceOnSurface={handleStartPlaceLightOnSurface}
            placingOnSurface={placingLightOnSurface}
          />
        </aside>
        <PanelResizeHandle side="left" value={editorLayout.leftWidth} onResize={(delta) => resizeEditorPanel("left", delta)} t={t} />
        <main className={`v2-viewport ${viewportInteractionClass}`} ref={viewportRef}>
          <CeilingLightPlacementToolbar
            active={placingLightOnSurface}
            count={ceilingLights.length}
            lightType={placingLightType}
            max={MAX_CEILING_LIGHTS}
            onDone={stopLightPlacement}
            onLightTypeChange={setPlacingLightType}
            onSnapEnabledChange={setLightPlacementSnapEnabled}
            onSnapStepChange={setLightPlacementSnapStep}
            snapEnabled={lightPlacementSnapEnabled}
            snapStep={lightPlacementSnapStep}
          />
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
            onFocusSelected={() => executeEditorCommand("focus")}
            onFullscreen={toggleFullscreen}
            onIsolateSelected={toggleIsolateSelected}
            onRedo={() => executeEditorCommand("redo")}
            onResetView={resetCameraView}
            onSetTool={(tool) => executeEditorCommand(`tool:${tool}`)}
            onToggleShortcuts={() => setShortcutsOpen((value) => !value)}
            onToggleBounds={() => toggleEditorDisplayFlag("bounds")}
            onToggleGrid={() => toggleEditorDisplayFlag("grid")}
            onToggleHelpers={() => toggleEditorDisplayFlag("helpers")}
            onToggleSnap={() => setTransformSnap((current) => ({ ...current, enabled: !current.enabled }))}
            onUndo={() => executeEditorCommand("undo")}
            transformSnap={transformSnap}
          />
          <div className="v2-editor-fps" title={t("shell.fpsTitle")}>
            <FpsCounter fps={sceneMetrics.fps} measureWhenMissing={false} />
          </div>
          {/* Rendered outside <Canvas> so useProgress() Zustand updates don't
              fire synchronously inside R3F's fiber tree and trigger React 19's
              "update during render" warning. useProgress is a global store. */}
          <CanvasResourceBridge onProgress={handleResourceProgress} />
          <Canvas
            key={sceneGeneration}
            dpr={canvasDpr}
            frameloop="demand"
            gl={canvasGl}
            shadows={canvasShadows}
            camera={canvasCamera}
            onPointerDown={handleCanvasPointerDown}
            onPointerMissed={handlePointerMissed}
            onPointerUp={handleCanvasPointerUp}
          >
            <CanvasPerformanceBridge
              versionKey={canvasVersionKey}
              onInvalidateReady={handleCanvasInvalidateReady}
              onMetrics={handleSceneMetrics}
            />
            <ScenePreparationCoordinator
              active={lifecycleState.status === "preparing"}
              generation={sceneGeneration}
              onPrepared={lifecycle.completeRendererPreparation}
              timeoutMs={quality.tier === "constrained" ? 6_000 : 4_000}
            />
            {placements.length > 0 && (
              <SceneWarmupBridge active={combinedLoading} invalidate={invalidateCanvas} onReady={handleSceneReady} />
            )}
            {placingLightOnSurface && (
              <CeilingLightPlacementController
                active
                cameraGestureActive={modifierState.dragging || modifierState.altKey || modifierState.spaceKey}
                existingLights={ceilingLights}
                lightType={placingLightType}
                onInvalid={() => toast?.(t("toasts.couldNotFindCeilingPoint"))}
                onPlace={handlePlaceLightAtPoint}
                roomConfig={config.roomConfig}
                snapEnabled={lightPlacementSnapEnabled}
                snapStep={lightPlacementSnapStep}
                spaceType={config.spaceType}
              />
            )}
            <ShowroomV2Scene
              allowShadows={quality.shadowEnabled}
              boundsByPlacementId={boundsByPlacementId}
              editorDisplay={display}
              showroom={runtimeSceneConfig}
              placements={runtimePlacements}
              mode={visitorPreviewActive ? "viewer" : "editor"}
              selectedPlacementId={visitorPreviewActive ? null : selectedPlacementId}
              selectedLightId={visitorPreviewActive ? null : selectedLightId}
              hoveredPlacementId={visitorPreviewActive ? null : hoveredPlacementId}
              showLightHelpers={!visitorPreviewActive && leftPanelTab === "lighting"}
              onLightClick={(lightId, lightKind) => {
                if (
                  !placingLightOnSurface
                  && activeCanvasTool !== CANVAS_TOOLS.CAMERA
                  && !modifierState.dragging
                ) handleSelectLight(lightId, lightKind);
              }}
              onPlacementBounds={handlePlacementBounds}
              onPlacementClick={handleCanvasPlacementClick}
              onPlacementDoubleClick={handlePlacementDoubleClick}
              onPlacementHover={setHoveredPlacement}
              onPlacementModelError={handlePlacementModelError}
              onPlacementModelLoad={handlePlacementModelLoad}
              onPlacementObjectRef={handlePlacementObjectRef}
              onPlacementModelRef={handlePlacementModelRef}
              onEnvironmentError={handleEnvironmentError}
              onEnvironmentLoad={handleEnvironmentLoad}
              shadowMapSize={quality.shadowMapSize}
            >
              {!visitorPreviewActive && <>
              {selectedObject && !selectedPlacement?.editorLocked && activeTransformMode && (
                <TransformControls
                  object={selectedObject}
                  mode={activeTransformMode}
                  translationSnap={transformSnap.enabled && !transformSnapBypassed ? transformSnap.translate : undefined}
                  rotationSnap={transformSnap.enabled && !transformSnapBypassed ? transformSnap.rotate : undefined}
                  scaleSnap={transformSnap.enabled && !transformSnapBypassed ? transformSnap.scale : undefined}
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
              {selectedLight && selectedLightObject && !selectedPlacement && !selectedWaypoint && (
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
              {selectedWaypointObject && !waypointPreviewId && !selectedPlacement && !selectedLight && (
                <TransformControls
                  object={selectedWaypointObject}
                  mode="translate"
                  showY={false}
                  onChange={invalidateCanvas}
                  onObjectChange={() => {
                    // Pre-existing pattern (Three.js objects are inherently
                    // mutable); see the capture-repo-ref comment near the top
                    // of this component for why react-hooks/immutability
                    // newly flags it after the X3 extraction.
                    // eslint-disable-next-line react-hooks/immutability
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
              </>}
            </ShowroomV2Scene>
            <ShowroomPostProcessing
              effects={lightingRuntime.postProcessing}
              quality={quality}
              transparentShadowMode={lightingRuntime.transparentShadowMode}
            />
            <OrbitControls
              ref={orbitRef}
              makeDefault
              maxPolarAngle={ORBIT_MAX_POLAR_ANGLE}
              onChange={invalidateCanvas}
              onEnd={() => setModifierState((current) => ({ ...current, dragging: false }))}
              onStart={() => setModifierState((current) => ({ ...current, dragging: true }))}
            />
            <EditorCameraController
              activeTool={activeCanvasTool}
              disabled={transformDragging || Boolean(waypointPreviewId)}
              modifierState={modifierState}
              onGestureChange={setModifierState}
              orbitRef={orbitRef}
            />
            <WaypointPreviewCameraController
              active={Boolean(waypointPreviewId)}
              onGestureChange={setModifierState}
              poseRef={waypointPreviewPoseRef}
            />
          </Canvas>
          {visitorPreviewActive && (
            <div className="v2-visitor-preview-controls" role="status">
              <span>{t("shell.visitorPreviewHint")}</span>
              <button type="button" className="v2-toolbar-btn v2-toolbar-btn--primary" onClick={exitVisitorPreview}>{t("shell.exitVisitorPreview")}</button>
            </div>
          )}
          {waypointPreviewId && !visitorPreviewActive && (
            <div className="v2-waypoint-preview-controls" role="status">
              <span>{t("waypointInspector.previewGuidance")}</span>
              <button type="button" className="v2-toolbar-btn" onClick={cancelWaypointPreview}>{t("waypointInspector.cancelPreview")}</button>
              <button type="button" className="v2-toolbar-btn v2-toolbar-btn--primary" onClick={saveWaypointPreview}>{t("waypointInspector.savePreview")}</button>
            </div>
          )}
          {!visitorPreviewActive && !coachDismissed && !waypointPreviewId && (
            <div className="v2-canvas-coach" role="note">
              <span>{t("shell.coachMarkHint")}</span>
              <button type="button" onClick={dismissCoachMark}>{t("shell.dismiss")}</button>
            </div>
          )}
          {!sceneReady && !lifecycleFailed && placements.length > 0 && (
            <CanvasAssetLoadingOverlay
              errors={resourceProgress.errors}
              loaded={loadedCriticalAssets}
              percent={loadingPercent}
              total={expectedModelUrls.length}
            />
          )}
          {lifecycleFailed && (
            <CanvasSceneRecoveryNotice
              failedCount={Object.values(lifecycleState.resources).filter((state) => ["failed", "timed_out"].includes(state)).length}
              onRetry={retryFailedSceneAssets}
            />
          )}
          {sceneReady && !visitorPreviewActive && <ViewGizmo onReset={resetCameraView} onView={setCameraView} />}
          {!visitorPreviewActive && <CanvasGuidance
            empty={placements.length === 0 && !placingLightOnSurface}
            onBrowseAssets={handleBrowseAssets}
          />}
          {!visitorPreviewActive && <div
            className="v2-statusbar"
            tabIndex={0}
            aria-label={t("shell.statusBar")}
          >
            <span className="v2-statusbar-item v2-statusbar-item--hint">{canvasHint}</span>
            <span className="v2-statusbar-sep" />
            <span>{t("shell.placementsCount", { count: placements.length })}</span>
            <span className="v2-statusbar-sep" />
            <span className={`v2-statusbar-item v2-scene-health v2-scene-health--${sceneHealth.level}`}>{sceneHealth.label}</span>
            <span className="v2-statusbar-sep" />
            <span>{t("shell.callsCount", { count: sceneMetrics.drawCalls })}</span>
            <span>{t("shell.trisCount", { count: formatMetric(sceneMetrics.triangles) })}</span>
            <span>{t("shell.texturesCount", { count: sceneMetrics.textures })}</span>
            <span>{t("shell.lightCounts", {
              count: ceilingLights.length,
              shadows: ceilingLights.filter((light) => light.type === CEILING_LIGHT_TYPES.SPOT && light.castShadow === true).length,
            })}</span>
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
          </div>}
        </main>
        <PanelResizeHandle side="right" value={editorLayout.rightWidth} disabled={editorLayout.rightCollapsed} onResize={(delta) => resizeEditorPanel("right", delta)} t={t} />
        <aside className={`v2-inspector${editorLayout.rightCollapsed ? " is-collapsed" : ""}${panelActivity.right ? " has-activity" : ""}`} aria-label={t("shell.showroomInspector")}>
          <PanelToggle side="right" collapsed={editorLayout.rightCollapsed} activity={panelActivity.right} onToggle={() => toggleEditorPanel("right")} t={t} />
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
              ceilingLights={ceilingLights}
              config={config}
              placement={selectedPlacement}
              waypoint={selectedWaypoint}
              light={selectedLight}
              linkedProducts={selectedPlacement?.assetId === linkedProductsAssetId ? linkedProducts : []}
              productsLoading={productsLoading}
              checklist={checklist}
              checklistLoading={checklistLoading}
              onChecklistIssue={focusReadinessIssue}
              onConfig={updateConfig}
              onRoom={updateRoomConfig}
              onExterior={updateExteriorConfig}
              onUpdateCeilingLight={handleUpdateSelectedLight}
              onRemoveCeilingLight={handleRemoveSelectedLight}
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
              onPreviewFromWaypoint={startWaypointPreview}
              onUnlockPlacement={handleUnlockPlacement}
              onCreateProduct={openProductCreateDialog}
              onRefreshProducts={refreshLinkedProducts}
              onPlaceOnFloor={placeSelectedOnFloor}
              canPlaceOnFloor={Boolean(selectedPlacement && !selectedPlacement.editorLocked && selectedObject && selectedModel)}
              canAimLightAtSelectedProduct={Boolean((selectedPlacementId ?? lightAimPlacementId) && boundsByPlacementId[selectedPlacementId ?? lightAimPlacementId])}
              autoBounds={boundsByPlacementId[selectedPlacementId]}
              showroomId={showroomId}
              adminApiKey={adminApiKey}
              draftVersion={draftVersion}
              isDirty={isDirty}
              onRestoreDraftRevision={restoreDraftRevision}
            />
          )}
        </aside>
      </div>
    </div>
  );
}

function PanelToggle({ side, collapsed, activity = false, onToggle, t }) {
  const panel = side === "left" ? t("shell.showroomAssetsAndScene") : t("shell.showroomInspector");
  const actionLabel = collapsed ? t("shell.expandPanel", { panel }) : t("shell.collapsePanel", { panel });
  const accessibleLabel = collapsed && activity ? `${actionLabel}. ${t("shell.panelHasUpdates")}` : actionLabel;
  return (
    <button
      type="button"
      className="v2-panel-toggle"
      aria-label={accessibleLabel}
      aria-expanded={!collapsed}
      title={actionLabel}
      onClick={onToggle}
    >
      {side === "left" ? (collapsed ? "›" : "‹") : (collapsed ? "‹" : "›")}
    </button>
  );
}

function PanelResizeHandle({ side, value, disabled = false, onResize, t }) {
  const startX = useRef(null);
  const onPointerDown = (event) => {
    startX.current = event.clientX;
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const onPointerMove = (event) => {
    if (startX.current == null) return;
    const delta = event.clientX - startX.current;
    if (Math.abs(delta) < 6) return;
    onResize(side === "left" ? delta : -delta);
    startX.current = event.clientX;
  };
  const stop = () => { startX.current = null; };
  if (disabled) return null;
  return (
    <div
      className={`v2-panel-resize-handle v2-panel-resize-handle--${side}`}
      role="separator"
      aria-orientation="vertical"
      aria-valuemin={220}
      aria-valuemax={480}
      aria-valuenow={value}
      aria-label={t("shell.resizePanel", { panel: side === "left" ? t("shell.showroomAssetsAndScene") : t("shell.showroomInspector") })}
      tabIndex={0}
      onKeyDown={(event) => {
        if (!(["ArrowLeft", "ArrowRight"].includes(event.key))) return;
        event.preventDefault();
        const delta = event.key === "ArrowRight" ? 20 : -20;
        onResize(side === "left" ? delta : -delta);
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={stop}
      onPointerCancel={stop}
    />
  );
}
