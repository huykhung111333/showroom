import { Canvas, useFrame, useThree } from "@react-three/fiber";
import {
  Copy,
  Focus,
  Home,
  Move3D,
  Redo2,
  Rotate3D,
  Save,
  Scale3D,
  Trash2,
  Undo2,
} from "lucide-react";
import { GizmoHelper, GizmoViewport, Grid, OrbitControls, PointerLockControls, TransformControls } from "@react-three/drei";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Box3, Vector2, Vector3 } from "three";
import { ShowroomV2Scene } from "../ShowroomV2Scene";
import { computeEditorZoomLimits, computeFloorClamp, getInfiniteStudioConfig, getMovementBounds, getRoomDimensions, getWalkSpeed } from "../roomGeometry";
import { useKeyboardMovement } from "../../hooks/useKeyboardMovement";
import { useShowroomV2ViewerStore } from "../../stores/showroomV2ViewerStore";

const PLAYER_EYE_HEIGHT = 1.7;
const INTERACTION_DISTANCE = 8;

// ─── Frame helper ─────────────────────────────────────────────────────────────

function frameBox(camera, controls, box) {
  if (box.isEmpty()) return;
  const center = box.getCenter(new Vector3());
  const size = box.getSize(new Vector3());
  const maxSize = Math.max(size.x, size.y, size.z, 1);
  const distance = (maxSize / (2 * Math.tan((camera.fov * Math.PI) / 360))) * 1.5;
  const direction = camera.position.clone().sub(controls.target).normalize();
  if (direction.lengthSq() === 0) direction.set(1, 0.8, 1).normalize();
  controls.target.copy(center);
  camera.position.copy(center).add(direction.multiplyScalar(distance));
  camera.near = Math.max(distance / 1000, 0.01);
  camera.far = Math.max(distance * 100, 1000);
  camera.updateProjectionMatrix();
  controls.update();
}

// ─── Editor Controls ──────────────────────────────────────────────────────────

