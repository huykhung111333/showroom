import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import "../showroom-v2/showroomV2.css";
import { useShowroomQuality } from "../quality/useShowroomQuality";
import { AdminError, useToast } from "./AdminCommon";
import {
  createProductDraft,
  requestShowroomGeneratedPreview,
} from "./adminApi";
import { canPublishDirect, canSubmitForReview } from "./editor/publishReviewLogic";
import {
  createDefaultEditorDisplay,
  nextEditorViewMode,
  normalizeEditorDisplay,
} from "../showroom-v2/scenePerformance";
import {
  CANVAS_TOOLS,
  TRANSFORM_TOOL_MODES,
  boundsEqual,
} from "../showroom-v2/editorInteraction";
import {
  CEILING_LIGHT_TYPES,
} from "../showroom-v2/ceilingLights";
import { updateWaypoint } from "../showroom-v2/waypointNavigation";
import { useShowroomDraftActions, useShowroomDraftState } from "./showroom-editor/useShowroomDraftController";
import { useLocalCapturePromotion } from "./showroom-editor/useLocalCapturePromotion";
import { derivePendingWorkState } from "./showroom-editor/pendingWorkState";
import { useShowroomAssetQuery } from "./showroom-editor/useShowroomAssetQuery";
import { ShowroomEditorViewport } from "./showroom-editor/ShowroomEditorViewport";
import { ShowroomEditorWorkspacePanels } from "./showroom-editor/ShowroomEditorWorkspacePanels";
import { useShowroomSceneResources } from "./showroom-editor/useShowroomSceneResources";
import { useShowroomEditorBootstrap } from "./showroom-editor/useShowroomEditorBootstrap";
import { ShowroomEditorWorkspaceHeader } from "./showroom-editor/ShowroomEditorWorkspaceHeader";
import { useShowroomEditorKeyboard } from "./showroom-editor/useShowroomEditorKeyboard";
import { useShowroomVisitorPreview } from "./showroom-editor/useShowroomVisitorPreview";
import { useShowroomLightingController } from "./showroom-editor/useShowroomLightingController";
import { useShowroomNavigationController } from "./showroom-editor/useShowroomNavigationController";
import { useShowroomSelectionController } from "./showroom-editor/useShowroomSelectionController";
import { useShowroomCameraPreviewController } from "./showroom-editor/useShowroomCameraPreviewController";
import { useShowroomReadinessController } from "./showroom-editor/useShowroomReadinessController";
import { useShowroomWorkspaceCommands } from "./showroom-editor/useShowroomWorkspaceCommands";
import { useShowroomPlacementController } from "./showroom-editor/useShowroomPlacementController";
import { useShowroomSceneWorkspaceState } from "./showroom-editor/useShowroomSceneWorkspaceState";
import { useShowroomWorkspacePreferences } from "./showroom-editor/useShowroomWorkspacePreferences";
import { useShowroomLightingProfilePreview } from "./showroom-editor/useShowroomLightingProfilePreview";
import { useShowroomSceneCanvasConfig } from "./showroom-editor/useShowroomSceneCanvasConfig";
import { useShowroomEditorNavigation } from "./showroom-editor/useShowroomEditorNavigation";
import { useShowroomEditorStore } from "../stores/useShowroomEditorStore";
import { hasPendingLocalCaptures } from "../stores/mediaGallery";
import { recordShowroomEditorEvent } from "../monitoring";

