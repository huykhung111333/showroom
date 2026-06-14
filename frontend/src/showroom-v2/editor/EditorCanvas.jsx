import { Canvas, useThree } from "@react-three/fiber";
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
import { GizmoHelper, GizmoViewport, Grid, OrbitControls, TransformControls } from "@react-three/drei";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Box3, Vector3 } from "three";
import { ShowroomV2Scene } from "../ShowroomV2Scene";
import { getInfiniteStudioConfig, getRoomDimensions } from "../roomGeometry";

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

function SceneControls({
  selectedObject,
  selectedPlacementId,
  objects,
  showroom,
  gizmoMode,
  transformSpace,
  snapEnabled,
  snapSize,
  frameRequest,
  onTransformChange,
  onClearSelection,
}) {
  const { camera } = useThree();
  const orbitRef = useRef();
  const transformRef = useRef();
  const dragStartRef = useRef(null);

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

  return (
    <>
      <OrbitControls
        ref={orbitRef}
        makeDefault
        enableDamping
        mouseButtons={{ LEFT: 2, MIDDLE: 1, RIGHT: 0 }}
      />
      {selectedObject && (
        <TransformControls
          ref={transformRef}
          object={selectedObject}
          mode={gizmoMode}
          space={transformSpace}
          translationSnap={snapEnabled ? snapSize : null}
          rotationSnap={snapEnabled ? Math.PI / 12 : null}
          scaleSnap={snapEnabled ? 0.1 : null}
          onMouseDown={() => {
            dragStartRef.current = {
              position: selectedObject.position.toArray(),
              rotation: [selectedObject.rotation.x, selectedObject.rotation.y, selectedObject.rotation.z],
              scale: selectedObject.scale.toArray(),
            };
            if (orbitRef.current) orbitRef.current.enabled = false;
          }}
          onMouseUp={() => {
            if (orbitRef.current) orbitRef.current.enabled = true;
            if (!dragStartRef.current) return;
            const next = {
              position: selectedObject.position.toArray(),
              rotation: [selectedObject.rotation.x, selectedObject.rotation.y, selectedObject.rotation.z],
              scale: selectedObject.scale.toArray().map((value) => Math.max(value, 0.001)),
            };
            dragStartRef.current = null;
            onTransformChange(selectedPlacementId, next, `${gizmoMode} placement`);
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

function EditorScene(props) {
  const [objects, setObjects] = useState(() => new Map());
  const registerObject = useCallback((id, object) => {
    setObjects((current) => {
      if (current.get(id) === object) return current;
      const next = new Map(current);
      if (object) next.set(id, object);
      else next.delete(id);
      return next;
    });
  }, []);
  const selectedObject = objects.get(props.selectedPlacementId) ?? null;

  return (
    <ShowroomV2Scene
      showroom={props.showroom}
      placements={props.placements}
      mode={props.isPreviewMode ? "preview" : "editor"}
      selectedPlacementId={props.isPreviewMode ? null : props.selectedPlacementId}
      onPlacementClick={props.isPreviewMode ? undefined : props.onPlacementClick}
      onPlacementObjectChange={registerObject}
    >
      {!props.isPreviewMode && (
        <>
          <SceneControls
            selectedObject={selectedObject}
            selectedPlacementId={props.selectedPlacementId}
            objects={objects}
            showroom={props.showroom}
            gizmoMode={props.gizmoMode}
            transformSpace={props.transformSpace}
            snapEnabled={props.snapEnabled}
            snapSize={props.snapSize}
            frameRequest={props.frameRequest}
            onTransformChange={props.onTransformChange}
            onClearSelection={props.onClearSelection}
          />
          <EditorHelpers roomConfig={props.showroom.roomConfig} spaceType={props.showroom.spaceType} snapSize={props.snapEnabled ? props.snapSize : 1} />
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
        <ToolbarButton title="Scale (S)" active={props.gizmoMode === "scale"} onClick={() => props.onGizmoMode("scale")}><Scale3D size={15} /></ToolbarButton>
        <ToolbarButton title={`Coordinate space: ${props.transformSpace}`} onClick={() => props.onTransformSpace(props.transformSpace === "world" ? "local" : "world")}>{props.transformSpace}</ToolbarButton>
        <label className="v2-snap-toggle"><input type="checkbox" checked={props.snapEnabled} onChange={(event) => props.onToggleSnap(event.target.checked)} />Snap</label>
        <input aria-label="Snap size" className="v2-snap-input" type="number" min="0.05" step="0.05" value={props.snapSize} onChange={(event) => props.onSnapSize(Math.max(Number(event.target.value) || 0.25, 0.05))} />
        <span className="v2-toolbar-divider" />
        <ToolbarButton title="Undo (Ctrl+Z)" disabled={!props.canUndo} onClick={props.onUndo}><Undo2 size={15} /></ToolbarButton>
        <ToolbarButton title="Redo (Ctrl+Shift+Z)" disabled={!props.canRedo} onClick={props.onRedo}><Redo2 size={15} /></ToolbarButton>
        <ToolbarButton title="Frame selected (F)" disabled={!props.selectedPlacementId} onClick={props.onFrameSelected}><Focus size={15} /></ToolbarButton>
        <ToolbarButton title="Frame all (Home)" onClick={props.onFrameAll}><Home size={15} /></ToolbarButton>
        <ToolbarButton title="Duplicate selected (Ctrl+D)" disabled={!props.selectedPlacementId} onClick={() => props.onDuplicate()}><Copy size={15} /></ToolbarButton>
        <ToolbarButton title="Delete selected (Delete)" disabled={!props.selectedPlacementId} onClick={() => props.onDelete()}><Trash2 size={15} /></ToolbarButton>
      </div>
      <div className="v2-toolbar-right">
        <ToolbarButton title="Preview as visitor" onClick={props.onPreview}>Preview</ToolbarButton>
        <ToolbarButton title="Save complete snapshot" disabled={!props.isDirty || props.saving} onClick={() => props.onSave()}><Save size={14} />{props.saving ? "Saving..." : "Save"}</ToolbarButton>
        {props.showroom.status === "DRAFT" && <button type="button" className="v2-toolbar-btn v2-toolbar-btn--publish" disabled={props.saving} onClick={props.onPublish}>Publish</button>}
      </div>
    </div>
  );
}

export function EditorCanvas(props) {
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
      else if (key === "s") props.onGizmoMode("scale");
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
      <EditorToolbar {...props} />
      <Canvas
        shadows="percentage"
        gl={{ antialias: true, preserveDrawingBuffer: true }}
        camera={{ position: initialCamera, fov: props.isPreviewMode ? 75 : 50 }}
        onPointerMissed={props.onClearSelection}
      >
        <EditorScene {...props} />
        {!props.isPreviewMode && (
          <GizmoHelper alignment="bottom-right" margin={[60, 60]}>
            <GizmoViewport axisColors={["#ef4444", "#22c55e", "#3b82f6"]} labelColor="white" />
          </GizmoHelper>
        )}
      </Canvas>
      {!props.isPreviewMode && props.placements.length === 0 && (
        <div className="v2-onboarding"><div className="v2-onboarding-card"><div className="v2-onboarding-title">Room is empty</div><div className="v2-onboarding-hint">Add a product from the left panel.<br />Right drag to orbit | Middle drag to pan | Wheel to zoom.</div></div></div>
      )}
      {props.isPreviewMode && <div className="v2-preview-banner"><span>Preview Mode</span><button type="button" className="v2-toolbar-btn" onClick={props.onPreview}>Back to Edit</button></div>}
    </div>
  );
}