function SceneControls({
  selectedObject,
  selectedId,
  isSpawnSelected,
  objects,
  showroom,
  gizmoMode,
  transformSpace,
  snapEnabled,
  snapSize,
  frameRequest,
  onTransformChange,
  onSpawnTransformChange,
  onClearSelection,
  cameraStateRef,
}) {
  const { camera, gl, scene } = useThree();
  const orbitRef = useRef();
  const transformRef = useRef();
  const dragStartRef = useRef(null);

  // Expose camera and gl renderer to parent for "Set from camera" and thumbnail capture
  useEffect(() => {
    if (cameraStateRef) {
      cameraStateRef.current = { camera, gl, scene, getOrbitTarget: () => orbitRef.current?.target };
    }
  });

  useEffect(() => {
    const controls = orbitRef.current;
    if (!controls || !frameRequest.nonce) return;
    const box = new Box3();
    if (frameRequest.target !== "all") {
      const object = objects.get(frameRequest.target);
      if (object) box.setFromObject(object, true);
    } else if (objects.size > 0) {
      for (const object of objects.values()) box.expandByObject(object, true);
    } else if (showroom.spaceType === "INFINITE_STUDIO") {
      box.setFromCenterAndSize(new Vector3(0, 1, 0), new Vector3(10, 4, 10));
    } else {
      const dimensions = getRoomDimensions(showroom.roomConfig ?? {});
      box.setFromCenterAndSize(
        new Vector3(0, dimensions.height / 2, 0),
        new Vector3(dimensions.width, dimensions.height, dimensions.depth),
      );
    }
    frameBox(camera, controls, box);
  }, [camera, frameRequest, objects, showroom]);

  useEffect(() => {
    function cancelDrag(event) {
      if (event.key !== "Escape" || !dragStartRef.current || !selectedObject) return;
      transformRef.current?.reset?.();
      selectedObject.position.fromArray(dragStartRef.current.position);
      selectedObject.rotation.set(...dragStartRef.current.rotation);
      selectedObject.scale.fromArray(dragStartRef.current.scale);
      selectedObject.updateMatrixWorld(true);
      dragStartRef.current = null;
      if (orbitRef.current) orbitRef.current.enabled = true;
      event.stopPropagation();
    }
    window.addEventListener("keydown", cancelDrag, true);
    return () => window.removeEventListener("keydown", cancelDrag, true);
  }, [selectedObject]);

  // Spawn marker: only translate and rotate are valid (no scale)
  const effectiveGizmoMode = isSpawnSelected && gizmoMode === "scale" ? "translate" : gizmoMode;

  return (
    <>
      <OrbitControls
        ref={orbitRef}
        makeDefault
        enableDamping
        mouseButtons={{ LEFT: 2, MIDDLE: 1, RIGHT: 0 }}
        {...computeEditorZoomLimits(showroom.spaceType, showroom.roomConfig)}
      />
      {selectedObject && (
        <TransformControls
          ref={transformRef}
          object={selectedObject}
          mode={effectiveGizmoMode}
          space={isSpawnSelected ? "world" : transformSpace}
          translationSnap={snapEnabled ? snapSize : null}
          rotationSnap={snapEnabled ? Math.PI / 12 : null}
          scaleSnap={isSpawnSelected ? null : (snapEnabled ? 0.1 : null)}
          onMouseDown={() => {
            dragStartRef.current = {
              position: selectedObject.position.toArray(),
              rotation: [selectedObject.rotation.x, selectedObject.rotation.y, selectedObject.rotation.z],
              scale: selectedObject.scale.toArray(),
            };
            if (orbitRef.current) orbitRef.current.enabled = false;
          }}
          // eslint-disable-next-line react-hooks/immutability
          onMouseUp={() => {
            if (orbitRef.current) orbitRef.current.enabled = true;
            if (!dragStartRef.current) return;
            let pos = selectedObject.position.toArray();
            const rot = [selectedObject.rotation.x, selectedObject.rotation.y, selectedObject.rotation.z];
            const scl = selectedObject.scale.toArray().map((value) => Math.max(value, 0.001));
            dragStartRef.current = null;

            if (isSpawnSelected) {
              // Derive new spawn direction from yaw (rotation.y)
              const yaw = selectedObject.rotation.y;
              const direction = [-Math.sin(yaw), 0, -Math.cos(yaw)];
              onSpawnTransformChange?.({ position: pos, direction });
            } else {
              // Auto-clamp: if model was dragged below the floor, snap it up
              const box = new Box3().setFromObject(selectedObject, true);
              const clampedY = computeFloorClamp(box, pos[1]);
              if (clampedY !== null) {
                pos = [pos[0], clampedY, pos[2]];
                // eslint-disable-next-line react-hooks/immutability
                selectedObject.position.y = clampedY;
                selectedObject.updateMatrixWorld(true);
              }
              onTransformChange(selectedId, { position: pos, rotation: rot, scale: scl }, `${gizmoMode} placement`);
            }
          }}
        />
      )}
      <mesh visible={false} onClick={onClearSelection} />
    </>
  );
}

function EditorHelpers({ roomConfig, spaceType, snapSize }) {
  const gridSize = spaceType === "INFINITE_STUDIO"
    ? getInfiniteStudioConfig(roomConfig).workspaceRadius * 2
    : Math.max(...Object.values(getRoomDimensions(roomConfig ?? {})));
  return (
    <Grid
      position={[0, 0.001, 0]}
      args={[gridSize + 4, gridSize + 4]}
      cellSize={snapSize}
      cellThickness={0.45}
      cellColor="#334155"
      sectionSize={Math.max(snapSize * 4, 1)}
      sectionThickness={1}
      sectionColor="#64748b"
      fadeDistance={60}
      infiniteGrid={false}
    />
  );
}

// ─── Preview Mode FPS Controls ────────────────────────────────────────────────

