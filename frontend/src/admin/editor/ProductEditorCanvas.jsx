import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Canvas, useThree } from "@react-three/fiber";
import { OrbitControls, GizmoHelper, GizmoViewport, useGLTF } from "@react-three/drei";
import { useProductEditorStore } from "../../stores/useProductEditorStore";
import { EditorScene } from "./EditorScene";
import { CameraMotionController } from "../../camera-motion/CameraMotionController";
import { normalizeFocus } from "../../canvas/hotspotSchema";
import { ORBIT_MAX_POLAR_ANGLE } from "../../canvas/orbitConstants";
import { RENDERER_EXPOSURE, SHADOW_MAP_TYPE } from "../../canvas/sceneRenderDefaults";
import { resolveActiveVariant } from "../../canvas/variantMaterials";
import { ScenePreparationCoordinator } from "../../scene-preparation/ScenePreparationCoordinator";
import { useProductSceneLifecycle } from "../../scene-preparation/useProductSceneLifecycle";
import { withRetryCacheBuster } from "../../scene-preparation/resourceRetryUrl";
import { resolveModelLoadErrorKey } from "../../scene-preparation/modelLoadError";
import { ProductPerformanceMonitor } from "../../quality/ProductPerformanceMonitor";
import { useProductQuality } from "../../quality/useProductQuality";
import { resolveZoomLimits } from "../../viewer/viewerConfig";
import { ExperienceCameraGuard } from "../../canvas/ExperienceCameraGuard";

function CameraController({ fov }) {
  const { camera } = useThree();
  useEffect(() => {
    const target = typeof fov === "number" && fov > 0 ? fov : 45;
    if (camera.fov !== target) {
      /* eslint-disable-next-line react-hooks/immutability */
      camera.fov = target;
      camera.updateProjectionMatrix();
    }
  }, [fov, camera]);
  return null;
}

function CanvasAssetLoadingOverlay({ errors, indeterminate = false, item, percent, phase }) {
  const { t } = useTranslation("editor");
  const pct = Math.max(0, Math.min(100, Math.round(percent ?? 0)));
  const label = {
    starting: t("productEditorCanvas.startingDownload"),
    downloading: t("productEditorCanvas.downloadingModel"),
    preparing: t("productEditorCanvas.preparingModel"),
    warming: t("productEditorCanvas.warmingCanvas"),
    error: t("productEditorCanvas.modelFailedToLoad"),
  }[phase] ?? t("productEditorCanvas.preparingModel");

  return (
    <div className="pe-canvas-asset-loading" role="status" aria-label={t("productEditorCanvas.loading3dModel")}>
      <div className="pe-canvas-loading-spinner" aria-hidden="true" />
      <div className="pe-canvas-loading-text">
        <strong>{label}</strong>
        <span>{indeterminate ? (item || t("productEditorCanvas.working")) : `${pct}%${item ? ` - ${item}` : ""}`}</span>
      </div>
      {indeterminate ? (
        <progress className="pe-canvas-loading-progress" aria-label={label} />
      ) : (
        <progress
          className="pe-canvas-loading-progress"
          max="100"
          value={pct}
          aria-valuenow={pct}
          aria-valuemin="0"
          aria-valuemax="100"
        />
      )}
      {errors?.length > 0 && (
        <small className="pe-canvas-loading-error">{t("productEditorCanvas.assetsFailedToLoad", { count: errors.length })}</small>
      )}
    </div>
  );
}

function shouldIgnoreHotspotFocusShortcut(event) {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return true;
  const target = event.target;
  const tag = target?.tagName?.toLowerCase?.();
  if (tag === "input" || tag === "textarea" || tag === "select") return true;
  if (target?.isContentEditable) return true;
  if (target?.closest?.('[contenteditable="true"], [role="dialog"], [aria-modal="true"], [role="menu"], [role="listbox"]')) return true;
  return Boolean(document.querySelector('[role="dialog"], [aria-modal="true"], [role="menu"], [role="listbox"]'));
}

