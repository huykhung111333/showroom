import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { PointerLockControls } from "@react-three/drei";
import { useEffect, useMemo, useRef, useState } from "react";
import { Maximize2, Share2 } from "lucide-react";
import { Vector2, Vector3, PCFShadowMap } from "three";
import { fetchPublishedShowroom } from "../../public/publicApi";
import { useShowroomV2ViewerStore } from "../../stores/showroomV2ViewerStore";
import { getEyeHeight, getMovementBounds, getSpawnPoint, getWalkSpeed } from "../roomGeometry";
import { ShowroomV2Scene } from "../ShowroomV2Scene";
import { ProductModalOverlay } from "./ProductModalOverlay";
import { WaypointNavigation } from "./WaypointNavigation";

function isGuidedWaypointsMode(showroom) {
  return showroom?.roomConfig?.navigation?.mode === "guided_waypoints";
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
    const bounds = getMovementBounds(showroom?.spaceType, showroom?.roomConfig, true);
    const nextX = camera.position.x + move.current.x;
    const nextZ = camera.position.z + move.current.z;
    const clampedX = bounds ? Math.max(bounds.minX, Math.min(bounds.maxX, nextX)) : nextX;
    const clampedZ = bounds ? Math.max(bounds.minZ, Math.min(bounds.maxZ, nextZ)) : nextZ;
    camera.position.set(clampedX, camera.position.y, clampedZ);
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

function ViewerScene({ showroom, placements, locked, setLocked }) {
  const activePlacementId = useShowroomV2ViewerStore((state) => state.activePlacementId);
  const hoveredPlacementId = useShowroomV2ViewerStore((state) => state.hoveredPlacementId);
  const openProductModal = useShowroomV2ViewerStore((state) => state.openProductModal);
  const guided = isGuidedWaypointsMode(showroom);
  return (
    <>
      {guided ? (
        <WaypointNavigation showroom={showroom} navigation={showroom?.roomConfig?.navigation} />
      ) : (
        <>
          {!activePlacementId && <PointerLockControls onLock={() => setLocked(true)} onUnlock={() => setLocked(false)} />}
          <FpsMovement showroom={showroom} enabled={locked && !activePlacementId} />
          <CenterRaycaster placements={placements} enabled={locked && !activePlacementId} />
        </>
      )}
      <ShowroomV2Scene
        showroom={showroom}
        placements={placements}
        hoveredPlacementId={hoveredPlacementId}
        onPlacementClick={openProductModal}
        onPlacementHover={useShowroomV2ViewerStore.getState().setHoveredPlacement}
      />
    </>
  );
}

export function ShowroomV2Viewer({ slugOrId, previewToken }) {
  const [loadState, setLoadState] = useState({ loading: true, error: null });
  const [locked, setLocked] = useState(false);
  const [entered, setEntered] = useState(false);
  const init = useShowroomV2ViewerStore((state) => state.init);
  const showroom = useShowroomV2ViewerStore((state) => state.showroom);
  const placements = useShowroomV2ViewerStore((state) => state.placements);
  const hoveredPlacementId = useShowroomV2ViewerStore((state) => state.hoveredPlacementId);
  const activePlacementId = useShowroomV2ViewerStore((state) => state.activePlacementId);
  const closeProductModal = useShowroomV2ViewerStore((state) => state.closeProductModal);

  const hovered = placements.find((placement) => placement.id === hoveredPlacementId);
  const activePlacement = placements.find((placement) => placement.id === activePlacementId);

  useEffect(() => {
    const controller = new AbortController();
    fetchPublishedShowroom(slugOrId, previewToken, { signal: controller.signal })
      .then((data) => {
        init(data);
        setLoadState({ loading: false, error: null });
        document.title = data.name ? `${data.name} - Showroom` : "Showroom";
      })
      .catch((error) => {
        if (error.name !== "AbortError") setLoadState({ loading: false, error });
      });
    return () => controller.abort();
  }, [slugOrId, previewToken, init]);

  const guided = isGuidedWaypointsMode(showroom);

  function enter() {
    setEntered(true);
    if (!guided) document.querySelector(".v2-viewer-shell canvas")?.requestPointerLock?.();
  }

  function clickViewer(event) {
    if (guided || !locked || !hoveredPlacementId) return;
    if (event.target.closest(".v2-top-bar, .v2-entry-gate, .v2-modal-overlay, .v2-collision-btn")) return;
    useShowroomV2ViewerStore.getState().openProductModal(hoveredPlacementId);
  }

  if (loadState.loading) return <div className="v2-viewer-status">Loading showroom...</div>;
  if (loadState.error) return <div className="v2-viewer-status v2-viewer-status--error">This showroom is not available.</div>;

  return (
    <div className="v2-viewer-shell" data-space-type={showroom?.spaceType ?? "INFINITE_STUDIO"} onClick={clickViewer}>
      <Canvas shadows={{ type: PCFShadowMap }} camera={{ fov: 75, near: 0.1, far: 200 }}>
        <ViewerScene showroom={showroom} placements={placements} locked={locked} setLocked={setLocked} />
      </Canvas>
      <div className={`v2-top-bar${locked ? " v2-top-bar--locked" : ""}`}>
        <a href="/showrooms" className="v2-back-link">Showrooms</a>
        <span className="v2-top-bar-title">{showroom?.name}</span>
        <div className="v2-top-bar-actions">
          <button type="button" className="v2-share-btn" onClick={() => navigator.clipboard?.writeText(window.location.href)}><Share2 size={13} /> Share</button>
          <button type="button" className="v2-share-btn" onClick={() => document.documentElement.requestFullscreen?.()}><Maximize2 size={13} /> Fullscreen</button>
        </div>
      </div>
      {!entered && placements.length > 0 && (
        <div className="v2-entry-gate">
          <div className="v2-entry-card">
            <h1 className="v2-entry-title">{showroom?.name}</h1>
            <p className="v2-entry-description">{showroom?.description || `${placements.length} products to explore`}</p>
            <button type="button" className="v2-entry-cta" onClick={enter}>Enter showroom</button>
          </div>
        </div>
      )}
      {!guided && locked && <div className={`v2-crosshair${hovered ? " v2-crosshair--active" : ""}`}><span /><span /></div>}
      {!guided && locked && hovered && <div className="v2-hover-label">{hovered.instanceLabel || hovered.linkedProduct?.name}<span className="v2-hover-hint">{hovered.linkedProductId ? "Click to open" : "No modal"}</span></div>}
      {!guided && !locked && entered && !activePlacement && <div className="v2-enter-hint">Click to resume exploring</div>}
      {guided && entered && !activePlacement && <div className="v2-enter-hint">Drag to look around · Click a glowing marker to move</div>}
      {guided && entered && hovered && !activePlacement && <div className="v2-hover-label">{hovered.instanceLabel || hovered.linkedProduct?.name}<span className="v2-hover-hint">{hovered.linkedProductId ? "Click to open" : "No modal"}</span></div>}
      {placements.length === 0 && <div className="v2-empty-hint">This showroom is currently empty.</div>}
      {activePlacement && <ProductModalOverlay placement={activePlacement} onClose={closeProductModal} />}
    </div>
  );
}
