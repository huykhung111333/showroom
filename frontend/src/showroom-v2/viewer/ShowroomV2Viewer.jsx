import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { PointerLockControls, useProgress } from "@react-three/drei";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Maximize2, Navigation, Package, Share2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Vector2, Vector3 } from "three";
import "../showroomV2.css";
import { fetchPublishedShowroom } from "../../public/publicApi";
import { PUBLIC_DOCUMENT_TITLE_KEYS } from "../../public/publicDocumentTitles.js";
import { accountLibraryApi } from "../../account/accountLibraryApi.js";
import { useDocumentTitle } from "../../metadata/documentTitle.js";
import { useShowroomV2ViewerStore } from "../../stores/showroomV2ViewerStore";
import { SHADOW_MAP_TYPE, SHOWROOM_VIEWER_FOV } from "../../canvas/sceneRenderDefaults";
import { useShowroomQuality } from "../../quality/useShowroomQuality";
import { isViewerProductPlacement } from "../viewerInteractionPolicy";
import { createViewerPointerIntentTracker, productPointerTarget } from "../viewerPointerIntent";
import { resolveShowroomLightingRuntime } from "../showroomLightingRuntime";
import { clampPositionToMovementBounds, getEyeHeight, getLookSensitivity, getSpawnPoint, getWalkSpeed, yawDegreesToDirection } from "../roomGeometry";
import { uniqueVisibleModelUrls } from "../scenePerformance";
import { SceneWarmupBridge } from "../SceneWarmupBridge";
import { ShowroomV2Scene } from "../ShowroomV2Scene";
import { ShowroomPostProcessing } from "../ShowroomPostProcessing";
import { ProductModalOverlay } from "./ProductModalOverlay";
import { WaypointNavigation } from "./WaypointNavigation";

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

