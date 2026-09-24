import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RENDERER_EXPOSURE, SHADOW_MAP_TYPE } from "../canvas/sceneRenderDefaults";
import { Canvas, useThree } from "@react-three/fiber";
import { OrbitControls, useGLTF } from "@react-three/drei";
import { ExperienceCameraGuard } from "../canvas/ExperienceCameraGuard";
import { useTranslation } from "react-i18next";
import {
  Copy,
  Box,
  Eye,
  EyeOff,
  ImageDown,
  Maximize2,
  Minimize2,
  Navigation,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightOpen,
  SlidersHorizontal,
} from "lucide-react";
import "./productQuickView.css";
import { Badge } from "../components/ui/Badge";
import { accountLibraryApi } from "../account/accountLibraryApi.js";
import { CameraMotionController } from "../camera-motion/CameraMotionController";
import { ScenePreparationCoordinator } from "../scene-preparation/ScenePreparationCoordinator";
import { useProductSceneLifecycle } from "../scene-preparation/useProductSceneLifecycle";
import { withRetryCacheBuster } from "../scene-preparation/resourceRetryUrl";
import { ProductPerformanceMonitor } from "../quality/ProductPerformanceMonitor";
import { useProductQuality } from "../quality/useProductQuality";
import { listHotspotLayers } from "../canvas/hotspotLayers";
import { RichBodyText } from "../canvas/RichBodyText";
import { resolveActiveVariant } from "../canvas/variantMaterials";
import { createProductLightingPreset, normalizeProductLightingConfig } from "../canvas/productLighting";
import { ProductGalleryCarousel } from "../public/components/ProductGalleryCarousel";
import {
  recordHotspotClick,
  recordTourRuntimeMode,
} from "../public/publicApi";
import { ProductViewerScene } from "./ProductViewerScene";
import {
  CameraFovController,
} from "./ViewerCameraControllers";
import {
  getTourSteps,
  normalizeFocusTarget,
  normalizePositiveNumber,
  resolveHotspotAction,
  resolveZoomLimits,
  VIEW_MODES,
} from "./viewerConfig";
import {
  buildViewerRuntimeConfig,
  createViewerInitialState,
} from "./viewerRuntimeConfig";
import {
  getHotspotNavigationIndex,
  getHotspotNavigationTargetIndex,
  resolveHotspotNavigationRuntime,
} from "./hotspotNavigation.js";

const ORBIT_MAX_POLAR_ANGLE = Math.PI / 2 - 0.02;

export function ProductViewerExperience({
  modelUrl,
  mode = "public",
  onOpenRecommendation,
  productMeta,
  recommendations,
  showRecommendations = true,
  sourceConfig,
}) {
  const product = useMemo(
    () => buildViewerRuntimeConfig(sourceConfig, { ...productMeta, modelUrl }),
    [modelUrl, productMeta, sourceConfig],
  );
  const viewerKey = useMemo(() => JSON.stringify(product), [product]);

  return (
    <ProductViewerSession
      key={viewerKey}
      mode={mode}
      onOpenRecommendation={onOpenRecommendation}
      product={product}
      recommendations={recommendations}
      showRecommendations={showRecommendations}
    />
  );
}