function PreviewFpsMovement({ spawnPosition, spawnDirection, collisionEnabled, roomConfig, spaceType }) {
  const { camera } = useThree();
  const movement = useKeyboardMovement();
  const hasSpawnedRef = useRef(false);
  const dirRef = useRef(new Vector3());
  const sideRef = useRef(new Vector3());
  const upRef = useRef(new Vector3(0, 1, 0));
  const displacementRef = useRef(new Vector3());

  // Position and orient camera at spawn once on mount
  useEffect(() => {
    if (hasSpawnedRef.current) return;
    hasSpawnedRef.current = true;
    const [sx, sy, sz] = spawnPosition ?? [0, PLAYER_EYE_HEIGHT, 8];
    const eyeY = typeof sy === "number" && Number.isFinite(sy) ? sy : PLAYER_EYE_HEIGHT;
    camera.position.set(sx, eyeY, sz);

    const [dx, dy, dz] = spawnDirection ?? [0, 0, -1];
    const lookTarget = new Vector3(sx + dx * 10, eyeY + (dy ?? 0) * 10, sz + dz * 10);
    camera.lookAt(lookTarget);
    camera.updateMatrixWorld(true);
  }, [camera, spawnPosition, spawnDirection]);

  const roomBounds = useMemo(
    () => getMovementBounds(spaceType, roomConfig, collisionEnabled),
    [spaceType, roomConfig, collisionEnabled],
  );
  const moveSpeed = getWalkSpeed(roomConfig);

  useFrame((_, delta) => {
    if (!movement.forward && !movement.backward && !movement.left && !movement.right) return;

    const dir = dirRef.current;
    const side = sideRef.current;
    const up = upRef.current;
    const displacement = displacementRef.current;

    camera.getWorldDirection(dir);
    dir.y = 0;
    dir.normalize();
    side.crossVectors(dir, up).normalize();

    displacement.set(0, 0, 0);
    if (movement.forward) displacement.add(dir);
    if (movement.backward) displacement.sub(dir);
    if (movement.left) displacement.sub(side);
    if (movement.right) displacement.add(side);

    if (displacement.lengthSq() > 0) {
      displacement.normalize().multiplyScalar(moveSpeed * delta);
      const nextX = camera.position.x + displacement.x;
      const nextZ = camera.position.z + displacement.z;
      const clampedX = roomBounds ? Math.max(roomBounds.minX, Math.min(roomBounds.maxX, nextX)) : nextX;
      const clampedZ = roomBounds ? Math.max(roomBounds.minZ, Math.min(roomBounds.maxZ, nextZ)) : nextZ;
      camera.position.set(clampedX, camera.position.y, clampedZ);
    }
  });

  return null;
}

function PreviewCrosshairRaycaster({ placements, isLocked }) {
  const { raycaster, camera, scene } = useThree();
  const centerNdc = useMemo(() => new Vector2(0, 0), []);
  const lastHoveredId = useRef(null);
  const interactivePlacements = useMemo(
    () => placements.filter((p) => p.isInteractive !== false),
    [placements],
  );

  useFrame(() => {
    if (!isLocked) {
      if (lastHoveredId.current !== null) {
        useShowroomV2ViewerStore.getState().clearHover?.();
        lastHoveredId.current = null;
      }
      return;
    }

    raycaster.setFromCamera(centerNdc, camera);
    const meshPairs = [];
    interactivePlacements.forEach((p) => {
      const group = scene.getObjectByName(`placement-${p.id}`);
      if (group) {
        group.traverse((obj) => {
          if (obj.isMesh) meshPairs.push({ mesh: obj, id: p.id });
        });
      }
    });

    const intersects = raycaster.intersectObjects(meshPairs.map((m) => m.mesh), false);
    const hit = intersects[0];
    const hitId = hit && hit.distance <= INTERACTION_DISTANCE
      ? (meshPairs.find((m) => m.mesh === hit.object)?.id ?? null)
      : null;

    if (hitId !== lastHoveredId.current) {
      lastHoveredId.current = hitId;
    }
  });

  return null;
}

// Saves and restores editor camera when entering/exiting preview mode
function CameraStateManager({ isPreviewMode, savedCameraRef }) {
  const { camera } = useThree();
  const wasPreviewRef = useRef(isPreviewMode);

  useEffect(() => {
    const wasPreview = wasPreviewRef.current;
    wasPreviewRef.current = isPreviewMode;

    if (!wasPreview && isPreviewMode) {
      // Save current editor camera before entering preview
      savedCameraRef.current = {
        position: camera.position.toArray(),
        quaternion: [camera.quaternion.x, camera.quaternion.y, camera.quaternion.z, camera.quaternion.w],
      };
    } else if (wasPreview && !isPreviewMode && savedCameraRef.current) {
      // Restore editor camera
      const saved = savedCameraRef.current;
      camera.position.fromArray(saved.position);
      camera.quaternion.set(...saved.quaternion);
      camera.updateMatrixWorld(true);
      savedCameraRef.current = null;
    }
  }, [isPreviewMode, camera, savedCameraRef]);

  return null;
}