function CenterRaycaster({ placements, enabled }) {
  const { raycaster, camera, scene } = useThree();
  const center = useMemo(() => new Vector2(0, 0), []);
  const lastHit = useRef(null);

  useFrame(() => {
    if (!enabled) return;
    raycaster.setFromCamera(center, camera);
    const pairs = [];
    placements.forEach((placement) => {
      // Decoration/Room shell placements aren't clickable — skip them so the
      // crosshair never treats them as hovered (which otherwise showed their
      // name/"No modal" hint and let a click try to open a product modal
      // that doesn't exist), matching PlacementHitProxy's canInteract gating
      // used for mouse-hover selection elsewhere.
      if (!isViewerProductPlacement(placement)) return;
      const group = scene.getObjectByName(`placement-${placement.id}`);
      group?.traverse((object) => {
        if (object.isMesh) pairs.push({ id: placement.id, object });
      });
    });
    const hits = raycaster.intersectObjects(pairs.map((pair) => pair.object), false);
    const hit = hits[0]?.distance <= 8 ? pairs.find((pair) => pair.object === hits[0].object)?.id ?? null : null;
    if (hit !== lastHit.current) {
      lastHit.current = hit;
      useShowroomV2ViewerStore.getState().setHoveredPlacement(hit);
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
function openPlacementModal(placementId, guided) {
  const store = useShowroomV2ViewerStore.getState();
  if (!guided && store.needsRelockPrompt) {
    store.setRelockPrompt(false);
    return;
  }
  store.openProductModal(placementId);
}

function ViewerScene({ allowShadows, entered, onModelLoad, pointerIntent, showroom, placements, locked, setLocked, shadowMapSize }) {
  const activePlacementId = useShowroomV2ViewerStore((state) => state.activePlacementId);
  const hoveredPlacementId = useShowroomV2ViewerStore((state) => state.hoveredPlacementId);
  const guided = isGuidedWaypointsMode(showroom);
  return (
    <>
      {guided ? (
        <WaypointNavigation pointerIntent={pointerIntent} showroom={showroom} navigation={showroom?.roomConfig?.navigation} />
      ) : (
        <>
          {!activePlacementId && (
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
              onUnlock={() => setLocked(false)}
            />
          )}
          <FpsMovement showroom={showroom} enabled={locked && !activePlacementId} />
          <CenterRaycaster placements={placements} enabled={locked && !activePlacementId} />
        </>
      )}
      <ShowroomV2Scene
        allowShadows={allowShadows}
        showroom={showroom}
        placements={placements}
        hoveredPlacementId={hoveredPlacementId}
        onPlacementClick={(placementId) => {
          if (pointerIntent.consumeActivation(productPointerTarget(placementId))) {
            openPlacementModal(placementId, guided);
          }
        }}
        onPlacementPointerDown={(placementId, event) => {
          pointerIntent.setDownTarget(event.pointerId, productPointerTarget(placementId));
        }}
        onPlacementHover={useShowroomV2ViewerStore.getState().setHoveredPlacement}
        onPlacementModelLoad={onModelLoad}
        shadowMapSize={shadowMapSize}
      />
    </>
  );
}

export function ShowroomV2Viewer({ slugOrId, previewToken }) {
  const { t } = useTranslation("viewer");
  const { t: tPublic } = useTranslation("public");
  const quality = useShowroomQuality();
  const [loadState, setLoadState] = useState({ loading: true, error: null });
  const [locked, setLocked] = useState(false);
  const [entered, setEntered] = useState(false);
  const [resourceProgress, setResourceProgress] = useState({ active: false, item: "", loaded: 0, progress: 100, total: 0 });
  const [loadedModelUrls, setLoadedModelUrls] = useState([]);
  const [pointerIntent] = useState(() => createViewerPointerIntentTracker());
  // Only ever latched true by SceneWarmupBridge once it finishes warming up
  // the GPU (shader compile / texture upload / shadow maps) for a load cycle
  // that has already completed — never reset directly. Combined with the live
  // combinedLoading value below to derive the actual "safe to reveal" state.
  const [warmedUp, setWarmedUp] = useState(false);
  const recentViewRecordedRef = useRef(false);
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
  const placements = useShowroomV2ViewerStore((state) => state.placements);
  const hoveredPlacementId = useShowroomV2ViewerStore((state) => state.hoveredPlacementId);
  const hoveredWaypoint = useShowroomV2ViewerStore((state) => state.hoveredWaypoint);
  const needsRelockPrompt = useShowroomV2ViewerStore((state) => state.needsRelockPrompt);
  const hasDraggedLook = useShowroomV2ViewerStore((state) => state.hasDraggedLook);
  const activePlacementId = useShowroomV2ViewerStore((state) => state.activePlacementId);
  const closeProductModal = useShowroomV2ViewerStore((state) => state.closeProductModal);

  const hovered = placements.find((placement) => placement.id === hoveredPlacementId);
  const activePlacement = placements.find((placement) => placement.id === activePlacementId);

  const expectedModelUrls = useMemo(() => uniqueVisibleModelUrls(placements), [placements]);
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
  const combinedLoading = assetLoading || (!warmedUp && resourceProgress.active);
  const sceneReady = warmedUp && !combinedLoading;
  const loadingPercent = expectedModelUrls.length > 0
    ? Math.min(100, Math.round((loadedCriticalAssets / expectedModelUrls.length) * 100))
    : Math.round(resourceProgress.progress ?? 100);

  const handleModelLoad = useCallback((url) => {
    if (!url) return;
    setLoadedModelUrls((current) => (current.includes(url) ? current : [...current, url]));
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetchPublishedShowroom(slugOrId, previewToken, { signal: controller.signal })
      .then((data) => {
        init(data);
        setLoadState({ loading: false, error: null });
      })
      .catch((error) => {
        if (error.name !== "AbortError") setLoadState({ loading: false, error });
      });
    return () => controller.abort();
  }, [slugOrId, previewToken, init]);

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

  const guided = isGuidedWaypointsMode(showroom);

  const beginPointerGesture = useCallback((event) => {
    pointerIntent.begin(event.nativeEvent ?? event, productPointerTarget(
      useShowroomV2ViewerStore.getState().hoveredPlacementId,
    ));
  }, [pointerIntent]);

  useEffect(() => {
    const move = (event) => pointerIntent.move(event);
    const end = (event) => pointerIntent.end(event);
    const cancel = (event) => pointerIntent.cancel(event);
    const reset = () => pointerIntent.reset();
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("blur", reset);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("blur", reset);
      pointerIntent.reset();
    };
  }, [pointerIntent]);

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
    if (guided || !locked || !hoveredPlacementId) return;
    if (event.target.closest(".v2-top-bar, .v2-entry-gate, .v2-modal-overlay, .v2-collision-btn")) return;
    if (pointerIntent.consumeActivation(productPointerTarget(hoveredPlacementId))) {
      useShowroomV2ViewerStore.getState().openProductModal(hoveredPlacementId);
    }
  }

  if (loadState.loading) return <div className="v2-viewer-status">{t("showroomViewer.loading")}</div>;
  if (loadState.error) return <div className="v2-viewer-status v2-viewer-status--error">{t("showroomViewer.notAvailable")}</div>;

  return (
    <div className={`v2-viewer-shell${hovered ? " is-hovering-product" : ""}`} data-space-type={showroom?.spaceType ?? "INFINITE_STUDIO"} onClick={clickViewer} onPointerDownCapture={beginPointerGesture}>
      {/* Rendered outside <Canvas>, same reasoning as ViewerResourceBridge itself. */}
      <ViewerResourceBridge onProgress={setResourceProgress} />
      <Canvas
        shadows={lightingRuntime.shadowsEnabled && quality.shadowEnabled ? { type: SHADOW_MAP_TYPE } : false}
        camera={{ fov: SHOWROOM_VIEWER_FOV, near: 0.1, far: 200 }}
        gl={{ antialias: true, alpha: false, toneMappingExposure: lightingRuntime.exposure }}
        dpr={[1, quality.dpr]}
      >
        <SceneWarmupBridge active={combinedLoading} extraPoses={warmupExtraPoses} homePose={warmupHomePose} onReady={() => setWarmedUp(true)} />
        <ViewerScene entered={entered} pointerIntent={pointerIntent} showroom={showroom} placements={placements} locked={locked} setLocked={setLocked} onModelLoad={handleModelLoad} shadowMapSize={quality.shadowMapSize} allowShadows={quality.shadowEnabled} />
        <ShowroomPostProcessing
          effects={lightingRuntime.postProcessing}
          quality={quality}
          transparentShadowMode={lightingRuntime.transparentShadowMode}
        />
      </Canvas>
      <div className={`v2-viewer-loading-overlay${sceneReady ? "" : " is-loading"}`} role="status" aria-label={t("showroomViewer.preparingAriaLabel")} aria-hidden={sceneReady}>
        <div className="v2-viewer-loading-content">
          <span className="v2-loading-spinner" />
          <div className="v2-viewer-loading-title">{t("showroomViewer.preparingTitle")}</div>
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
          <button type="button" className="v2-share-btn" onClick={() => navigator.clipboard?.writeText(window.location.href)}><Share2 size={13} /> {t("showroomViewer.share")}</button>
          <button type="button" className="v2-share-btn" onClick={() => document.documentElement.requestFullscreen?.()}><Maximize2 size={13} /> {t("info.fullscreen")}</button>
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
      {!guided && locked && <div className={`v2-crosshair${hovered ? " v2-crosshair--active" : ""}`}><span /><span /></div>}
      {!guided && !locked && entered && !activePlacement && (
        needsRelockPrompt
          ? <div className="v2-relock-hint"><p>{t("showroomViewer.relockPrompt")}</p></div>
          : <div className="v2-enter-hint">{t("showroomViewer.resumeExploring")}</div>
      )}
      {guided && effectivelyEntered && !activePlacement && !hasDraggedLook && <div className="v2-enter-hint">{t("showroomViewer.guidedHint")}</div>}
      {/* Same fixed corner-hint style in both modes (see comment below on why
          it's fixed rather than 3D-anchored) — free-roam used to also show
          a screen-center ".v2-hover-label" here, which sat almost exactly on
          top of the object's own 3D-anchored label (ShowroomV2Scene's
          Placement) because in FPS mode the crosshair IS screen-center, i.e.
          exactly where a centered/aimed-at object renders. */}
      {((guided && effectivelyEntered) || (!guided && locked)) && hovered && !activePlacement && (
        <div className="v2-corner-hint v2-corner-hint--product">
          <span className="v2-corner-hint-icon"><Package size={13} /></span>
          <span className="v2-corner-hint-text">
            <strong>{hovered.instanceLabel || hovered.linkedProduct?.name}</strong>
            <span>{hovered.linkedProductId ? t("showroomViewer.clickToOpen") : t("showroomViewer.noModal")}</span>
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
      {activePlacement && <ProductModalOverlay placement={activePlacement} onClose={closeProductModal} />}
    </div>
  );
}
