import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Html, OrbitControls, TransformControls, useProgress } from "@react-three/drei";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Box, Camera, ChevronDown, Copy, Ellipsis, Eye, EyeOff, Grid3X3, HelpCircle, Image, Lock, Maximize2, Minimize2, MousePointer2, Move, Package, Plus, Redo2, RefreshCw, RotateCcw, Ruler, Save, Search, Send, Scale, Trash2, Undo2, Unlock, Upload } from "lucide-react";
import { Box3, Vector3, PCFShadowMap } from "three";
import { AdminError, ConfirmDialog, useToast } from "./AdminCommon";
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
  uploadAssetFile,
  validateShowroomEditor,
} from "./adminApi";
import { buildAssetStorageKey, fileExtension, resolveContentType } from "./assetUploadHelpers";
import { ShowroomV2Scene } from "../showroom-v2/ShowroomV2Scene";
import {
  clampSpawnToMovementBounds,
  directionToYawDegrees,
  getEyeHeight,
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
  resolveCanvasShortcut,
  shouldClearSelectionFromPointer,
} from "../showroom-v2/editorInteraction";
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
} from "../showroom-v2/waypointNavigation";
import { EditorCameraController } from "./showroom-editor/cameraControls";
import { WaypointsPanel } from "./showroom-editor/WaypointsPanel";
import { useShowroomEditorStore } from "../stores/useShowroomEditorStore";
import { FpsCounter } from "../canvas/FpsCounter";
import { ORBIT_MAX_POLAR_ANGLE } from "../canvas/orbitConstants";

const AUTOSAVE_MS = 1200;
const CHECKLIST_REFRESH_MS = 2000;

