import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { PointerLockControls, useEnvironment, useGLTF, useProgress, useTexture } from "@react-three/drei";
import { Component, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Maximize2, Navigation, Package, Share2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Vector2, Vector3, WebGLRenderer } from "three";
import "../showroomV2.css";
import { fetchPublishedShowroom } from "../../public/publicApi";
import { PUBLIC_DOCUMENT_TITLE_KEYS } from "../../public/publicDocumentTitles.js";
import { accountLibraryApi } from "../../account/accountLibraryApi.js";
import { recordShowroom3dEvent } from "../../monitoring.js";
import { useDocumentTitle } from "../../metadata/documentTitle.js";
import { useShowroomV2ViewerStore } from "../../stores/showroomV2ViewerStore";
import { SHADOW_MAP_TYPE, SHOWROOM_VIEWER_FOV } from "../../canvas/sceneRenderDefaults";
import { useShowroomQuality } from "../../quality/useShowroomQuality";
import { useShowroomSceneLifecycle } from "../../quality/useShowroomSceneLifecycle.js";
import { createRendererQualityGovernor, updateRendererQualityGovernor } from "../../quality/showroomRuntimeQuality.js";
import {
  isShowroomAdaptiveQualityEligible,
  readShowroomQualityPreference,
  resolveShowroomAssetQuality,
  SHOWROOM_QUALITY_PREFERENCES,
  writeShowroomQualityPreference,
} from "../../quality/showroomAdaptiveQuality.js";
import { isViewerProductPlacement } from "../viewerInteractionPolicy";
import { createViewerPointerIntentTracker, productPointerTarget } from "../viewerPointerIntent";
import { resolveShowroomLightingRuntime } from "../showroomLightingRuntime";
import { clampPositionToMovementBounds, getEyeHeight, getLookSensitivity, getSpawnPoint, getWalkSpeed, yawDegreesToDirection } from "../roomGeometry";
import { createActiveRenderSample, uniqueVisibleModelUrls, updateActiveRenderSample } from "../scenePerformance";
import { shouldActivateViewerTarget } from "../viewerKeyboardInteraction";
import { withRetryCacheBuster } from "../../scene-preparation/resourceRetryUrl.js";
import { readProductPlacementId, updateProductPlacementUrl } from "../viewerUrlState";
import { SceneWarmupBridge } from "../SceneWarmupBridge";
import { ShowroomV2Scene } from "../ShowroomV2Scene";
import { ShowroomPostProcessing } from "../ShowroomPostProcessing";
import { resolveShowroomPostProcessing } from "../showroomPostProcessingPolicy.js";
import { resolvePostProcessingPreparation } from "../showroomPostProcessingReadiness.js";
import { ShowroomProductListDialog } from "./ShowroomProductListDialog";
import { ShowroomViewerFallback } from "./ShowroomViewerFallback";
import { WaypointNavigation } from "./WaypointNavigation";
import { resolveShowroomViewerFallbackReason } from "./showroomViewerAvailability";
import { buildShowroomStreamingPlan } from "./showroomStreamingScheduler.js";
import { useShowroomStreaming } from "./useShowroomStreaming.js";
import { ViewerStreamingBridge } from "./ViewerStreamingBridge.jsx";
import { createViewerSpatialIndex, queryViewerSpatialIndex } from "./viewerSpatialIndex.js";
import {
  canCreateViewerWebGlContext,
  classifyViewerCanvasFailure,
  resolveViewerCanvasFailureReason,
} from "./viewerCanvasFailure.js";

const ADAPTIVE_QUALITY_ROLLOUT_ENABLED = import.meta.env.VITE_ADAPTIVE_SHOWROOM_QUALITY_ENABLED === "true";
const SHOWROOM_STREAMING_ROLLOUT_ENABLED = import.meta.env.VITE_SHOWROOM_STREAMING_ENABLED === "true";
const ProductModalOverlay = lazy(() => import("./ProductModalOverlay").then(({ ProductModalOverlay: Component }) => ({ default: Component })));

function sceneResourceSignature(urls) {
  let hash = 2166136261;
  for (const character of urls.join("\0")) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16);
}

// Rendered outside <Canvas> so useProgress()'s Zustand updates don't fire
// synchronously inside R3F's fiber tree (same reasoning as the admin
// editor's CanvasResourceBridge — useProgress is a global store).
function ViewerResourceBridge({ onProgress }) {
  const progress = useProgress();
  useEffect(() => {
    onProgress?.({
      active: Boolean(progress.active),
      item: progress.item ?? "",
      loaded: progress.loaded ?? 0,
      progress: progress.progress ?? 100,
      total: progress.total ?? 0,
    });
  }, [onProgress, progress.active, progress.item, progress.loaded, progress.progress, progress.total]);
  return null;
}

class ViewerCanvasErrorBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error, errorInfo) {
    this.props.onFailure?.(
      resolveViewerCanvasFailureReason(error),
      classifyViewerCanvasFailure(error, errorInfo),
    );
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

function RendererQualityGovernor({ active, initialTier, onDowngrade }) {
  const frameSampleRef = useRef(createActiveRenderSample());
  const governorRef = useRef(createRendererQualityGovernor(initialTier));

  useFrame((state) => {
    if (!active) {
      frameSampleRef.current = createActiveRenderSample();
      return;
    }
    const result = updateActiveRenderSample(frameSampleRef.current, state.clock.elapsedTime * 1000);
    frameSampleRef.current = result.sample;
    if (!result.metrics) return;
    const previous = governorRef.current;
    const next = updateRendererQualityGovernor(previous, { ...result.metrics, active: true });
    governorRef.current = next;
    if (next.tier !== previous.tier) onDowngrade?.(next.tier, next.reason, result.metrics);
  });
  return null;
}

function ViewerRendererMetrics({ active, tier }) {
  const lastReportedAt = useRef(Number.NEGATIVE_INFINITY);

  useFrame((state) => {
    if (!active || state.clock.elapsedTime * 1000 - lastReportedAt.current < 5_000) return;
    lastReportedAt.current = state.clock.elapsedTime * 1000;
    const memory = state.gl.info?.memory;
    for (const metric of ["geometries", "textures"]) {
      const value = Number(memory?.[metric]);
      if (Number.isFinite(value)) {
        recordShowroom3dEvent("showroom3d.renderer_memory", { metric, tier }, value);
      }
    }
  });
  return null;
}

function isGuidedWaypointsMode(showroom) {
  return showroom?.roomConfig?.navigation?.mode === "guided_waypoints";
}

function eyeLevelPose(basePosition, direction, eyeHeight) {
  const position = [basePosition[0], basePosition[1] + eyeHeight, basePosition[2]];
  return { position, target: [position[0] + direction[0], position[1] + direction[1], position[2] + direction[2]] };
}

function useMovementKeys(enabled) {
  const keys = useRef({ forward: false, backward: false, left: false, right: false });
  useEffect(() => {
    if (!enabled) return;
    function setKey(event, value) {
      if (event.code === "KeyW") keys.current.forward = value;
      if (event.code === "KeyS") keys.current.backward = value;
      if (event.code === "KeyA") keys.current.left = value;
      if (event.code === "KeyD") keys.current.right = value;
    }
    const down = (event) => setKey(event, true);
    const up = (event) => setKey(event, false);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, [enabled]);
  return keys;
}

function FpsMovement({ showroom, enabled }) {
  const { camera } = useThree();
  const keys = useMovementKeys(enabled);
  const dir = useRef(new Vector3());
  const side = useRef(new Vector3());
  const up = useRef(new Vector3(0, 1, 0));
  const move = useRef(new Vector3());

  useEffect(() => {
    const spawn = getSpawnPoint(showroom?.roomConfig);
    const eyeHeight = getEyeHeight(showroom?.roomConfig);
    const position = [spawn.position[0], spawn.position[1] + eyeHeight, spawn.position[2]];
    const target = [
      position[0] + spawn.direction[0],
      position[1] + spawn.direction[1],
      position[2] + spawn.direction[2],
    ];
    camera.position.set(position[0], position[1], position[2]);
    camera.lookAt(target[0], target[1], target[2]);
  }, [camera, showroom]);

  useFrame((_, delta) => {
    const k = keys.current;
    if (!enabled || (!k.forward && !k.backward && !k.left && !k.right)) return;
    camera.getWorldDirection(dir.current);
    dir.current.y = 0;
    dir.current.normalize();
    side.current.crossVectors(dir.current, up.current).normalize();
    move.current.set(0, 0, 0);
    if (k.forward) move.current.add(dir.current);
    if (k.backward) move.current.sub(dir.current);
    if (k.left) move.current.sub(side.current);
    if (k.right) move.current.add(side.current);
    if (move.current.lengthSq() === 0) return;
    move.current.normalize().multiplyScalar(getWalkSpeed(showroom?.roomConfig) * delta);
    const nextX = camera.position.x + move.current.x;
    const nextZ = camera.position.z + move.current.z;
    const clamped = clampPositionToMovementBounds(
      nextX,
      nextZ,
      showroom?.spaceType,
      showroom?.roomConfig,
      showroom?.roomConfig?.collisionDefault !== false,
    );
    camera.position.set(clamped.x, camera.position.y, clamped.z);
  });
  return null;
}

function CenterRaycaster({ enabled, spatialIndex, targetsByPlacementRef }) {
  const { raycaster, camera } = useThree();
  const center = useMemo(() => new Vector2(0, 0), []);
  const lastTargetKey = useRef("none");
  const lastSample = useRef({ at: Number.NEGATIVE_INFINITY, direction: new Vector3(), position: new Vector3() });
  const lastTelemetryAt = useRef(Number.NEGATIVE_INFINITY);
  const direction = useRef(new Vector3());

  useEffect(() => {
    if (enabled || lastTargetKey.current === "none") return;
    lastTargetKey.current = "none";
    useShowroomV2ViewerStore.getState().clearHover();
  }, [enabled]);

  useFrame((state) => {
    if (!enabled) return;
    const now = state.clock.elapsedTime * 1000;
    if (now - lastSample.current.at < (1000 / 15)) return;
    camera.getWorldDirection(direction.current);
    const moved = camera.position.distanceToSquared(lastSample.current.position) >= 0.01;
    const turned = direction.current.dot(lastSample.current.direction) < 0.999;
    if (lastSample.current.at !== Number.NEGATIVE_INFINITY && !moved && !turned) return;
    lastSample.current = { at: now, position: camera.position.clone(), direction: direction.current.clone() };
    const candidateIds = queryViewerSpatialIndex(spatialIndex, camera.position.toArray(), 12);
    const targets = candidateIds.flatMap((id) => {
      const target = targetsByPlacementRef.current.get(id);
      return target ? [target] : [];
    });
    raycaster.setFromCamera(center, camera);
    const startedAt = performance.now();
    const hits = raycaster.intersectObjects(targets, false);
    if (now - lastTelemetryAt.current >= 5_000) {
      lastTelemetryAt.current = now;
      const bucket = targets.length === 0 ? "0" : targets.length <= 8 ? "1_8" : targets.length <= 32 ? "9_32" : "33_plus";
      recordShowroom3dEvent("showroom3d.raycast", { bucket, result: "sampled" }, performance.now() - startedAt);
    }
    const targetHit = hits.find((candidate) => candidate.object.userData?.placementHitProxy);
    const placementId = targetHit?.distance <= 12 ? targetHit.object.userData.placementId : null;
    const inRange = Boolean(placementId && targetHit.distance <= 8);
    const targetKey = placementId ? `${placementId}:${inRange ? "near" : "far"}` : "none";
    if (targetKey !== lastTargetKey.current) {
      lastTargetKey.current = targetKey;
      useShowroomV2ViewerStore.getState().setAimedPlacement(placementId, inRange);
    }
  });
  return null;
}

// A visitor closing the product modal gets their real cursor back at
// whatever screen position it was at when they originally clicked the
// placement — almost always still resting right on top of that same mesh.
// ShowroomV2Scene's placement onClick is a raw R3F pointer event, wired
// straight to openProductModal, completely independent of `locked` (unlike
// the crosshair-based clickViewer path below, which already gates on
// `locked` and therefore can't fire until a relock has actually completed).
// So the very click meant to "resume exploring" (re-acquire pointer lock)
// can also land on that mesh and reopen the same modal instantly, forever.
// needsRelockPrompt (closeProductModal in the store) exists exactly for
// this: the first placement click after a close is swallowed here instead
// of reopening the modal. Guided-waypoints showrooms don't use pointer lock
// at all, so there's no such race there — skip the guard for them so a
// visitor never has to double-click a product after the first one closes.
function openPlacementModal(placementId, guided, onOpen) {
  const store = useShowroomV2ViewerStore.getState();
  if (!guided && store.needsRelockPrompt) {
    store.setRelockPrompt(false);
    return;
  }
  if (onOpen) onOpen(placementId);
  else store.openProductModal(placementId);
}

function ViewerScene({ allowShadows, entered, interactionPaused, onEnvironmentError, onEnvironmentLoad, onModelError, onModelLoad, onOpenProduct, pointerIntent, showroom, placements, locked, setLocked, shadowMapSize }) {
  const activePlacementId = useShowroomV2ViewerStore((state) => state.activePlacementId);
  const hoveredPlacementId = useShowroomV2ViewerStore((state) => state.hoveredPlacementId);
  const guided = isGuidedWaypointsMode(showroom);
  const raycastTargetsByPlacementRef = useRef(new Map());
  const interactivePlacementIds = useMemo(
    () => new Set(placements.filter(isViewerProductPlacement).map((placement) => placement.id)),
    [placements],
  );
  const spatialIndex = useMemo(() => createViewerSpatialIndex(placements), [placements]);
  const handlePlacementObjectRef = useCallback((placementId, object) => {
    const targetsByPlacement = raycastTargetsByPlacementRef.current;
    const target = interactivePlacementIds.has(placementId)
      ? object?.getObjectByName(`placement-hit-${placementId}`)
      : null;
    if (target) targetsByPlacement.set(placementId, target);
    else targetsByPlacement.delete(placementId);
  }, [interactivePlacementIds]);
  return (
    <>
      {guided ? (
        <WaypointNavigation pointerIntent={pointerIntent} showroom={showroom} navigation={showroom?.roomConfig?.navigation} />
      ) : (
        <>
          {!activePlacementId && !interactionPaused && (
            <PointerLockControls
              pointerSpeed={getLookSensitivity(showroom?.roomConfig)}
              // Without a selector, drei's own click-to-lock listener binds
              // to `document` (see PointerLockControls.js), so ANY click
              // anywhere on the page engages free-look — including a
              // misclick on the entry gate's backdrop, before "Enter
              // showroom" was ever pressed and while entered is still false
              // (so the CTA never hides even though the visitor is now
              // walking around). Scope it to just the CTA until entered;
              // afterwards the gate is gone, so document-wide is exactly
              // what lets a visitor click anywhere to resume exploring.
              selector={entered ? undefined : ".v2-entry-cta"}
              onLock={() => {
                setLocked(true);
                // Regaining the lock is the normal signal that the visitor
                // has resumed exploring — clear the guard here rather than
                // only inside openPlacementModal, so a relock click that
                // lands on empty space (not a placement) doesn't leave the
                // very next, unrelated product click swallowed too.
                useShowroomV2ViewerStore.getState().setRelockPrompt(false);
              }}
              onUnlock={() => {
                setLocked(false);
                const store = useShowroomV2ViewerStore.getState();
                store.clearHover();
                if (entered && !store.activePlacementId) store.setRelockPrompt(true);
              }}
            />
          )}
          <FpsMovement showroom={showroom} enabled={locked && !activePlacementId && !interactionPaused} />
          <CenterRaycaster spatialIndex={spatialIndex} targetsByPlacementRef={raycastTargetsByPlacementRef} enabled={locked && !activePlacementId && !interactionPaused} />
        </>
      )}
      <ShowroomV2Scene
        allowShadows={allowShadows}
        showroom={showroom}
        placements={placements}
        hoveredPlacementId={hoveredPlacementId}
        onPlacementClick={(placementId) => {
          if (pointerIntent.consumeActivation(productPointerTarget(placementId))) {
            openPlacementModal(placementId, guided, onOpenProduct);
          }
        }}
        onPlacementPointerDown={(placementId, event) => {
          pointerIntent.setDownTarget(event.pointerId, productPointerTarget(placementId));
        }}
        onPlacementHover={useShowroomV2ViewerStore.getState().setHoveredPlacement}
        onPlacementModelLoad={onModelLoad}
        onPlacementModelError={onModelError}
        onEnvironmentLoad={onEnvironmentLoad}
        onEnvironmentError={onEnvironmentError}
        onPlacementObjectRef={handlePlacementObjectRef}
        shadowMapSize={shadowMapSize}
      />
    </>
  );
}

export function ShowroomV2Viewer({ slugOrId, previewToken }) {
  const { t } = useTranslation("viewer");
  const { t: tPublic } = useTranslation("public");
  const [qualityPreference, setQualityPreference] = useState(() => readShowroomQualityPreference());
  const [qualitySelection, setQualitySelection] = useState(null);
  const [rendererTier, setRendererTier] = useState(null);
  const [rendererFailure, setRendererFailure] = useState(null);
  const [rendererFailureDiagnostic, setRendererFailureDiagnostic] = useState(null);
  const [sceneAttempt, setSceneAttempt] = useState(0);
  const [sceneMounted, setSceneMounted] = useState(true);
  // Establish capability before the first Canvas commit.  A state initializer
  // keeps this out of an effect (where synchronously switching to Lite mode
  // would cause a cascading render) and prevents Canvas from mounting at all
  // on devices without a usable WebGL context.
  const [webglAvailability, setWebglAvailability] = useState(() => (
    canCreateViewerWebGlContext() ? "available" : "unavailable"
  ));
  const handleRendererFailure = useCallback((reason, diagnostic = null) => {
    if (diagnostic) setRendererFailureDiagnostic(diagnostic);
    setRendererFailure((current) => current ?? reason);
  }, []);
  const quality = useShowroomQuality({ runtimeTier: rendererTier });
  const viewerFallbackReason = resolveShowroomViewerFallbackReason({
    rendererFailure,
  });
  const [loadState, setLoadState] = useState({ loading: true, error: null });
  const [locked, setLocked] = useState(false);
  const [entered, setEntered] = useState(false);
  const [productListOpen, setProductListOpen] = useState(false);
  const [resourceProgress, setResourceProgress] = useState({ active: false, item: "", loaded: 0, progress: 100, total: 0 });
  const [loadedModelUrls, setLoadedModelUrls] = useState([]);
  const [streamFocus, setStreamFocus] = useState(null);
  const [preparedPostProcessingGeneration, setPreparedPostProcessingGeneration] = useState(null);
  const [failedPostProcessingGeneration, setFailedPostProcessingGeneration] = useState(null);
  const [pointerIntent] = useState(() => createViewerPointerIntentTracker());
  // Only ever latched true by SceneWarmupBridge once it finishes warming up
  // the GPU (shader compile / texture upload / shadow maps) for a load cycle
  // that has already completed — never reset directly. Combined with the live
  // combinedLoading value below to derive the actual "safe to reveal" state.
  const [warmedUp, setWarmedUp] = useState(false);
  const recentViewRecordedRef = useRef(false);
  const deepLinkAppliedRef = useRef(false);
  const modalHistoryEntryRef = useRef(false);
  const resumeButtonRef = useRef(null);
  const viewerShellRef = useRef(null);
  const init = useShowroomV2ViewerStore((state) => state.init);
  const showroom = useShowroomV2ViewerStore((state) => state.showroom);
  const pageTitle = loadState.loading
    ? tPublic(`documentTitles.${PUBLIC_DOCUMENT_TITLE_KEYS.visitShowroom}`)
    : loadState.error || !showroom
      ? tPublic(`documentTitles.${PUBLIC_DOCUMENT_TITLE_KEYS.showroomNotFound}`)
      : tPublic(`documentTitles.${PUBLIC_DOCUMENT_TITLE_KEYS.visitShowroomNamed}`, { name: showroom.name });
  useDocumentTitle({ pageTitle });
  const lightingRuntime = useMemo(
    () => resolveShowroomLightingRuntime(showroom?.lightingConfig),
    [showroom?.lightingConfig],
  );
  // R3F treats these as renderer/camera configuration. Resource progress and
  // lifecycle updates occur while a placement loads, so inline object literals
  // here reconfigured the Canvas on every update and could tear down the
  // public renderer. Keep the structural inputs stable, as the editor does.
  const viewerCanvasCamera = useMemo(
    () => ({ fov: SHOWROOM_VIEWER_FOV, near: 0.1, far: 200 }),
    [],
  );
  const viewerCanvasDpr = useMemo(() => [1, quality.dpr], [quality.dpr]);
  const viewerCanvasGl = useMemo(() => {
    const rendererOptions = {
      antialias: quality.tier !== "constrained",
      alpha: false,
      stencil: false,
      toneMappingExposure: lightingRuntime.exposure,
    };
    return (defaults) => {
      try {
        return new WebGLRenderer({ ...defaults, ...rendererOptions });
      } catch (error) {
        handleRendererFailure(
          resolveViewerCanvasFailureReason(error),
          classifyViewerCanvasFailure(error),
        );
        // R3F configures Canvas asynchronously. Leaving this promise pending
        // gives the state update above time to replace Canvas with Lite mode
        // instead of leaking a rejected configure() promise to the browser.
        return new Promise(() => {});
      }
    };
  }, [handleRendererFailure, lightingRuntime.exposure, quality.tier]);
  const viewerCanvasShadows = useMemo(
    () => (lightingRuntime.shadowsEnabled && quality.shadowEnabled ? { type: SHADOW_MAP_TYPE } : false),
    [lightingRuntime.shadowsEnabled, quality.shadowEnabled],
  );

  const placements = useShowroomV2ViewerStore((state) => state.placements);
  const hoveredPlacementId = useShowroomV2ViewerStore((state) => state.hoveredPlacementId);
  const distantPlacementId = useShowroomV2ViewerStore((state) => state.distantPlacementId);
  const hoveredWaypoint = useShowroomV2ViewerStore((state) => state.hoveredWaypoint);
  const needsRelockPrompt = useShowroomV2ViewerStore((state) => state.needsRelockPrompt);
  const hasDraggedLook = useShowroomV2ViewerStore((state) => state.hasDraggedLook);
  const activePlacementId = useShowroomV2ViewerStore((state) => state.activePlacementId);
  const closeProductModal = useShowroomV2ViewerStore((state) => state.closeProductModal);

  const hovered = placements.find((placement) => placement.id === hoveredPlacementId);
  const distantTarget = placements.find((placement) => placement.id === distantPlacementId);
  const aimedTarget = hovered ?? distantTarget;
  const activePlacement = placements.find((placement) => placement.id === activePlacementId);
  const interactiveProducts = useMemo(
    () => placements.filter(isViewerProductPlacement),
    [placements],
  );

  const openViewerProduct = useCallback((placementId) => {
    const currentUrl = window.location.href;
    if (readProductPlacementId(currentUrl) !== placementId) {
      window.history.pushState({ showroomProduct: placementId }, "", updateProductPlacementUrl(currentUrl, placementId));
      modalHistoryEntryRef.current = true;
    }
    useShowroomV2ViewerStore.getState().openProductModal(placementId);
  }, []);

  const closeViewerProduct = useCallback(() => {
    const currentUrl = window.location.href;
    closeProductModal();
    if (modalHistoryEntryRef.current && readProductPlacementId(currentUrl)) {
      modalHistoryEntryRef.current = false;
      window.history.back();
      return;
    }
    window.history.replaceState(window.history.state, "", updateProductPlacementUrl(currentUrl, null));
  }, [closeProductModal]);

  const runtimePlacements = useMemo(() => placements.map((placement) => {
    const url = placement?.modelUrl || placement?.asset?.publicUrl || null;
    if (!url || sceneAttempt === 0) return placement;
    const retryUrl = withRetryCacheBuster(url, sceneAttempt);
    return { ...placement, modelUrl: retryUrl, asset: placement.asset ? { ...placement.asset, publicUrl: retryUrl } : placement.asset };
  }), [placements, sceneAttempt]);
  const runtimeShowroom = useMemo(() => {
    const hdrUrl = showroom?.environmentConfig?.hdrPublicUrl;
    if (!hdrUrl || sceneAttempt === 0) return showroom;
    return {
      ...showroom,
      environmentConfig: { ...showroom.environmentConfig, hdrPublicUrl: withRetryCacheBuster(hdrUrl, sceneAttempt) },
    };
  }, [sceneAttempt, showroom]);
  const initialStreamFocus = useMemo(() => {
    const spawn = getSpawnPoint(runtimeShowroom?.roomConfig);
    return { position: spawn.position, direction: spawn.direction };
  }, [runtimeShowroom?.roomConfig]);
  const streamingEnabled = SHOWROOM_STREAMING_ROLLOUT_ENABLED && sceneAttempt === 0;
  const streamingPlan = useMemo(() => streamingEnabled
    ? buildShowroomStreamingPlan(runtimePlacements, {
      spawnPosition: initialStreamFocus.position,
      spawnDirection: initialStreamFocus.direction,
      tier: quality.tier,
    })
    : {
      criticalUrls: uniqueVisibleModelUrls(runtimePlacements),
      deferredUrls: [],
      maxConcurrent: Number.MAX_SAFE_INTEGER,
    }, [initialStreamFocus, quality.tier, runtimePlacements, streamingEnabled]);
  const streamPriorityPlan = useMemo(() => buildShowroomStreamingPlan(runtimePlacements, {
    spawnPosition: streamFocus?.position ?? initialStreamFocus.position,
    spawnDirection: streamFocus?.direction ?? initialStreamFocus.direction,
    tier: quality.tier,
  }), [initialStreamFocus, quality.tier, runtimePlacements, streamFocus]);
  const streamPriorityUrls = useMemo(
    () => [...streamPriorityPlan.criticalUrls, ...streamPriorityPlan.deferredUrls],
    [streamPriorityPlan],
  );
  const { markSettled: markStreamSettled, requestedUrls: streamingRequestedUrls, snapshot: streamingSnapshot } = useShowroomStreaming({
    enabled: streamingEnabled,
    plan: streamingPlan,
    priorityUrls: streamPriorityUrls,
  });
  useEffect(() => {
    if (!streamingEnabled || !streamingSnapshot) return;
    recordShowroom3dEvent("showroom3d.streaming", {
      result: streamingSnapshot.queuedCount > 0 ? "active" : "complete",
      stage: "request",
      tier: quality.tier,
    }, streamingSnapshot.requestedUrls.length);
  }, [quality.tier, streamingEnabled, streamingSnapshot]);
  const requestedStreamUrls = useMemo(() => new Set(streamingRequestedUrls), [streamingRequestedUrls]);
  const viewerPlacements = useMemo(() => runtimePlacements.map((placement) => {
    const url = placement?.modelUrl || placement?.asset?.publicUrl || null;
    if (!streamingEnabled || placement?.asset?.kind === "IMAGE" || !url || requestedStreamUrls.has(url)) return placement;
    return {
      ...placement,
      modelUrl: null,
      asset: placement.asset ? { ...placement.asset, publicUrl: null } : placement.asset,
      streamingState: "deferred",
    };
  }), [requestedStreamUrls, runtimePlacements, streamingEnabled]);
  const expectedModelUrls = useMemo(() => {
    if (!streamingEnabled) return uniqueVisibleModelUrls(runtimePlacements);
    const imageUrls = uniqueVisibleModelUrls(runtimePlacements.filter((placement) => placement?.asset?.kind === "IMAGE"));
    return [...new Set([...streamingPlan.criticalUrls, ...imageUrls])].sort();
  }, [runtimePlacements, streamingEnabled, streamingPlan.criticalUrls]);
  const hdrUrl = runtimeShowroom?.environmentConfig?.hdrReady === false
    ? null
    : runtimeShowroom?.environmentConfig?.hdrPublicUrl ?? null;
  const sceneManifest = useMemo(() => {
    if (viewerFallbackReason) return [];
    return [
      ...expectedModelUrls.map((url, index) => ({ id: `model:${index}`, url, required: true, canDegrade: false })),
      ...(hdrUrl ? [{ id: "environment", url: hdrUrl, required: true, canDegrade: true }] : []),
    ];
  }, [expectedModelUrls, hdrUrl, viewerFallbackReason]);
  const sceneGeneration = `${showroom?.id ?? slugOrId}:${sceneAttempt}:${sceneResourceSignature(sceneManifest.map((item) => item.url))}`;
  const postProcessingSettings = useMemo(
    () => resolveShowroomPostProcessing(lightingRuntime.postProcessing, quality),
    [lightingRuntime.postProcessing, quality],
  );
  const postProcessingGeneration = `${sceneGeneration}:${quality.tier}:${postProcessingSettings.enabled ? "enabled" : "disabled"}`;
  const postProcessingPreparation = resolvePostProcessingPreparation({
    enabled: postProcessingSettings.enabled,
    generation: postProcessingGeneration,
    preparedGeneration: preparedPostProcessingGeneration,
    failedGeneration: failedPostProcessingGeneration,
  });
  const lifecycle = useShowroomSceneLifecycle({
    generation: sceneGeneration,
    manifest: sceneManifest,
    timeouts: Object.fromEntries(sceneManifest.map((item) => [item.id, item.id === "environment" ? 12_000 : 30_000])),
  });
  const {
    completeRendererPreparation,
    reportResourceFailed,
    reportResourceReady,
    state: lifecycleState,
  } = lifecycle;
  const resourceIdByUrl = useMemo(() => new Map(sceneManifest.map((item) => [item.url, item.id])), [sceneManifest]);
  const loadedModelUrlSet = useMemo(() => new Set(loadedModelUrls), [loadedModelUrls]);
  const loadedCriticalAssets = expectedModelUrls.filter((url) => loadedModelUrlSet.has(url)).length;
  const hasUnreportedModelLoads = expectedModelUrls.length > 0 && loadedCriticalAssets < expectedModelUrls.length;
  // resourceProgress comes from drei's useProgress(), which is backed by
  // THREE.DefaultLoadingManager — a page-wide singleton shared with
  // ProductModalOverlay's own separate <Canvas>. Opening a product modal
  // loads that product's model through the same global manager, so without
  // this guard, resourceProgress.active would flip true/false again for a
  // model that has nothing to do with this room, re-triggering
  // SceneWarmupBridge below and snapping the visitor's camera back to the
  // spawn point every time they close a product. The room's own placements
  // never change after the initial load (no live editing in the public
  // viewer), so callbacks remain useful for room-scoped progress but must not
  // keep the screen blocked after the manager has reported every request
  // settled. Instanced GLTF paths can finish loading without delivering every
  // per-model effect before that idle transition.
  const assetLoading = hasUnreportedModelLoads && resourceProgress.active;
  const hasTrackedResources = sceneManifest.length > 0;
  const lifecycleLoading = hasTrackedResources && ["loading", "assembled"].includes(lifecycleState.status);
  const lifecycleFailed = hasTrackedResources && lifecycleState.status === "failed";
  const combinedLoading = lifecycleLoading || assetLoading || postProcessingPreparation.pending || (!warmedUp && resourceProgress.active);
  const sceneReady = warmedUp && !combinedLoading && !lifecycleFailed;
  const loadingPercent = expectedModelUrls.length > 0
    ? Math.min(100, Math.round((loadedCriticalAssets / expectedModelUrls.length) * 100))
    : Math.round(resourceProgress.progress ?? 100);

  const handleModelLoad = useCallback((url) => {
    if (!url) return;
    markStreamSettled(url);
    setLoadedModelUrls((current) => (current.includes(url) ? current : [...current, url]));
    const id = resourceIdByUrl.get(url);
    if (id) reportResourceReady(id);
  }, [markStreamSettled, reportResourceReady, resourceIdByUrl]);

  const handleModelError = useCallback((url) => {
    markStreamSettled(url);
    const id = resourceIdByUrl.get(url);
    if (id) reportResourceFailed(id, "model_load_failed");
  }, [markStreamSettled, reportResourceFailed, resourceIdByUrl]);

  const handleEnvironmentLoad = useCallback((url) => {
    if (url === hdrUrl) reportResourceReady("environment");
  }, [hdrUrl, reportResourceReady]);

  const handleEnvironmentError = useCallback((url) => {
    if (url === hdrUrl) reportResourceFailed("environment", "environment_load_failed");
  }, [hdrUrl, reportResourceFailed]);

  const handleWarmupReady = useCallback(() => {
    setWarmedUp(true);
    if (hasTrackedResources) completeRendererPreparation("ready");
  }, [completeRendererPreparation, hasTrackedResources]);

  const handlePostProcessingPrepared = useCallback(() => {
    setPreparedPostProcessingGeneration(postProcessingGeneration);
    recordShowroom3dEvent("showroom3d.post_processing", { result: "prepared", tier: quality.tier });
  }, [postProcessingGeneration, quality.tier]);

  const handlePostProcessingFailure = useCallback(() => {
    setFailedPostProcessingGeneration(postProcessingGeneration);
    recordShowroom3dEvent("showroom3d.post_processing", { result: "degraded", tier: quality.tier, reason: "prepare_failed" });
  }, [postProcessingGeneration, quality.tier]);

  useEffect(() => {
    if (!postProcessingPreparation.pending) return undefined;
    const timer = window.setTimeout(handlePostProcessingFailure, 4_000);
    return () => window.clearTimeout(timer);
  }, [handlePostProcessingFailure, postProcessingPreparation.pending]);

  function retryScenePreparation() {
    setRendererFailure(null);
    setRendererFailureDiagnostic(null);
    setWebglAvailability(canCreateViewerWebGlContext() ? "available" : "unavailable");
    setLoadedModelUrls([]);
    setResourceProgress({ active: false, item: "", loaded: 0, progress: 0, total: 0 });
    setWarmedUp(false);
    setSceneMounted(false);
  }

  useEffect(() => {
    if (sceneMounted) return undefined;
    // This effect runs after React has committed the Canvas unmount, so cache
    // ownership is released before entries are evicted and a new generation starts.
    for (const url of expectedModelUrls) {
      useGLTF.clear?.(url);
      useTexture.clear?.(url);
    }
    if (hdrUrl) useEnvironment.clear?.(hdrUrl);
    const timer = window.setTimeout(() => {
      setSceneAttempt((current) => current + 1);
      setSceneMounted(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [expectedModelUrls, hdrUrl, sceneMounted]);

  useEffect(() => {
    if (!viewerFallbackReason || !showroom?.id) return;
    recordShowroom3dEvent("showroom3d.renderer_unavailable", {
      reason: viewerFallbackReason,
      result: "fallback",
      stage: rendererFailureDiagnostic?.component ?? "canvas",
      tier: quality.tier,
    });
  }, [quality.tier, rendererFailureDiagnostic?.component, showroom?.id, viewerFallbackReason]);

  const handleRendererDowngrade = useCallback((tier, reason, metrics) => {
    setRendererTier(tier);
    recordShowroom3dEvent("showroom3d.renderer_tier", { tier, reason, result: "downgraded" });
    recordShowroom3dEvent("showroom3d.frame_time", { tier, result: "p95" }, metrics?.p95FrameTimeMs);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetchPublishedShowroom(slugOrId, previewToken, { signal: controller.signal })
      .then((data) => {
        const enabled = ADAPTIVE_QUALITY_ROLLOUT_ENABLED && isShowroomAdaptiveQualityEligible(data);
        const selection = resolveShowroomAssetQuality(data, {
          enabled,
          preference: qualityPreference,
          detectedTier: quality.detectedTier,
          network: globalThis.navigator?.connection ?? null,
        });
        init(selection.showroom);
        setQualitySelection({ ...selection, enabled });
        recordShowroom3dEvent("showroom3d.asset_selection", {
          tier: selection.actualTier,
          reason: `${qualityPreference.toLowerCase()}:${selection.unavailableCount ? "fallback" : "resolved"}`,
          result: enabled ? "enabled" : "disabled",
        });
        setRendererTier(selection.requestedTier.toLowerCase());
        setLoadState({ loading: false, error: null });
      })
      .catch((error) => {
        if (error.name !== "AbortError") setLoadState({ loading: false, error });
      });
    return () => controller.abort();
  }, [slugOrId, previewToken, init, quality.detectedTier, qualityPreference]);

  useEffect(() => {
    if (
      previewToken ||
      loadState.loading ||
      loadState.error ||
      !showroom?.id ||
      recentViewRecordedRef.current
    ) return;
    recentViewRecordedRef.current = true;
    accountLibraryApi.recordRecentView("SHOWROOM", showroom.id).catch(() => {});
  }, [loadState.error, loadState.loading, previewToken, showroom?.id]);

  useEffect(() => {
    if (loadState.loading || loadState.error || viewerFallbackReason || deepLinkAppliedRef.current) return;
    deepLinkAppliedRef.current = true;
    const placementId = readProductPlacementId(window.location.href);
    if (!placementId) return;
    if (interactiveProducts.some((placement) => placement.id === placementId)) {
      useShowroomV2ViewerStore.getState().openProductModal(placementId);
      return;
    }
    window.history.replaceState(window.history.state, "", updateProductPlacementUrl(window.location.href, null));
  }, [interactiveProducts, loadState.error, loadState.loading, viewerFallbackReason]);

  useEffect(() => {
    if (viewerFallbackReason) return undefined;
    const syncProductFromHistory = () => {
      modalHistoryEntryRef.current = false;
      const placementId = readProductPlacementId(window.location.href);
      if (placementId && interactiveProducts.some((placement) => placement.id === placementId)) {
        useShowroomV2ViewerStore.getState().openProductModal(placementId);
      } else if (useShowroomV2ViewerStore.getState().activePlacementId) {
        closeProductModal();
      }
    };
    window.addEventListener("popstate", syncProductFromHistory);
    return () => window.removeEventListener("popstate", syncProductFromHistory);
  }, [closeProductModal, interactiveProducts, viewerFallbackReason]);

  const guided = isGuidedWaypointsMode(showroom);

  const beginPointerGesture = useCallback((event) => {
    pointerIntent.begin(event.nativeEvent ?? event, productPointerTarget(
      useShowroomV2ViewerStore.getState().hoveredPlacementId,
    ));
  }, [pointerIntent]);

  const endPointerGesture = useCallback((event) => {
    pointerIntent.end(event.nativeEvent ?? event);
  }, [pointerIntent]);

  useEffect(() => {
    const move = (event) => pointerIntent.move(event);
    const end = (event) => pointerIntent.end(event);
    const cancel = (event) => pointerIntent.cancel(event);
    const reset = () => pointerIntent.reset();
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("lostpointercapture", cancel);
    window.addEventListener("blur", reset);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("lostpointercapture", cancel);
      window.removeEventListener("blur", reset);
      pointerIntent.reset();
    };
  }, [pointerIntent]);

  const handleViewerKeyDown = useCallback((event) => {
    if (!shouldActivateViewerTarget(event, {
      hasTarget: Boolean(hoveredPlacementId),
      modalOpen: Boolean(activePlacementId) || productListOpen,
    })) return;
    event.preventDefault();
    openPlacementModal(hoveredPlacementId, guided, openViewerProduct);
  }, [activePlacementId, guided, hoveredPlacementId, openViewerProduct, productListOpen]);

  useEffect(() => {
    window.addEventListener("keydown", handleViewerKeyDown);
    return () => window.removeEventListener("keydown", handleViewerKeyDown);
  }, [handleViewerKeyDown]);

  useEffect(() => {
    if (!needsRelockPrompt || activePlacementId || guided) return undefined;
    const frame = window.requestAnimationFrame(() => resumeButtonRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [activePlacementId, guided, needsRelockPrompt]);

  // Every waypoint's camera pose, pre-rendered once during warm-up so walking
  // to one for the first time isn't also the GPU's first-ever render of that
  // view (see SceneWarmupBridge for why compileAsync alone isn't enough).
  const warmupExtraPoses = useMemo(() => {
    if (!guided) return [];
    const eyeHeight = getEyeHeight(showroom?.roomConfig);
    const waypoints = showroom?.roomConfig?.navigation?.waypoints ?? [];
    return waypoints.map((waypoint) => eyeLevelPose(waypoint.position, yawDegreesToDirection(waypoint.facingYaw ?? 0), eyeHeight));
  }, [guided, showroom]);

  // Where SceneWarmupBridge leaves the camera once warm-up finishes. Computed
  // explicitly rather than letting the bridge "restore whatever pose the
  // camera had before warm-up started", because WaypointNavigation's/
  // FpsMovement's own entry-positioning effects run independently and can
  // fire before or after the bridge's depending on mount order — an implicit
  // restore would race that and could reveal the room from the wrong spot.
  const warmupHomePose = useMemo(() => {
    const eyeHeight = getEyeHeight(showroom?.roomConfig);
    if (guided) {
      const waypoints = showroom?.roomConfig?.navigation?.waypoints ?? [];
      const entry = waypoints.find((waypoint) => waypoint.isEntry) ?? waypoints[0] ?? null;
      return entry ? eyeLevelPose(entry.position, yawDegreesToDirection(entry.facingYaw ?? 0), eyeHeight) : null;
    }
    const spawn = getSpawnPoint(showroom?.roomConfig);
    return eyeLevelPose(spawn.position, spawn.direction, eyeHeight);
  }, [guided, showroom]);

  function enter() {
    setEntered(true);
    if (!guided) document.querySelector(".v2-viewer-shell canvas")?.requestPointerLock?.();
  }

  function resumeExploring() {
    viewerShellRef.current?.focus({ preventScroll: true });
    document.querySelector(".v2-viewer-shell canvas")?.requestPointerLock?.();
  }

  function openProductList() {
    document.exitPointerLock?.();
    window.setTimeout(() => document.exitPointerLock?.(), 0);
    setProductListOpen(true);
  }

  function selectProductFromList(placementId) {
    setProductListOpen(false);
    openViewerProduct(placementId);
  }

  function changeQualityPreference(event) {
    const nextPreference = writeShowroomQualityPreference(globalThis.localStorage, event.target.value);
    setQualityPreference(nextPreference);
    window.location.reload();
  }

  // Guided-waypoints showrooms never call requestPointerLock (they use
  // WaypointNavigation, not PointerLockControls - see ViewerScene above), so
  // there's no user-gesture requirement blocking entry. The Detail page
  // (ShowroomDetailPage) already gives visitors the "read then decide to
  // enter" step, so the in-canvas entry gate would just repeat that - derive
  // "entered" as always-true for guided showrooms once the scene is ready,
  // rather than a click. Derived at render time (not a setState-in-effect)
  // so it stays in sync with sceneReady without an extra render pass.
  const effectivelyEntered = entered || (guided && sceneReady);

  function clickViewer(event) {
    if ((!guided && !locked) || !hoveredPlacementId) return;
    if (event.target.closest(".v2-top-bar, .v2-entry-gate, .v2-modal-overlay, .v2-collision-btn")) return;
    if (pointerIntent.consumeActivation(productPointerTarget(hoveredPlacementId))) {
      openViewerProduct(hoveredPlacementId);
    }
  }

  if (loadState.loading) return <div className="v2-viewer-status">{t("showroomViewer.loading")}</div>;
  if (loadState.error) return <div className="v2-viewer-status v2-viewer-status--error">{t("showroomViewer.notAvailable")}</div>;
  if (viewerFallbackReason || webglAvailability === "unavailable") {
    return <ShowroomViewerFallback diagnostic={rendererFailureDiagnostic} placements={interactiveProducts} reason={viewerFallbackReason ?? "webgl_unavailable"} showroom={showroom} slugOrId={slugOrId} onRetry={retryScenePreparation} />;
  }

  return (
    <div
      aria-describedby="v2-viewer-keyboard-help"
      aria-label={t("showroomViewer.accessibleLabel", { name: showroom?.name })}
      className={`v2-viewer-shell${hovered ? " is-hovering-product" : ""}`}
      data-space-type={showroom?.spaceType ?? "INFINITE_STUDIO"}
      onClick={clickViewer}
      onPointerDownCapture={beginPointerGesture}
      onPointerUpCapture={endPointerGesture}
      ref={viewerShellRef}
      tabIndex={0}
    >
      <span className="sr-only" id="v2-viewer-keyboard-help">{t("showroomViewer.keyboardInstructions")}</span>
      {/* Rendered outside <Canvas>, same reasoning as ViewerResourceBridge itself. */}
      <ViewerResourceBridge onProgress={setResourceProgress} />
      {sceneMounted && <ViewerCanvasErrorBoundary onFailure={handleRendererFailure}>
        <Canvas
        key={sceneGeneration}
        onCreated={({ gl }) => {
          gl.domElement.addEventListener("webglcontextlost", () => {
            recordShowroom3dEvent("showroom3d.scene_prepare", {
              reason: "webgl_context_lost",
              result: "failed",
              tier: quality.tier,
            });
            handleRendererFailure("webgl_context_lost");
          }, { once: true });
        }}
        frameloop={activePlacementId || productListOpen ? "demand" : "always"}
        shadows={viewerCanvasShadows}
        camera={viewerCanvasCamera}
        gl={viewerCanvasGl}
        dpr={viewerCanvasDpr}
      >
        <RendererQualityGovernor
          active={sceneReady && !activePlacementId && !productListOpen}
          initialTier={quality.tier}
          onDowngrade={handleRendererDowngrade}
        />
        <ViewerRendererMetrics active={sceneReady && !activePlacementId && !productListOpen} tier={quality.tier} />
        <ViewerStreamingBridge active={streamingEnabled && sceneReady} onViewChange={setStreamFocus} />
        <SceneWarmupBridge active={combinedLoading} extraPoses={warmupExtraPoses} homePose={warmupHomePose} onReady={handleWarmupReady} qualityTier={quality.tier} />
        <ViewerScene entered={entered} interactionPaused={productListOpen} onEnvironmentError={handleEnvironmentError} onEnvironmentLoad={handleEnvironmentLoad} onModelError={handleModelError} onOpenProduct={openViewerProduct} pointerIntent={pointerIntent} showroom={runtimeShowroom} placements={viewerPlacements} locked={locked} setLocked={setLocked} onModelLoad={handleModelLoad} shadowMapSize={quality.shadowMapSize} allowShadows={quality.shadowEnabled} />
        <ShowroomPostProcessing
          key={postProcessingGeneration}
          active={postProcessingPreparation.renderEffects}
          effects={lightingRuntime.postProcessing}
          onFailure={handlePostProcessingFailure}
          onPrepared={handlePostProcessingPrepared}
          quality={quality}
          transparentShadowMode={lightingRuntime.transparentShadowMode}
        />
        </Canvas>
      </ViewerCanvasErrorBoundary>}
      <div className={`v2-viewer-loading-overlay${sceneReady ? "" : " is-loading"}`} role="status" aria-label={t("showroomViewer.preparingAriaLabel")} aria-hidden={sceneReady}>
        <div className="v2-viewer-loading-content">
          {!lifecycleFailed && <span className="v2-loading-spinner" />}
          <div className="v2-viewer-loading-title">{t(lifecycleFailed ? "showroomViewer.preparingFailed" : "showroomViewer.preparingTitle")}</div>
          {lifecycleFailed && <button className="v2-share-btn" onClick={retryScenePreparation} type="button">{t("showroomViewer.retryPreparation")}</button>}
          {expectedModelUrls.length > 0 && (
            <>
              <div className="v2-viewer-loading-percent">{loadingPercent}%</div>
              <div className="v2-viewer-loading-track">
                <div className="v2-viewer-loading-bar" style={{ transform: `scaleX(${loadingPercent / 100})` }} />
              </div>
            </>
          )}
          <div className="v2-viewer-loading-detail">
            {resourceProgress.item && <span className="v2-viewer-loading-item">{resourceProgress.item}</span>}
          </div>
        </div>
      </div>
      <div className={`v2-top-bar${locked ? " v2-top-bar--locked" : ""}`}>
        <a href={`/showrooms/${encodeURIComponent(slugOrId)}`} className="v2-back-link">{t("showroomViewer.backToShowrooms")}</a>
        <span className="v2-top-bar-title">{showroom?.name}</span>
        <div className="v2-top-bar-actions">
          {qualitySelection?.enabled && (
            <label className="v2-quality-selector">
              <span>{t("showroomViewer.qualityLabel")}</span>
              <select aria-label={t("showroomViewer.qualityLabel")} onChange={changeQualityPreference} value={qualityPreference}>
                {SHOWROOM_QUALITY_PREFERENCES.map((preference) => (
                  <option key={preference} value={preference}>{t(`showroomViewer.quality.${preference.toLowerCase()}`)}</option>
                ))}
              </select>
              <small>{t("showroomViewer.qualityActual", { assetTier: qualitySelection.actualTier, rendererTier: quality.tier.toUpperCase() })}</small>
            </label>
          )}
          {interactiveProducts.length > 0 && (
            <button aria-label={t("showroomViewer.products")} type="button" className="v2-share-btn v2-products-btn" onClick={openProductList}>
              <Package aria-hidden="true" size={15} /> <span>{t("showroomViewer.products")}</span>
            </button>
          )}
          <button type="button" className="v2-share-btn" onClick={() => navigator.clipboard?.writeText(window.location.href)}><Share2 aria-hidden="true" size={15} /> {t("showroomViewer.share")}</button>
          <button type="button" className="v2-share-btn" onClick={() => document.documentElement.requestFullscreen?.()}><Maximize2 aria-hidden="true" size={15} /> {t("info.fullscreen")}</button>
        </div>
      </div>
      {/* Name/description used to be repeated here - now only on
          ShowroomDetailPage. This gate only still exists for the free-roam
          case, where requestPointerLock() (called from enter()) requires a
          user gesture; guided-waypoints showrooms skip it entirely (see
          effectivelyEntered above). */}
      {!guided && sceneReady && !entered && placements.length > 0 && (
        <div className="v2-entry-gate">
          <div className="v2-entry-card">
            <button type="button" className="v2-entry-cta" onClick={enter}>{t("showroomViewer.enterShowroom")}</button>
          </div>
        </div>
      )}
      {!guided && locked && <div className={`v2-crosshair${hovered ? " v2-crosshair--active" : ""}${distantTarget ? " v2-crosshair--distant" : ""}`}><span /><span /></div>}
      {!guided && !locked && entered && !activePlacement && (
        needsRelockPrompt
          ? (
              <button className="v2-relock-hint" onClick={resumeExploring} ref={resumeButtonRef} type="button">
                <Navigation aria-hidden="true" size={18} />
                <span>{t("showroomViewer.relockPrompt")}</span>
              </button>
            )
          : <div className="v2-enter-hint">{t("showroomViewer.resumeExploring")}</div>
      )}
      {guided && effectivelyEntered && !activePlacement && !hasDraggedLook && <div className="v2-enter-hint">{t("showroomViewer.guidedHint")}</div>}
      {/* One fixed hint plus the material highlight identifies the product
          without placing duplicate HTML labels over the 3D model. */}
      {((guided && effectivelyEntered) || (!guided && locked)) && aimedTarget && !activePlacement && (
        <div aria-live="polite" className={`v2-target-hint${distantTarget ? " v2-target-hint--distant" : ""}`} role="status">
          <span className="v2-target-hint-icon"><Package aria-hidden="true" size={14} /></span>
          <span className="v2-target-hint-text">
            <strong>{aimedTarget.instanceLabel || aimedTarget.linkedProduct?.name}</strong>
            <span>{t(distantTarget ? "showroomViewer.moveCloser" : "showroomViewer.pressToOpen")}</span>
          </span>
        </div>
      )}
      {/* Fixed corner hint rather than a 3D-anchored tooltip — a tooltip that
          tracks the marker's screen position sat right over the hovered pixel,
          which flickered (it kept toggling canvas hover on/off as it appeared
          and disappeared under a stationary cursor). See WaypointMarker.jsx. */}
      {guided && effectivelyEntered && hoveredWaypoint && !activePlacement && (
        <div className="v2-corner-hint v2-corner-hint--waypoint">
          <span className="v2-corner-hint-icon"><Navigation size={13} /></span>
          <span className="v2-corner-hint-text">
            {hoveredWaypoint.label && <strong>{hoveredWaypoint.label}{hoveredWaypoint.isEntry ? t("showroomViewer.startSuffix") : ""}</strong>}
            <span>{t("showroomViewer.clickToWalkHere")}</span>
          </span>
        </div>
      )}
      {placements.length === 0 && <div className="v2-empty-hint">{t("showroomViewer.emptyHint")}</div>}
      {productListOpen && (
        <ShowroomProductListDialog
          onClose={() => setProductListOpen(false)}
          onSelect={selectProductFromList}
          placements={interactiveProducts}
        />
      )}
      {activePlacement && (
        <Suspense fallback={<div aria-live="polite" className="v2-modal-code-loading" role="status">{t("productModal.loading")}</div>}>
          <ProductModalOverlay key={activePlacement.id} placement={activePlacement} onClose={closeViewerProduct} />
        </Suspense>
      )}
    </div>
  );
}