const AUTOSAVE_MS = 1200;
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
  // Called early (no dependencies) so its setters — setSaveError in
  // particular — are available to refreshChecklist below. The matching
  // orchestration functions (saveDraft/publish/etc.) are assembled later,
  // once resolvePendingLocalCaptures exists — see useShowroomDraftController.js.
  const draftState = useShowroomDraftState();
  const { conflict, conflictBusy, sessionExpired, setSessionExpired, saveError, setSaveError, publishing, reviews, setReviews } = draftState;
  const [confirmUnpublish, setConfirmUnpublish] = useState(false);
  const [unpublishBusy, setUnpublishBusy] = useState(false);
  const [generatedPreviewBusy, setGeneratedPreviewBusy] = useState(false);
  const sceneAssetQuery = useShowroomAssetQuery(adminApiKey, { enabled: Boolean(showroomId) });
  const [productCreateContext, setProductCreateContext] = useState(null);
  const permissions = me?.permissions;
  const directPublishAllowed = canPublishDirect(permissions);
  const submitForReviewAllowed = !directPublishAllowed && canSubmitForReview(permissions);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(Boolean(document.fullscreenElement));
  const [leftPanelTab, setLeftPanelTab] = useState("scene");
  const [selectedMediaAssetId, setSelectedMediaAssetId] = useState(null);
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
  const [sceneMetrics, setSceneMetrics] = useState({
    drawCalls: 0,
    fps: null,
    geometries: 0,
    p95FrameTimeMs: null,
    renderer: "unknown",
    textures: 0,
    triangles: 0,
  });
  const [boundsByPlacementId, setBoundsByPlacementId] = useState({});
  const [spawnObject, setSpawnObject] = useState(null);
  const [selectedLightObject, setSelectedLightObject] = useState(null);
  const [selectedWaypointObject, setSelectedWaypointObject] = useState(null);
  const [placingLightOnSurface, setPlacingLightOnSurface] = useState(false);
  const [placingLightType, setPlacingLightType] = useState(CEILING_LIGHT_TYPES.PANEL);
  const [lightPlacementSnapEnabled, setLightPlacementSnapEnabled] = useState(true);
  const [lightPlacementSnapStep, setLightPlacementSnapStep] = useState(0.5);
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
  const editorOpenedAtRef = useRef(null);
  const pointerIntentRef = useRef(null);
  const spawnRef = useRef(null);
  const viewportRef = useRef(null);
  const clickRaycasterRef = useRef(null);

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
  const undoCount = useShowroomEditorStore((state) => state.undoStack.length);
  const redoCount = useShowroomEditorStore((state) => state.redoStack.length);
  const initEditor = useShowroomEditorStore((state) => state.init);
  const setChecklist = useShowroomEditorStore((state) => state.setChecklist);
  const updateConfig = useShowroomEditorStore((state) => state.updateConfig);
  const updateRoomConfig = useShowroomEditorStore((state) => state.updateRoomConfig);
  const updateEnvironmentConfig = useShowroomEditorStore((state) => state.updateEnvironmentConfig);
  const applyLookPreset = useShowroomEditorStore((state) => state.applyLookPreset);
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
  const markEditorOpened = useCallback(() => {
    editorOpenedAtRef.current = performance.now();
  }, []);
  const {
    assets,
    checklistLoading,
    environments,
    loadState,
    setAssets,
  } = useShowroomEditorBootstrap({
    adminApiKey,
    initEditor,
    onOpened: markEditorOpened,
    setChecklist,
    setReviews,
    setSaveError,
    showroomId,
    submitForReviewAllowed,
    t,
    toast,
    updateConfig,
  });
  useEffect(() => {
    onDocumentTitleChange?.(!loadState.loading && !loadState.error ? showroomMeta?.name : null);
  }, [loadState.error, loadState.loading, onDocumentTitleChange, showroomMeta?.name]);
  const invalidateCanvas = useCallback(() => {
    invalidateCanvasRef.current?.();
  }, []);
  const {
    handleApplyModernLighting,
    handleCancelModernLightingPreview,
    handlePreviewModernLighting,
    handleUpdateModernLightingPreview,
    lightingPreview,
  } = useShowroomLightingProfilePreview({
    config,
    invalidateCanvas,
    showroomId,
    updateLightingConfig,
  });
  const {
    activeCanvasTool,
    activeTransformMode,
    cameraNavigationActive,
    canvasHint,
    canvasPlacements,
    ceilingLights,
    display,
    isLegacyLighting,
    lightingRuntime,
    localLights,
    navigation,
    navigationAnalysis,
    placements,
    previewDistributionLights,
    previewModernLighting,
    readyEnvironments,
    renderedLightingConfig,
    sceneConfig,
    selectedLight,
    selectedPlacement,
    selectedWaypoint,
    viewportInteractionClass,
    waypointMovementBounds,
  } = useShowroomSceneWorkspaceState({
    config,
    distributionPreview,
    editorDisplay,
    environments,
    hoveredPlacementId,
    lightingPreview,
    modifierState,
    placingLightOnSurface,
    placingWaypoint,
    requestedCanvasTool,
    selectedLightId,
    selectedLightKind,
    selectedPlacementId,
    selectedWaypointId,
    showroomId,
    t,
    viewportOptions,
  });
  const {
    editorLayout,
    panelActivity,
    setEditorLayout,
    setTransformSnap,
    transformSnap,
    transformSnapBypassed,
  } = useShowroomWorkspacePreferences({
    assetCount: assets.length,
    config,
    galleryCount: config.gallery?.length,
    leftPanelTab,
    placementCount: placements.length,
    selectedLightId,
    selectedLightKind,
    selectedPlacementId,
    selectedWaypointId,
  });

  // eslint-disable-next-line react-hooks/refs -- selection change resets only local tool UI.
  if (prevSelectionRef.current !== selectedPlacementId) {
    // eslint-disable-next-line react-hooks/refs
    prevSelectionRef.current = selectedPlacementId;
    if (transformMode !== "translate") setTransformMode("translate");
  }
  // eslint-disable-next-line react-hooks/refs -- Three object lookup is intentionally render-time derived.
  const selectedObject = selectedPlacement ? objectRefs.current.get(selectedPlacement.id) : null;
  // eslint-disable-next-line react-hooks/refs -- Three model lookup is intentionally render-time derived.
  const selectedModel = selectedPlacement ? modelRefs.current.get(selectedPlacement.id) : null;

  const recordSceneReady = useCallback(() => {
    recordShowroomEditorEvent("showroom_editor.ready", { result: "succeeded" });
    if (editorOpenedAtRef.current != null) {
      recordShowroomEditorEvent("showroom_editor.task_duration", { action: "open_to_ready", result: "succeeded" }, performance.now() - editorOpenedAtRef.current);
    }
  }, []);
  const recordSceneRecovery = useCallback(() => {
    recordShowroomEditorEvent("showroom_editor.recovery", { action: "scene_retry", result: "started" });
  }, []);
  const {
    combinedLoading,
    expectedModelUrls,
    handleEnvironmentError,
    handleEnvironmentLoad,
    handlePlacementModelError,
    handlePlacementModelLoad,
    handleResourceProgress,
    handleSceneReady,
    lifecycle,
    lifecycleFailed,
    lifecycleState,
    loadedCriticalAssets,
    loadingPercent,
    resourceProgress,
    retryFailedSceneAssets,
    runtimePlacements,
    runtimeSceneConfig,
    sceneGeneration,
    sceneReady,
  } = useShowroomSceneResources({
    canvasPlacements,
    onInvalidate: invalidateCanvas,
    onReady: recordSceneReady,
    onRetry: recordSceneRecovery,
    sceneConfig,
    showroomId,
  });
  const {
    canvasCamera,
    canvasDpr,
    canvasGl,
    canvasShadows,
    canvasVersionKey,
    eyeHeight,
    navigationStatusText,
    publishStatusText,
    sceneHealth,
    sceneStatusText,
    spawnPoint,
  } = useShowroomSceneCanvasConfig({
    canvasPlacements,
    checklist,
    config,
    display,
    hoveredPlacementId,
    lightingRuntime,
    navigation,
    placements,
    quality,
    sceneMetrics,
    sceneConfig,
    selectedPlacementId,
    t,
    viewportOptions,
  });

  const {
    addAssetAtView,
    applyBatchLayout,
    handlePlacementPatch,
    handleToggleLock,
    handleToggleVisible,
    handleUnlockPlacement,
    linkedProducts,
    linkedProductsAssetId,
    openProductCreateDialog,
    placeSelectedOnFloor,
    productsLoading,
    refreshLinkedProducts,
    setSpawnFromObject,
    setTransformFromObject,
  } = useShowroomPlacementController({
    adminApiKey,
    addPlacement,
    boundsByPlacementId,
    config,
    objectRefs,
    orbitRef,
    placements,
    selectedModel,
    selectedObject,
    selectedPlacement,
    selectedPlacementIds,
    setProductCreateContext,
    setSaveError,
    spawnPoint,
    spawnRef,
    t,
    transformSnap,
    transformSnapBypassed,
    updatePlacement,
    updatePlacements,
    updateRoomConfig,
    waypointMovementBounds,
  });

  useEffect(() => {
    invalidateCanvas();
  }, [canvasVersionKey, invalidateCanvas]);

  useEffect(() => {
    function syncFullscreen() {
      setIsFullscreen(Boolean(document.fullscreenElement));
    }
    document.addEventListener("fullscreenchange", syncFullscreen);
    return () => document.removeEventListener("fullscreenchange", syncFullscreen);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
      return;
    }
    await viewportRef.current?.requestFullscreen?.();
  }, []);

  const { back, previewUrl } = useShowroomEditorNavigation({
    config,
    onNavigate,
    pendingWork,
    setConfirmLeave,
    showroomId,
    showroomMeta,
  });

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

  const requestGeneratedPreview = useCallback(async () => {
    setGeneratedPreviewBusy(true);
    try {
      const job = await requestShowroomGeneratedPreview(showroomId, adminApiKey);
      toast?.(t(job.status === "READY" ? "shell.generatedPreviewReady" : "shell.generatedPreviewQueued"));
    } catch (error) {
      setSaveError(error);
    } finally {
      setGeneratedPreviewBusy(false);
    }
  }, [adminApiKey, showroomId, setSaveError, t, toast]);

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
      const saveResult = await saveDraft(false);
      if (saveResult.status !== "saved") {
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

  const { enterVisitorPreview, exitVisitorPreview, visitorPreviewActive } = useShowroomVisitorPreview({
    cancelWaypointPreviewRef,
    eyeHeight,
    invalidateCanvas,
    navigation,
    orbitRef,
    requestedCanvasTool,
    setCanvasTool,
    spawnPoint,
  });

  const dismissCoachMark = useCallback(() => {
    setCoachDismissed(true);
    try {
      window.localStorage.setItem("showroom-editor-canvas-coach-dismissed", "1");
    } catch {
      // Non-critical; the hint can reappear if storage is unavailable.
    }
  }, []);

  const {
    focusLightById,
    focusPlacementById,
    focusWaypoint,
    handleCanvasPlacementClick,
    handleCanvasPointerDown,
    handleCanvasPointerUp,
    handlePlacementDoubleClick,
    handlePointerMissed,
    handleSelectLight,
    handleSelectLightNoFocus,
    handleSelectPlacement,
    handleSelectWaypoint,
  } = useShowroomSelectionController({
    activeCanvasTool,
    cancelWaypointPreviewRef,
    ceilingLights,
    clearEditorSelection,
    clickRaycasterRef,
    invalidateCanvas,
    localLights,
    modelRefs,
    modifierState,
    navigation,
    objectRefs,
    orbitRef,
    placingLightOnSurface,
    placements,
    pointerIntentRef,
    selectPlacement,
    selectedPlacementId,
    setLeftPanelTab,
    setLightAimPlacementId,
    setSelectedLightId,
    setSelectedLightKind,
    setSelectedLightObject,
    setSelectedWaypointId,
    visitorPreviewActive,
    waypointPreviewId,
  });

  // Placement hit-proxies are padded AABBs (see HIT_PROXY_PADDING) so they can
  // overlap when items sit close together; a click can then land on a
  // neighbor's proxy instead of the model actually under the cursor even
  // though nothing visually covers it. Disambiguate using the real model
  // geometry, but only when the click's intersection list actually contains
  // more than one candidate proxy — the common, non-overlapping case returns
  // immediately with no extra raycasting.
  const {
    handleAddCeilingLight,
    handleAddLocalLight,
    handleAimLightAtSelectedProduct,
    handleAttachAllLightsToCeiling,
    handleAttachLightToCeiling,
    handleAutoDistribute,
    handleCancelAutoDistribute,
    handleCenterLightInView,
    handleDuplicateCeilingLight,
    handleDuplicateLocalLight,
    handlePlaceLightAtPoint,
    handlePreviewAutoDistribute,
    handleRemoveCeilingLight,
    handleRemoveLocalLight,
    handleRemoveSelectedLight,
    handleStartPlaceLightOnSurface,
    handleUpdateCeilingLight,
    handleUpdateLocalLight,
    handleUpdateSelectedLight,
    setTransformFromLight,
    stopLightPlacement,
  } = useShowroomLightingController({
    boundsByPlacementId,
    ceilingLights,
    clearEditorSelection,
    config,
    handleSelectLight,
    handleSelectLightNoFocus,
    invalidateCanvas,
    lightAimPlacementId,
    localLights,
    orbitRef,
    placingLightType,
    previewDistributionLights,
    selectedLightId,
    selectedLightKind,
    selectedLightObject,
    selectedPlacementId,
    setCanvasTool,
    setDistributionPreview,
    setLeftPanelTab,
    setPlacingLightOnSurface,
    setPlacingLightType,
    setSelectedLightId,
    setSelectedLightKind,
    setSelectedLightObject,
    showroomId,
    t,
    toast,
    updateLightingConfig,
  });

  const {
    executeEditorCommand,
    handleBrowseAssets,
    handleSceneMetrics,
    resizeEditorPanel,
    toggleEditorPanel,
  } = useShowroomWorkspaceCommands({
    activeCanvasTool,
    cancelWaypointPreviewRef,
    clearEditorSelection,
    copyPlacements,
    duplicatePlacements,
    focusLightById,
    focusPlacementById,
    focusWaypoint,
    pastePlacements,
    placingLightOnSurface,
    placingWaypoint,
    redo,
    removePlacements,
    saveDraft,
    selectedLight,
    selectedPlacementId,
    selectedWaypoint,
    setCanvasTool,
    setEditorLayout,
    setLeftPanelTab,
    setPlacingWaypoint,
    setSceneMetrics,
    stopLightPlacement,
    undo,
  });

  const handleCanvasInvalidateReady = useCallback((invalidate) => {
    invalidateCanvasRef.current = invalidate;
  }, []);

  useShowroomEditorKeyboard({
    cameraNavigationActive,
    executeEditorCommand,
    placingLightOnSurface,
    stopLightPlacement,
  });

  const handleUpdateWaypoint = useCallback((waypointId, patch) => {
    updateRoomConfig({ navigation: updateWaypoint(navigation, waypointId, patch) }, "update_waypoint");
  }, [navigation, updateRoomConfig]);

  const {
    cancelWaypointPreview,
    previewFromSpawn,
    resetCameraView,
    saveWaypointPreview,
    setCameraView,
    startWaypointPreview,
  } = useShowroomCameraPreviewController({
    cancelWaypointPreviewRef,
    config,
    eyeHeight,
    handleUpdateWaypoint,
    invalidateCanvas,
    navigation,
    orbitRef,
    setWaypointPreviewId,
    spawnPoint,
    waypointPreviewId,
    waypointPreviewPoseRef,
    waypointPreviewRestoreRef,
  });

  const {
    focusReadinessIssue,
    handleLeftPanelTabChange,
    openPublishReadiness,
  } = useShowroomReadinessController({
    cancelWaypointPreview,
    checklistConfig: config,
    clearEditorSelection,
    handleSelectLight,
    handleSelectPlacement,
    handleSelectWaypoint,
    setLeftPanelTab,
    setSelectedLightId,
    setSelectedLightKind,
    setSelectedLightObject,
    waypointPreviewId,
  });

  const {
    armWaypointPlacement,
    cancelWaypointPlacement,
    handleConnectWaypoints,
    handleDisconnectWaypoints,
    handleEyeHeightChange,
    handlePlaceWaypointAt,
    handleRemoveWaypoint,
    handleSetEntryWaypoint,
    handleSetNavigationMode,
    handleSpawnPatch,
    handleWaypointMarkerClick,
    setSpawnFromCamera,
    setTransformFromWaypoint,
    waypointReferences,
  } = useShowroomNavigationController({
    activeCanvasTool,
    config,
    handleSelectWaypoint,
    handleUpdateWaypoint,
    invalidateCanvas,
    modifierState,
    navigation,
    orbitRef,
    selectedWaypointId,
    selectedWaypointObject,
    setCanvasTool,
    setPlacingWaypoint,
    setSelectedWaypointId,
    setSpawnObject,
    spawnPoint,
    spawnRef,
    t,
    updateRoomConfig,
  });

  // Shift-click a second waypoint marker while one is already selected to toggle a
  // two-way connection between them, instead of switching the selection — lets an
  // operator chain "select A, shift-click B, shift-click C..." to wire up a path
  // without leaving the 3D viewport for the Inspector's connection checklist.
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
      <ShowroomEditorWorkspaceHeader
        adminApiKey={adminApiKey}
        autosaveStatus={autosaveStatus}
        back={back}
        checklist={checklist}
        clearEditorSelection={clearEditorSelection}
        config={config}
        confirmLeave={confirmLeave}
        confirmUnpublish={confirmUnpublish}
        conflict={conflict}
        conflictBusy={conflictBusy}
        createProductDraft={createProductDraft}
        directPublishAllowed={directPublishAllowed}
        discardAndUnpublish={discardAndUnpublish}
        enterVisitorPreview={enterVisitorPreview}
        exitVisitorPreview={exitVisitorPreview}
        handleLeftPanelTabChange={handleLeftPanelTabChange}
        handleRetryPromotion={handleRetryPromotion}
        isDirty={isDirty}
        keepMyChanges={keepMyChanges}
        navigationStatusText={navigationStatusText}
        onNavigate={onNavigate}
        onSessionExpired={onSessionExpired}
        openPublishReadiness={openPublishReadiness}
        pendingWork={pendingWork}
        previewUrl={previewUrl}
        productCreateContext={productCreateContext}
        promotionState={promotionState}
        publish={publish}
        publishStatusText={publishStatusText}
        publishing={publishing}
        generatedPreviewBusy={generatedPreviewBusy}
        requestGeneratedPreview={requestGeneratedPreview}
        reloadLatestDraft={reloadLatestDraft}
        reviews={reviews}
        saveAndUnpublish={saveAndUnpublish}
        saveDraft={() => executeEditorCommand("save")}
        saveError={saveError}
        sceneHealth={sceneHealth}
        sceneStatusText={sceneStatusText}
        setConfirmLeave={setConfirmLeave}
        setConfirmUnpublish={setConfirmUnpublish}
        setProductCreateContext={setProductCreateContext}
        setPromotionState={setPromotionState}
        setSaveError={setSaveError}
        setSessionExpired={setSessionExpired}
        sessionExpired={sessionExpired}
        showroomMeta={showroomMeta}
        submitForReview={submitForReview}
        submitForReviewAllowed={submitForReviewAllowed}
        t={t}
        unpublishBusy={unpublishBusy}
        visitorPreviewActive={visitorPreviewActive}
      />

      <ShowroomEditorWorkspacePanels shell={{
        addAssetAtView, addGalleryImage, adminApiKey, applyBatchLayout, applyLookPreset, assets, boundsByPlacementId,
        ceilingLights, checklist, checklistLoading, clearThumbnailAsset, config, draftVersion, editorLayout,
        focusReadinessIssue, handleAddCeilingLight, handleAddLocalLight, handleAimLightAtSelectedProduct,
        handleApplyModernLighting, handleAttachAllLightsToCeiling, handleAttachLightToCeiling,
        handleCancelAutoDistribute, handleCancelModernLightingPreview, handleCaptureGalleryImage, handleCaptureThumbnail,
        handleCenterLightInView, handleConnectWaypoints, handleDisconnectWaypoints, handleDuplicateCeilingLight,
        handleDuplicateLocalLight, handleEyeHeightChange, handleLeftPanelTabChange, handlePlacementPatch, handlePreviewAutoDistribute,
        handlePreviewModernLighting, handleRemoveCeilingLight, handleRemoveLocalLight, handleRemoveSelectedLight,
        handleRemoveWaypoint, handleSelectLightNoFocus, handleSelectPlacement, handleSelectWaypoint,
        handleSetEntryWaypoint, handleSetNavigationMode, handleSpawnPatch,
        handleStartPlaceLightOnSurface, handleToggleLock, handleToggleVisible, handleUnlockPlacement,
        handleUpdateCeilingLight, handleUpdateLocalLight, handleUpdateModernLightingPreview, handleUpdateSelectedLight,
        handleUpdateWaypoint, isDirty, isLegacyLighting, leftPanelTab, lightAimPlacementId, linkedProducts,
        linkedProductsAssetId, localLights, navigation, navigationAnalysis, panelActivity, placingLightOnSurface,
        placingWaypoint, placeSelectedOnFloor, placements, previewDistributionLights, previewFromSpawn,
        previewModernLighting, productsLoading, quality, qualityPreviewTier, readyEnvironments, refreshLinkedProducts,
        duplicatePlacement, removePlacement, handleAutoDistribute, removeGalleryImage, reorderGalleryImage, resizeEditorPanel, restoreDraftRevision, renderedLightingConfig,
        sceneAssetQuery, selectedLight, selectedLightId, selectedMediaAssetId, selectedModel, selectedObject,
        selectedPlacement, selectedPlacementId, selectedPlacementIds, selectedWaypoint, selectedWaypointId,
        setAssets, setDefaultGalleryImage, setHoveredWaypointId, setQualityPreviewTier, setSelectedMediaAssetId,
        setThumbnailAsset, setSpawnFromCamera, showroomId, startWaypointPreview, t, toggleEditorPanel, updateConfig, updateEnvironmentConfig,
        updateExteriorConfig, updateGalleryImage, updateLightingConfig, updateRoomConfig, visitorPreviewActive,
        waypointReferences, armWaypointPlacement, cancelWaypointPlacement, openProductCreateDialog,
      }}>
        <ShowroomEditorViewport viewport={{
          activeCanvasTool, activeTransformMode, boundsByPlacementId, canvasCamera, canvasDpr, canvasGl, canvasHint,
          canvasShadows, canvasVersionKey, ceilingLights, clearEditorSelection, coachDismissed, combinedLoading,
          config, cycleEditorViewMode, dismissCoachMark, display, executeEditorCommand, expectedModelUrls, eyeHeight,
          exitVisitorPreview, handleBrowseAssets, handleCanvasInvalidateReady, handleCanvasPlacementClick,
          handleCanvasPointerDown, handleCanvasPointerUp, handleEnvironmentError, handleEnvironmentLoad,
          handlePlaceLightAtPoint, handlePlaceWaypointAt, handlePlacementBounds, handlePlacementDoubleClick,
          handlePlacementModelError, handlePlacementModelLoad, handlePlacementModelRef, handlePlacementObjectRef,
          handlePointerMissed, handleResourceProgress, handleSceneMetrics, handleSceneReady, handleSelectLight,
          handleWaypointMarkerClick, hoveredPlacementId, hoveredWaypointId, invalidateCanvas, isFullscreen,
          leftPanelTab, lifecycle, lifecycleFailed, lifecycleState, lightPlacementSnapEnabled, lightPlacementSnapStep,
          lightingRuntime, loadedCriticalAssets, loadingPercent, modifierState, navigation, navigationAnalysis,
          orbitRef, placingLightOnSurface, placingLightType, placingWaypoint, placements, quality, redoCount,
          resetCameraView, resourceProgress, retryFailedSceneAssets, runtimePlacements, runtimeSceneConfig,
          saveWaypointPreview, sceneGeneration, sceneHealth, sceneMetrics, sceneReady, selectedLight, selectedLightId,
          selectedLightObject, selectedObject, selectedPlacement, selectedPlacementId, selectedWaypoint,
          selectedWaypointId, selectedWaypointObject, setCameraView, setHoveredPlacement, setLightPlacementSnapEnabled,
          setLightPlacementSnapStep, setModifierState, setPlacingLightType, setSelectedLightObject,
          setSelectedWaypointObject, setSpawnObject, setTransformDragging, setTransformSnap, setShortcutsOpen,
          spawnObject, spawnPoint, spawnRef, stopLightPlacement, t, toast, toggleEditorDisplayFlag, toggleFullscreen,
          toggleIsolateSelected, transformDragging, transformMode, transformSnap, transformSnapBypassed, undoCount,
          viewportInteractionClass, viewportOptions, viewportRef, visitorPreviewActive, waypointPreviewId,
          waypointPreviewPoseRef, cancelWaypointPreview,
          setTransformFromLight, setTransformFromObject, setTransformFromWaypoint, setSpawnFromObject, shortcutsOpen,
        }} />
        </ShowroomEditorWorkspacePanels>
    </div>
  );
}