function EditorScene(props) {
  const [objects, setObjects] = useState(() => new Map());
  const objectsRef = useRef(objects);
  useEffect(() => { objectsRef.current = objects; });

  const registerObject = useCallback((id, object) => {
    setObjects((current) => {
      if (current.get(id) === object) return current;
      const next = new Map(current);
      if (object) next.set(id, object);
      else next.delete(id);
      return next;
    });
  }, []);

  // Snap-to-floor: process store request (nonce-based, same pattern as frameRequest)
  useEffect(() => {
    const req = props.snapToFloorRequest;
    if (!req?.nonce || !req?.id) return;
    const object = objectsRef.current.get(req.id);
    if (!object) return;
    const box = new Box3().setFromObject(object, true);
    const placement = props.placements?.find((p) => p.id === req.id);
    const currentY = placement ? (placement.position?.[1] ?? object.position.y) : object.position.y;
    const clampedY = computeFloorClamp(box, currentY);
    if (clampedY === null) return;
    object.position.y = clampedY;
    object.updateMatrixWorld(true);
    const pos = object.position.toArray();
    props.onTransformChange(req.id, { position: pos }, "Snap to floor");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.snapToFloorRequest?.nonce]);

  // Selected object: placement or spawn marker; suppress TransformControls when placement is locked
  const isSelectedLocked = !props.isSpawnSelected && props.selectedPlacementId
    && (props.lockedPlacementIds?.has(props.selectedPlacementId) ?? false);
  const selectedObject = isSelectedLocked ? null
    : props.isSpawnSelected
      ? (objects.get("spawn") ?? null)
      : (objects.get(props.selectedPlacementId) ?? null);

  const spawnPoint = props.showroom?.roomConfig?.spawnPoint ?? null;
  const collisionEnabled = props.showroom?.roomConfig?.collisionDefault ?? true;

  return (
    <ShowroomV2Scene
      showroom={props.showroom}
      placements={props.placements}
      mode={props.isPreviewMode ? "preview" : "editor"}
      selectedPlacementId={props.isPreviewMode ? null : props.selectedPlacementId}
      selectedSpawn={!props.isPreviewMode && props.isSpawnSelected}
      onPlacementClick={props.isPreviewMode ? undefined : props.onPlacementClick}
      onSpawnClick={props.isPreviewMode ? undefined : props.onSpawnClick}
      onObjectChange={registerObject}
    >
      <CameraStateManager
        isPreviewMode={props.isPreviewMode}
        savedCameraRef={props.savedCameraRef}
      />

      {!props.isPreviewMode && (
        <>
          <SceneControls
            selectedObject={selectedObject}
            selectedId={props.selectedPlacementId}
            isSpawnSelected={props.isSpawnSelected}
            objects={objects}
            showroom={props.showroom}
            gizmoMode={props.gizmoMode}
            transformSpace={props.transformSpace}
            snapEnabled={props.snapEnabled}
            snapSize={props.snapSize}
            frameRequest={props.frameRequest}
            onTransformChange={props.onTransformChange}
            onSpawnTransformChange={props.onSpawnTransformChange}
            onClearSelection={props.onClearSelection}
            cameraStateRef={props.cameraStateRef}
          />
          <EditorHelpers
            roomConfig={props.showroom.roomConfig}
            spaceType={props.showroom.spaceType}
            snapSize={props.snapEnabled ? props.snapSize : 1}
          />
        </>
      )}

      {props.isPreviewMode && (
        <>
          <PointerLockControls
            onLock={() => props.onPreviewLock?.(true)}
            onUnlock={() => props.onPreviewLock?.(false)}
          />
          <PreviewFpsMovement
            spawnPosition={spawnPoint?.position}
            spawnDirection={spawnPoint?.direction}
            collisionEnabled={collisionEnabled}
            roomConfig={props.showroom?.roomConfig}
            spaceType={props.showroom?.spaceType}
          />
          <PreviewCrosshairRaycaster placements={props.placements} isLocked={props.isPreviewLocked} />
        </>
      )}
    </ShowroomV2Scene>
  );
}

