import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { PCFShadowMap, Vector3 } from "three";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls, GizmoHelper, GizmoViewport, useProgress } from "@react-three/drei";
import { useProductEditorStore } from "../../stores/useProductEditorStore";
import { EditorScene } from "./EditorScene";
import { HotspotPreviewCamera } from "./HotspotPreviewCamera";
import { IntroAnimController } from "../../canvas/IntroAnimController";
import { ORBIT_MAX_POLAR_ANGLE } from "../../canvas/orbitConstants";
import { resolveActiveVariant } from "../../canvas/variantMaterials";
import { SceneWarmupBridge } from "../../showroom-v2/SceneWarmupBridge";

function toVectorArray(vector) {
  return [vector.x, vector.y, vector.z].map((value) => Number(value.toFixed(4)));
}

function resolveZoomLimits(cameraConfig) {
  const minDistance = normalizePositiveNumber(cameraConfig?.minDistance, 0.5);
  const maxDistance = Math.max(
    minDistance + 0.1,
    normalizePositiveNumber(cameraConfig?.maxDistance, 50),
  );
  return { minDistance, maxDistance };
}

function normalizePositiveNumber(value, fallback) {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : fallback;
}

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

function CameraResetController() {
  const { controls } = useThree();
  const resetCounter = useProductEditorStore((s) => s._cameraResetCounter);

  useEffect(() => {
    if (!controls || resetCounter === 0) return;
    controls.reset();
  }, [resetCounter, controls]);

  return null;
}

function CameraHomeController({ lockTarget = false, resetKey, target = [0, 0.8, 0] }) {
  const { camera, controls } = useThree();
  const appliedKeyRef = useRef(null);
  const targetRef = useRef(new Vector3(...target));
  const deltaRef = useRef(new Vector3());

  useFrame(() => {
    targetRef.current.set(target[0], target[1], target[2]);
    if (appliedKeyRef.current === resetKey && !lockTarget) return;
    const lookTarget = targetRef.current;
    if (controls?.target) {
      if (lockTarget && controls.target.distanceToSquared(lookTarget) > 0.000001) {
        deltaRef.current.copy(lookTarget).sub(controls.target);
        camera.position.add(deltaRef.current);
      }
      controls.target.copy(lookTarget);
      controls.update?.();
    } else {
      camera.lookAt(lookTarget);
    }
    appliedKeyRef.current = resetKey;
  }, -2);

  return null;
}