function ProductViewerSession({ mode, onOpenRecommendation, product, recommendations = [], showRecommendations }) {
  const { t } = useTranslation("viewer");
  const quickViewFull = mode === "quick-view-full";
  const [viewerState, setViewerState] = useState(() => createViewerInitialState(product));
  const [activeHotspotId, setActiveHotspotId] = useState(null);
  const [revealedHotspotId, setRevealedHotspotId] = useState(null);
  const [hotspotReadyProductId, setHotspotReadyProductId] = useState(null);
  const [hotspotInteractionProductId, setHotspotInteractionProductId] = useState(null);
  const [focusRequest, setFocusRequest] = useState(null);
  const [tourState, setTourState] = useState({ active: false, index: 0 });
  const [galleryIndex, setGalleryIndex] = useState(0);
  const [uiHidden, setUiHidden] = useState(false);
  const [leftPanelCollapsed, setLeftPanelCollapsed] = useState(() => mode === "quick-view-full");
  const [isFullscreen, setIsFullscreen] = useState(Boolean(document.fullscreenElement));
  const [modelFrame, setModelFrame] = useState(null);
  const [roomCollisionRoot, setRoomCollisionRoot] = useState(null);
  const quality = useProductQuality(product.modelAsset?.metadata?.modelComplexity);

  const environmentUrl = viewerState.environmentConfig?.hdrPublicUrl ?? null;
  const configuredRoomUrl = viewerState.experienceConfig?.roomUrl ?? null;
  const roomUrl = viewerState.viewMode === "experience" ? configuredRoomUrl : null;
  // Asset identity only (A4): color/material selection reapplies overrides to
  // the clone already in the scene graph and must not spawn a new resource
  // generation or re-run renderer preparation.
  const sceneGeneration = `${product.modelUrl ?? "none"}:${environmentUrl ?? "studio"}:${roomUrl ?? "no-room"}`;
  const sceneManifest = useMemo(() => (product.modelUrl ? [
    { id: "model", required: true, canDegrade: false },
    ...(environmentUrl ? [{ id: "environment", required: true, canDegrade: true }] : []),
    ...(roomUrl ? [{ id: "room", required: true, canDegrade: false }] : []),
  ] : []), [environmentUrl, product.modelUrl, roomUrl]);
  // Placeholders pending X4 device benchmarking (see "Open decisions before
  // activation" in tasks/product-scene-lifecycle-architecture-plan.md) —
  // double the existing renderer-preparation budget below.
  const resourceTimeouts = useMemo(() => ({
    model: quality.tier === "constrained" ? 12_000 : 8_000,
    environment: quality.tier === "constrained" ? 12_000 : 8_000,
    room: quality.tier === "constrained" ? 12_000 : 8_000,
  }), [quality.tier]);
  const rendererTimeoutMs = quality.tier === "constrained" ? 6_000 : 4_000;

  const lifecycle = useProductSceneLifecycle({
    generation: sceneGeneration,
    manifest: sceneManifest,
    timeouts: resourceTimeouts,
  });
  const sceneState = lifecycle.state;
  const roomUnavailable = ["failed", "timed_out"].includes(sceneState.resources.room);
  const effectiveViewMode = roomUnavailable ? "orbit" : viewerState.viewMode;
  const modelLoadError = ["failed", "timed_out"].includes(sceneState.resources.model);
  const modelReady = !product.modelUrl || ["ready", "degraded", "failed"].includes(sceneState.status);
  const modelTimedOut = sceneState.resources.model === "timed_out";
  const environmentTimedOut = sceneState.resources.environment === "timed_out";
  const modelRetryToken = sceneState.attempts.model ?? 0;
  const environmentRetryToken = sceneState.attempts.environment ?? 0;
  // A retry must target a URL THREE.js's FileLoader has never seen before —
  // its own per-URL in-flight-request map has no public way to clear a
  // request that never settled (see resourceRetryUrl.js) — so a retry
  // fetches a cache-busted variant of the same asset instead of the bare URL.
  const modelFetchUrl = withRetryCacheBuster(product.modelUrl, modelRetryToken);
  const roomRetryToken = lifecycle.state.attempts.room ?? 0;
  const roomFetchUrl = roomUrl ? withRetryCacheBuster(roomUrl, roomRetryToken) : null;

  const handleEnvironmentReady = useCallback(() => {
    lifecycle.reportResourceReady("environment");
  }, [lifecycle]);
  const handleEnvironmentError = useCallback(() => {
    lifecycle.reportResourceFailed("environment", "HDR_LOAD");
  }, [lifecycle]);
  const handleModelReady = useCallback((event) => {
    if (event?.url && event.url !== modelFetchUrl) return;
    setModelFrame(event?.frame ?? null);
    lifecycle.reportResourceReady("model");
  }, [lifecycle, modelFetchUrl]);
  const handleModelError = useCallback(() => {
    lifecycle.reportResourceFailed("model", "MODEL_LOAD");
  }, [lifecycle]);
  const handleRoomReady = useCallback((url) => {
    if (url !== roomFetchUrl) return;
    lifecycle.reportResourceReady("room");
  }, [lifecycle, roomFetchUrl]);
  const handleRoomError = useCallback((error) => {
    lifecycle.reportResourceFailed("room", error?.message ?? "ROOM_LOAD");
  }, [lifecycle]);
  const handleRetryRoom = useCallback(() => {
    if (configuredRoomUrl) useGLTF.clear?.(configuredRoomUrl);
    lifecycle.retryResource("room");
  }, [configuredRoomUrl, lifecycle]);
  const handleRetryModel = useCallback(() => {
    // A resource that timed out (never threw, never resolved) leaves its
    // promise sitting forever in drei's URL-keyed GLTF cache; the error
    // boundary's own useGLTF.clear() only runs on a *thrown* error, so a
    // retry after a genuine hang would otherwise remount the suspending
    // subtree only to reuse that same stuck promise.
    if (product.modelUrl) useGLTF.clear?.(product.modelUrl);
    lifecycle.retryResource("model");
  }, [lifecycle, product.modelUrl]);

  const captureFrameRef = useRef(null);
  const shellRef = useRef(null);
  const canvasRef = useRef(null);
  const pendingHotspotActionRef = useRef(null);
  const hotspotPointerDownRef = useRef(false);
  const recentViewRecordedRef = useRef(false);
  // Visitor modals share the embedded (absolute, not fixed) layout so their
  // canvas and controls remain inside the native dialog. They otherwise use
  // the same complete interaction model as the full public viewer.
  const showroomModal = mode === "showroom-modal";
  const embedded = mode === "admin-preview" || showroomModal || quickViewFull;
  const visitorExperience = mode === "public" || quickViewFull;
  const hotspotsReadyForInteraction = !quickViewFull || hotspotReadyProductId === product.id;
  const hasHotspotInteraction = !quickViewFull || hotspotInteractionProductId === product.id;
  const introConfig = viewerState.introConfig ?? product.introConfig;

  useEffect(() => {
    if (
      !visitorExperience ||
      !product.id ||
      !modelReady ||
      modelLoadError ||
      recentViewRecordedRef.current
    ) return;
    recentViewRecordedRef.current = true;
    accountLibraryApi.recordRecentView("PRODUCT", product.id).catch(() => {});
  }, [modelLoadError, modelReady, product.id, visitorExperience]);

  useEffect(() => {
    function syncFullscreen() {
      setIsFullscreen(Boolean(document.fullscreenElement));
    }
    document.addEventListener("fullscreenchange", syncFullscreen);
    return () => document.removeEventListener("fullscreenchange", syncFullscreen);
  }, []);

  // Opening the modal from a catalog card can otherwise deliver that card's
  // finishing click to a marker rendered under the pointer. Wait one paint
  // before mounting quick-view markers so detail is always user-initiated.
  useEffect(() => {
    if (!quickViewFull || !modelReady) return undefined;
    const timeoutId = window.setTimeout(() => {
      // This delayed setup only gates marker mounting. It can run after a
      // visitor has already used keyboard annotation navigation, so it must
      // never reset their active interaction state.
      setHotspotReadyProductId(product.id);
    }, 150);
    return () => window.clearTimeout(timeoutId);
  }, [modelReady, product.id, quickViewFull]);

  const activeVariant = resolveActiveVariant(
    product,
    viewerState.activeColorId,
    viewerState.activeMaterialId,
  );
  const zoomLimits = resolveZoomLimits(viewerState.cameraConfig ?? product.cameraConfig, modelFrame);
  const fov = normalizePositiveNumber(viewerState.cameraConfig?.fov ?? product.cameraConfig?.fov, 45);
  const homeTarget = normalizeVector3(
    viewerState.cameraConfig?.target ?? viewerState.cameraConfig?.cameraTarget ?? product.cameraConfig?.target,
    [0, 0.25, 0],
  );
  const cameraPosition = normalizeVector3(
    viewerState.cameraConfig?.position ?? viewerState.cameraConfig?.cameraPosition ?? product.cameraConfig?.position,
    [0, 1.2, 4],
  );
  const cameraHomeKey = `${product.modelUrl ?? "none"}:${effectiveViewMode}:${cameraPosition.join(",")}:${homeTarget.join(",")}`;
  const isShowcase = effectiveViewMode === "showcase";
  const requiresRoomOpening = effectiveViewMode === "experience" && !roomUnavailable;
  // The room guard and auto-grounding both consume the final model frame.
  // Start the automatic intro only after that opening pose is stable.
  const introReady = modelReady
    && !modelLoadError
    && (!requiresRoomOpening || Boolean(roomCollisionRoot && modelFrame));
  const hotspotNavigation = useMemo(
    () => resolveHotspotNavigationRuntime(product, {
      disabled: import.meta.env.VITE_DISABLE_HOTSPOT_NAVIGATION === "true",
    }),
    [product],
  );
  const hotspotNavigationEnabled = hotspotNavigation.mode !== "legacy" && hotspotNavigation.entries.length > 0;
  const activeHotspotNavigationIndex = getHotspotNavigationIndex(hotspotNavigation.entries, activeHotspotId);
  const currentHotspotNavigationEntry = activeHotspotNavigationIndex >= 0
    ? hotspotNavigation.entries[activeHotspotNavigationIndex]
    : null;
  const tourSteps = getTourSteps(product);
  const tourEnabled = hotspotNavigation.mode === "legacy" && product.tour?.enabled && tourSteps.length > 0;
  const currentTourStep = tourState.active ? tourSteps[tourState.index] : null;
  const activeTourStepId = currentTourStep?.id ?? currentTourStep?.localId ?? null;
  const activeHotspot = [...hotspotNavigation.entries, ...product.hotspots].find(
    (hotspot) => hotspot.id === revealedHotspotId || hotspot.localId === revealedHotspotId,
  ) ?? null;

  useEffect(() => {
    // Only count real visitor traffic, not the admin's own preview loads.
    if (mode === "admin-preview") return;
    recordTourRuntimeMode(product.id, hotspotNavigation.mode);
  }, [mode, product.id, hotspotNavigation.mode]);

  function updateViewerState(patch) {
    setViewerState((current) => ({ ...current, ...patch }));
  }

  function updateConfigSection(section, patch) {
    setViewerState((current) => ({
      ...current,
      [section]: { ...(current[section] ?? {}), ...patch },
    }));
  }

  function requestFocus(entry) {
    const focus = normalizeFocusTarget(entry, product.hotspots);
    if (focus) {
      setFocusRequest({ ...focus, id: `${entry?.id ?? entry?.localId ?? "focus"}-${Date.now()}` });
      return true;
    }
    return false;
  }

  function runHotspotAction(action, hotspot) {
    if (action.type === "open_url" && isSafeHttpUrl(action.url)) {
      window.open(action.url, "_blank", "noopener,noreferrer");
      return;
    }
    if (action.type === "open_url") {
      setRevealedHotspotId(hotspot.id ?? hotspot.localId);
      return;
    }
    if (action.type === "toggle_variant") {
      const nextColorId = product.colors.some((color) => color.id === action.variantColorId)
        ? action.variantColorId
        : null;
      const nextMaterialId = product.materials.some((material) => material.id === action.variantMaterialId)
        ? action.variantMaterialId
        : null;
      if (!nextColorId && !nextMaterialId) {
        setRevealedHotspotId(hotspot.id ?? hotspot.localId);
        return;
      }
      setViewerState((current) => ({
        ...current,
        activeColorId: nextColorId ?? action.colorId ?? current.activeColorId,
        activeMaterialId: nextMaterialId ?? action.materialId ?? current.activeMaterialId,
      }));
      return;
    }
    if (action.type === "play_tour_step" && action.tourStepId) {
      const nextIndex = tourSteps.findIndex(
        (step) => step.id === action.tourStepId || step.localId === action.tourStepId,
      );
      if (nextIndex >= 0) {
        setTourState({ active: true, index: nextIndex });
        requestFocus(tourSteps[nextIndex]);
        return;
      }
      setRevealedHotspotId(hotspot.id ?? hotspot.localId);
      return;
    }
    if (["info", "show_panel", "show_callout", "show_text"].includes(action.type)) {
      setRevealedHotspotId(hotspot.id ?? hotspot.localId);
    }
  }

  function completePendingHotspotAction() {
    const pending = pendingHotspotActionRef.current;
    pendingHotspotActionRef.current = null;
    if (!pending) return;
    runHotspotAction(pending.action, pending.hotspot);
  }

  function handleHotspotClick(hotspot) {
    if (quickViewFull && !hotspotPointerDownRef.current) return;
    hotspotPointerDownRef.current = false;
    const hotspotId = hotspot.id ?? hotspot.localId;
    // Only count real visitor engagement, not the admin's own preview clicks.
    if (mode !== "admin-preview") recordHotspotClick(product.id, hotspotId);
    setActiveHotspotId(hotspotId);
    setRevealedHotspotId(null);
    const action = resolveHotspotAction(hotspot);
    pendingHotspotActionRef.current = { action, hotspot };
    if (!requestFocus(hotspot)) {
      completePendingHotspotAction();
    }
  }

  function moveHotspotNavigation(delta) {
    if (!hotspotNavigationEnabled) return;
    const nextIndex = getHotspotNavigationTargetIndex(activeHotspotNavigationIndex, delta, hotspotNavigation.entries.length);
    const hotspot = hotspotNavigation.entries[nextIndex];
    if (!hotspot) return;
    const hotspotId = hotspot.id ?? hotspot.localId;
    setHotspotInteractionProductId(product.id);
    setActiveHotspotId(hotspotId);
    setRevealedHotspotId(null);
    const action = resolveHotspotAction(hotspot);
    pendingHotspotActionRef.current = { action, hotspot };
    if (!requestFocus(hotspot)) completePendingHotspotAction();
  }

  function closeHotspotNavigation() {
    pendingHotspotActionRef.current = null;
    setActiveHotspotId(null);
    setRevealedHotspotId(null);
  }

  function startTour() {
    if (!tourEnabled) return;
    setHotspotInteractionProductId(product.id);
    setTourState({ active: true, index: 0 });
    const step = tourSteps[0];
    setActiveHotspotId(step.hotspotId ?? null);
    setRevealedHotspotId(null);
    requestFocus(step);
  }

  function moveTour(delta) {
    if (!tourEnabled) return;
    setTourState((current) => {
      const nextIndex = Math.max(0, Math.min(tourSteps.length - 1, current.index + delta));
      const step = tourSteps[nextIndex];
      setActiveHotspotId(step.hotspotId ?? null);
      setRevealedHotspotId(null);
      requestFocus(step);
      return { active: true, index: nextIndex };
    });
  }

  function stopTour() {
    setTourState({ active: false, index: 0 });
  }

  // Keyboard arrows advance/reverse an active guided tour; Escape stops it.
  useEffect(() => {
    if (!tourEnabled || !tourState.active) return undefined;
    function onKeyDown(event) {
      const target = event.target;
      if (target instanceof HTMLElement && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
      if (event.key === "ArrowRight") {
        event.preventDefault();
        event.stopImmediatePropagation();
        moveTour(1);
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        event.stopImmediatePropagation();
        moveTour(-1);
      } else if (event.key === "Escape" && !revealedHotspotId) {
        stopTour();
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    }
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- moveTour/stopTour read fresh state via the setTourState updater, so a stale closure is harmless
  }, [revealedHotspotId, tourEnabled, tourState.active]);

  useEffect(() => {
    if (!hotspotNavigationEnabled || tourState.active) return undefined;
    function onKeyDown(event) {
      const target = event.target;
      if (target instanceof HTMLElement && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
      if (event.key === "ArrowRight") {
        event.preventDefault();
        event.stopImmediatePropagation();
        moveHotspotNavigation(1);
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        event.stopImmediatePropagation();
        moveHotspotNavigation(-1);
      } else if (event.key === "Escape" && activeHotspotNavigationIndex >= 0 && !revealedHotspotId) {
        closeHotspotNavigation();
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    }
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
    // moveHotspotNavigation is refreshed whenever the state it reads below changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeHotspotNavigationIndex, hotspotNavigationEnabled, revealedHotspotId, tourState.active]);

  function closeHotspotDetail() {
    setRevealedHotspotId(null);
  }

  useEffect(() => {
    if (!revealedHotspotId) return undefined;
    function onKeyDown(event) {
      if (event.key !== "Escape") return;
      setRevealedHotspotId(null);
      event.preventDefault();
      event.stopImmediatePropagation();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [revealedHotspotId]);

  function handleCameraInteractionStart() {
    pendingHotspotActionRef.current = null;
    hotspotPointerDownRef.current = false;
    setRevealedHotspotId(null);
    // Keep the annotation navigation dock available while the customer rotates
    // the model; closing the selected annotation is an explicit action.
  }

  function copyLink() {
    navigator.clipboard?.writeText(window.location.href);
  }

  function downloadScreenshot() {
    const dataUrl = captureFrameRef.current?.();
    if (!dataUrl) return;
    const link = document.createElement("a");
    link.download = `${product.id}-viewer.png`;
    link.href = dataUrl;
    link.click();
  }

  async function toggleFullscreen() {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
      return;
    }
    await shellRef.current?.requestFullscreen?.();
  }

  const viewerInfoPanel = !quickViewFull && (
    <ViewerInfoPanel
      compact={quickViewFull}
      hideHeading={quickViewFull}
      currentTourStep={currentTourStep}
      currentHotspotNavigationEntry={currentHotspotNavigationEntry}
      hotspotNavigationEnabled={hotspotNavigationEnabled}
      hotspotNavigationIndex={activeHotspotNavigationIndex}
      hotspotNavigationLength={hotspotNavigation.entries.length}
      hotspotsVisible={viewerState.hotspotsVisible}
      isFullscreen={isFullscreen}
      modelLoadError={modelLoadError}
      environmentDegraded={environmentTimedOut}
      roomFallback={roomUnavailable}
      onCopyLink={copyLink}
      onRetryModel={handleRetryModel}
      onRetryRoom={handleRetryRoom}
      onFullscreen={toggleFullscreen}
      onHotspots={() => updateViewerState({ hotspotsVisible: !viewerState.hotspotsVisible })}
      onHotspotNavigationClose={closeHotspotNavigation}
      onHotspotNavigationMove={moveHotspotNavigation}
      onScreenshot={downloadScreenshot}
      onStartTour={startTour}
      onStopTour={stopTour}
      onTourMove={moveTour}
      product={product}
      galleryIndex={galleryIndex}
      onGalleryIndex={setGalleryIndex}
      tourEnabled={tourEnabled}
      tourState={tourState}
      tourSteps={tourSteps}
    />
  );

  const viewerControls = (
    <ViewerLeftControls
      activeColorId={activeVariant.activeColorId}
      activeMaterialId={activeVariant.activeMaterialId}
      environmentConfig={viewerState.environmentConfig}
      floorConfig={viewerState.floorConfig}
      hiddenLayers={viewerState.hiddenLayers}
      lightingConfig={viewerState.lightingConfig}
      collapsed={quickViewFull ? false : leftPanelCollapsed}
      quickRail={quickViewFull}
      showHeader={!quickViewFull}
      onConfigSection={updateConfigSection}
      onToggleCollapsed={() => setLeftPanelCollapsed((value) => !value)}
      onState={updateViewerState}
      product={product}
      viewerMode={mode}
      viewMode={viewerState.viewMode}
    />
  );

  return (
    <section
      className={`public-product-viewer${embedded ? " public-product-viewer--embedded" : ""}${showroomModal ? " public-product-viewer--showroom-modal" : ""}${quickViewFull ? " public-product-viewer--quick-view-full" : ""}${quickViewFull && leftPanelCollapsed ? " public-product-viewer--quick-left-rail-collapsed" : ""}${uiHidden ? " public-product-viewer--ui-hidden" : ""}`}
      data-model-ready={modelReady ? "true" : "false"}
      data-scene-preparation={sceneState.status}
      ref={shellRef}
    >
      <div className="pv-canvas" ref={canvasRef}>
        <Canvas
          camera={{ position: cameraPosition, fov }}
          dpr={[1, quality.profile.dpr]}
          gl={{ antialias: true, alpha: false, toneMappingExposure: RENDERER_EXPOSURE }}
          shadows={quality.profile.shadowEnabled ? { type: SHADOW_MAP_TYPE } : false}
        >
            <CanvasCaptureController captureRef={captureFrameRef} />
            <CameraFovController fov={fov} />
            {product.modelUrl && (
              <ScenePreparationCoordinator
                active={sceneState.status === "preparing"}
                generation={sceneGeneration}
                onPrepared={lifecycle.completeRendererPreparation}
                timeoutMs={rendererTimeoutMs}
              />
            )}
            <ProductPerformanceMonitor
              active={["ready", "degraded"].includes(sceneState.status)}
              capabilityBucket={quality.capabilityBucket}
              generation={sceneGeneration}
              onFrameWindow={quality.onFrameWindow}
              tier={quality.tier}
            />
            <ProductViewerScene
              activeColor={activeVariant.color}
              activeColorId={viewerState.activeColorId}
              activeHotspotId={activeHotspotId}
              activeMaterial={activeVariant.material}
              activeMaterialId={viewerState.activeMaterialId}
              activeTourStepId={activeTourStepId}
              backgroundConfig={viewerState.backgroundConfig}
              config={product}
              environmentConfig={viewerState.environmentConfig}
              environmentRetryToken={environmentRetryToken}
              environmentTimedOut={environmentTimedOut}
              floorConfig={viewerState.floorConfig}
              hiddenLayers={viewerState.hiddenLayers}
              hotspotsVisible={viewerState.hotspotsVisible && !activeHotspot && hotspotsReadyForInteraction}
              lightingConfig={viewerState.lightingConfig}
              lightingTarget={modelFrame?.center ?? [0, 1, 0]}
              modelRetryToken={modelRetryToken}
              modelTimedOut={modelTimedOut}
              modelUrl={modelFetchUrl}
              onEnvironmentError={handleEnvironmentError}
              onEnvironmentReady={handleEnvironmentReady}
              onHotspotClick={handleHotspotClick}
              onHotspotPointerDown={() => {
                if (quickViewFull && !hotspotsReadyForInteraction) return;
                hotspotPointerDownRef.current = true;
                setHotspotInteractionProductId(product.id);
              }}
              onModelError={handleModelError}
              onModelReady={handleModelReady}
              onRoomError={handleRoomError}
              onRoomCollisionRoot={setRoomCollisionRoot}
              roomCollisionRoot={roomCollisionRoot}
              onRoomReady={handleRoomReady}
              experienceConfig={roomFetchUrl ? { ...viewerState.experienceConfig, roomUrl: roomFetchUrl } : null}
              productTransform={viewerState.experienceConfig?.productTransform}
              qualityProfile={quality.profile}
              roomRetryToken={roomRetryToken}
              roomTimedOut={sceneState.resources.room === "timed_out"}
              showHotspotNumbers={hotspotNavigationEnabled && hotspotNavigation.showNumbers}
              viewMode={effectiveViewMode}
            />
            <OrbitControls
              dampingFactor={0.15}
              enableDamping
              enablePan={!isShowcase}
              enableZoom={false}
              makeDefault
              maxDistance={zoomLimits.maxDistance}
              maxPolarAngle={isShowcase ? Math.PI : ORBIT_MAX_POLAR_ANGLE}
              minDistance={zoomLimits.minDistance}
              minPolarAngle={isShowcase ? 0 : undefined}
              rotateSpeed={0.8}
            />
            <CameraMotionController
              focusRequest={focusRequest}
              homeKey={cameraHomeKey}
              homePose={{ position: cameraPosition, target: homeTarget }}
              introConfig={introConfig}
              introReady={introReady}
              introRequestKey={cameraHomeKey}
              onFocusComplete={completePendingHotspotAction}
              onUserInteractionStart={handleCameraInteractionStart}
              resetKey={0}
            />
            <ExperienceCameraGuard
              enabled={effectiveViewMode === "experience" && !roomUnavailable}
              productFrame={modelFrame}
              qualityProfile={quality.profile}
              roomRoot={roomCollisionRoot}
              safety={viewerState.experienceConfig?.cameraSafety}
            />
        </Canvas>
        {modelLoadError ? (
          <div className="pv-loading-overlay pv-loading-overlay--error" role="alert">
            <div className="pv-loading-card">
              <div>
                <div className="pv-loading-title">{t("info.modelLoadError")}</div>
                <div className="pv-loading-detail">{product.name}</div>
              </div>
              <button className="pv-loading-action" onClick={handleRetryModel} type="button">
                {t("info.retryModelLoad")}
              </button>
            </div>
          </div>
        ) : !modelReady && (
          <div className="pv-loading-overlay" role="status" aria-live="polite">
            <div className="pv-loading-card">
              <div className="pv-loading-spinner" aria-hidden="true" />
              <div>
                <div className="pv-loading-title">{t("loading.title")}</div>
                <div className="pv-loading-detail">{t("loading.detail")}</div>
              </div>
            </div>
          </div>
        )}
      </div>

      {modelReady && uiHidden ? (
        <button className="pv-restore-ui" type="button" onClick={() => setUiHidden(false)} title={t("controls.showUi")}>
          <PanelRightOpen aria-hidden="true" />
        </button>
      ) : modelReady ? (
        <>
          {quickViewFull ? (
            <>
              <QuickViewCustomization
                open={!leftPanelCollapsed}
                onToggle={() => setLeftPanelCollapsed((value) => !value)}
              >
                {viewerControls}
              </QuickViewCustomization>
              <ViewerExploreDock
                currentHotspotNavigationEntry={currentHotspotNavigationEntry}
                hotspotNavigationEnabled={hotspotNavigationEnabled}
                hotspotNavigationIndex={activeHotspotNavigationIndex}
                hotspotNavigationLength={hotspotNavigation.entries.length}
                onHotspotNavigationClose={closeHotspotNavigation}
                onHotspotNavigationMove={moveHotspotNavigation}
                onStopTour={stopTour}
                onTourMove={moveTour}
                tourState={tourState}
                tourSteps={tourSteps}
                currentTourStep={currentTourStep}
              />
              <ViewerToolbar
                className="pv-canvas-toolbar"
                hotspotsVisible={viewerState.hotspotsVisible}
                isFullscreen={isFullscreen}
                onCopyLink={copyLink}
                onFullscreen={toggleFullscreen}
                onHotspots={() => updateViewerState({ hotspotsVisible: !viewerState.hotspotsVisible })}
                onScreenshot={downloadScreenshot}
                onStartTour={startTour}
                tourEnabled={tourEnabled}
              />
            </>
          ) : (
            <>
              {viewerControls}
              {viewerInfoPanel}
            </>
          )}
          {quickViewFull && showRecommendations && (
            <QuickViewRecommendationPanel
              currentProductId={product.id}
              onOpen={onOpenRecommendation}
              products={recommendations}
            />
          )}
          {activeHotspot && (!quickViewFull || hasHotspotInteraction) && (
            <HotspotDetailPanel
              hotspot={activeHotspot}
              onClose={closeHotspotDetail}
            />
          )}
        </>
      ) : null}
    </section>
  );
}

function CanvasCaptureController({ captureRef }) {
  const { camera, gl, scene } = useThree();

  useEffect(() => {
    captureRef.current = () => {
      gl.render(scene, camera);
      return gl.domElement.toDataURL("image/png");
    };
    return () => {
      captureRef.current = null;
    };
  }, [camera, captureRef, gl, scene]);

  return null;
}

function QuickViewCustomization({ children, open, onToggle }) {
  const { t } = useTranslation("viewer");

  return (
    <div className={`pv-quick-view-customization${open ? " is-open" : ""}`}>
      <button
        aria-expanded={open}
        aria-label={t("controls.customize")}
        className="pv-quick-view-customization__trigger"
        onClick={onToggle}
        type="button"
      >
        <SlidersHorizontal aria-hidden="true" />
        <span>{t("controls.customize")}</span>
      </button>
      <div className="pv-quick-view-customization__drawer" hidden={!open}>
        <div className="pv-quick-view-customization__drawer-header">
          <span className="pv-quick-view-customization__drawer-title">{t("controls.heading")}</span>
          <button
            aria-label={t("controls.collapse")}
            className="pv-quick-view-customization__close"
            onClick={onToggle}
            title={t("controls.collapseTitle")}
            type="button"
          >
            <PanelLeftClose aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function ViewerLeftControls({
  activeColorId,
  activeMaterialId,
  environmentConfig,
  floorConfig,
  hiddenLayers: hiddenLayersProp,
  lightingConfig,
  collapsed,
  onConfigSection,
  onToggleCollapsed,
  onState,
  product,
  quickRail = false,
  showHeader = true,
  viewMode,
}) {
  const { t } = useTranslation("viewer");
  const isShowcase = viewMode === "showcase";
  const usableColors = product.colors.filter(isUsableColorVariant);
  const usableMaterials = product.materials.filter(isUsableMaterialVariant);
  const layers = listHotspotLayers(product.hotspots);
  const hiddenLayers = Array.isArray(hiddenLayersProp) ? hiddenLayersProp : [];
  const lighting = normalizeProductLightingConfig(lightingConfig);
  const isDaylight = lighting.presentation === "daylight";

  function toggleLayer(layerId) {
    const next = hiddenLayers.includes(layerId)
      ? hiddenLayers.filter((id) => id !== layerId)
      : [...hiddenLayers, layerId];
    onState({ hiddenLayers: next });
  }

  function setLightingPresentation(presentation) {
    onConfigSection("lightingConfig", createProductLightingPreset(presentation));
  }

  return (
    <aside className={`pv-left-panel${quickRail ? " pv-left-panel--quick-rail" : ""}${collapsed ? " pv-left-panel--collapsed" : ""}`} aria-label={t("controls.ariaLabel")}>
      {showHeader && (
        <div className="pv-left-panel__header">
          {!collapsed && <span>{t("controls.heading")}</span>}
          <button
            aria-expanded={!collapsed}
            aria-label={collapsed ? t("controls.expand") : t("controls.collapse")}
            onClick={onToggleCollapsed}
            title={collapsed ? t("controls.expandTitle") : t("controls.collapseTitle")}
            type="button"
          >
            {collapsed ? <PanelLeftOpen aria-hidden="true" /> : <PanelLeftClose aria-hidden="true" />}
          </button>
        </div>
      )}

      {!collapsed && (
        <>
      <section className="pv-control-group pv-control-group--view-mode">
        <h2>{t("controls.viewHeading")}</h2>
        <div className="pv-segmented" role="group" aria-label={t("controls.viewModeAriaLabel")}>
          {VIEW_MODES.map((mode) => (
            <button
              aria-pressed={viewMode === mode.value}
              className={viewMode === mode.value ? "is-active" : ""}
              disabled={mode.value === "showcase" && isDaylight}
              key={mode.value}
              onClick={() => onState({ viewMode: mode.value })}
              type="button"
            >
              {t(`viewMode.${mode.value}`, { defaultValue: mode.label })}
            </button>
          ))}
        </div>
        {isDaylight && <p className="pv-control-hint">{t("controls.showcaseUnavailableInDaylight")}</p>}
      </section>

      {floorConfig && (
        <section className={`pv-control-group${isShowcase ? " is-disabled" : ""}`}>
          <h2>{t("controls.floorHeading")}</h2>
          {isShowcase && <p className="pv-control-hint">{t("controls.floorOrbitOnly")}</p>}
          <label className="pv-toggle">
            <input
              checked={floorConfig.visible !== false}
              disabled={isShowcase}
              onChange={(event) => onConfigSection("floorConfig", { visible: event.target.checked })}
              type="checkbox"
            />
            <span>{t("controls.floorVisible")}</span>
          </label>
          <label className="pv-toggle">
            <input
              checked={floorConfig.showGrid !== false}
              disabled={isShowcase}
              onChange={(event) => onConfigSection("floorConfig", { showGrid: event.target.checked })}
              type="checkbox"
            />
            <span>{t("controls.floorGrid")}</span>
          </label>
          <label className="pv-field pv-field--inline">
            <span>{t("controls.floorColor")}</span>
            <input
              disabled={isShowcase}
              onChange={(event) => onConfigSection("floorConfig", { color: event.target.value })}
              type="color"
              value={floorConfig.color ?? "#0f1117"}
            />
          </label>
        </section>
      )}

      <section className="pv-control-group">
        <h2>{t("controls.lightingHeading")}</h2>
        <p className="pv-control-hint">{t("controls.lightingLocalOnly")}</p>
        <div className="pv-segmented" role="group" aria-label={t("controls.lightingHeading")}>
          {["studio", "daylight"].map((presentation) => (
            <button
              aria-pressed={lighting.presentation === presentation}
              className={lighting.presentation === presentation ? "is-active" : ""}
              key={presentation}
              disabled={presentation === "daylight" && isShowcase}
              onClick={() => setLightingPresentation(presentation)}
              type="button"
            >
              {t(`controls.lighting${presentation === "studio" ? "Studio" : "Daylight"}`)}
            </button>
          ))}
        </div>
        {isShowcase && <p className="pv-control-hint">{t("controls.daylightOrbitOnly")}</p>}
      </section>

      {environmentConfig && (
        <section className="pv-control-group">
          <h2>{t("controls.environmentHeading")}</h2>
          <p className="pv-control-hint">{environmentConfig.name ?? environmentConfig.environmentId ?? environmentConfig.id}</p>
        </section>
      )}

      {usableColors.length > 0 && (
        <section className="pv-control-group">
          <h2>{t("controls.colorsHeading")}</h2>
          <div className="pv-swatch-grid">
            {usableColors.map((color) => (
              <button
                aria-label={color.label || color.value || t("controls.colorsHeading")}
                aria-pressed={activeColorId === color.id}
                className={activeColorId === color.id ? "is-active" : ""}
                key={color.id}
                onClick={() => onState({ activeColorId: color.id })}
                title={color.label}
                type="button"
              >
                <span style={{ background: color.value ?? "#ffffff" }} />
              </button>
            ))}
          </div>
        </section>
      )}

      {usableMaterials.length > 0 && (
        <section className="pv-control-group">
          <h2>{t("controls.materialsHeading")}</h2>
          <div className="pv-material-grid">
            {usableMaterials.map((material) => (
              <button
                aria-pressed={activeMaterialId === material.id}
                className={activeMaterialId === material.id ? "is-active" : ""}
                key={material.id}
                onClick={() => onState({ activeMaterialId: material.id })}
                type="button"
              >
                {material.label}
              </button>
            ))}
          </div>
        </section>
      )}

      {layers.length > 0 && (
        <section className="pv-control-group">
          <h2>{t("controls.layersHeading")}</h2>
          <div className="pv-layer-list">
            {layers.map((layerId) => {
              const visible = !hiddenLayers.includes(layerId);
              return (
                <button
                  aria-pressed={visible}
                  className={visible ? "is-active" : ""}
                  key={layerId}
                  onClick={() => toggleLayer(layerId)}
                  type="button"
                >
                  {visible ? <Eye aria-hidden="true" size={14} /> : <EyeOff aria-hidden="true" size={14} />}
                  <span>{layerId}</span>
                </button>
              );
            })}
          </div>
        </section>
      )}
        </>
      )}
    </aside>
  );
}

function ViewerInfoPanel({
  compact = false,
  hideHeading = false,
  currentTourStep,
  currentHotspotNavigationEntry,
  hotspotNavigationEnabled,
  hotspotNavigationIndex,
  hotspotNavigationLength,
  hotspotsVisible,
  isFullscreen,
  modelLoadError,
  environmentDegraded,
  roomFallback,
  onCopyLink,
  onRetryModel,
  onRetryRoom,
  onFullscreen,
  onHotspots,
  onHotspotNavigationClose,
  onHotspotNavigationMove,
  onScreenshot,
  onStartTour,
  onStopTour,
  onTourMove,
  product,
  galleryIndex,
  onGalleryIndex,
  tourEnabled,
  tourState,
  tourSteps,
}) {
  const { t } = useTranslation("viewer");
  const gallery = product.gallery ?? [];
  const activeGalleryIndex = Math.min(galleryIndex, Math.max(0, gallery.length - 1));

  return (
    <aside className={`pv-info-panel${compact ? " pv-info-panel--compact" : ""}`} aria-label={t("info.ariaLabel")}>
      {!hideHeading && (
        <div className="pv-info-heading">
          <Badge className="public-content-badge" variant="info">{t("info.badge")}</Badge>
          <h1>{product.name}</h1>
          {product.description && <p>{product.description}</p>}
          {modelLoadError && (
            <p className="pv-warning">
              {t("info.modelLoadError")}
              <button className="pv-retry-inline" onClick={onRetryModel} type="button">
                {t("info.retryModelLoad")}
              </button>
            </p>
          )}
          {!modelLoadError && environmentDegraded && (
            <p className="pv-warning pv-warning--degraded" role="status">{t("info.environmentDegraded")}</p>
          )}
          {roomFallback && (
            <p className="pv-warning pv-warning--degraded" role="status">
              {t("info.experienceRoomUnavailable")}
              <button className="pv-retry-inline" onClick={onRetryRoom} type="button">
                {t("info.retryExperienceRoom")}
              </button>
            </p>
          )}
        </div>
      )}

      {gallery.length > 0 && (
        <ProductGalleryCarousel
          index={activeGalleryIndex}
          items={gallery}
          onIndex={onGalleryIndex}
        />
      )}

      <ViewerExploreContent
        currentHotspotNavigationEntry={currentHotspotNavigationEntry}
        currentTourStep={currentTourStep}
        hotspotNavigationEnabled={hotspotNavigationEnabled}
        hotspotNavigationIndex={hotspotNavigationIndex}
        hotspotNavigationLength={hotspotNavigationLength}
        onHotspotNavigationClose={onHotspotNavigationClose}
        onHotspotNavigationMove={onHotspotNavigationMove}
        onStopTour={onStopTour}
        onTourMove={onTourMove}
        tourState={tourState}
        tourSteps={tourSteps}
      />
      <ViewerToolbar
        hotspotsVisible={hotspotsVisible}
        isFullscreen={isFullscreen}
        onCopyLink={onCopyLink}
        onFullscreen={onFullscreen}
        onHotspots={onHotspots}
        onScreenshot={onScreenshot}
        onStartTour={onStartTour}
        tourEnabled={tourEnabled}
      />
    </aside>
  );
}

function ViewerExploreDock(props) {
  const { t } = useTranslation("viewer");
  const hasOpenAnnotation = props.hotspotNavigationEnabled && Boolean(props.currentHotspotNavigationEntry);
  if (!props.tourState.active && !hasOpenAnnotation) return null;

  return (
    <aside className="pv-quick-view-explore-dock" aria-label={t("controls.explore")}>
      <ViewerExploreContent {...props} showNavigationWhenInactive={false} />
    </aside>
  );
}

function ViewerExploreContent({
  currentHotspotNavigationEntry,
  currentTourStep,
  hotspotNavigationEnabled,
  hotspotNavigationIndex,
  hotspotNavigationLength,
  onHotspotNavigationClose,
  onHotspotNavigationMove,
  onStopTour,
  onTourMove,
  showNavigationWhenInactive = true,
  tourState,
  tourSteps,
}) {
  const { t } = useTranslation("viewer");

  return (
    <>
      {tourState.active && currentTourStep && (
        <div className="pv-tour-panel">
          <span>{tourState.index + 1} / {tourSteps.length}</span>
          <h2>{currentTourStep.title || t("info.tourStopFallback")}</h2>
          <p>{currentTourStep.description}</p>
          <div className="pv-tour-actions">
            <button disabled={tourState.index === 0} onClick={() => onTourMove(-1)} type="button">{t("info.tourPrevious")}</button>
            <button disabled={tourState.index === tourSteps.length - 1} onClick={() => onTourMove(1)} type="button">{t("info.tourNext")}</button>
            <button onClick={onStopTour} type="button">{t("info.tourStop")}</button>
          </div>
        </div>
      )}

      {hotspotNavigationEnabled && (showNavigationWhenInactive || currentHotspotNavigationEntry) && (
        <div className="pv-annotation-nav" aria-live="polite">
          <span>
            {hotspotNavigationIndex >= 0
              ? `${hotspotNavigationIndex + 1} / ${hotspotNavigationLength}`
              : t("hotspotNavigation.overview")}
          </span>
          <h2>{currentHotspotNavigationEntry?.title || t("hotspotNavigation.selectPrompt")}</h2>
          <div className="pv-annotation-nav__actions">
            <button disabled={hotspotNavigationIndex === 0} onClick={() => onHotspotNavigationMove(-1)} type="button">
              {t("hotspotNavigation.previous")}
            </button>
            <button disabled={hotspotNavigationIndex === hotspotNavigationLength - 1} onClick={() => onHotspotNavigationMove(1)} type="button">
              {t("hotspotNavigation.next")}
            </button>
            <button disabled={hotspotNavigationIndex < 0} onClick={onHotspotNavigationClose} type="button">
              {t("hotspotNavigation.overviewAction")}
            </button>
          </div>
        </div>
      )}
    </>
  );
}

function ViewerToolbar({
  className = "",
  hotspotsVisible,
  isFullscreen,
  onCopyLink,
  onFullscreen,
  onHotspots,
  onScreenshot,
  onStartTour,
  tourEnabled,
}) {
  const { t } = useTranslation("viewer");

  return (
    <div className={`pv-toolbar ${className}`.trim()} aria-label={t("info.toolbarAriaLabel")}>
      {tourEnabled && (
        <IconButton label={t("info.startTour")} onClick={onStartTour}>
          <Navigation aria-hidden="true" />
        </IconButton>
      )}
      <IconButton label={hotspotsVisible ? t("info.hideHotspots") : t("info.showHotspots")} onClick={onHotspots}>
        {hotspotsVisible ? <Eye aria-hidden="true" /> : <EyeOff aria-hidden="true" />}
      </IconButton>
      <IconButton label={isFullscreen ? t("info.exitFullscreen") : t("info.fullscreen")} onClick={onFullscreen}>
        {isFullscreen ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}
      </IconButton>
      <IconButton label={t("info.copyLink")} onClick={onCopyLink}>
        <Copy aria-hidden="true" />
      </IconButton>
      <IconButton label={t("info.screenshot")} onClick={onScreenshot}>
        <ImageDown aria-hidden="true" />
      </IconButton>
    </div>
  );
}

export function QuickViewRecommendationPanel({ currentProductId, onOpen, products }) {
  const { t } = useTranslation("public");
  const [visibleCount, setVisibleCount] = useState(2);
  const nextProducts = Array.isArray(products)
    ? products.filter((product) => product?.id && product.id !== currentProductId)
    : [];
  const visibleProducts = nextProducts.slice(0, visibleCount);

  return (
    <aside className="pv-recommendation-panel pv-recommendation-panel--catalog" aria-label={t("quickView.nextAriaLabel")}>
      <div className="pv-recommendation-panel__heading">
        <span>{t("quickView.nextKicker")}</span>
        <h2>{t("quickView.nextHeading")}</h2>
        <p>{t("quickView.nextDescription")}</p>
      </div>
      {nextProducts.length > 0 ? (
        <div className="pv-recommendation-list" role="list">
          {visibleProducts.map((product) => (
            <button className="pv-recommendation-card pv-recommendation-card--visual" key={product.id} onClick={() => onOpen?.(product.id)} type="button">
              <span className="pv-recommendation-card__media" aria-hidden="true">
                {product.thumbnailUrl ? (
                  <img alt="" src={product.thumbnailUrl} />
                ) : (
                  <span className="pv-recommendation-card__visual-fallback">
                    <Box />
                    <span>3D</span>
                  </span>
                )}
              </span>
              <span className="pv-recommendation-card__content">
                <strong>{product.name}</strong>
                {product.description && <small>{product.description}</small>}
              </span>
            </button>
          ))}
        </div>
      ) : (
        <p className="pv-recommendation-panel__empty">{t("quickView.noNextModels")}</p>
      )}
      {visibleCount < nextProducts.length && (
        <button className="pv-recommendation-panel__load-more" onClick={() => setVisibleCount((count) => count + 2)} type="button">
          {t("quickView.loadMore")}
        </button>
      )}
    </aside>
  );
}

function isUsableColorVariant(color) {
  if (color?.id === "original" && color.preserveOriginal === true) return true;
  return (
    color &&
    color.preserveOriginal !== true &&
    /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(color.value ?? "") &&
    Array.isArray(color.targetMaterialNames) &&
    color.targetMaterialNames.some((name) => typeof name === "string" && name.trim())
  );
}

function isUsableMaterialVariant(material) {
  return (
    material &&
    material.preserveOriginal !== true &&
    Array.isArray(material.targetMaterialNames) &&
    material.targetMaterialNames.some((name) => typeof name === "string" && name.trim()) &&
    (material.roughness != null || material.metalness != null)
  );
}

function HotspotDetailPanel({ hotspot, onClose }) {
  const { t } = useTranslation("viewer");
  const title = hotspot.action?.title || hotspot.title || t("hotspot.fallbackTitle");
  const body = hotspot.action?.body || hotspot.description || "";
  const richBody = hotspot.action?.richBody || "";
  const media = hotspot.action?.media;
  const hasImage = media?.type === "image" && Boolean(media.url);

  return (
    <aside className="pv-hotspot-detail" aria-label={t("hotspot.ariaLabel")} aria-live="polite">
      <div className="pv-hotspot-detail__meta">{t("hotspot.meta")}</div>
      <button
        aria-label={t("hotspot.close")}
        className="pv-hotspot-detail__close"
        onClick={onClose}
        type="button"
      >
        x
      </button>
      {hasImage && <img alt={media.alt || ""} className="pv-hotspot-detail__media" src={media.url} />}
      <h2>{title}</h2>
      {richBody ? <RichBodyText text={richBody} /> : body && <p>{body}</p>}
    </aside>
  );
}

function IconButton({ children, disabled = false, label, onClick }) {
  return (
    <button aria-label={label} disabled={disabled} onClick={onClick} title={label} type="button">
      {children}
    </button>
  );
}

function normalizeVector3(value, fallback) {
  return Array.isArray(value) && value.length === 3 && value.every((entry) => Number.isFinite(Number(entry)))
    ? value.map(Number)
    : fallback;
}

function isSafeHttpUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}