function ToolbarButton({ title, active, disabled, onClick, children }) {
  return <button type="button" title={title} aria-label={title} disabled={disabled} className={`v2-toolbar-btn${active ? " v2-toolbar-btn--active" : ""}`} onClick={onClick}>{children}</button>;
}

function EditorToolbar(props) {
  return (
    <div className="v2-toolbar">
      <div className="v2-toolbar-left">
        <ToolbarButton title="Back to Showrooms" onClick={props.onBack}>Back</ToolbarButton>
        <span className="v2-toolbar-title">{props.showroom.name}</span>
        <span className={`admin-status admin-status-${props.showroom.status.toLowerCase()}`}>{props.showroom.status}</span>
      </div>
      <div className="v2-toolbar-center">
        <ToolbarButton title="Move (T)" active={props.gizmoMode === "translate"} onClick={() => props.onGizmoMode("translate")}><Move3D size={15} /></ToolbarButton>
        <ToolbarButton title="Rotate (R)" active={props.gizmoMode === "rotate"} onClick={() => props.onGizmoMode("rotate")}><Rotate3D size={15} /></ToolbarButton>
        <ToolbarButton
          title="Scale (S)"
          active={props.gizmoMode === "scale"}
          disabled={props.isSpawnSelected}
          onClick={() => props.onGizmoMode("scale")}
        >
          <Scale3D size={15} />
        </ToolbarButton>
        <ToolbarButton title={`Coordinate space: ${props.transformSpace}`} onClick={() => props.onTransformSpace(props.transformSpace === "world" ? "local" : "world")}>{props.transformSpace}</ToolbarButton>
        <label className="v2-snap-toggle"><input type="checkbox" checked={props.snapEnabled} onChange={(event) => props.onToggleSnap(event.target.checked)} />Snap</label>
        <input aria-label="Snap size" className="v2-snap-input" type="number" min="0.05" step="0.05" value={props.snapSize} onChange={(event) => props.onSnapSize(Math.max(Number(event.target.value) || 0.25, 0.05))} />
        <span className="v2-toolbar-divider" />
        <ToolbarButton title="Undo (Ctrl+Z)" disabled={!props.canUndo} onClick={props.onUndo}><Undo2 size={15} /></ToolbarButton>
        <ToolbarButton title="Redo (Ctrl+Shift+Z)" disabled={!props.canRedo} onClick={props.onRedo}><Redo2 size={15} /></ToolbarButton>
        <ToolbarButton title="Frame selected (F)" disabled={!props.selectedPlacementId && !props.isSpawnSelected} onClick={props.onFrameSelected}><Focus size={15} /></ToolbarButton>
        <ToolbarButton title="Frame all (Home)" onClick={props.onFrameAll}><Home size={15} /></ToolbarButton>
        <ToolbarButton title="Duplicate selected (Ctrl+D)" disabled={!props.selectedPlacementId} onClick={() => props.onDuplicate()}><Copy size={15} /></ToolbarButton>
        <ToolbarButton title="Delete selected (Delete)" disabled={!props.selectedPlacementId} onClick={() => props.onDelete()}><Trash2 size={15} /></ToolbarButton>
      </div>
      <div className="v2-toolbar-right">
        <ToolbarButton title="Preview as visitor" onClick={props.onPreview}>Preview</ToolbarButton>
        <button
          type="button"
          className={`v2-toolbar-btn${props.saving ? " v2-toolbar-btn--loading" : ""}`}
          disabled={!props.isDirty || props.saving}
          aria-busy={props.saving}
          onClick={() => props.onSave()}
        >
          <Save size={14} />{props.saving ? "Saving…" : "Save"}
        </button>
        {props.hasDraft
          ? <button type="button" className={`v2-toolbar-btn v2-toolbar-btn--publish${props.saving ? " v2-toolbar-btn--loading" : ""}`} disabled={props.saving} aria-busy={props.saving} onClick={props.onPublish}>Publish changes</button>
          : props.showroom.status === "DRAFT" && <button type="button" className={`v2-toolbar-btn v2-toolbar-btn--publish${props.saving ? " v2-toolbar-btn--loading" : ""}`} disabled={props.saving} aria-busy={props.saving} onClick={props.onPublish}>Publish</button>
        }
      </div>
    </div>
  );
}