function CanvasResourceBridge({ modelUrl, onProgress }) {
  const progress = useProgress();

  useEffect(() => {
    if (!modelUrl) return;
    onProgress?.({
      active: true,
      errors: [],
      item: "",
      loaded: 0,
      progress: 0,
      total: 1,
    });
  }, [modelUrl, onProgress]);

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

function resolveCanvasLoadingPhase({ combinedLoading, modelLoadPhase, modelUrl, readyModelUrl, resourceProgress }) {
  if (modelLoadPhase === "warming") return "warming";
  if (modelLoadPhase === "error") return "error";
  if (combinedLoading && (resourceProgress.active || resourceProgress.item || (resourceProgress.progress ?? 0) > 0)) {
    return "downloading";
  }
  if (modelUrl && readyModelUrl !== modelUrl) {
    return modelLoadPhase === "starting" ? "starting" : "preparing";
  }
  return modelLoadPhase || "preparing";
}

function combinedProgressIsDownloading(progress) {
  return Boolean(progress.active || progress.item || (Number.isFinite(progress.progress) && progress.progress > 0 && progress.progress < 100));
}

// Fixed camera height above orbit target — matches initial camera.y=2 with target.y=0.
// phi = acos(H/r) naturally gives: far → near eye level, close → from above.
// This replicates the reference's fixed-height orbit behavior.
// Replicates the reference demo's smooth zoom: targetR accumulates on wheel events,
// and the camera radius lerps toward it each frame (exponential decay, factor 0.08).
// OrbitControls applies zoom immediately — this replaces it with a smooth version.
const ZOOM_LERP = 0.08;
const ZOOM_SENSITIVITY = 0.0012; // radius changes ~12% per 100px deltaY

function SmoothZoomController({ focusActiveRef, introActiveRef, resetKey }) {
  const { camera, controls, gl } = useThree();
  const targetR = useRef(null);

  // A new hotspot-focus transition or a Reset View click invalidates whatever
  // radius the wheel had been accumulating — without this, once the blocked
  // frames above resume, the lerp immediately pulls the camera back toward
  // the stale pre-transition/pre-reset zoom level instead of holding the
  // position the transition/reset just produced.
  useEffect(() => {
    targetR.current = null;
  }, [resetKey]);

  useEffect(() => {
    function onWheel(e) {
      e.preventDefault();
      // Wheel zoom never fires OrbitControls' "start" event (that only
      // covers drag/touch), so without this the intro animation keeps
      // driving camera.position every frame and the user's scroll silently
      // accumulates in targetR until the intro finishes, then jumps.
      if (introActiveRef) introActiveRef.current = false;
      const r = camera.position.distanceTo(controls.target);
      if (targetR.current === null) targetR.current = r;
      // Clamp raw deltaY to avoid giant jumps on high-res touchpads
      const delta = Math.sign(e.deltaY) * Math.min(Math.abs(e.deltaY), 100);
      const next = targetR.current * (1 + delta * ZOOM_SENSITIVITY);
      targetR.current = Math.max(controls.minDistance ?? 0.5, Math.min(controls.maxDistance ?? 50, next));
    }
    gl.domElement.addEventListener("wheel", onWheel, { passive: false });
    return () => gl.domElement.removeEventListener("wheel", onWheel);
  }, [camera, controls, gl, introActiveRef]);

  // Priority 1: run after OrbitControls (priority 0) so rotation is already applied.
  // We then adjust only the radial component of camera position.
  useFrame(() => {
    // Blocked while the intro animation or a hotspot-focus transition is
    // driving the camera itself — otherwise this lerp fights that motion and
    // visibly bends/drifts the intended path (see HotspotPreviewCamera).
    if (introActiveRef?.current || focusActiveRef?.current) return;
    if (!controls) return;
    const minDistance = controls.minDistance ?? 0.5;
    const maxDistance = controls.maxDistance ?? 50;
    const actualR = camera.position.distanceTo(controls.target);
    if (targetR.current === null) { targetR.current = Math.max(minDistance, Math.min(maxDistance, actualR)); return; }
    targetR.current = Math.max(minDistance, Math.min(maxDistance, targetR.current));

    const lerpedR = actualR + (targetR.current - actualR) * ZOOM_LERP;
    if (Math.abs(lerpedR - actualR) < 0.0001) return;

    const dir = camera.position.clone().sub(controls.target).normalize();
    camera.position.copy(controls.target).addScaledVector(dir, lerpedR);
  }, 1);

  return null;
}

function CameraStateTracker({ focusActiveRef, introActiveRef }) {
  const { camera, controls } = useThree();
  const setCurrentCameraState = useProductEditorStore((s) => s.setCurrentCameraState);

  useEffect(() => {
    function syncCameraState() {
      // OrbitControls fires "change" on every programmatic camera.position
      // write too, not just user drag/zoom — so while the intro animation or
      // a hotspot-focus transition is driving the camera, this listener was
      // firing a Zustand setCurrentCameraState() write on every single
      // animation frame. That update is read by both this component and
      // SettingsPanel, so it forced two React re-renders per frame for the
      // whole ~1.5-2.5s animation — competing with the WebGL render loop for
      // main-thread time and reading as visible jitter/stutter. Skipping it
      // here is safe: currentCameraState only feeds the "Save focus from
      // current camera" button, which isn't shown during either animation.
      if (introActiveRef?.current || focusActiveRef?.current) return;
      setCurrentCameraState({
        position: toVectorArray(camera.position),
        target: controls?.target ? toVectorArray(controls.target) : [0, 0, 0],
      });
    }

    syncCameraState();
    controls?.addEventListener?.("change", syncCameraState);
    return () => controls?.removeEventListener?.("change", syncCameraState);
  }, [camera, controls, setCurrentCameraState, focusActiveRef, introActiveRef]);

  return null;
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
  const productMeta    = useProductEditorStore((s) => s.productMeta);
  const editorMode     = useProductEditorStore((s) => s.editorMode);
  const placementMode  = useProductEditorStore((s) => s.hotspotPlacementMode);
  const setHotspotPlacementMode = useProductEditorStore((s) => s.setHotspotPlacementMode);
  const selectedHotspotLocalId = useProductEditorStore((s) => s.selectedHotspotLocalId);
  const movingHotspotLocalId = useProductEditorStore((s) => s.movingHotspotLocalId);
  const stopMovingHotspot = useProductEditorStore((s) => s.stopMovingHotspot);
  const currentCameraState = useProductEditorStore((s) => s.currentCameraState);
  const setSelectedHotspotFocusFromCurrentCamera = useProductEditorStore((s) => s.setSelectedHotspotFocusFromCurrentCamera);
  const introConfig    = useProductEditorStore((s) => s.draftConfig.introConfig);
  const previewColorId = useProductEditorStore((s) => s.previewColorId);
  const previewMaterialId = useProductEditorStore((s) => s.previewMaterialId);
  const selectedMaterialTargetName = useProductEditorStore((s) => s.selectedMaterialTargetName);
  const modelMaterialOptions = useProductEditorStore((s) => s.modelMaterialOptions);
  const modelLoadState = useProductEditorStore((s) => s.modelLoadState);
  const completeModelLoad = useProductEditorStore((s) => s.completeModelLoad);
  const failModelLoad = useProductEditorStore((s) => s.failModelLoad);
  const setModelLoadState = useProductEditorStore((s) => s.setModelLoadState);
  const replayCounter  = useProductEditorStore((s) => s._introReplayCounter);
  const hotspotPreviewRequest = useProductEditorStore((s) => s.hotspotPreviewRequest);
  const cameraResetCounter = useProductEditorStore((s) => s._cameraResetCounter);
  const introActiveRef = useRef(false);
  const focusActiveRef = useRef(false);
  // Invalidates SmoothZoomController's accumulated wheel radius whenever a
  // new hotspot-focus preview starts or Reset View is clicked, so it doesn't
  // pull the camera back toward a now-stale zoom level (see SmoothZoomController).
  const zoomResetKey = `${hotspotPreviewRequest?.nonce ?? "none"}:${cameraResetCounter}`;
  const focusSaveTimerRef = useRef(null);
  const [modelLoadError, setModelLoadError] = useState(null);
  const [focusSaveState, setFocusSaveState] = useState("idle");
  const [resourceProgress, setResourceProgress] = useState({ active: true, errors: [], item: "", loaded: 0, progress: 0, total: 1 });
  const [readyModelUrl, setReadyModelUrl] = useState(null);
  const [modelFrame, setModelFrame] = useState(null);

  // draftConfig.modelUrl is set when a new asset is assigned in this session.
  // productMeta.modelUrl is the resolved URL from the initial load.
  const modelUrl = draftConfig.modelUrl ?? productMeta?.modelUrl ?? null;

  const isMovingHotspot = editorMode === "hotspot" && Boolean(movingHotspotLocalId);
  const isPlacingHotspot = editorMode === "hotspot" && (placementMode !== "idle" || isMovingHotspot);
  const selectedHotspot = (draftConfig.hotspots ?? []).find((hotspot) => (hotspot.localId ?? hotspot.id) === selectedHotspotLocalId);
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

  useEffect(() => {
    if (!modelUrl || modelLoadState.phase === "error" || modelLoadState.phase === "ready") return;
    if (combinedProgressIsDownloading(resourceProgress)) {
      setModelLoadState({
        modelUrl,
        phase: "downloading",
        progress: Number.isFinite(resourceProgress.progress) ? resourceProgress.progress : null,
      });
    }
  }, [modelLoadState.phase, modelUrl, resourceProgress, setModelLoadState]);

  const handleModelReady = useCallback((event) => {
    if (!event?.url || event.url !== modelUrl) return;
    setModelFrame(event.frame ?? null);
    completeModelLoad({ materialOptions: event.materialOptions, modelUrl: event.url });
  }, [completeModelLoad, modelUrl]);

  function handleModelError(error) {
    setModelLoadError(modelUrl);
    failModelLoad(modelUrl, error ?? t("productEditorCanvas.modelFileFailedToLoad"));
  }

  const viewMode = draftConfig.viewMode ?? "orbit";
  const isShowcase  = viewMode === "showcase";
  const activeVariant = resolveActiveVariant(draftConfig, previewColorId, previewMaterialId);
  const zoomLimits = resolveZoomLimits(draftConfig.cameraConfig);

  const showNoModel = !modelUrl;
  const showLoadError = modelUrl && modelLoadError === modelUrl;
  const loadingPercent = Math.round(resourceProgress.progress ?? 100);
  const combinedLoading = resourceProgress.active || (resourceProgress.progress ?? 100) < 100;
  const hasDeterminateProgress = combinedLoading && Number.isFinite(resourceProgress.progress) && resourceProgress.progress > 0;
  const loadingPhase = resolveCanvasLoadingPhase({
    combinedLoading,
    modelLoadPhase: modelLoadState.phase,
    modelUrl,
    readyModelUrl,
    resourceProgress,
  });
  const showAssetLoading = Boolean(
    modelUrl &&
    !showLoadError &&
    (combinedLoading || readyModelUrl !== modelUrl),
  );

  const handleSceneReady = useCallback(() => {
    if (!modelUrl) return;
    setReadyModelUrl(modelUrl);
    setModelLoadState({ modelUrl, phase: "ready", progress: 100, error: null });
  }, [modelUrl, setModelLoadState]);
  const modelTarget = modelFrame?.center ?? [0, 0.5, 0];
  const cameraHomeKey = `${modelUrl ?? "none"}:${viewMode}:${modelTarget.map((value) => Number(value).toFixed(3)).join(",")}`;
  const lockShowcaseTarget = isShowcase && editorMode !== "hotspot";

  return (
    <div className="pe-canvas-root">
      <div className={`pe-canvas-stage${isPlacingHotspot ? " is-placing" : ""}`}>
        <CanvasResourceBridge modelUrl={modelUrl} onProgress={setResourceProgress} />
        <Canvas
          camera={{ position: [0, 2, 5], fov: 45 }}
          shadows={{ type: PCFShadowMap }}
          gl={{ antialias: true, alpha: false }}
          dpr={[1, 2]}
        >
        <Suspense fallback={null}>
          <CameraController fov={draftConfig.cameraConfig?.fov} />
          <CameraHomeController lockTarget={lockShowcaseTarget} resetKey={cameraHomeKey} target={modelTarget} />
          <SceneWarmupBridge active={combinedLoading || !modelUrl || showLoadError} onReady={handleSceneReady} />
          <EditorScene
            activeColor={activeVariant.color}
            activeMaterial={activeVariant.material}
            draftConfig={draftConfig}
            modelUrl={modelUrl}
            onModelError={handleModelError}
            onModelReady={handleModelReady}
            selectedMaterialTargetName={selectedMaterialTargetName}
            viewMode={viewMode}
          />
          <HotspotPreviewCamera focusActiveRef={focusActiveRef} />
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
          />
          <SmoothZoomController introActiveRef={introActiveRef} focusActiveRef={focusActiveRef} resetKey={zoomResetKey} />
          <IntroAnimController
            config={introConfig}
            replayCounter={replayCounter}
            introActiveRef={introActiveRef}
          />
          <CameraResetController />
          <CameraStateTracker focusActiveRef={focusActiveRef} introActiveRef={introActiveRef} />
          <GizmoHelper alignment="bottom-right" margin={[60, 60]}>
            <GizmoViewport
              axisColors={["#f87171", "#4ade80", "#60a5fa"]}
              labelColor="white"
            />
          </GizmoHelper>
        </Suspense>
        </Canvas>
        {showAssetLoading && (
          <CanvasAssetLoadingOverlay
            errors={resourceProgress.errors}
            indeterminate={!hasDeterminateProgress || loadingPhase === "starting" || loadingPhase === "preparing" || loadingPhase === "warming"}
            item={resourceProgress.item}
            percent={loadingPercent}
            phase={loadingPhase}
          />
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
        <span>{showLoadError ? t("productEditorCanvas.modelError") : showAssetLoading ? t("productEditorCanvas.loadingModel") : modelUrl ? t("productEditorCanvas.modelReady") : t("productEditorCanvas.noModel")}</span>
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
          <p>{t("productEditorCanvas.modelFileNotFound")}</p>
        </div>
      )}
    </div>
  );
}
