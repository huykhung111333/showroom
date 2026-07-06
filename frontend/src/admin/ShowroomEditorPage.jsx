import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Html, OrbitControls, TransformControls, useProgress } from "@react-three/drei";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Box, Camera, ChevronDown, Crosshair, Copy, Ellipsis, Eye, EyeOff, Grid3X3, HelpCircle, Image, Lightbulb, Lock, Maximize2, Minimize2, MousePointer2, Move, Package, Plus, Redo2, RefreshCw, RotateCcw, Ruler, Save, Search, Send, Scale, Trash2, Undo2, Unlock, Upload } from "lucide-react";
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
  loadUploadCapabilities,
  patchShowroomDraft,
  publishShowroomEditor,
  setShowroomStatus,
  uploadAssetFile,
  validateShowroomEditor,
} from "./adminApi";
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
import { FpsCounter } from "../canvas/FpsCounter";
import { ORBIT_MAX_POLAR_ANGLE } from "../canvas/orbitConstants";

const AUTOSAVE_MS = 1200;
const UP_AXIS = Object.freeze(new Vector3(0, 1, 0));


export function ShowroomEditorPage({ showroomId, adminApiKey, onNavigate, onSessionExpired }) {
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
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(Boolean(document.fullscreenElement));
  const [leftPanelTab, setLeftPanelTab] = useState("scene");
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
    if (placingLightOnSurface) return "Click on ceiling to place light · Esc cancel";
    if (placingWaypoint) return "Click floor to place waypoint - Esc cancel";
    if (activeCanvasTool === CANVAS_TOOLS.CAMERA) return "Drag to orbit - WASD move - Scroll zoom - Esc return to Select";
    if (selectedLight) return "Edit ceiling light in inspector - F focus - Esc clear";
    if (selectedWaypoint) return "Drag to move - Shift-click another waypoint to connect - F focus - Alt-drag orbit";
    if (selectedPlacement) return selectedPlacement.editorLocked
      ? "Locked product selected - Unlock to transform - F focus - Esc clear"
      : "Use Move/Rotate/Scale handles - F focus - Alt-drag orbit - Esc clear";
    return "Click product to select - Scroll zoom - Space-drag pan - Alt-drag orbit";
  }, [activeCanvasTool, placingLightOnSurface, placingWaypoint, selectedLight, selectedPlacement, selectedWaypoint]);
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
        const [editorData, modelAssets, environmentItems] = await Promise.all([
          getShowroomEditorData(showroomId, adminApiKey, { signal: controller.signal }),
          loadAdminAssets(adminApiKey, { kind: "MODEL", status: "READY", signal: controller.signal }),
          loadAdminEnvironments(adminApiKey, { signal: controller.signal }).catch((error) => {
            if (error.name !== "AbortError") toast?.("Environment presets failed to load. HDR selection will be unavailable.");
            return [];
          }),
        ]);
        initEditor(showroomId, editorData.showroom, editorData.draft, editorData.checklist);
        // Restore any draft snapshot stashed before a session-expiry re-login.
        try {
          const recovered = window.sessionStorage.getItem(recoveryKey(showroomId));
          if (recovered) {
            window.sessionStorage.removeItem(recoveryKey(showroomId));
            updateConfig(JSON.parse(recovered), "Restore recovered changes");
            toast?.("Restored your unsaved changes.");
          }
        } catch {
          // Ignore corrupt/unavailable recovery snapshots.
        }
        setAssets(modelAssets);
        setEnvironments(environmentItems);
        setLoadState({ loading: false, error: null });
        void refreshChecklist();
      } catch (error) {
        if (error.name !== "AbortError") setLoadState({ loading: false, error });
      }
    }
    load();
    return () => controller.abort();
  }, [adminApiKey, initEditor, refreshChecklist, showroomId, toast, updateConfig]);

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
      void saveDraft(false);
    }, AUTOSAVE_MS);
    return () => window.clearTimeout(autosaveRef.current);
  }, [isDirty, config, conflict, sessionExpired]); // eslint-disable-line react-hooks/exhaustive-deps

  async function saveDraft(showToast = true) {
    if (!showroomStoreId) return false;
    // Capture the edit revision at dispatch so a stale response cannot clobber
    // edits made while this save is in flight (see store.markSaved).
    const dispatchedRevision = useShowroomEditorStore.getState().editRevision;
    setAutosaveStatus("saving");
    setSaveError(null);
    try {
      const body = await patchShowroomDraft(showroomStoreId, config, draftVersion, adminApiKey);
      markSaved(body, dispatchedRevision);
      if (showToast) toast?.("Showroom saved.");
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
      const editorData = await getShowroomEditorData(showroomId, adminApiKey);
      const latestVersion = editorData.draft?.version ?? draftVersion;
      const dispatchedRevision = useShowroomEditorStore.getState().editRevision;
      const body = await patchShowroomDraft(showroomStoreId, config, latestVersion, adminApiKey);
      markSaved(body, dispatchedRevision);
      setConflict(false);
      toast?.("Your changes were kept.");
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
      toast?.(status === "DRAFT" ? "Showroom unpublished." : status === "UNLISTED" ? "Showroom unlisted." : "Showroom updated.");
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
      toast?.("Showroom published.");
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
    }, "Transform placement");
  }, [selectedPlacement, updatePlacement]);

  const setSpawnFromObject = useCallback(() => {
    const object = spawnRef.current;
    if (!object) return;
    const nextSpawn = clampSpawnToMovementBounds({
      ...spawnPoint,
      position: [roundTransform(object.position.x), 0, roundTransform(object.position.z)],
    }, config.spaceType, config.roomConfig, true);
    object.position.set(nextSpawn.position[0], 0, nextSpawn.position[2]);
    updateRoomConfig({ spawnPoint: nextSpawn }, "Move spawn point");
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
    }, "Place placement on floor");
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
    const suggestedName = selectedPlacement.instanceLabel || selectedPlacement.asset?.metadata?.name || "New product";
    const name = window.prompt("Product name:", suggestedName);
    if (!name?.trim()) return;

    const popup = window.open("about:blank", "_blank");
    if (!popup) {
      setSaveError(new Error("The browser blocked the product editor tab. Allow popups and try again."));
      return;
    }
    popup.document.title = "Creating product…";
    popup.document.body.textContent = "Creating product…";

    try {
      const created = await createProductDraft(name.trim(), adminApiKey, {
        modelAssetId: selectedPlacement.assetId,
      });
      popup.location.href = `${created.editorUrl}?closeOnPublish=1`;
    } catch (error) {
      popup.close();
      setSaveError(error);
    }
  }, [adminApiKey, selectedPlacement]);

  const handleToggleLock = useCallback((id, editorLocked) => {
    updatePlacement(id, { editorLocked }, editorLocked ? "Lock placement" : "Unlock placement");
  }, [updatePlacement]);

  const handleToggleVisible = useCallback((id, visible) => {
    updatePlacement(id, { visible }, "Toggle placement");
  }, [updatePlacement]);

  const handlePlacementPatch = useCallback((patch) => {
    if (selectedPlacement) updatePlacement(selectedPlacement.id, patch);
  }, [selectedPlacement, updatePlacement]);

  const handleUnlockPlacement = useCallback(() => {
    if (selectedPlacement) updatePlacement(selectedPlacement.id, { editorLocked: false }, "Unlock placement");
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
          toast?.("Couldn't find a ceiling point there — try clicking closer to the room.");
        }
      }
    }
  }, [config.roomConfig, config.spaceType, handlePlaceLightAtPoint, modifierState.dragging, placingLightOnSurface, toast]);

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
        label: `Waypoint ${navigation.waypoints.length + 1}`,
      }),
    }, "Add waypoint");
    setPlacingWaypoint(false);
  }, [navigation, updateRoomConfig]);

  const handleUpdateWaypoint = useCallback((waypointId, patch) => {
    updateRoomConfig({ navigation: updateWaypoint(navigation, waypointId, patch) }, "Update waypoint");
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
    updateRoomConfig({ navigation: setNavigationMode(navigation, mode) }, "Set navigation mode");
  }, [navigation, updateRoomConfig]);

  const handleSetEntryWaypoint = useCallback((waypointId) => {
    updateRoomConfig({ navigation: setEntryWaypoint(navigation, waypointId) }, "Set entry waypoint");
  }, [navigation, updateRoomConfig]);

  const handleConnectWaypoints = useCallback((fromId, toId, options) => {
    updateRoomConfig({ navigation: connectWaypoints(navigation, fromId, toId, options) }, "Connect waypoints");
  }, [navigation, updateRoomConfig]);

  const handleDisconnectWaypoints = useCallback((fromId, toId, options) => {
    updateRoomConfig({ navigation: disconnectWaypoints(navigation, fromId, toId, options) }, "Disconnect waypoints");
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
    updateRoomConfig({ navigation: removeWaypoint(navigation, waypointId) }, "Remove waypoint");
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
    updateRoomConfig({ spawnPoint: nextSpawn }, "Set spawn point");
    invalidateCanvas();
  }, [config.roomConfig, config.spaceType, invalidateCanvas, updateRoomConfig]);

  const handleSpawnPatch = useCallback((patch) => {
    const nextSpawn = clampSpawnToMovementBounds({
      ...spawnPoint,
      ...patch,
      direction: patch.direction ? normalizeSpawnDirection(patch.direction) : spawnPoint.direction,
    }, config.spaceType, config.roomConfig, true);
    updateRoomConfig({ spawnPoint: nextSpawn }, "Update spawn point");
  }, [config.roomConfig, config.spaceType, spawnPoint, updateRoomConfig]);

  const handleEyeHeightChange = useCallback((eyeHeightValue) => {
    const next = Math.max(1, Math.min(2.2, Number(eyeHeightValue) || 1.7));
    updateRoomConfig({ eyeHeight: roundTransform(next) }, "Update eye height");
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
    setBoundsByPlacementId((current) => ({ ...current, [id]: bounds }));
  }, []);

  if (loadState.loading) {
    return <div className="v2-editor-loading"><p className="admin-muted">Loading showroom editor...</p></div>;
  }

  if (loadState.error) {
    return (
      <div className="v2-editor-loading">
        <AdminError error={loadState.error} />
        <button type="button" className="v2-toolbar-btn" onClick={() => onNavigate("/admin/showrooms")}>Back</button>
      </div>
    );
  }

  return (
    <div className="v2-editor-shell">
      {confirmLeave && (
        <ConfirmDialog
          title="Leave without saving?"
          description="Unsaved showroom changes will be lost."
          confirmLabel="Leave"
          confirmVariant="danger"
          onConfirm={() => onNavigate("/admin/showrooms")}
          onCancel={() => setConfirmLeave(false)}
        />
      )}
      {conflict && (
        <div className="admin-modal-overlay" role="dialog" aria-modal="true" aria-label="Showroom changed elsewhere">
          <div className="admin-dialog">
            <div className="admin-dialog-inner">
              <h3 className="admin-dialog-title">This showroom changed elsewhere</h3>
              <p className="admin-dialog-desc">
                Someone (or another tab) saved a newer version. Reload the latest version and discard your
                unsaved changes here, or overwrite it with your current changes.
              </p>
              <div className="admin-dialog-actions">
                <button type="button" disabled={conflictBusy} onClick={reloadLatestDraft}>
                  Reload latest
                </button>
                <button type="button" className="v2-toolbar-btn--danger" disabled={conflictBusy} onClick={keepMyChanges}>
                  Keep my changes
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {confirmUnpublish && (
        <ConfirmDialog
          title="Unpublish showroom?"
          description="This showroom will be taken offline and returned to draft. You can publish it again later."
          confirmLabel="Unpublish"
          confirmVariant="danger"
          onConfirm={() => { setConfirmUnpublish(false); changeStatus("DRAFT"); }}
          onCancel={() => setConfirmUnpublish(false)}
        />
      )}
      {sessionExpired && (
        <ConfirmDialog
          title="Session expired"
          description="Your admin session expired. Your unsaved changes have been kept and will be restored after you sign in again."
          confirmLabel="Sign in again"
          onConfirm={() => (onSessionExpired ? onSessionExpired() : onNavigate("/admin"))}
          onCancel={() => setSessionExpired(false)}
        />
      )}
      <header className="v2-editor-topbar">
        <div className="v2-topbar-left">
          <button type="button" className="v2-toolbar-btn" onClick={back}><ArrowLeft size={15} /> Back</button>
          <span className={`v2-save-status v2-save-status--${autosaveStatus === "saving" ? "saving" : autosaveStatus === "conflict" ? "conflict" : isDirty ? "dirty" : "saved"}`}>
            {autosaveStatus === "saving" ? "Saving..." : autosaveStatus === "conflict" ? "Version conflict" : isDirty ? "Unsaved changes" : "Saved"}
          </span>
        </div>

        <div className="v2-editor-title">
          <strong>{config.name || "Untitled showroom"}</strong>
        </div>

        <div className="v2-topbar-right">
          <div className="v2-workspace-status" aria-label="Workspace status">
            <button
              type="button"
              className="v2-workspace-chip"
              aria-label="Open visitor movement settings"
              onClick={() => {
                clearEditorSelection();
                setLeftPanelTab("waypoints");
              }}
            >
              Navigation: {navigation.mode === "guided_waypoints" ? "Guided" : "Free roam"}
            </button>
            <button
              type="button"
              className={`v2-workspace-chip v2-workspace-chip--${checklist?.valid ? "success" : "warning"}`}
              aria-label="Open publish readiness"
              title={checklist?.valid ? "All required fields are set — safe to publish." : "Some required fields are missing or invalid — check the Showroom Inspector's Publish Readiness section before publishing."}
              onClick={clearEditorSelection}
            >
              Publish: {checklist?.valid ? "Ready" : "Issues"}
            </button>
            <button
              type="button"
              className={`v2-workspace-chip v2-workspace-chip--${sceneHealth.level}`}
              aria-label="Open performance status"
              title="Estimated rendering load for visitors (based on draw calls, triangle count, and texture count). Heavy or Critical scenes may load slowly or lag on lower-end devices — consider removing unused placements or simplifying assets."
              onClick={clearEditorSelection}
            >
              Scene: {sceneHealth.label}
            </button>
          </div>
          <a className="v2-toolbar-btn" href={previewUrl()} target="_blank" rel="noreferrer" title="Open a live preview of this showroom in a new tab — visible only to you, not yet public">Preview</a>
          <button type="button" className="v2-toolbar-btn" onClick={() => saveDraft(true)} disabled={autosaveStatus === "saving"} title="Save your draft changes (auto-saves periodically too)">
            <Save size={15} /> Save
          </button>
          {["PUBLISHED", "UNLISTED"].includes(showroomMeta?.status) && (
            <button type="button" className="v2-toolbar-btn" onClick={() => setConfirmUnpublish(true)} disabled={publishing} title="Take this showroom offline and return it to draft">
              <EyeOff size={15} /> Unpublish
            </button>
          )}
          <button type="button" className="v2-toolbar-btn v2-toolbar-btn--primary" onClick={publish} disabled={publishing} title="Make this showroom publicly visible at its live URL">
            <Send size={15} /> {publishing ? "Publishing..." : "Publish"}
          </button>
        </div>
      </header>

      {saveError && (
        <div className="v2-save-error" role="alert">
          <AdminError error={saveError} />
          <button type="button" className="v2-save-error-dismiss" onClick={() => setSaveError(null)} aria-label="Dismiss error">x</button>
        </div>
      )}

      <div className="v2-body">
        <aside className="v2-sidebar" aria-label="Showroom assets and scene">
          <ScenePanel
            adminApiKey={adminApiKey}
            assets={assets}
            tab={leftPanelTab}
            onTabChange={setLeftPanelTab}
            onAssetsChange={setAssets}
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
          <div className="v2-editor-fps" title="Canvas rendering frames per second">
            <FpsCounter fps={sceneMetrics.fps} />
          </div>
          {/* Rendered outside <Canvas> so useProgress() Zustand updates don't
              fire synchronously inside R3F's fiber tree and trigger React 19's
              "update during render" warning. useProgress is a global store. */}
          <CanvasResourceBridge onProgress={handleResourceProgress} />
          <Canvas
            dpr={1}
            frameloop="demand"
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
              <span>Click products to select. Use Alt-drag to orbit.</span>
              <button type="button" onClick={dismissCoachMark}>Dismiss</button>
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
          <div className="v2-statusbar">
            <span className="v2-statusbar-item v2-statusbar-item--hint">{canvasHint}</span>
            <span className="v2-statusbar-sep" />
            <span>{placements.length} placements</span>
            <span className="v2-statusbar-sep" />
            <span className={`v2-statusbar-item v2-scene-health v2-scene-health--${sceneHealth.level}`}>{sceneHealth.label}</span>
            <span className="v2-statusbar-sep" />
            <span>{sceneMetrics.drawCalls} calls</span>
            <span>{formatMetric(sceneMetrics.triangles)} tris</span>
            <span>{sceneMetrics.textures} textures</span>
            <span className="v2-statusbar-sep" />
            <span>{sceneMetrics.p95FrameTimeMs == null ? "- ms" : `${sceneMetrics.p95FrameTimeMs} ms p95`}</span>
            <span className="v2-statusbar-sep" />
            <span className="v2-statusbar-item v2-statusbar-item--highlight">{display.mode}</span>
            <span>{display.grid ? "Grid" : "No grid"}</span>
            <span>{display.bounds ? "Bounds" : "No bounds"}</span>
            <span className="v2-statusbar-sep" />
            <span>{combinedLoading ? `Loading ${loadedCriticalAssets}/${expectedModelUrls.length}` : "Assets ready"}</span>
            <span className="v2-statusbar-sep" />
            <span>{config.spaceType?.replaceAll("_", " ")}</span>
          </div>
        </main>
        <aside className="v2-inspector" aria-label="Showroom inspector">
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
        </aside>
      </div>
    </div>
  );
}

function CanvasPerformanceBridge({ onInvalidateReady, onMetrics, versionKey }) {
  const { gl, invalidate } = useThree();
  const sampleRef = useRef({ elapsed: 0, frames: 0, intervals: [] });

  useEffect(() => {
    onInvalidateReady?.(invalidate);
    invalidate();
    return () => onInvalidateReady?.(null);
  }, [invalidate, onInvalidateReady]);

  useEffect(() => {
    invalidate();
  }, [invalidate, versionKey]);

  useFrame((state, delta) => {
    const sample = sampleRef.current;
    sample.elapsed += delta;
    sample.frames += 1;
    sample.intervals.push(delta * 1000);
    if (sample.elapsed < 0.5) return;

    const intervals = sample.intervals.toSorted((a, b) => a - b);
    const p95 = intervals[Math.min(intervals.length - 1, Math.floor(intervals.length * 0.95))] ?? 0;
    const renderer = readRenderer(gl);
    onMetrics?.({
      drawCalls: gl.info.render.calls,
      fps: Math.round(sample.frames / sample.elapsed),
      geometries: gl.info.memory.geometries,
      p95FrameTimeMs: Math.round(p95 * 10) / 10,
      renderer,
      textures: gl.info.memory.textures,
      triangles: gl.info.render.triangles,
    });
    sampleRef.current = { elapsed: 0, frames: 0, intervals: [] };
    state.invalidate();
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
        <span className="v2-placement-canvas-badge v2-placement-canvas-badge--spawn">Spawn</span>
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
          {waypoint.label || "Waypoint"}{waypoint.isEntry ? " · Entry" : ""}
        </span>
      </Html>
    </group>
  );
}

const CANVAS_TOOL_BUTTONS = [
  { tool: CANVAS_TOOLS.SELECT, Icon: MousePointer2, title: "Select (V)" },
  { tool: CANVAS_TOOLS.MOVE, Icon: Move, title: "Move (W)", requiresSelection: true },
  { tool: CANVAS_TOOLS.ROTATE, Icon: RotateCcw, title: "Rotate (E)", requiresSelection: true },
  { tool: CANVAS_TOOLS.SCALE, Icon: Scale, title: "Scale (R)", requiresSelection: true },
  { tool: CANVAS_TOOLS.CAMERA, Icon: Camera, title: "Camera (C)" },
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
  return (
    <div className="v2-floating-toolbar" role="toolbar" aria-label="Canvas tools">
      <button type="button" className="v2-floating-tool v2-floating-tool--command" disabled={!canUndo} onClick={onUndo} title="Undo" aria-label="Undo">
        <Undo2 size={15} aria-hidden="true" />
      </button>
      <button type="button" className="v2-floating-tool v2-floating-tool--command" disabled={!canRedo} onClick={onRedo} title="Redo" aria-label="Redo">
        <Redo2 size={15} aria-hidden="true" />
      </button>
      <span className="v2-floating-toolbar-sep" aria-hidden="true" />
      {CANVAS_TOOL_BUTTONS.map(({ tool, Icon, title, requiresSelection }) => (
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
      ))}
      <span className="v2-floating-toolbar-sep" aria-hidden="true" />
      <button
        type="button"
        className="v2-floating-tool v2-floating-tool--view-mode"
        onClick={onCycleViewMode}
        title="Cycle editor viewport style: Studio (normal editing view) → Technical (emphasized reference grid) → Preview (hides grid/bounds/helpers so you see the scene roughly as visitors will)"
        aria-label={`Viewport mode: ${display.mode}. Click to cycle Studio / Technical / Preview.`}
      >
        <span>{display.mode}</span>
        <ChevronDown size={12} aria-hidden="true" />
      </button>
      <button
        type="button"
        className={`v2-floating-tool v2-floating-tool--toggle${display.grid ? " is-active" : ""}`}
        onClick={onToggleGrid}
        title="Show/hide the floor reference grid (editor only — visitors never see it)"
        aria-label="Toggle grid"
      >
        <Grid3X3 size={15} aria-hidden="true" />
      </button>
      <button
        type="button"
        className={`v2-floating-tool v2-floating-tool--toggle${display.bounds ? " is-active" : ""}`}
        onClick={onToggleBounds}
        title="Show/hide the wireframe bounding box around selected, hovered, locked, or hidden placements (editor only)"
        aria-label="Toggle bounds"
      >
        <Ruler size={15} aria-hidden="true" />
      </button>
      <button
        type="button"
        className={`v2-floating-tool v2-floating-tool--toggle${display.helpers ? " is-active" : ""}`}
        onClick={onToggleHelpers}
        title="Show/hide editor-only helper icons (pivot markers, light and waypoint gizmos). Doesn't affect what visitors see"
        aria-label="Toggle helpers"
      >
        <MousePointer2 size={15} aria-hidden="true" />
      </button>
      <span className="v2-floating-toolbar-sep" aria-hidden="true" />
      <button
        type="button"
        className="v2-floating-tool v2-floating-tool--command"
        onClick={onResetView}
        title="Reset view"
        aria-label="Reset view"
      >
        <RefreshCw size={15} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="v2-floating-tool v2-floating-tool--command"
        disabled={!canFocusSelected}
        onClick={onFocusSelected}
        title="Focus selected"
        aria-label="Focus selected"
      >
        <Box size={15} aria-hidden="true" />
      </button>
      <button
        type="button"
        className={`v2-floating-tool v2-floating-tool--toggle${isolateSelected ? " is-active" : ""}`}
        disabled={!canUseSelectionTools}
        onClick={onIsolateSelected}
        title="Editor-only: temporarily render just the selected placement, hiding every other object in the viewport. Doesn't change what visitors see"
        aria-label="Isolate selected"
      >
        <Eye size={15} aria-hidden="true" />
      </button>
      <span className="v2-floating-toolbar-sep" aria-hidden="true" />
      <button
        type="button"
        className="v2-floating-tool v2-floating-tool--command"
        onClick={onFullscreen}
        title={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
        aria-label={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
      >
        {isFullscreen ? <Minimize2 size={15} aria-hidden="true" /> : <Maximize2 size={15} aria-hidden="true" />}
      </button>
      <button
        type="button"
        className={`v2-floating-tool v2-floating-tool--command${shortcutsOpen ? " is-active" : ""}`}
        onClick={onToggleShortcuts}
        title="Keyboard shortcuts"
        aria-label="Keyboard shortcuts"
        aria-expanded={shortcutsOpen}
      >
        <HelpCircle size={15} aria-hidden="true" />
      </button>
      {shortcutsOpen && <CanvasShortcutsPopover />}
    </div>
  );
});

function CanvasShortcutsPopover() {
  return (
    <div className="v2-canvas-shortcuts" role="dialog" aria-label="Canvas shortcuts">
      <strong>Canvas controls</strong>
      <dl>
        <div><dt>Click</dt><dd>Select product</dd></div>
        <div><dt>Space + drag</dt><dd>Pan camera</dd></div>
        <div><dt>Alt + drag</dt><dd>Orbit camera</dd></div>
        <div><dt>Middle drag</dt><dd>Pan camera</dd></div>
        <div><dt>Scroll</dt><dd>Zoom</dd></div>
        <div><dt>F</dt><dd>Focus selected</dd></div>
        <div><dt>V / W / E / R</dt><dd>Select / Move / Rotate / Scale</dd></div>
        <div><dt>C / Esc</dt><dd>Camera mode / return</dd></div>
      </dl>
    </div>
  );
}

function CanvasAssetLoadingOverlay({ errors, loaded, percent, total }) {
  const pct = Math.max(0, Math.min(100, percent));
  const totalCount = total || 0;

  let phase = 'Initialising scene…';
  if (totalCount > 0 && pct === 0) phase = 'Preparing assets…';
  else if (pct > 0 && pct < 100) phase = 'Loading 3D models…';
  else if (pct >= 100) phase = 'Finalising…';

  return (
    <div className="v2-canvas-asset-loading" role="status" aria-label="Loading 3D assets">
      <div className="v2-cal-spinner" aria-hidden="true" />
      <div className="v2-cal-text">
        <strong>{phase}</strong>
        {totalCount > 0 && (
          <span>{pct}% · {loaded}/{totalCount} ready</span>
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
        <small className="v2-cal-error">⚠️ {errors.length} asset{errors.length > 1 ? 's' : ''} failed to load</small>
      )}
    </div>
  );
}

const ViewGizmo = memo(function ViewGizmo({ onReset, onView }) {
  return (
    <div className="v2-view-gizmo" aria-label="View orientation controls">
      <button type="button" className="v2-view-gizmo-axis v2-view-gizmo-axis--y" onClick={() => onView("top")} aria-label="Top view">Y</button>
      <div>
        <button type="button" className="v2-view-gizmo-axis v2-view-gizmo-axis--x" onClick={() => onView("right")} aria-label="Right view">X</button>
        <button type="button" className="v2-view-gizmo-home" onClick={onReset} aria-label="Reset view">•</button>
        <button type="button" className="v2-view-gizmo-axis v2-view-gizmo-axis--z" onClick={() => onView("front")} aria-label="Front view">Z</button>
      </div>
    </div>
  );
});

const CanvasGuidance = memo(function CanvasGuidance({ empty, onBrowseAssets }) {
  if (empty) {
    return (
      <div className="v2-canvas-empty">
        <div className="v2-canvas-empty-icon"><Box size={22} /></div>
        <strong>Start building your showroom</strong>
        <span>Add a 3D model from the asset library, then position it in the scene.</span>
        <button type="button" className="v2-toolbar-btn v2-toolbar-btn--primary" onClick={onBrowseAssets}>
          <Plus size={14} /> Browse assets
        </button>
      </div>
    );
  }
  return (
    <div className="v2-canvas-hint" aria-hidden="true">
      Drag to orbit <span /> Scroll to zoom <span /> Click object to select
    </div>
  );
});

const ScenePanel = memo(function ScenePanel({
  adminApiKey,
  assets,
  tab,
  onTabChange,
  placements,
  selectedPlacementId,
  onAddAsset,
  onAssetsChange,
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
  const [query, setQuery] = useState("");
  const [placementFilter, setPlacementFilter] = useState("all");
  const [assetFilter, setAssetFilter] = useState("all");
  const [assetUploadBusy, setAssetUploadBusy] = useState(false);
  const normalizedQuery = query.trim().toLowerCase();
  const usedAssetIds = useMemo(() => new Set(placements.map((placement) => placement.assetId)), [placements]);
  const assetPreviewById = useMemo(() => {
    const map = new Map();
    for (const asset of assets) map.set(asset.id, asset.previewImage?.publicUrl ?? null);
    return map;
  }, [assets]);
  const filteredAssets = useMemo(() => {
    return assets
      .filter((asset) => {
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
  const showSearch = tab === "scene" ? placements.length > 0 : assets.length > 0;
  const resetFilters = () => {
    setQuery("");
    setPlacementFilter("all");
    setAssetFilter("all");
  };

  return (
    <div className="v2-panel">
      <div className="v2-panel-tabs">
        <button
          type="button"
          className={tab === "scene" ? "active" : ""}
          disabled={assetUploadBusy}
          title={assetUploadBusy ? "Finish or cancel the upload first" : "Scene"}
          onClick={() => { onTabChange("scene"); resetFilters(); }}
        >
          <Box size={16} />
        </button>
        <button type="button" className={tab === "assets" ? "active" : ""} title="Assets" onClick={() => { onTabChange("assets"); resetFilters(); }}><Plus size={16} /></button>
        <button type="button" className={tab === "waypoints" ? "active" : ""} title="Navigation" onClick={() => { onTabChange("waypoints"); resetFilters(); }}><Move size={16} /></button>
        <button type="button" className={tab === "lighting" ? "active" : ""} title="Lights" onClick={() => { onTabChange("lighting"); resetFilters(); }}><Lightbulb size={16} /></button>
      </div>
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
      ) : tab === "scene" ? (
        <div className="v2-outliner">
          <button
            type="button"
            className={`v2-tree-root${selectedPlacementId == null ? " selected" : ""}`}
            onClick={() => onSelect(null)}
          >
            <Box size={15} />
            <span>
              <strong>Showroom</strong>
              <small>General settings</small>
            </span>
          </button>
          <div className="v2-tree-heading"><span>Placements ({placements.length})</span></div>
          {showSearch && (
            <div className="v2-panel-search-row">
              <label className="v2-panel-search">
                <Search size={13} aria-hidden="true" />
                <input
                  type="search"
                  aria-label="Search placements"
                  placeholder="Search placements..."
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </label>
              <select
                className="v2-panel-filter"
                aria-label="Filter placements"
                value={placementFilter}
                onChange={(event) => setPlacementFilter(event.target.value)}
              >
                <option value="all">All</option>
                <option value="product">Products</option>
                <option value="decoration">Decorations</option>
                <option value="locked">Locked</option>
                <option value="hidden">Hidden</option>
              </select>
            </div>
          )}
          {filteredPlacements.map((placement) => (
            <div key={placement.id} className={`v2-tree-row${selectedPlacementId === placement.id ? " selected" : ""}${placement.editorLocked ? " v2-tree-row--locked" : ""}`}>
              <button type="button" className="v2-tree-select" onClick={() => onSelect(placement.id)}>
                <AssetPreviewThumb url={assetPreviewById.get(placement.assetId) ?? null} />
                <span className="v2-tree-select-info">
                  <span className="v2-tree-label" title={placement.instanceLabel || placement.asset?.key}>
                    {placement.instanceLabel || placement.asset?.key}
                  </span>
                  <span className="v2-tree-meta">
                    {placement.isInteractive === false
                      ? <span className="v2-placement-badge v2-placement-badge--background"><Image size={10} /> Decoration</span>
                      : <span className={`v2-placement-badge ${placement.linkedProductId ? "v2-placement-badge--interactive" : "v2-placement-badge--warn"}`}><Package size={10} /> {placement.linkedProductId ? "Product" : "No product"}</span>}
                    {placement.editorLocked && <span className="v2-placement-badge v2-placement-badge--lock"><Lock size={10} /> Locked</span>}
                  </span>
                </span>
              </button>
              <button
                type="button"
                aria-label={placement.visible === false ? "Show placement" : "Hide placement"}
                title={placement.visible === false ? "Hidden from visitors — click to show" : "Visible to visitors — click to hide"}
                onClick={() => onToggleVisible(placement.id, placement.visible === false)}
              >
                {placement.visible === false ? <EyeOff size={13} /> : <Eye size={13} />}
              </button>
              <button
                type="button"
                aria-label={placement.editorLocked ? "Unlock placement" : "Lock placement"}
                title={placement.editorLocked ? "Unlock placement" : "Lock placement"}
                onClick={() => onToggleLock(placement.id, !placement.editorLocked)}
              >
                {placement.editorLocked ? <Lock size={13} /> : <Unlock size={13} />}
              </button>
              <PlacementActionMenu
                placementLabel={placement.instanceLabel || placement.asset?.key || "placement"}
                onDuplicate={() => onDuplicate(placement.id)}
                onRemove={() => onRemove(placement.id)}
              />
            </div>
          ))}
          {placements.length === 0 && (
            <div className="v2-panel-empty">
              <Box size={20} />
              <strong>No placements yet</strong>
              <span>Add a model asset to start composing the scene.</span>
              <button type="button" className="v2-toolbar-btn" onClick={() => onTabChange("assets")}>
                <Plus size={13} /> Browse assets
              </button>
            </div>
          )}
          {placements.length > 0 && filteredPlacements.length === 0 && (
            <p className="v2-panel-msg">
              {query ? `No placements match “${query}”.` : "No placements match this filter."}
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
                  aria-label="Search assets"
                  placeholder="Search assets..."
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </label>
              <select
                className="v2-panel-filter"
                aria-label="Filter assets"
                value={assetFilter}
                onChange={(event) => setAssetFilter(event.target.value)}
              >
                <option value="all">All</option>
                <option value="used">Used in scene</option>
                <option value="unused">Not used</option>
                <option value="preview">With preview</option>
                <option value="no-preview">No preview</option>
              </select>
            </div>
          )}
          <ul className="v2-product-list">
            {filteredAssets.map((asset) => (
              <li key={asset.id} className="v2-library-item">
                <AssetPreviewThumb url={assetPreviewById.get(asset.id) ?? null} />
                <div className="v2-library-meta">
                  <strong title={asset.metadata?.name || asset.key}>{asset.metadata?.name || asset.key?.split("/").at(-1)}</strong>
                  <span className={`v2-placement-badge ${asset.status === "READY" ? "v2-placement-badge--interactive" : "v2-placement-badge--warn"}`}>
                    {asset.status}
                  </span>
                </div>
                <button type="button" className="v2-toolbar-btn v2-toolbar-btn--primary" onClick={() => { onAddAsset(asset); onTabChange("scene"); }}><Plus size={13} /> Add</button>
              </li>
            ))}
            {assets.length > 0 && filteredAssets.length === 0 && (
              <p className="v2-panel-msg">
                {query ? `No assets match “${query}”.` : "No assets match this filter."}
              </p>
            )}
            {assets.length === 0 && <p className="v2-panel-msg">No ready model assets found.</p>}
          </ul>
        </>
      )}
    </div>
  );
});

function AssetPreviewThumb({ url }) {
  if (!url) {
    return (
      <span className="v2-tree-thumb v2-tree-thumb--empty" aria-hidden="true">
        <Image size={14} />
      </span>
    );
  }
  return <img className="v2-tree-thumb" src={url} alt="" loading="lazy" />;
}

function PlacementActionMenu({ placementLabel, onDuplicate, onRemove }) {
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
        aria-label={`More actions for ${placementLabel}`}
        aria-expanded={open}
        aria-haspopup="menu"
        title="More actions"
        onClick={() => setOpen((value) => !value)}
      >
        <Ellipsis size={15} />
      </button>
      {open && (
        <div className="v2-row-menu-popover" role="menu">
          <button type="button" role="menuitem" onClick={() => run(onDuplicate)}>
            <Copy size={13} /> Duplicate
          </button>
          <button type="button" role="menuitem" className="danger" onClick={() => { setOpen(false); setConfirmRemove(true); }}>
            <Trash2 size={13} /> Remove
          </button>
        </div>
      )}
      {confirmRemove && (
        <ConfirmDialog
          title="Remove placement?"
          description={`Remove "${placementLabel}" from the scene? You can undo this in the editor.`}
          confirmLabel="Remove"
          confirmVariant="danger"
          onConfirm={() => { setConfirmRemove(false); onRemove(); }}
          onCancel={() => setConfirmRemove(false)}
        />
      )}
    </div>
  );
}

function ShowroomAssetUpload({ adminApiKey, onBusyChange, onUploaded }) {
  const inputRef = useRef(null);
  const controllerRef = useRef(null);
  const pendingAssetIdRef = useRef(null);
  const [capabilities, setCapabilities] = useState(null);
  const [dragging, setDragging] = useState(false);
  const [upload, setUpload] = useState({
    file: null,
    phase: "idle",
    progress: 0,
    asset: null,
    error: null,
  });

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
  const invalidType = Boolean(upload.file && ![".glb", ".gltf"].includes(extension));
  const tooLarge = Boolean(
    upload.file &&
    capabilities?.maxBytesByKind?.MODEL &&
    upload.file.size > capabilities.maxBytesByKind.MODEL,
  );

  function selectFile(file) {
    if (!file) return;
    setUpload({ file, phase: "idle", progress: 0, asset: null, error: null });
  }

  async function startUpload() {
    if (!upload.file || invalidType || tooLarge || busy || !capabilities?.directUpload) return;
    const file = upload.file;
    const extension = fileExtension(file.name);
    const key = buildAssetStorageKey("MODEL", file.name);
    const controller = new AbortController();
    controllerRef.current = controller;

    setUpload((current) => ({ ...current, phase: "creating", progress: 0, asset: null, error: null }));
    try {
      const prepared = await createUpload({
        key,
        kind: "MODEL",
        filename: file.name,
        declaredSizeBytes: file.size,
        declaredContentType: resolveContentType(file, extension),
        name: file.name.slice(0, -extension.length) || "Model",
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
    <section className="v2-inline-upload" aria-label="Upload local model">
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
        <strong>{upload.file ? upload.file.name : "Drop a local 3D model"}</strong>
        <span className="v2-dropzone-sub">GLB or GLTF · click to browse</span>
        <input
          ref={inputRef}
          hidden
          type="file"
          accept=".glb,.gltf"
          disabled={dropzoneDisabled}
          onChange={(event) => {
            selectFile(event.target.files?.[0]);
            event.target.value = "";
          }}
        />
      </div>
      {uploadUnavailable && (
        <div className="v2-upload-unavailable">
          <span>Direct upload is unavailable with the {capabilities.provider} storage provider.</span>
          <a className="v2-toolbar-btn" href="/admin/assets/upload" target="_blank" rel="noreferrer">
            Open Asset Upload
          </a>
        </div>
      )}
      {invalidType && <p className="v2-panel-msg v2-panel-msg--error">Choose a .glb or .gltf file.</p>}
      {tooLarge && <p className="v2-panel-msg v2-panel-msg--error">File exceeds the configured model size limit.</p>}
      {upload.error && <AdminError error={upload.error} />}
      {busy && <progress max="100" value={upload.progress} />}
      {upload.file && (
        <div className="v2-inline-upload-actions">
          <button type="button" className="v2-toolbar-btn" disabled={invalidType || tooLarge || busy || !capabilities?.directUpload} onClick={startUpload}>
            {busy ? `${upload.phase}…` : "Upload and add"}
          </button>
          <button type="button" className="v2-toolbar-btn" onClick={busy ? cancel : () => setUpload({ file: null, phase: "idle", progress: 0, asset: null, error: null })}>
            {busy ? "Cancel" : "Clear"}
          </button>
        </div>
      )}
      {upload.phase === "invalid" && (
        <div className="v2-upload-unavailable v2-panel-msg--error">
          <span>
            {upload.asset?.validationErrors?.length
              ? `Model validation failed: ${upload.asset.validationErrors.map((item) => item.message).join("; ")}`
              : "Upload completed, but model validation failed."}
          </span>
          {upload.asset?.id && (
            <a
              className="v2-toolbar-btn"
              href={`/admin/assets/${encodeURIComponent(upload.asset.id)}/edit`}
              target="_blank"
              rel="noreferrer"
            >
              Open Asset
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
  const [openSections, setOpenSections] = useState({
    identity: true,
    product: true,
    transform: true,
  });

  function toggleSection(id) {
    setOpenSections((current) => ({ ...current, [id]: !current[id] }));
  }

  const roomSummary = config.spaceType === "BOUNDED_ROOM"
    ? `Bounded room · ${config.roomConfig?.width ?? 12} × ${config.roomConfig?.depth ?? 12} × ${config.roomConfig?.height ?? 4}`
    : `Infinite studio · ${config.roomConfig?.visitorRadius ?? 50}m radius`;
  const roleSummary = placement?.isRoomShell ? "Room shell" : placement?.isInteractive === false ? "Decoration" : "Product";
  const placementLocked = Boolean(placement?.editorLocked);
  const navigation = normalizeNavigationConfig(config.roomConfig?.navigation);
  const environmentConfig = config.environmentConfig ?? {};
  const selectedEnvironment = environments.find((environment) => environment.id === environmentConfig.id) ?? null;
  const environmentSummary = environmentConfig.id
    ? selectedEnvironment?.name ?? `${environmentConfig.name ?? environmentConfig.id} (missing)`
    : "No HDR";
  if (light) {
    return (
      <div className="v2-panel">
        <h2 className="v2-inspector-title">Light Inspector</h2>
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
        <h2 className="v2-inspector-title">Showroom Inspector</h2>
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
        {waypoint ? "Waypoint Inspector" : placement?.instanceLabel || "Placement Inspector"}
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
            title="Identity & role"
            summary={roleSummary}
            open={openSections.identity}
            onToggle={toggleSection}
          >
            <Field label="Label" value={placement.instanceLabel ?? ""} disabled={placementLocked} onChange={(instanceLabel) => onPlacement({ instanceLabel })} />
            <label className="v2-prop-group">
              <span>
                Placement role
                <InfoHint text="Product modal: visitors can click this object to open a product info popup (requires linking a product below). Decoration only: the object is purely visual and cannot be clicked. Room shell: this object is the room's own walls/floor/ceiling — selecting it hides the generic Bounded room floor and walls so they don't overlap." />
              </span>
              <select
                value={placement.isRoomShell ? "ROOM_SHELL" : placement.isInteractive === false ? "DECORATION" : "PRODUCT"}
                disabled={placementLocked}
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
                <option value="PRODUCT">Product modal</option>
                <option value="DECORATION">Decoration only</option>
                <option value="ROOM_SHELL">Room shell</option>
              </select>
            </label>
          </InspectorSection>
          {placement.isInteractive !== false && (
            <InspectorSection
              id="product"
              title="Product link"
              summary={placement.linkedProductId ? "Linked" : "No product linked"}
              tone={placement.linkedProductId ? "success" : "warning"}
              open={openSections.product}
              onToggle={toggleSection}
            >
              <div className="v2-product-link-row">
                <label className="v2-prop-group">
                  <span>Product modal</span>
                  <select value={placement.linkedProductId ?? ""} disabled={placementLocked} onChange={(event) => onPlacement({ linkedProductId: event.target.value || null })}>
                    <option value="">No modal</option>
                    {linkedProducts.map((product) => (
                      <option key={product.id} value={product.id}>{product.name}</option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  className="v2-icon-btn"
                  aria-label="Refresh published products"
                  title="Refresh published products"
                  disabled={productsLoading || placementLocked}
                  onClick={onRefreshProducts}
                >
                  <RefreshCw size={14} className={productsLoading ? "v2-spin" : ""} />
                </button>
              </div>
              {linkedProducts.length === 0 && (
                <div className="v2-panel-msg">
                  <p>No published product uses this model yet.</p>
                  <button type="button" className="v2-toolbar-btn" disabled={placementLocked} onClick={onCreateProduct}>
                    <Plus size={13} /> Create product from asset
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
              title="Transform"
              summary={`Pos ${formatVectorSummary(placement.position)}`}
              open={openSections.transform}
              onToggle={toggleSection}
            >
              <VectorField
                label="Position"
                value={placement.position}
                onChange={(position) => onPlacement({ position })}
                hint="Where the object sits in the room, in meters from center: X = left/right, Y = up/down, Z = forward/back. You can also drag the Move handle directly in the viewport instead of typing numbers."
              />
              <button type="button" className="v2-toolbar-btn v2-toolbar-btn--wide" disabled={!canPlaceOnFloor} onClick={onPlaceOnFloor}>
                Place on floor
              </button>
              <VectorField
                label="Rotation"
                value={placement.rotation}
                step={0.05}
                onChange={(rotation) => onPlacement({ rotation })}
                hint="How the object is turned around each axis, in radians (not degrees) — about 3.14 is a half turn, 6.28 is a full turn. Typing exact numbers is error-prone; it's usually easier to use the Rotate handle in the viewport and watch the object turn."
              />
              <VectorField
                label="Scale"
                value={placement.scale}
                step={0.05}
                onChange={(scale) => onPlacement({ scale })}
                hint="Resizes the object as a multiplier of its original size: 1 = original size, 2 = twice as big, 0.5 = half size. Keep X/Y/Z equal to resize without distorting the shape; uneven values will stretch or squash it. A value of 0 or negative makes the object invisible or mirrored — avoid those."
              />
            </InspectorSection>
          )}
          {!placement.editorLocked && (
            <InspectorSection
              id="bounds"
              title="Bounding box"
              summary={placement.overrides?.boundsOverride ? "Custom" : "Auto"}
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
                Custom bounding box
                <InfoHint text="Rare case: for some models, the selection outline and invisible click area (auto-detected from the file) come out much bigger than what's actually visible — usually because the file contains extra hidden geometry. Turn this on to type in the real center/size yourself." />
              </label>
              {placement.overrides?.boundsOverride && (
                <>
                  <VectorField
                    label="Center"
                    value={placement.overrides.boundsOverride.center}
                    step={0.05}
                    onChange={(center) => onPlacement({ overrides: { ...(placement.overrides ?? {}), boundsOverride: { ...placement.overrides.boundsOverride, center } } })}
                    hint="Middle point of the selection outline, in meters relative to this placement's own position."
                  />
                  <VectorField
                    label="Size"
                    value={placement.overrides.boundsOverride.size}
                    step={0.05}
                    onChange={(size) => onPlacement({ overrides: { ...(placement.overrides ?? {}), boundsOverride: { ...placement.overrides.boundsOverride, size } } })}
                    hint="Width/height/depth of the selection outline, in meters. Adjust until the outline matches the part of the model you actually see."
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
  return (
    <div className="v2-showroom-inspector">
      <section className="v2-inspector-card v2-inspector-card--primary">
        <header>
          <span>
            <strong>Overview</strong>
            <small>{config.slug || "Name and slug"}</small>
          </span>
        </header>
        <Field label="Name" value={config.name} onChange={(name) => onConfig({ name })} />
        <Field label="Slug" value={config.slug} onChange={(slug) => onConfig({ slug })} />
      </section>

      <section className="v2-inspector-card">
        <header>
          <span>
            <strong>Space</strong>
            <small>{roomSummary}</small>
          </span>
        </header>
        <label className="v2-prop-group">
          <span>
            Space type
            <InfoHint text="Infinite studio: open floor with no walls or ceiling, visitors can move freely within the visitor radius below. Bounded room: an enclosed box with 3 walls, sized by Width/Depth/Height below — this affects waypoint placement, walking collision, and where ceiling lights can go." />
          </span>
          <select value={config.spaceType ?? "INFINITE_STUDIO"} onChange={(event) => onConfig({ spaceType: event.target.value })}>
            <option value="INFINITE_STUDIO">Infinite studio</option>
            <option value="BOUNDED_ROOM">Bounded room</option>
          </select>
        </label>
        {config.spaceType === "BOUNDED_ROOM" ? (
          <>
            <div className="v2-compact-field-grid">
              <NumberField label="Width" min={1} value={config.roomConfig?.width ?? 12} onChange={(width) => onRoom({ width })} />
              <NumberField label="Depth" min={1} value={config.roomConfig?.depth ?? 12} onChange={(depth) => onRoom({ depth })} />
              <NumberField label="Height" min={1} value={config.roomConfig?.height ?? 4} onChange={(height) => onRoom({ height })} />
            </div>
            <label className="v2-toggle v2-toggle--compact">
              <input
                type="checkbox"
                checked={config.roomConfig?.wallsVisible !== false}
                onChange={(event) => onRoom({ wallsVisible: event.target.checked })}
              />
              Show walls
              <InfoHint text="Off: the generic 3-wall box is hidden. Use this when a Room shell placement (see the placement's Identity & role) already provides real walls, so they don't overlap. Width/Depth/Height above still define the walking boundary either way." />
            </label>
          </>
        ) : (
          <>
            <div className="v2-compact-field-grid">
              <NumberField
                label="Visitor radius"
                min={0.5}
                value={config.roomConfig?.visitorRadius ?? 50}
                onChange={(visitorRadius) => onRoom({ visitorRadius })}
                hint="How far from center (in meters) a visitor can walk before hitting an invisible boundary. Keep this at or below Workspace radius so visitors never walk past your placed products."
              />
              <NumberField
                label="Workspace radius"
                min={0.5}
                value={config.roomConfig?.workspaceRadius ?? 80}
                onChange={(workspaceRadius) => onRoom({ workspaceRadius })}
                hint="How large the visible studio floor is (in meters from center) and how far the editor camera can zoom out. It's a visual/camera setting, not a wall — it doesn't limit where visitors can walk (that's Visitor radius)."
              />
            </div>
            <label className="v2-prop-group">
              <span>
                Visitor area shape
                <InfoHint text="Changes both the actual walking boundary and the highlighted outline drawn on the floor in the editor (toggle it with the Grid button). Square matches the boundary's previous behavior; Circle makes Visitor radius a true radius." />
              </span>
              <select
                value={config.roomConfig?.visitorShape ?? "square"}
                onChange={(event) => onRoom({ visitorShape: event.target.value })}
              >
                <option value="square">Square</option>
                <option value="circle">Circle</option>
              </select>
            </label>
          </>
        )}
      </section>

      <section className="v2-inspector-card">
        <header>
          <span>
            <strong>Floor</strong>
            <small>{config.roomConfig?.floorPattern === "grid" ? "Grid lines" : "Solid color"}</small>
          </span>
        </header>
        <label className="v2-toggle v2-toggle--compact">
          <input
            type="checkbox"
            checked={config.roomConfig?.floorVisible !== false}
            onChange={(event) => onRoom({ floorVisible: event.target.checked })}
          />
          Show floor
          <InfoHint text="Off: the generic floor plane is hidden. Use this when a Room shell placement already provides its own floor. Visitors still can't walk past the room bounds either way." />
        </label>
        <label className="v2-prop-group v2-color-row">
          <span>Floor color</span>
          <input
            type="color"
            value={config.roomConfig?.floorColor ?? "#ffffff"}
            onChange={(event) => onRoom({ floorColor: event.target.value })}
          />
        </label>
        <label className="v2-prop-group">
          <span>
            Finish
            <InfoHint text="How glossy the floor looks: 0 is a polished, reflective surface (like marble); 1 is fully matte (like carpet or raw concrete)." />
          </span>
          <input
            type="range" min={0} max={1} step={0.05}
            value={config.roomConfig?.floorRoughness ?? 0.9}
            onChange={(event) => onRoom({ floorRoughness: Number(event.target.value) })}
          />
        </label>
        <label className="v2-prop-group">
          <span>Pattern</span>
          <select
            value={config.roomConfig?.floorPattern === "grid" ? "grid" : "solid"}
            onChange={(event) => onRoom({ floorPattern: event.target.value })}
          >
            <option value="solid">Solid color</option>
            <option value="grid">Grid lines</option>
          </select>
        </label>
        {config.roomConfig?.floorPattern === "grid" && (
          <div className="v2-compact-field-grid">
            <label className="v2-prop-group v2-color-row">
              <span>Grid color</span>
              <input
                type="color"
                value={config.roomConfig?.floorGridColor ?? "#64748b"}
                onChange={(event) => onRoom({ floorGridColor: event.target.value })}
              />
            </label>
            <NumberField
              label="Cell size (m)"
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
            <strong>Environment</strong>
            <small>{environmentSummary}</small>
          </span>
        </header>
        <label className="v2-prop-group">
          <span>
            HDR preset
            <InfoHint text="A 360° photo of a real environment (studio, sky, room, etc.) used to light and reflect off your scene, giving products realistic highlights and ambient light without placing extra lights. Choose 'No HDR' to light the scene using only the Ambient/Key light and Ceiling Lights settings instead." />
          </span>
          <select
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
            <option value="">No HDR</option>
            {environmentConfig.id && !selectedEnvironment && (
              <option value="" disabled>{environmentConfig.name ?? environmentConfig.id} (missing)</option>
            )}
            {environments.map((environment) => (
              <option key={environment.id} value={environment.id}>{environment.name}</option>
            ))}
          </select>
        </label>
        <label className="v2-toggle v2-toggle--compact">
          <input
            type="checkbox"
            checked={Boolean(selectedEnvironment) && environmentConfig.showBackground === true}
            disabled={!selectedEnvironment}
            onChange={(event) => onEnvironment({ showBackground: event.target.checked })}
          />
          Show HDR image
          <InfoHint text="On: the HDR photo is visible behind the room as the backdrop, like a sky or studio wall. Off: the HDR is still used to light and reflect off products (see HDR preset above) — it's just invisible, replaced by the room's own floor/walls." />
        </label>
        <div className="v2-compact-field-grid">
          <NumberField
            label="Intensity"
            min={0} max={3}
            value={environmentConfig.intensity ?? 1}
            step={0.05}
            disabled={!selectedEnvironment}
            onChange={(intensity) => onEnvironment({ intensity })}
            hint="How strongly the HDR lights and reflects off the scene. 1.00 = as captured; higher brightens everything it touches, 0 turns its lighting contribution off (but keeps the backdrop image if shown)."
          />
          <NumberField
            label="Blur"
            min={0} max={1}
            value={environmentConfig.backgroundBlurriness ?? 0.35}
            step={0.05}
            disabled={!selectedEnvironment}
            onChange={(backgroundBlurriness) => onEnvironment({ backgroundBlurriness })}
            hint="Softens only the visible backdrop image (when 'Show HDR image' is on) so it doesn't distract from the products in front of it. 0 = sharp photo, 1 = fully soft/blurred. Does not affect lighting or reflections."
          />
        </div>
      </section>

      <section className={`v2-inspector-card v2-inspector-card--${checklist?.valid ? "success" : "warning"}`}>
        <header>
          <span>
            <strong>Publish Readiness</strong>
            <small>{checklistLoading ? "Checking..." : checklist?.valid ? "Ready to publish" : `${checklist?.errors?.length ?? 0} blocking issues`}</small>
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
      <InspectorSection id="light-identity" title="Identity" summary={light.enabled ? "Enabled" : "Disabled"} open={openSections["light-identity"]} onToggle={toggleSection}>
        <Field label="Label" value={light.label} onChange={(label) => onUpdate({ label })} />
        <label className="v2-prop-group">
          <span>Type</span>
          <select value={light.type} onChange={(event) => onUpdate({ type: event.target.value })}>
            <option value={CEILING_LIGHT_TYPES.PANEL}>Panel light</option>
            <option value={CEILING_LIGHT_TYPES.SPOT}>Spotlight</option>
          </select>
        </label>
        <label className="v2-toggle">
          <input type="checkbox" checked={light.enabled} onChange={(event) => onUpdate({ enabled: event.target.checked })} />
          Enabled
        </label>
      </InspectorSection>

      <InspectorSection id="light-position" title="Position" summary={formatVectorSummary(light.position)} open={openSections["light-position"]} onToggle={toggleSection}>
        <div className="v2-compact-field-grid">
          <NumberField label="X" value={light.position[0]} step={0.1} onChange={(value) => updateVector("position", 0, value)} />
          <NumberField label="Y" value={light.position[1]} step={0.1} onChange={(value) => updateVector("position", 1, value)} />
          <NumberField label="Z" value={light.position[2]} step={0.1} onChange={(value) => updateVector("position", 2, value)} />
        </div>
        <div className="v2-compact-field-grid">
          <button type="button" className="v2-toolbar-btn" onClick={onCenterInView} title="Move to center of current orbit view, at ceiling height">
            <Crosshair size={13} /> Center in view
          </button>
          <button type="button" className="v2-toolbar-btn" onClick={onAttachToCeiling} title="Keep this light's X/Z position but snap its height to the room's ceiling">
            Attach to ceiling
          </button>
        </div>
      </InspectorSection>

      <InspectorSection id="light-quality" title="Light" summary={`${light.intensity} intensity`} open={openSections["light-quality"]} onToggle={toggleSection}>
        <label className="v2-prop-group v2-color-row">
          <span>Color</span>
          <input type="color" value={light.color} onChange={(event) => onUpdate({ color: event.target.value })} />
        </label>
        <KelvinPicker color={light.color} onUpdate={onUpdate} />
        <NumberField label="Intensity" value={light.intensity} step={0.1} onChange={(intensity) => onUpdate({ intensity })} />
        {light.type === CEILING_LIGHT_TYPES.PANEL ? (
          <>
            <div className="v2-compact-field-grid">
              <NumberField label="Width" value={light.width} step={0.1} onChange={(width) => onUpdate({ width })} />
              <NumberField label="Height" value={light.height} step={0.1} onChange={(height) => onUpdate({ height })} />
            </div>
            <NumberField
              label="Yaw"
              value={light.rotation?.[1] ?? 0}
              step={0.05}
              onChange={(yaw) => onUpdate({ rotation: [light.rotation?.[0] ?? Math.PI / 2, yaw, light.rotation?.[2] ?? 0] })}
              hint="Spins this flat panel light around, in radians (not degrees) — this only matters if the panel is not square, since it changes which way the rectangle points."
            />
          </>
        ) : (
          <>
            <div className="v2-compact-field-grid">
              <NumberField label="Target X" value={light.target[0]} step={0.1} onChange={(value) => updateVector("target", 0, value)} />
              <NumberField label="Target Y" value={light.target[1]} step={0.1} onChange={(value) => updateVector("target", 1, value)} />
              <NumberField label="Target Z" value={light.target[2]} step={0.1} onChange={(value) => updateVector("target", 2, value)} />
            </div>
            <div className="v2-compact-field-grid">
              <NumberField
                label="Angle"
                value={light.angle}
                step={0.05}
                onChange={(angle) => onUpdate({ angle })}
                hint="How wide the spotlight's cone is, in radians. Smaller = a tight, focused beam (like a laser pointer); larger = a wide floodlight covering more of the room."
              />
              <NumberField
                label="Penumbra"
                value={light.penumbra}
                step={0.05}
                onChange={(penumbra) => onUpdate({ penumbra })}
                hint="How soft the edge of the spotlight's beam looks. 0 = a hard-edged circle of light; 1 = the edge fades out gradually, like a real-world spotlight."
              />
              <NumberField
                label="Distance"
                value={light.distance}
                step={0.5}
                onChange={(distance) => onUpdate({ distance })}
                hint="How far (in meters) the spotlight's light reaches before fading to nothing. 0 means the light has no distance limit and keeps reaching as far as its Intensity allows."
              />
            </div>
            <label className="v2-toggle">
              <input type="checkbox" checked={light.castShadow === true} onChange={(event) => onUpdate({ castShadow: event.target.checked })} />
              Cast shadow
            </label>
            <button type="button" className="v2-toolbar-btn v2-toolbar-btn--wide" disabled={!canAimAtSelectedProduct} onClick={onAimAtSelectedProduct}>
              Aim at selected product
            </button>
          </>
        )}
      </InspectorSection>

      <InspectorSection id="light-actions" title="Actions" summary="Editor helper only" open={openSections["light-actions"]} onToggle={toggleSection}>
        <p className="v2-panel-msg">The marker is visible only in the editor. Visitors see the lighting effect, not the helper.</p>
        <button type="button" className="v2-toolbar-btn v2-toolbar-btn--wide v2-toolbar-btn--danger" onClick={() => setConfirmDelete(true)}>
          <Trash2 size={13} /> Delete light
        </button>
      </InspectorSection>
      {confirmDelete && (
        <ConfirmDialog
          title="Delete light?"
          description={`Remove "${light.label}" from the scene? You can undo this in the editor.`}
          confirmLabel="Delete"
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
      <InspectorSection id="waypoint-identity" title="Waypoint" summary={waypoint.isEntry ? "Entry point" : "Navigation point"} open onToggle={() => {}}>
        <Field label="Label" value={waypoint.label ?? ""} onChange={(label) => onUpdate(waypoint.id, { label })} />
        <label className="v2-toggle">
          <input
            type="checkbox"
            checked={Boolean(waypoint.isEntry)}
            onChange={() => onSetEntry(waypoint.id)}
          />
          Entry waypoint
          <InfoHint text="Where visitors spawn when they enter Guided waypoints mode. Only one waypoint can be the entry point — checking this unchecks it on any other waypoint." />
        </label>
      </InspectorSection>
      <InspectorSection id="waypoint-position" title="Position & facing" summary={formatVectorSummary(waypoint.position)} open onToggle={() => {}}>
        <div className="v2-compact-field-grid">
          <NumberField label="X" value={waypoint.position[0]} onChange={(x) => onUpdate(waypoint.id, { position: [x, waypoint.position[1], waypoint.position[2]] })} />
          <NumberField label="Z" value={waypoint.position[2]} onChange={(z) => onUpdate(waypoint.id, { position: [waypoint.position[0], waypoint.position[1], z] })} />
          <NumberField
            label="Facing yaw"
            value={waypoint.facingYaw ?? 0}
            step={1}
            onChange={(facingYaw) => onUpdate(waypoint.id, { facingYaw })}
            hint="Which direction the visitor looks when they arrive at this waypoint, in degrees (0-360). Typing a number is trial and error — use 'Set facing from camera' below to just look where you want in the viewport and save that direction instead."
          />
        </div>
        <button type="button" className="v2-toolbar-btn v2-toolbar-btn--wide" onClick={() => onPreview(waypoint.id)}>
          Preview from waypoint
        </button>
        <button
          type="button"
          className="v2-toolbar-btn v2-toolbar-btn--wide"
          onClick={onSetFacingFromCamera}
          title="Preview from this waypoint, orbit to the direction you want, then click this to save it as the facing yaw"
        >
          <Camera size={13} /> Set facing from camera
        </button>
      </InspectorSection>
      <InspectorSection id="waypoint-connections" title="Connections" summary={`${waypoint.connectsTo.length} outgoing`} open onToggle={() => {}}>
        {others.length === 0 && <p className="v2-panel-msg">Add another waypoint before creating connections.</p>}
        {others.map((other) => {
          const connected = waypoint.connectsTo.includes(other.id);
          const twoWay = other.connectsTo.includes(waypoint.id);
          return (
            <label key={other.id} className="v2-toggle v2-waypoint-connection-row">
              <input type="checkbox" checked={connected} onChange={() => toggleConnection(other.id, connected)} />
              <button type="button" className="v2-waypoint-link-button" onClick={() => onSelect(other.id)}>
                {other.label || "Waypoint"}
              </button>
              {connected && (
                <button
                  type="button"
                  aria-label="Toggle one-way"
                  title={twoWay ? "Two-way - click to make one-way" : "One-way - click to make two-way"}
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
      <InspectorSection id="waypoint-actions" title="Actions" summary={references.length > 0 ? `${references.length} incoming connection${references.length === 1 ? "" : "s"}` : "No incoming connections"} open onToggle={() => {}}>
        <button type="button" className="v2-toolbar-btn v2-toolbar-btn--danger v2-toolbar-btn--wide" onClick={() => setConfirmDelete(true)}>
          <Trash2 size={13} /> Delete waypoint
        </button>
      </InspectorSection>
      {confirmDelete && (
        <ConfirmDialog
          title="Remove this waypoint?"
          description={
            references.length > 0
              ? `${references.length} other waypoint(s) connect to this one (${references.map((item) => item.label || item.id).join(", ")}). Removing it will also remove those connections.`
              : "This waypoint has no incoming connections from other waypoints."
          }
          confirmLabel="Remove"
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
  return (
    <section className="v2-inspector-group v2-locked-transform">
      <div className="v2-locked-transform-header">
        <span>
          <strong>Placement</strong>
          <small><Lock size={11} /> Locked</small>
        </span>
        <button type="button" className="v2-toolbar-btn" onClick={onUnlock}>
          <Unlock size={13} /> Unlock placement
        </button>
      </div>
      <dl>
        <div><dt>Position</dt><dd>{formatVectorSummary(placement.position)}</dd></div>
        <div><dt>Rotation</dt><dd>{formatVectorSummary(placement.rotation)}</dd></div>
        <div><dt>Scale</dt><dd>{formatVectorSummary(placement.scale)}</dd></div>
      </dl>
    </section>
  );
}

function Field({ label, value, onChange, disabled = false }) {
  return (
    <label className="v2-prop-group">
      <span>{label}</span>
      <input value={value ?? ""} disabled={disabled} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

function NumberField({ label, value, onChange, step = 0.1, min, max, disabled = false, hint }) {
  return (
    <label className="v2-prop-group">
      <span>{label}{hint && <InfoHint text={hint} />}</span>
      <input type="number" step={step} min={min} max={max} disabled={disabled} value={value ?? 0} onChange={(event) => onChange(Number(event.target.value))} />
    </label>
  );
}

function VectorField({ label, value = [0, 0, 0], onChange, step = 0.1, disabled = false, hint }) {
  const vector = Array.isArray(value) ? value : [0, 0, 0];
  return (
    <fieldset className="v2-inspector-section">
      <legend>{label}{hint && <InfoHint text={hint} />}</legend>
      {["X", "Y", "Z"].map((axis, index) => (
        <label key={axis} className="v2-prop-group">
          <span>{axis}</span>
          <input
            type="number"
            disabled={disabled}
            step={step}
            value={Number(vector[index] ?? 0)}
            onChange={(event) => {
              const next = [...vector];
              next[index] = Number(event.target.value);
              onChange(next);
            }}
          />
        </label>
      ))}
    </fieldset>
  );
}

function PublishReadinessSummary({ checklist, loading = false }) {
  if (loading && !checklist) return <p className="admin-muted v2-publish-summary-note">Checking publish readiness...</p>;
  if (!checklist) return <p className="admin-muted v2-publish-summary-note">Publish readiness has not been checked yet.</p>;

  const errors = checklist.errors ?? [];
  const warnings = checklist.warnings ?? [];
  const visibleIssues = [...errors.map((item) => ({ ...item, severity: "error" })), ...warnings.map((item) => ({ ...item, severity: "warning" }))].slice(0, 4);
  const remainingCount = Math.max(0, errors.length + warnings.length - visibleIssues.length);

  if (checklist.valid) {
    return (
      <div className="v2-publish-summary v2-publish-summary--ready">
        <span>Ready</span>
        <p>All required checks passed.</p>
      </div>
    );
  }

  return (
    <div className="v2-publish-summary">
      <div className="v2-publish-summary-row">
        <span>{errors.length} blocking</span>
        {warnings.length > 0 && <small>{warnings.length} warning{warnings.length === 1 ? "" : "s"}</small>}
      </div>
      <ul className="v2-publish-issue-list">
        {visibleIssues.map((item) => (
          <li key={`${item.severity}-${item.code}-${item.field}-${item.message}`} className={`is-${item.severity}`} title={item.message}>
            {item.message}
          </li>
        ))}
      </ul>
      {remainingCount > 0 && <p className="v2-publish-summary-note">+{remainingCount} more issue{remainingCount === 1 ? "" : "s"}</p>}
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

function roundTransform(value) {
  return Number(value.toFixed(4));
}

function directionToYaw(direction) {
  const normalized = normalizeSpawnDirection(direction);
  return Math.atan2(normalized[0], -normalized[2]);
}

function placementModelKey(placement) {
  return placement?.modelUrl || placement?.asset?.publicUrl || placement?.assetId || "";
}

function readRenderer(gl) {
  const context = gl.getContext?.();
  if (!context) return "unknown";
  const debug = context.getExtension?.("WEBGL_debug_renderer_info");
  if (!debug) return context.getParameter(context.RENDERER) || "unknown";
  return context.getParameter(debug.UNMASKED_RENDERER_WEBGL) || "unknown";
}

function formatVectorSummary(value) {
  const vector = Array.isArray(value) ? value : [0, 0, 0];
  return vector.map((number) => Number(number ?? 0).toFixed(2)).join(", ");
}

function vec3OrDefault(value, fallback) {
  return Array.isArray(value) && value.length === 3 ? value : fallback;
}

function upsertAsset(assets, asset) {
  return [...assets.filter((item) => item.id !== asset.id), asset];
}

function recoveryKey(showroomId) {
  return `showroom-editor-recovery:${showroomId}`;
}