export function EditorCanvas(props) {
  const [isPreviewLocked, setIsPreviewLocked] = useState(false);
  const savedCameraRef = useRef(null);
  // Exposed to ShowroomEditorPage for "Set from camera" in spawn inspector
  const cameraStateRef = props.cameraStateRef;

  const initialCamera = useMemo(
    () => props.showroom.spaceType === "INFINITE_STUDIO" ? [0, 3, 8] : [0, 8, 9],
    [props.showroom.spaceType],
  );

  useEffect(() => {
    if (props.isPreviewMode) return undefined;
    function onKey(event) {
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))) return;
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && key === "z") {
        event.preventDefault();
        event.shiftKey ? props.onRedo() : props.onUndo();
      } else if ((event.ctrlKey || event.metaKey) && key === "s") {
        event.preventDefault();
        props.onSave();
      } else if ((event.ctrlKey || event.metaKey) && key === "d") {
        event.preventDefault();
        props.onDuplicate();
      } else if (key === "t") props.onGizmoMode("translate");
      else if (key === "r") props.onGizmoMode("rotate");
      else if (key === "s" && !props.isSpawnSelected) props.onGizmoMode("scale");
      else if (key === "f") props.onFrameSelected();
      else if (event.key === "Home") props.onFrameAll();
      else if (event.key === "Delete" || event.key === "Backspace") props.onDelete();
      else if (event.key === "Escape") props.onClearSelection();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [props]);

  return (
    <div className="v2-canvas-wrapper">
      {!props.isPreviewMode && <EditorToolbar {...props} />}
      <Canvas
        shadows="percentage"
        gl={{ antialias: true, preserveDrawingBuffer: true }}
        camera={{ position: initialCamera, fov: props.isPreviewMode ? 75 : 50 }}
        onPointerMissed={props.isPreviewMode ? undefined : props.onClearSelection}
      >
        <EditorScene
          {...props}
          isPreviewLocked={isPreviewLocked}
          onPreviewLock={setIsPreviewLocked}
          savedCameraRef={savedCameraRef}
          cameraStateRef={cameraStateRef}
        />
        {!props.isPreviewMode && (
          <GizmoHelper alignment="bottom-right" margin={[60, 60]}>
            <GizmoViewport axisColors={["#ef4444", "#22c55e", "#3b82f6"]} labelColor="white" />
          </GizmoHelper>
        )}
      </Canvas>

      {/* Editor onboarding hint */}
      {!props.isPreviewMode && props.placements.length === 0 && (
        <div className="v2-onboarding"><div className="v2-onboarding-card"><div className="v2-onboarding-title">Room is empty</div><div className="v2-onboarding-hint">Add a product from the left panel.<br />Right drag to orbit | Middle drag to pan | Wheel to zoom.</div></div></div>
      )}

      {/* Preview mode overlay */}
      {props.isPreviewMode && (
        <>
          <div className="v2-preview-banner">
            <span>Preview Mode</span>
            <button type="button" className="v2-toolbar-btn" onClick={props.onPreview}>Back to Edit</button>
          </div>
          {/* Crosshair */}
          {isPreviewLocked && (
            <div className="v2-crosshair" aria-hidden="true"><span /><span /></div>
          )}
          {/* Enter hint */}
          {!isPreviewLocked && (
            <div className="v2-enter-hint">
              <p>Click to enter first-person preview</p>
              <p className="v2-hint-keys">WASD to move · mouse to look · ESC to exit pointer lock</p>
            </div>
          )}
        </>
      )}
    </div>
  );
}
