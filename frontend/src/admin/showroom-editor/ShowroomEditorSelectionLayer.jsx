import { TransformControls } from "@react-three/drei";
import { roundTransform } from "../showroomEditorHelpers";
import {
  EditorWaypointConnections,
  EditorWaypointMarker,
  LightGizmoAnchor,
  SpawnPointGizmo,
  WaypointGizmoAnchor,
} from "./CanvasBridges";

/**
 * Canvas-only transform and selection helpers. It intentionally owns no draft
 * state: every mutation is delegated to the page's existing command handlers.
 */
export function ShowroomEditorSelectionLayer({
  activeTransformMode,
  clearEditorSelection,
  eyeHeight,
  handlePlaceWaypointAt,
  handleWaypointMarkerClick,
  hoveredWaypointId,
  invalidateCanvas,
  leftPanelTab,
  navigation,
  navigationAnalysis,
  orbitRef,
  placingWaypoint,
  selectedLight,
  selectedLightId,
  selectedLightObject,
  selectedObject,
  selectedPlacement,
  selectedWaypoint,
  selectedWaypointId,
  selectedWaypointObject,
  setModifierState,
  setSelectedLightObject,
  setSelectedWaypointObject,
  setSpawnObject,
  setTransformDragging,
  setTransformFromLight,
  setTransformFromObject,
  setTransformFromWaypoint,
  setSpawnFromObject,
  spawnObject,
  spawnPoint,
  spawnRef,
  transformSnap,
  transformSnapBypassed,
  visitorPreviewActive,
  waypointPreviewId,
}) {
  function beginTransform() {
    setTransformDragging(true);
    setModifierState((current) => ({ ...current, dragging: true }));
    if (orbitRef.current) orbitRef.current.enabled = false;
  }

  function finishTransform(commit) {
    setTransformDragging(false);
    setModifierState((current) => ({ ...current, dragging: false }));
    if (orbitRef.current) orbitRef.current.enabled = true;
    commit();
    invalidateCanvas();
  }

  if (visitorPreviewActive) return null;

  return <>
    {selectedObject && !selectedPlacement?.editorLocked && activeTransformMode && (
      <TransformControls
        object={selectedObject}
        mode={activeTransformMode}
        translationSnap={transformSnap.enabled && !transformSnapBypassed ? transformSnap.translate : undefined}
        rotationSnap={transformSnap.enabled && !transformSnapBypassed ? transformSnap.rotate : undefined}
        scaleSnap={transformSnap.enabled && !transformSnapBypassed ? transformSnap.scale : undefined}
        onChange={invalidateCanvas}
        onObjectChange={invalidateCanvas}
        onMouseDown={beginTransform}
        onMouseUp={() => finishTransform(setTransformFromObject)}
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
        onMouseDown={beginTransform}
        onMouseUp={() => finishTransform(setSpawnFromObject)}
      />
    )}
    {selectedLight && !selectedPlacement && !selectedWaypoint && (
      <LightGizmoAnchor
        key={selectedLightId}
        position={selectedLight.position}
        onRef={(obj) => setSelectedLightObject((cur) => cur === obj ? cur : obj)}
      />
    )}
    {selectedLight && selectedLightObject && !selectedPlacement && !selectedWaypoint && (
      <TransformControls
        object={selectedLightObject}
        mode="translate"
        onChange={invalidateCanvas}
        onObjectChange={invalidateCanvas}
        onMouseDown={beginTransform}
        onMouseUp={() => finishTransform(setTransformFromLight)}
      />
    )}
    {selectedWaypoint && !selectedPlacement && !selectedLight && (
      <WaypointGizmoAnchor
        key={selectedWaypointId}
        position={selectedWaypoint.position}
        onRef={(obj) => setSelectedWaypointObject((cur) => cur === obj ? cur : obj)}
      />
    )}
    {selectedWaypointObject && !waypointPreviewId && !selectedPlacement && !selectedLight && (
      <TransformControls
        object={selectedWaypointObject}
        mode="translate"
        showY={false}
        onChange={invalidateCanvas}
        onObjectChange={() => {
          // Three.js scene objects are mutable. Clamp the transformed waypoint
          // before the next demand-frame so it never renders off the floor.
          // eslint-disable-next-line react-hooks/immutability
          selectedWaypointObject.position.y = 0;
          invalidateCanvas();
        }}
        onMouseDown={beginTransform}
        onMouseUp={() => finishTransform(setTransformFromWaypoint)}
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
          navigationAnalysis.unreachableIds.includes(waypoint.id)
          || navigationAnalysis.outOfBoundsIds.includes(waypoint.id)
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
  </>;
}