export function ProductEditorCanvas() {
  const { t } = useTranslation("editor");
  const draftConfig    = useProductEditorStore((s) => s.draftConfig);
  const updateConfig = useProductEditorStore((s) => s.updateConfig);
  const setEditorMode = useProductEditorStore((s) => s.setEditorMode);
  const experienceTransformTool = useProductEditorStore((s) => s.experienceTransformTool);
  const setExperienceCameraSafetyStatus = useProductEditorStore((s) => s.setExperienceCameraSafetyStatus);
  const productMeta    = useProductEditorStore((s) => s.productMeta);
  const editorMode     = useProductEditorStore((s) => s.editorMode);
  const placementMode  = useProductEditorStore((s) => s.hotspotPlacementMode);
  const setHotspotPlacementMode = useProductEditorStore((s) => s.setHotspotPlacementMode);
  const selectedHotspotLocalId = useProductEditorStore((s) => s.selectedHotspotLocalId);
  const movingHotspotLocalId = useProductEditorStore((s) => s.movingHotspotLocalId);
  const stopMovingHotspot = useProductEditorStore((s) => s.stopMovingHotspot);
  const currentCameraState = useProductEditorStore((s) => s.currentCameraState);
  const setCurrentCameraState = useProductEditorStore((s) => s.setCurrentCameraState);
  const setSelectedHotspotFocusFromCurrentCamera = useProductEditorStore((s) => s.setSelectedHotspotFocusFromCurrentCamera);
  const introConfig    = useProductEditorStore((s) => s.draftConfig.introConfig);
  const previewColorId = useProductEditorStore((s) => s.previewColorId);
  const previewMaterialId = useProductEditorStore((s) => s.previewMaterialId);
  const selectedMaterialTargetName = useProductEditorStore((s) => s.selectedMaterialTargetName);
  const modelMaterialOptions = useProductEditorStore((s) => s.modelMaterialOptions);
  const setModelMaterialOptions = useProductEditorStore((s) => s.setModelMaterialOptions);
  const reportActiveModelStatus = useProductEditorStore((s) => s.reportActiveModelStatus);
  const replayCounter  = useProductEditorStore((s) => s._introReplayCounter);
  const hotspotPreviewRequest = useProductEditorStore((s) => s.hotspotPreviewRequest);
  const cameraResetCounter = useProductEditorStore((s) => s._cameraResetCounter);
  const focusSaveTimerRef = useRef(null);
  const [focusSaveState, setFocusSaveState] = useState("idle");
  const [transformDragging, setTransformDragging] = useState(false);
  const [roomCollisionRoot, setRoomCollisionRoot] = useState(null);
  const modelFrame = useProductEditorStore((s) => s.modelFrame);
  const setModelFrame = useProductEditorStore((s) => s.setModelFrame);
  const quality = useProductQuality(productMeta?.modelAsset?.metadata?.modelComplexity);

  // draftConfig.modelUrl is set when a new asset is assigned in this session.
  // productMeta.modelUrl is the resolved URL from the initial load.
  const modelUrl = draftConfig.modelUrl ?? productMeta?.modelUrl ?? null;

  const isMovingHotspot = editorMode === "hotspot" && Boolean(movingHotspotLocalId);
  const isPlacingHotspot = editorMode === "hotspot" && (placementMode !== "idle" || isMovingHotspot);
  const selectedHotspot = (draftConfig.hotspots ?? []).find((hotspot) => (hotspot.localId ?? hotspot.id) === selectedHotspotLocalId);
  const cameraFocusRequest = useMemo(() => {
    if (!hotspotPreviewRequest?.localId) return null;
    const hotspot = (draftConfig.hotspots ?? []).find((entry) => (entry.localId ?? entry.id) === hotspotPreviewRequest.localId);
    if (!hotspot) return null;
    const focus = normalizeFocus(hotspot.focus ?? {}, hotspot);
    if (focus.enabled === false) return null;
    return {
      id: `editor-focus:${hotspotPreviewRequest.nonce}`,
      cameraPosition: focus.cameraPosition,
      cameraTarget: focus.target,
      durationMs: focus.durationMs,
      transitionPreset: focus.transitionPreset,
      easingId: focus.easingId,
    };
  }, [draftConfig.hotspots, hotspotPreviewRequest]);
  const selectedHotspotFocusCustomized = selectedHotspot?.focus?.customized === true;
  const showHotspotFocusBar = editorMode === "hotspot" && Boolean(selectedHotspotLocalId) && !isPlacingHotspot;
  const canSaveHotspotFocus = Boolean(currentCameraState?.position);

  const handleSaveHotspotFocus = useCallback(() => {
    const saved = setSelectedHotspotFocusFromCurrentCamera();
    if (!saved) return false;
    if (focusSaveTimerRef.current) clearTimeout(focusSaveTimerRef.current);
    setFocusSaveState("saved");
    focusSaveTimerRef.current = setTimeout(() => {
      setFocusSaveState("idle");
      focusSaveTimerRef.current = null;
    }, 1400);
    return true;
  }, [setSelectedHotspotFocusFromCurrentCamera]);

  // While placing or moving, Esc cancels — a discoverable escape hatch so the
  // user is never stuck wondering why clicks keep re-anchoring hotspots.
  useEffect(() => {
    if (!isPlacingHotspot) return undefined;
    function onKeyDown(event) {
      if (event.key !== "Escape") return;
      if (isMovingHotspot) stopMovingHotspot();
      else setHotspotPlacementMode("idle");
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isPlacingHotspot, isMovingHotspot, setHotspotPlacementMode, stopMovingHotspot]);

  useEffect(() => {
    if (editorMode !== "hotspot" || !selectedHotspotLocalId) return undefined;
    function onKeyDown(event) {
      if (shouldIgnoreHotspotFocusShortcut(event)) return;
      if (event.key.toLowerCase() !== "s") return;
      if (!canSaveHotspotFocus) return;
      event.preventDefault();
      handleSaveHotspotFocus();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canSaveHotspotFocus, editorMode, handleSaveHotspotFocus, selectedHotspotLocalId]);

  useEffect(() => {
    return () => {
      if (focusSaveTimerRef.current) clearTimeout(focusSaveTimerRef.current);
    };
  }, []);

  const viewMode = draftConfig.viewMode ?? "orbit";
  const isShowcase  = viewMode === "showcase";
  const isExperience = viewMode === "experience";
  const activeVariant = resolveActiveVariant(draftConfig, previewColorId, previewMaterialId);
  const zoomLimits = resolveZoomLimits(draftConfig.cameraConfig, modelFrame);
  const environmentUrl = draftConfig.environmentConfig?.hdrPublicUrl ?? null;
  const roomUrl = isExperience ? draftConfig.experienceConfig?.roomUrl ?? null : null;

  // Asset identity only (A4): color/material selection reapplies overrides to
  // the clone already in the scene graph and must not spawn a new resource
  // generation or re-run renderer preparation.
  const sceneGeneration = `${modelUrl ?? "none"}:${environmentUrl ?? "studio"}:${roomUrl ?? "no-room"}`;
  const sceneManifest = useMemo(() => (modelUrl ? [
    { id: "model", required: true, canDegrade: false },
    ...(environmentUrl ? [{ id: "environment", required: true, canDegrade: true }] : []),
    ...(roomUrl ? [{ id: "room", required: true, canDegrade: false }] : []),
  ] : []), [environmentUrl, modelUrl, roomUrl]);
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

  const modelTimedOut = sceneState.resources.model === "timed_out";
  const environmentTimedOut = sceneState.resources.environment === "timed_out";
  const roomTimedOut = sceneState.resources.room === "timed_out";
  const modelRetryToken = sceneState.attempts.model ?? 0;
  const environmentRetryToken = sceneState.attempts.environment ?? 0;
  const roomRetryToken = sceneState.attempts.room ?? 0;
  // A retry must target a URL THREE.js's FileLoader has never seen before —
  // its own per-URL in-flight-request map has no public way to clear a
  // request that never settled (see resourceRetryUrl.js) — so a retry
  // fetches a cache-busted variant of the same asset instead of the bare URL.
  // (HDR's equivalent busting lives inside ProductEnvironment.jsx itself,
  // which already owns environmentRetryToken/environmentTimedOut.)
  const modelFetchUrl = withRetryCacheBuster(modelUrl, modelRetryToken);
  const roomFetchUrl = roomUrl ? withRetryCacheBuster(roomUrl, roomRetryToken) : null;

  const handleModelReady = useCallback((event) => {
    if (!event?.url || event.url !== modelFetchUrl) return;
    setModelFrame(event.frame ?? null);
    setModelMaterialOptions(event.materialOptions);
    reportActiveModelStatus({ modelUrl, status: "ready" });
    lifecycle.reportResourceReady("model");
  }, [lifecycle, modelFetchUrl, modelUrl, reportActiveModelStatus, setModelFrame, setModelMaterialOptions]);

  const handleModelError = useCallback((error) => {
    reportActiveModelStatus({ modelUrl, status: "failed" });
    lifecycle.reportResourceFailed("model", error?.message ?? "MODEL_LOAD");
  }, [lifecycle, modelUrl, reportActiveModelStatus]);

  const handleRetryModel = useCallback(() => {
    // Best-effort: also clear drei's own cache entry for the bare URL, so a
    // future attempt 0 (e.g. after remounting on this same broken product)
    // does not immediately reuse it. The cache-busted fetch URL above is
    // what actually makes *this* retry work — THREE.FileLoader's internal
    // in-flight map has no public clear API, so a same-URL retry alone
    // would still queue onto the original stuck request regardless.
    if (modelUrl) useGLTF.clear?.(modelUrl);
    reportActiveModelStatus({ modelUrl, status: "loading" });
    lifecycle.retryResource("model");
  }, [lifecycle, modelUrl, reportActiveModelStatus]);

  const handleEnvironmentReady = useCallback(() => {
    lifecycle.reportResourceReady("environment");
  }, [lifecycle]);
  const handleEnvironmentError = useCallback(() => {
    lifecycle.reportResourceFailed("environment", "HDR_LOAD");
  }, [lifecycle]);
  const handleRoomReady = useCallback((url) => {
    if (url === roomFetchUrl) lifecycle.reportResourceReady("room");
  }, [lifecycle, roomFetchUrl]);
  const handleRoomError = useCallback((error) => {
    lifecycle.reportResourceFailed("room", error?.message ?? "ROOM_LOAD");
  }, [lifecycle]);
  const handleRetryRoom = useCallback(() => {
    if (roomUrl) useGLTF.clear?.(roomUrl);
    lifecycle.retryResource("room");
  }, [lifecycle, roomUrl]);
  const handleTransformCommit = useCallback((productTransform) => {
    updateConfig({ experienceConfig: { ...draftConfig.experienceConfig, productTransform } });
  }, [draftConfig.experienceConfig, updateConfig]);

  const showNoModel = !modelUrl;
  const showLoadError = modelUrl && ["failed", "timed_out"].includes(sceneState.resources.model);
  const roomLoadError = Boolean(roomUrl) && ["failed", "timed_out"].includes(sceneState.resources.room);
  const modelLoadErrorKey = resolveModelLoadErrorKey(sceneState.result);
  const loadingPhase = ["assembled", "preparing"].includes(sceneState.status)
    ? "warming"
    : sceneState.status === "failed"
      ? "error"
      : "preparing";
  const showAssetLoading = Boolean(
    modelUrl &&
    !showLoadError &&
    !["ready", "degraded", "failed"].includes(sceneState.status),
  );
  const modelTarget = modelFrame?.center ?? [0, 0.5, 0];
  const cameraHomeKey = `${modelUrl ?? "none"}:${viewMode}:${modelTarget.map((value) => Number(value).toFixed(3)).join(",")}`;
  const cameraHomePose = {
    position: draftConfig.cameraConfig?.position ?? [0, 2, 5],
    target: draftConfig.cameraConfig?.target ?? modelTarget,
  };

  return (
    <div className="pe-canvas-root">
      <div className={`pe-canvas-stage${isPlacingHotspot ? " is-placing" : ""}`}>
        <Canvas
          camera={{ position: [0, 2, 5], fov: 45 }}
          shadows={quality.profile.shadowEnabled ? { type: SHADOW_MAP_TYPE } : false}
          gl={{ antialias: true, alpha: false, toneMappingExposure: RENDERER_EXPOSURE }}
          dpr={[1, quality.profile.dpr]}
        >
        <CameraController fov={draftConfig.cameraConfig?.fov} />
        {modelUrl && (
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
        <EditorScene
          activeColor={activeVariant.color}
          activeMaterial={activeVariant.material}
          draftConfig={draftConfig}
          environmentRetryToken={environmentRetryToken}
          environmentTimedOut={environmentTimedOut}
          modelRetryToken={modelRetryToken}
          modelTimedOut={modelTimedOut}
          modelUrl={modelFetchUrl}
          roomRetryToken={roomRetryToken}
          roomTimedOut={roomTimedOut}
          lightingTarget={modelTarget}
          onEnvironmentError={handleEnvironmentError}
          onEnvironmentReady={handleEnvironmentReady}
          onModelError={handleModelError}
          onModelReady={handleModelReady}
          onRoomError={handleRoomError}
          onRoomCollisionRoot={setRoomCollisionRoot}
          roomCollisionRoot={roomCollisionRoot}
          onRoomReady={handleRoomReady}
          onTransformCommit={handleTransformCommit}
          onTransformDragging={setTransformDragging}
          selectedMaterialTargetName={selectedMaterialTargetName}
          qualityProfile={quality.profile}
          transformTool={experienceTransformTool}
          viewMode={viewMode}
        />
        <OrbitControls
          makeDefault
          minDistance={zoomLimits.minDistance}
          maxDistance={zoomLimits.maxDistance}
          enableDamping
          dampingFactor={0.15}
          rotateSpeed={0.8}
          minPolarAngle={isShowcase ? 0 : undefined}
          maxPolarAngle={isShowcase ? Math.PI : ORBIT_MAX_POLAR_ANGLE}
          enablePan={!isShowcase}
          enableZoom={false}
          enabled={!transformDragging}
        />
        <CameraMotionController
          focusRequest={cameraFocusRequest}
          homeKey={cameraHomeKey}
          homePose={cameraHomePose}
          introConfig={introConfig}
          introRequestKey={`${cameraHomeKey}:${replayCounter}`}
          onCommit={setCurrentCameraState}
          resetKey={cameraResetCounter}
        />
        <ExperienceCameraGuard
          enabled={isExperience && !roomLoadError}
          onAnalysis={setExperienceCameraSafetyStatus}
          productFrame={modelFrame}
          qualityProfile={quality.profile}
          roomRoot={roomCollisionRoot}
          safety={draftConfig.experienceConfig?.cameraSafety}
        />
        <GizmoHelper alignment="bottom-right" margin={[60, 60]}>
          <GizmoViewport
            axisColors={["#f87171", "#4ade80", "#60a5fa"]}
            labelColor="white"
          />
        </GizmoHelper>
        </Canvas>
        {showAssetLoading && (
          <CanvasAssetLoadingOverlay
            errors={sceneState.status === "failed" ? [sceneState.result ?? "failed"] : []}
            indeterminate
            item=""
            percent={0}
            phase={loadingPhase}
          />
        )}
        {roomLoadError && (
          <div className="pe-canvas-room-error" role="alert">
            <span>{t("productEditorCanvas.roomLoadError")}</span>
            <button type="button" onClick={handleRetryRoom}>{t("retry")}</button>
            <button type="button" onClick={() => setEditorMode("settings")}>{t("productEditorCanvas.replaceRoom")}</button>
          </div>
        )}
        {isPlacingHotspot && (
          <div className="pe-canvas-placement-hint" role="status">
            <strong>
              {isMovingHotspot
                ? t("hotspotPanel.clickModelToMove")
                : placementMode === "surface"
                  ? t("hotspotPanel.clickModelToCreate")
                  : t("hotspotPanel.clickFloorToCreate")}
            </strong>
            <span>{t("hotspotPanel.escToCancel")}</span>
          </div>
        )}
        {showHotspotFocusBar && (
          <div className="pe-canvas-focus-bar" role="status">
            <kbd aria-hidden="true">S</kbd>
            <span>
              {focusSaveState === "saved"
                ? t("hotspotPanel.focusSaved")
                : selectedHotspotFocusCustomized
                  ? t("hotspotPanel.updateFocusFromCamera")
                  : t("hotspotPanel.saveFocusFromCamera")}
            </span>
            <button type="button" disabled={!canSaveHotspotFocus} onClick={handleSaveHotspotFocus}>
              {t("hotspotPanel.saveFocusButton")}
            </button>
          </div>
        )}
      </div>
      <div className="pe-canvas-statusbar" role="status" aria-label={t("productEditorCanvas.canvasStatus")}>
        <span>{viewMode}</span>
        <span>
          {showLoadError
            ? t("productEditorCanvas.modelError")
            : showAssetLoading
              ? t("productEditorCanvas.loadingModel")
              : modelUrl
                ? sceneState.status === "degraded" ? t("productEditorCanvas.modelDegraded") : t("productEditorCanvas.modelReady")
                : t("productEditorCanvas.noModel")}
        </span>
        {environmentTimedOut && (
          <span className="pe-canvas-status-degraded" role="status">{t("productEditorCanvas.environmentDegraded")}</span>
        )}
        {roomLoadError && <span className="pe-canvas-status-degraded">{t("productEditorCanvas.roomLoadError")}</span>}
        <span>{t("productEditorCanvas.materialTargets", { count: modelMaterialOptions.length })}</span>
        <span>{t("productEditorCanvas.colorsCount", { count: draftConfig.colors?.length ?? 0 })}</span>
        <span>{t("productEditorCanvas.materialsCount", { count: draftConfig.materials?.length ?? 0 })}</span>
        <span>{t("productEditorCanvas.hotspotsCount", { count: draftConfig.hotspots?.length ?? 0 })}</span>
        <span>{t("productEditorCanvas.tourStepsCount", { count: draftConfig.tour?.steps?.length ?? 0 })}</span>
      </div>
      {showNoModel && (
        <div className="pe-canvas-no-model">
          <p>{t("productEditorCanvas.noModelAssigned")}</p>
        </div>
      )}
      {showLoadError && (
        <div className="pe-canvas-no-model">
          <p>{t(`productEditorCanvas.${modelLoadErrorKey}`)}</p>
          <button type="button" className="pe-canvas-retry-btn" onClick={handleRetryModel}>
            {t("productEditorCanvas.retryModelLoad")}
          </button>
        </div>
      )}
    </div>
  );
}