export function ShowroomEditorPage({ showroomId, adminApiKey, onNavigate }) {
  const toast = useToast();
  const [loadState, setLoadState] = useState({ loading: true, error: null });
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
  const [viewportOptions, setViewportOptions] = useState({ hideUnselected: false, isolateSelected: false });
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
  const [boundsByPlacementId, setBoundsByPlacementId] = useState({});
  const [spawnObject, setSpawnObject] = useState(null);
  const [placingWaypoint, setPlacingWaypoint] = useState(false);
  const [selectedWaypointId, setSelectedWaypointId] = useState(null);
  const [hoveredWaypointId, setHoveredWaypointId] = useState(null);
  const autosaveRef = useRef(null);
  const checklistRefreshRef = useRef(null);
  const invalidateCanvasRef = useRef(null);
  const objectRefs = useRef(new Map());
  const modelRefs = useRef(new Map());
  const orbitRef = useRef(null);
  const pointerIntentRef = useRef(null);
  const spawnRef = useRef(null);
  const viewportRef = useRef(null);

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
      hideUnselected: viewportOptions.hideUnselected,
      isolateSelected: viewportOptions.isolateSelected,
      selectedPlacementId,
    }),
    [placements, selectedPlacementId, viewportOptions.hideUnselected, viewportOptions.isolateSelected],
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
  const navigationAnalysis = useMemo(() => analyzeWaypointGraph(navigation), [navigation]);
  const selectedWaypoint = useMemo(
    () => navigation.waypoints.find((waypoint) => waypoint.id === selectedWaypointId) ?? null,
    [navigation.waypoints, selectedWaypointId],
  );
  const activeCanvasTool = !selectedPlacement && TRANSFORM_TOOL_MODES[requestedCanvasTool]
    ? CANVAS_TOOLS.SELECT
    : requestedCanvasTool;
  const activeTransformMode = TRANSFORM_TOOL_MODES[activeCanvasTool] ?? null;
  const cameraNavigationActive = activeCanvasTool === CANVAS_TOOLS.CAMERA || modifierState.rightMouse;
  const canvasHint = useMemo(() => {
    if (placingWaypoint) return "Click floor to place waypoint - Esc cancel";
    if (activeCanvasTool === CANVAS_TOOLS.CAMERA) return "Drag to orbit - WASD move - Scroll zoom - Esc return to Select";
    if (selectedWaypoint) return "Edit waypoint in inspector - F focus - Alt-drag orbit";
    if (selectedPlacement) return selectedPlacement.editorLocked
      ? "Locked product selected - Unlock to transform - F focus - Esc clear"
      : "Use Move/Rotate/Scale handles - F focus - Alt-drag orbit - Esc clear";
    return "Click product to select - Scroll zoom - Space-drag pan - Alt-drag orbit";
  }, [activeCanvasTool, placingWaypoint, selectedPlacement, selectedWaypoint]);
  const viewportInteractionClass = [
    activeCanvasTool === CANVAS_TOOLS.CAMERA ? "is-camera-tool" : "",
    placingWaypoint ? "is-placing-waypoint" : "",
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
      roomConfig: config.roomConfig,
      selectedPlacementId,
      spaceType: config.spaceType,
      editorDisplay: display,
      viewportOptions,
    }),
    [canvasPlacements, config.roomConfig, config.spaceType, display, hoveredPlacementId, sceneConfig.environmentConfig, selectedPlacementId, viewportOptions],
  );

  const invalidateCanvas = useCallback(() => {
    invalidateCanvasRef.current?.();
  }, []);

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

  const scheduleChecklistRefresh = useCallback(() => {
    if (checklistRefreshRef.current) window.clearTimeout(checklistRefreshRef.current);
    checklistRefreshRef.current = window.setTimeout(() => {
      void refreshChecklist({ showLoading: false });
    }, CHECKLIST_REFRESH_MS);
  }, [refreshChecklist]);

  useEffect(() => {
    return () => {
      if (checklistRefreshRef.current) window.clearTimeout(checklistRefreshRef.current);
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const [editorData, modelAssets, environmentItems] = await Promise.all([
          getShowroomEditorData(showroomId, adminApiKey, { signal: controller.signal }),
          loadAdminAssets(adminApiKey, { kind: "MODEL", status: "READY", signal: controller.signal }),
          loadAdminEnvironments(adminApiKey, { signal: controller.signal }).catch(() => []),
        ]);
        initEditor(showroomId, editorData.showroom, editorData.draft, editorData.checklist);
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
  }, [adminApiKey, initEditor, refreshChecklist, showroomId]);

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
    if (!isDirty) return;
    if (autosaveRef.current) window.clearTimeout(autosaveRef.current);
    autosaveRef.current = window.setTimeout(() => {
      void saveDraft(false);
    }, AUTOSAVE_MS);
    return () => window.clearTimeout(autosaveRef.current);
  }, [isDirty, config]); // eslint-disable-line react-hooks/exhaustive-deps

  async function saveDraft(showToast = true) {
    if (!showroomStoreId) return false;
    setAutosaveStatus("saving");
    setSaveError(null);
    try {
      const body = await patchShowroomDraft(showroomStoreId, config, draftVersion, adminApiKey);
      markSaved(body);
      scheduleChecklistRefresh();
      if (showToast) toast?.("Showroom saved.");
      return true;
    } catch (error) {
      setAutosaveStatus(error.status === 409 ? "conflict" : "error");
      setSaveError(error);
      return false;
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
      setSaveError(error);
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
    updateRoomConfig({ spawnPoint: nextSpawn });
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
    return `/showrooms/${encodeURIComponent(slug)}${token ? `?preview=${encodeURIComponent(token)}` : ""}`;
  }

  const back = useCallback(() => {
    if (isDirty) {
      setConfirmLeave(true);
      return;
    }
    onNavigate("/admin/showrooms");
  }, [isDirty, onNavigate]);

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

  const handleSelectPlacement = useCallback((placementId) => {
    setSelectedWaypointId(null);
    selectPlacement(placementId);
  }, [selectPlacement]);

  const handleCanvasPlacementClick = useCallback((placementId) => {
    if (activeCanvasTool === CANVAS_TOOLS.CAMERA || modifierState.dragging) return;
    handleSelectPlacement(placementId);
  }, [activeCanvasTool, handleSelectPlacement, modifierState.dragging]);

  const handlePlacementDoubleClick = useCallback((placementId) => {
    handleSelectPlacement(placementId);
    focusPlacementById(placementId);
  }, [focusPlacementById, handleSelectPlacement]);

  const handleSelectWaypoint = useCallback((waypointId) => {
    selectPlacement(null);
    setSelectedWaypointId(waypointId);
    focusWaypoint(waypointId);
  }, [focusWaypoint, selectPlacement]);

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
    pointerIntentRef.current.lastUp = {
      clientX: event.clientX,
      clientY: event.clientY,
    };
  }, []);

  const handlePointerMissed = useCallback((event) => {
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
  }, [activeCanvasTool, clearEditorSelection, modifierState.altKey, modifierState.dragging, modifierState.rightMouse, modifierState.spaceKey]);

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
    if (selectedWaypoint) {
      focusWaypoint(selectedWaypoint.id);
      return;
    }
    focusSelectedPlacement();
  }, [focusSelectedPlacement, focusWaypoint, selectedWaypoint]);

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
        if (placingWaypoint) {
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
  }, [activeCanvasTool, cameraNavigationActive, clearEditorSelection, focusSelectedCanvasItem, placingWaypoint, setCanvasTool]);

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
    });
    setPlacingWaypoint(false);
  }, [navigation, updateRoomConfig]);

  const handleUpdateWaypoint = useCallback((waypointId, patch) => {
    updateRoomConfig({ navigation: updateWaypoint(navigation, waypointId, patch) });
  }, [navigation, updateRoomConfig]);

  const handleSetNavigationMode = useCallback((mode) => {
    if (mode !== "free_roam") {
      spawnRef.current = null;
      setSpawnObject(null);
    }
    updateRoomConfig({ navigation: setNavigationMode(navigation, mode) });
  }, [navigation, updateRoomConfig]);

  const handleSetEntryWaypoint = useCallback((waypointId) => {
    updateRoomConfig({ navigation: setEntryWaypoint(navigation, waypointId) });
  }, [navigation, updateRoomConfig]);

  const handleConnectWaypoints = useCallback((fromId, toId, options) => {
    updateRoomConfig({ navigation: connectWaypoints(navigation, fromId, toId, options) });
  }, [navigation, updateRoomConfig]);

  const handleDisconnectWaypoints = useCallback((fromId, toId, options) => {
    updateRoomConfig({ navigation: disconnectWaypoints(navigation, fromId, toId, options) });
  }, [navigation, updateRoomConfig]);

  const waypointReferences = useCallback((waypointId) => findReferencingWaypoints(navigation, waypointId), [navigation]);

  const handleRemoveWaypoint = useCallback((waypointId) => {
    if (selectedWaypointId === waypointId) setSelectedWaypointId(null);
    updateRoomConfig({ navigation: removeWaypoint(navigation, waypointId) });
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
    updateRoomConfig({ spawnPoint: nextSpawn });
    invalidateCanvas();
  }, [config.roomConfig, config.spaceType, invalidateCanvas, updateRoomConfig]);

  const handleSpawnPatch = useCallback((patch) => {
    const nextSpawn = clampSpawnToMovementBounds({
      ...spawnPoint,
      ...patch,
      direction: patch.direction ? normalizeSpawnDirection(patch.direction) : spawnPoint.direction,
    }, config.spaceType, config.roomConfig, true);
    updateRoomConfig({ spawnPoint: nextSpawn });
  }, [config.roomConfig, config.spaceType, spawnPoint, updateRoomConfig]);

  const handleEyeHeightChange = useCallback((eyeHeightValue) => {
    const next = Math.max(1, Math.min(2.2, Number(eyeHeightValue) || 1.7));
    updateRoomConfig({ eyeHeight: roundTransform(next) });
  }, [updateRoomConfig]);

  const toggleHideUnselected = useCallback(() => {
    setViewportOptions((current) => ({ ...current, hideUnselected: !current.hideUnselected, isolateSelected: false }));
  }, []);

  const toggleIsolateSelected = useCallback(() => {
    setViewportOptions((current) => ({ ...current, hideUnselected: false, isolateSelected: !current.isolateSelected }));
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
      <header className="v2-editor-topbar">
        <button type="button" className="v2-toolbar-btn" onClick={back}><ArrowLeft size={15} /> Back</button>
        <div className="v2-editor-title">
          <strong>{config.name || "Untitled showroom"}</strong>
          <span>{autosaveStatus === "saving" ? "Saving..." : autosaveStatus === "conflict" ? "Version conflict" : isDirty ? "Unsaved changes" : "Saved"}</span>
        </div>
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
          <button type="button" className={`v2-workspace-chip v2-workspace-chip--${checklist?.valid ? "success" : "warning"}`} aria-label="Open publish readiness" onClick={clearEditorSelection}>
            Publish: {checklist?.valid ? "Ready" : "Issues"}
          </button>
          <button type="button" className={`v2-workspace-chip v2-workspace-chip--${sceneHealth.level}`} aria-label="Open performance status" onClick={clearEditorSelection}>
            Scene: {sceneHealth.label}
          </button>
        </div>
        <a className="v2-toolbar-btn" href={previewUrl()} target="_blank" rel="noreferrer">Preview</a>
        <button type="button" className="v2-toolbar-btn" onClick={() => saveDraft(true)} disabled={autosaveStatus === "saving"}>
          <Save size={15} /> Save
        </button>
        <button type="button" className="v2-toolbar-btn v2-toolbar-btn--primary" onClick={publish} disabled={publishing}>
          <Send size={15} /> {publishing ? "Publishing..." : "Publish"}
        </button>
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
            onEyeHeight={handleEyeHeightChange}
            onPreviewFromSpawn={previewFromSpawn}
            onRoom={updateRoomConfig}
            onSetNavigationMode={handleSetNavigationMode}
            onSetSpawnFromCamera={setSpawnFromCamera}
            onSpawn={handleSpawnPatch}
            roomConfig={config.roomConfig}
          />
        </aside>
        <main className={`v2-viewport ${viewportInteractionClass}`} ref={viewportRef}>
          <FloatingCanvasToolbar
            activeTool={activeCanvasTool}
            canFocusSelected={Boolean(selectedPlacement || selectedWaypoint)}
            canRedo={redoCount > 0}
            canUndo={undoCount > 0}
            canUseSelectionTools={Boolean(selectedPlacement)}
            display={display}
            hideUnselected={viewportOptions.hideUnselected}
            isolateSelected={viewportOptions.isolateSelected}
            isFullscreen={isFullscreen}
            shortcutsOpen={shortcutsOpen}
            transformMode={transformMode}
            onCycleViewMode={cycleEditorViewMode}
            onFocusSelected={focusSelectedCanvasItem}
            onFullscreen={toggleFullscreen}
            onHideUnselected={toggleHideUnselected}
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
            <CanvasResourceBridge onProgress={handleResourceProgress} />
            <ShowroomV2Scene
              boundsByPlacementId={boundsByPlacementId}
              editorDisplay={display}
              showroom={sceneConfig}
              placements={canvasPlacements}
              mode="editor"
              selectedPlacementId={selectedPlacementId}
              hoveredPlacementId={hoveredPlacementId}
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
              {navigation.waypoints.map((waypoint) => (
                <EditorWaypointMarker
                  key={waypoint.id}
                  waypoint={waypoint}
                  active={navigation.mode === "guided_waypoints"}
                  highlighted={waypoint.id === hoveredWaypointId}
                  warning={navigationAnalysis.unreachableIds.includes(waypoint.id)}
                  selected={waypoint.id === selectedWaypointId}
                  onSelect={() => {
                    if (activeCanvasTool !== CANVAS_TOOLS.CAMERA && !modifierState.dragging) handleSelectWaypoint(waypoint.id);
                  }}
                />
              ))}
              <EditorWaypointConnections
                active={navigation.mode === "guided_waypoints"}
                highlightedWaypointId={hoveredWaypointId ?? selectedWaypointId}
                invalidEdges={navigationAnalysis.invalidEdges}
                unreachableIds={navigationAnalysis.unreachableIds}
                waypoints={navigation.waypoints}
              />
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
          {combinedLoading && placements.length > 0 && (
            <CanvasAssetLoadingOverlay
              errors={resourceProgress.errors}
              loaded={loadedCriticalAssets}
              percent={loadingPercent}
              total={expectedModelUrls.length}
            />
          )}
          {!combinedLoading && <ViewGizmo onReset={resetCameraView} onView={setCameraView} />}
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
            navigationAnalysis={navigationAnalysis}
            linkedProducts={selectedPlacement?.assetId === linkedProductsAssetId ? linkedProducts : []}
            productsLoading={productsLoading}
            checklist={checklist}
            checklistLoading={checklistLoading}
            onConfig={updateConfig}
            onRoom={updateRoomConfig}
            environments={readyEnvironments}
            onEnvironment={updateEnvironmentConfig}
            onLighting={updateLightingConfig}
            onPlacement={handlePlacementPatch}
            onWaypoint={handleUpdateWaypoint}
            onSetEntryWaypoint={handleSetEntryWaypoint}
            onConnectWaypoints={handleConnectWaypoints}
            onDisconnectWaypoints={handleDisconnectWaypoints}
            onRemoveWaypoint={handleRemoveWaypoint}
            getWaypointReferences={waypointReferences}
            onSpawn={handleSpawnPatch}
            onEyeHeight={handleEyeHeightChange}
            onSetNavigationMode={handleSetNavigationMode}
            onOpenWaypoints={() => setLeftPanelTab("waypoints")}
            onSelectWaypoint={handleSelectWaypoint}
            onPreviewFromWaypoint={previewFromWaypoint}
            onPreviewFromSpawn={previewFromSpawn}
            onSetSpawnFromCamera={setSpawnFromCamera}
            onUnlockPlacement={handleUnlockPlacement}
            onCreateProduct={createProductForPlacement}
            onRefreshProducts={refreshLinkedProducts}
            onPlaceOnFloor={placeSelectedOnFloor}
            canPlaceOnFloor={Boolean(selectedPlacement && !selectedPlacement.editorLocked && selectedObject && selectedModel)}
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

function EditorWaypointMarker({ active, highlighted, onSelect, selected, warning, waypoint }) {
  const color = warning ? "#f59e0b" : waypoint.isEntry ? "#22c55e" : selected || highlighted ? "#93c5fd" : "#38bdf8";
  const opacity = selected || highlighted ? 1 : active ? 0.75 : 0.4;
  return (
    <group
      name={`showroom-waypoint-${waypoint.id}`}
      position={[waypoint.position[0], 0, waypoint.position[2]]}
      onClick={(event) => {
        event.stopPropagation();
        onSelect?.();
      }}
    >
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]}>
        <ringGeometry args={waypoint.isEntry ? [0.26, 0.36, 40] : [0.22, 0.3, 32]} />
        <meshBasicMaterial color={color} transparent opacity={opacity} depthWrite={false} />
      </mesh>
      {(selected || highlighted) && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.025, 0]}>
          <ringGeometry args={[0.38, 0.43, 40]} />
          <meshBasicMaterial color="#93c5fd" transparent opacity={0.7} depthWrite={false} />
        </mesh>
      )}
      <mesh position={[0, 0.3, 0]}>
        <sphereGeometry args={waypoint.isEntry ? [0.09, 18, 12] : [0.07, 16, 10]} />
        <meshBasicMaterial color={color} transparent opacity={opacity} />
      </mesh>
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
  hideUnselected,
  isolateSelected,
  isFullscreen,
  shortcutsOpen,
  transformMode,
  onCycleViewMode,
  onFocusSelected,
  onFullscreen,
  onHideUnselected,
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
        title="Viewport mode"
        aria-label={`Viewport mode: ${display.mode}`}
      >
        <span>{display.mode}</span>
        <ChevronDown size={12} aria-hidden="true" />
      </button>
      <button
        type="button"
        className={`v2-floating-tool v2-floating-tool--toggle${display.grid ? " is-active" : ""}`}
        onClick={onToggleGrid}
        title="Toggle grid"
        aria-label="Toggle grid"
      >
        <Grid3X3 size={15} aria-hidden="true" />
      </button>
      <button
        type="button"
        className={`v2-floating-tool v2-floating-tool--toggle${display.bounds ? " is-active" : ""}`}
        onClick={onToggleBounds}
        title="Toggle bounds"
        aria-label="Toggle bounds"
      >
        <Ruler size={15} aria-hidden="true" />
      </button>
      <button
        type="button"
        className={`v2-floating-tool v2-floating-tool--toggle${display.helpers ? " is-active" : ""}`}
        onClick={onToggleHelpers}
        title="Toggle helpers"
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
        className={`v2-floating-tool v2-floating-tool--toggle${hideUnselected ? " is-active" : ""}`}
        disabled={!canUseSelectionTools}
        onClick={onHideUnselected}
        title="Hide unselected"
        aria-label="Hide unselected"
      >
        <EyeOff size={15} aria-hidden="true" />
      </button>
      <button
        type="button"
        className={`v2-floating-tool v2-floating-tool--toggle${isolateSelected ? " is-active" : ""}`}
        disabled={!canUseSelectionTools}
        onClick={onIsolateSelected}
        title="Isolate selected"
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
  onEyeHeight,
  onPreviewFromSpawn,
  onRoom,
  onSetNavigationMode,
  onSetSpawnFromCamera,
  onSpawn,
  roomConfig,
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
          title={assetUploadBusy ? "Finish or cancel the upload first" : undefined}
          onClick={() => { onTabChange("scene"); resetFilters(); }}
        >
          <Box size={14} /> Scene
        </button>
        <button type="button" className={tab === "assets" ? "active" : ""} onClick={() => { onTabChange("assets"); resetFilters(); }}><Plus size={14} /> Assets</button>
        <button type="button" className={tab === "waypoints" ? "active" : ""} onClick={() => { onTabChange("waypoints"); resetFilters(); }}><Move size={14} /> Navigation</button>
      </div>
      {tab === "waypoints" ? (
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
              <button type="button" aria-label="Toggle placement visibility" onClick={() => onToggleVisible(placement.id, placement.visible === false)}>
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
          <button type="button" role="menuitem" className="danger" onClick={() => run(onRemove)}>
            <Trash2 size={13} /> Remove
          </button>
        </div>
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
  placement,
  waypoint,
  navigationAnalysis,
  linkedProducts,
  productsLoading,
  checklist,
  checklistLoading,
  environments = [],
  onConfig,
  onEyeHeight,
  onEnvironment,
  onRoom,
  onLighting,
  onPlacement,
  onWaypoint,
  onSetEntryWaypoint,
  onConnectWaypoints,
  onDisconnectWaypoints,
  onRemoveWaypoint,
  getWaypointReferences,
  onOpenWaypoints,
  onSelectWaypoint,
  onPreviewFromWaypoint,
  onPreviewFromSpawn,
  onSetNavigationMode,
  onSetSpawnFromCamera,
  onSpawn,
  onUnlockPlacement,
  onPlaceOnFloor,
  onCreateProduct,
  onRefreshProducts,
  canPlaceOnFloor,
}) {
  const [openSections, setOpenSections] = useState({
    basic: true,
    space: true,
    lighting: false,
    environment: false,
    navigation: true,
    readiness: false,
    visitor: true,
    identity: true,
    product: false,
    transform: true,
  });

  function toggleSection(id) {
    setOpenSections((current) => ({ ...current, [id]: !current[id] }));
  }

  const roomSummary = `${config.spaceType === "BOUNDED_ROOM" ? "Bounded room" : "Infinite studio"} · ${config.roomConfig?.width ?? 12} × ${config.roomConfig?.depth ?? 12}`;
  const roleSummary = placement?.isInteractive === false ? "Decoration" : "Product";
  const placementLocked = Boolean(placement?.editorLocked);
  const spawn = getSpawnPoint(config.roomConfig);
  const spawnYaw = directionToYawDegrees(spawn.direction);
  const navigation = normalizeNavigationConfig(config.roomConfig?.navigation);
  const guidedMode = navigation.mode === "guided_waypoints";
  const entryWaypoint = navigationAnalysis.entryWaypoint;
  const reachableWaypointCount = navigationAnalysis.reachableCount;
  const navigationSummary = guidedMode
    ? `${navigation.waypoints.length} waypoint${navigation.waypoints.length === 1 ? "" : "s"} - ${entryWaypoint ? "Entry set" : "No entry"}`
    : "Free roam (WASD)";
  const environmentConfig = config.environmentConfig ?? {};
  const selectedEnvironment = environments.find((environment) => environment.id === environmentConfig.id) ?? null;
  const environmentSummary = environmentConfig.id
    ? selectedEnvironment?.name ?? `${environmentConfig.id} (missing)`
    : "No HDR";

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
          onLighting={onLighting}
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
        {waypoint ? "Waypoint Inspector" : placement ? placement.instanceLabel || "Placement Inspector" : "Showroom Inspector"}
      </h2>
      {waypoint ? (
        <WaypointInspector
          allWaypoints={navigation.waypoints}
          getReferences={getWaypointReferences}
          onConnect={onConnectWaypoints}
          onDisconnect={onDisconnectWaypoints}
          onPreview={onPreviewFromWaypoint}
          onRemove={onRemoveWaypoint}
          onSelect={onSelectWaypoint}
          onSetEntry={onSetEntryWaypoint}
          onUpdate={onWaypoint}
          waypoint={waypoint}
        />
      ) : !placement ? (
        <>
          <InspectorSection
            id="basic"
            title="Overview"
            summary={config.slug || "Name and slug"}
            open={openSections.basic}
            onToggle={toggleSection}
          >
            <Field label="Name" value={config.name} onChange={(name) => onConfig({ name })} />
            <Field label="Slug" value={config.slug} onChange={(slug) => onConfig({ slug })} />
          </InspectorSection>
          <InspectorSection
            id="space"
            title="Space"
            summary={roomSummary}
            open={openSections.space}
            onToggle={toggleSection}
          >
            <label className="v2-prop-group">
              <span>Space type</span>
              <select value={config.spaceType ?? "INFINITE_STUDIO"} onChange={(event) => onConfig({ spaceType: event.target.value })}>
                <option value="INFINITE_STUDIO">Infinite studio</option>
                <option value="BOUNDED_ROOM">Bounded room</option>
              </select>
            </label>
            <div className="v2-compact-field-grid">
              <NumberField label="Room width" value={config.roomConfig?.width ?? 12} onChange={(width) => onRoom({ width })} />
              <NumberField label="Room depth" value={config.roomConfig?.depth ?? 12} onChange={(depth) => onRoom({ depth })} />
            </div>
          </InspectorSection>
          <InspectorSection
            id="navigation"
            title="Visitor navigation"
            summary={navigationSummary}
            open={openSections.navigation}
            onToggle={toggleSection}
          >
            <label className="v2-prop-group">
              <span>Mode</span>
              <select
                value={navigation.mode}
                onChange={(event) => onSetNavigationMode(event.target.value)}
              >
                <option value="free_roam">Free roam (WASD)</option>
                <option value="guided_waypoints">Guided waypoints</option>
              </select>
            </label>
            {guidedMode ? (
              <>
                <p className={`v2-panel-msg${entryWaypoint ? "" : " v2-panel-msg--error"}`}>
                  {entryWaypoint
                    ? `Visitors start at ${entryWaypoint.label || "the entry waypoint"}. ${reachableWaypointCount}/${navigation.waypoints.length} waypoint${navigation.waypoints.length === 1 ? "" : "s"} reachable from entry. ${navigationAnalysis.issueCount > 0 ? `${navigationAnalysis.issueCount} navigation issue${navigationAnalysis.issueCount === 1 ? "" : "s"} need review.` : "No navigation issues."}`
                    : "Guided waypoints needs exactly one entry waypoint before publishing."}
                </p>
                <button type="button" className="v2-toolbar-btn v2-toolbar-btn--wide" onClick={onOpenWaypoints}>
                  Edit Navigation
                </button>
                <NavigationDisplaySettings navigation={navigation} onUpdateSettings={(patch) => onRoom({ navigation: { ...navigation, ...patch } })} />
              </>
            ) : (
              <p className="v2-panel-msg">
                Visitors can move freely with keyboard and mouse. The spawn point below controls their starting position.
              </p>
            )}
          </InspectorSection>
          {navigation.mode === "free_roam" && (
          <InspectorSection
            id="visitor"
            title="Visitor start"
            summary={`Spawn ${formatVectorSummary(spawn.position)} · Eye ${getEyeHeight(config.roomConfig).toFixed(2)}m`}
            open={openSections.visitor}
            onToggle={toggleSection}
          >
            <div className="v2-compact-field-grid">
              <NumberField label="Spawn X" value={spawn.position[0]} step={0.1} onChange={(x) => onSpawn({ position: [x, 0, spawn.position[2]] })} />
              <NumberField label="Spawn Z" value={spawn.position[2]} step={0.1} onChange={(z) => onSpawn({ position: [spawn.position[0], 0, z] })} />
              <NumberField label="Facing yaw" value={spawnYaw} step={1} onChange={(yaw) => onSpawn({ direction: yawDegreesToDirection(yaw) })} />
              <NumberField label="Eye height" value={getEyeHeight(config.roomConfig)} step={0.05} onChange={onEyeHeight} />
              <NumberField label="Walk speed" value={config.roomConfig?.walkSpeed ?? 3} step={0.1} onChange={(walkSpeed) => onRoom({ walkSpeed })} />
            </div>
            <div className="v2-inline-upload-actions">
              <button type="button" className="v2-toolbar-btn" onClick={onSetSpawnFromCamera}>Set from camera</button>
              <button type="button" className="v2-toolbar-btn" onClick={onPreviewFromSpawn}>Preview from spawn</button>
            </div>
          </InspectorSection>
          )}
          <InspectorSection
            id="environment"
            title="Environment"
            summary={environmentSummary}
            open={openSections.environment}
            onToggle={toggleSection}
          >
            <label className="v2-prop-group">
              <span>HDR preset</span>
              <select
                value={selectedEnvironment?.id ?? ""}
                onChange={(event) => {
                  const nextEnvironment = environments.find((environment) => environment.id === event.target.value) ?? null;
                  onEnvironment({
                    id: nextEnvironment?.id ?? null,
                    hdrUrl: nextEnvironment?.hdrUrl ?? null,
                    name: nextEnvironment?.name ?? null,
                    showBackground: false,
                    intensity: environmentConfig.intensity ?? 1,
                    backgroundBlurriness: environmentConfig.backgroundBlurriness ?? 0.35,
                  });
                }}
              >
                <option value="">No HDR</option>
                {environmentConfig.id && !selectedEnvironment && (
                  <option value="" disabled>{environmentConfig.id} (missing)</option>
                )}
                {environments.map((environment) => (
                  <option key={environment.id} value={environment.id}>{environment.name}</option>
                ))}
              </select>
            </label>
            <label className="v2-toggle">
              <input
                type="checkbox"
                checked={Boolean(selectedEnvironment) && environmentConfig.showBackground === true}
                disabled={!selectedEnvironment}
                onChange={(event) => onEnvironment({ showBackground: event.target.checked })}
              />
              Show HDR image
            </label>
            <div className="v2-compact-field-grid">
              <NumberField label="HDR intensity" value={environmentConfig.intensity ?? 1} step={0.05} onChange={(intensity) => onEnvironment({ intensity })} />
              <NumberField label="Background blur" value={environmentConfig.backgroundBlurriness ?? 0.35} step={0.05} onChange={(backgroundBlurriness) => onEnvironment({ backgroundBlurriness })} />
            </div>
          </InspectorSection>
          <InspectorSection
            id="lighting"
            title="Lighting"
            summary={`Ambient ${config.lightingConfig?.ambientIntensity ?? 0.8} · Key ${config.lightingConfig?.dirIntensity ?? 1.2}`}
            open={openSections.lighting}
            onToggle={toggleSection}
          >
            <div className="v2-compact-field-grid">
              <NumberField label="Ambient light" value={config.lightingConfig?.ambientIntensity ?? 0.8} step={0.05} onChange={(ambientIntensity) => onLighting({ ambientIntensity })} />
              <NumberField label="Key light" value={config.lightingConfig?.dirIntensity ?? 1.2} step={0.05} onChange={(dirIntensity) => onLighting({ dirIntensity })} />
            </div>
          </InspectorSection>
          <InspectorSection
            id="readiness"
            title="Publish readiness"
            summary={checklistLoading ? "Checking..." : checklist?.valid ? "Ready to publish" : `${checklist?.errors?.length ?? 0} blocking issues`}
            tone={checklist?.valid ? "success" : "warning"}
            open={openSections.readiness}
            onToggle={toggleSection}
          >
            <Checklist checklist={checklist} loading={checklistLoading} />
          </InspectorSection>
        </>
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
              <span>Placement role</span>
              <select
                value={placement.isInteractive === false ? "DECORATION" : "PRODUCT"}
                disabled={placementLocked}
                onChange={(event) => {
                  const decoration = event.target.value === "DECORATION";
                  onPlacement(decoration
                    ? { isInteractive: false, linkedProductId: null }
                    : { isInteractive: true });
                }}
              >
                <option value="PRODUCT">Product — opens a modal</option>
                <option value="DECORATION">Decoration — visual only</option>
              </select>
            </label>
          </InspectorSection>
          {placement.isInteractive !== false && (
            <InspectorSection
              id="product"
              title="Product link"
              summary={placement.linkedProductId ? "Published product linked" : "No product linked"}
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
              summary={formatVectorSummary(placement.position)}
              open={openSections.transform}
              onToggle={toggleSection}
            >
              <VectorField label="Position" value={placement.position} onChange={(position) => onPlacement({ position })} />
              <button type="button" className="v2-toolbar-btn v2-toolbar-btn--wide" disabled={!canPlaceOnFloor} onClick={onPlaceOnFloor}>
                Place on floor
              </button>
              <VectorField label="Rotation" value={placement.rotation} step={0.05} onChange={(rotation) => onPlacement({ rotation })} />
              <VectorField label="Scale" value={placement.scale} step={0.05} onChange={(scale) => onPlacement({ scale })} />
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
  onLighting,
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
          <span>Space type</span>
          <select value={config.spaceType ?? "INFINITE_STUDIO"} onChange={(event) => onConfig({ spaceType: event.target.value })}>
            <option value="INFINITE_STUDIO">Infinite studio</option>
            <option value="BOUNDED_ROOM">Bounded room</option>
          </select>
        </label>
        <div className="v2-compact-field-grid">
          <NumberField label="Width" value={config.roomConfig?.width ?? 12} onChange={(width) => onRoom({ width })} />
          <NumberField label="Depth" value={config.roomConfig?.depth ?? 12} onChange={(depth) => onRoom({ depth })} />
        </div>
      </section>

      <section className="v2-inspector-card">
        <header>
          <span>
            <strong>Environment</strong>
            <small>{environmentSummary}</small>
          </span>
        </header>
        <label className="v2-prop-group">
          <span>HDR preset</span>
          <select
            value={selectedEnvironment?.id ?? ""}
            onChange={(event) => {
              const nextEnvironment = environments.find((environment) => environment.id === event.target.value) ?? null;
              onEnvironment({
                id: nextEnvironment?.id ?? null,
                hdrUrl: nextEnvironment?.hdrUrl ?? null,
                name: nextEnvironment?.name ?? null,
                showBackground: false,
                intensity: environmentConfig.intensity ?? 1,
                backgroundBlurriness: environmentConfig.backgroundBlurriness ?? 0.35,
              });
            }}
          >
            <option value="">No HDR</option>
            {environmentConfig.id && !selectedEnvironment && (
              <option value="" disabled>{environmentConfig.id} (missing)</option>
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
        </label>
        <div className="v2-compact-field-grid">
          <NumberField label="Intensity" value={environmentConfig.intensity ?? 1} step={0.05} onChange={(intensity) => onEnvironment({ intensity })} />
          <NumberField label="Blur" value={environmentConfig.backgroundBlurriness ?? 0.35} step={0.05} onChange={(backgroundBlurriness) => onEnvironment({ backgroundBlurriness })} />
        </div>
      </section>

      <section className="v2-inspector-card">
        <header>
          <span>
            <strong>Lighting</strong>
            <small>Ambient {config.lightingConfig?.ambientIntensity ?? 0.8} / Key {config.lightingConfig?.dirIntensity ?? 1.2}</small>
          </span>
        </header>
        <div className="v2-compact-field-grid">
          <NumberField label="Ambient" value={config.lightingConfig?.ambientIntensity ?? 0.8} step={0.05} onChange={(ambientIntensity) => onLighting({ ambientIntensity })} />
          <NumberField label="Key" value={config.lightingConfig?.dirIntensity ?? 1.2} step={0.05} onChange={(dirIntensity) => onLighting({ dirIntensity })} />
        </div>
      </section>

      <section className={`v2-inspector-card v2-inspector-card--${checklist?.valid ? "success" : "warning"}`}>
        <header>
          <span>
            <strong>Publish Readiness</strong>
            <small>{checklistLoading ? "Checking..." : checklist?.valid ? "Ready to publish" : `${checklist?.errors?.length ?? 0} blocking issues`}</small>
          </span>
        </header>
        <Checklist checklist={checklist} loading={checklistLoading} />
      </section>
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
        </label>
      </InspectorSection>
      <InspectorSection id="waypoint-position" title="Position & facing" summary={formatVectorSummary(waypoint.position)} open onToggle={() => {}}>
        <div className="v2-compact-field-grid">
          <NumberField label="X" value={waypoint.position[0]} onChange={(x) => onUpdate(waypoint.id, { position: [x, waypoint.position[1], waypoint.position[2]] })} />
          <NumberField label="Z" value={waypoint.position[2]} onChange={(z) => onUpdate(waypoint.id, { position: [waypoint.position[0], waypoint.position[1], z] })} />
          <NumberField label="Facing yaw" value={waypoint.facingYaw ?? 0} step={1} onChange={(facingYaw) => onUpdate(waypoint.id, { facingYaw })} />
        </div>
        <button type="button" className="v2-toolbar-btn v2-toolbar-btn--wide" onClick={() => onPreview(waypoint.id)}>
          Preview from waypoint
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

function NavigationDisplaySettings({ navigation, onUpdateSettings }) {
  const fadeEnabled = Boolean(navigation?.markerDistanceFadeEnabled);
  return (
    <div className="v2-navigation-display-settings">
      <label className="v2-toggle">
        <input
          type="checkbox"
          checked={navigation?.markerLabelsEnabled !== false}
          onChange={(event) => onUpdateSettings({ markerLabelsEnabled: event.target.checked })}
        />
        Show marker labels
      </label>
      <label className="v2-toggle">
        <input
          type="checkbox"
          checked={fadeEnabled}
          onChange={(event) => onUpdateSettings({ markerDistanceFadeEnabled: event.target.checked })}
        />
        Fade distant markers
      </label>
      {fadeEnabled && (
        <NumberField
          label="Fade radius"
          value={navigation?.markerDistanceFadeRadius ?? 15}
          step={1}
          onChange={(value) => onUpdateSettings({ markerDistanceFadeRadius: value })}
        />
      )}
      <label className="v2-prop-group">
        <span>Occlusion</span>
        <select
          value={navigation?.markerOcclusionBehavior ?? "always_visible"}
          onChange={(event) => onUpdateSettings({ markerOcclusionBehavior: event.target.value })}
        >
          <option value="always_visible">Always visible</option>
          <option value="hide_when_occluded">Hide when occluded</option>
        </select>
      </label>
    </div>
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

function NumberField({ label, value, onChange, step = 0.1 }) {
  return (
    <label className="v2-prop-group">
      <span>{label}</span>
      <input type="number" step={step} value={value ?? 0} onChange={(event) => onChange(Number(event.target.value))} />
    </label>
  );
}

function VectorField({ label, value = [0, 0, 0], onChange, step = 0.1, disabled = false }) {
  const vector = Array.isArray(value) ? value : [0, 0, 0];
  return (
    <fieldset className="v2-inspector-section">
      <legend>{label}</legend>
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

function Checklist({ checklist, loading = false }) {
  if (loading && !checklist) return <p className="admin-muted">Checking publish readiness...</p>;
  if (!checklist) return <p className="admin-muted">Publish readiness has not been checked yet.</p>;
  return (
    <div className="v2-checklist-content">
      {checklist.valid ? <p className="pe-success">Ready to publish</p> : <p className="pe-error-summary">{checklist.errors?.length ?? 0} blocking issues</p>}
      {(checklist.errors ?? []).map((item) => <p key={`${item.code}-${item.field}`} className="pe-checklist-item pe-checklist-item--error">{item.message}</p>)}
      {(checklist.warnings ?? []).slice(0, 5).map((item) => <p key={`${item.code}-${item.field}`} className="pe-checklist-item pe-checklist-item--warning">{item.message}</p>)}
    </div>
  );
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

function upsertAsset(assets, asset) {
  return [...assets.filter((item) => item.id !== asset.id), asset];
}
