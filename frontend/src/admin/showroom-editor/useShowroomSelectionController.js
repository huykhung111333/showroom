import { useCallback } from "react";
import { Raycaster, Vector3 } from "three";
import { CANVAS_TOOLS, getOverlappingPlacementCandidates, shouldClearSelectionFromPointer } from "../../showroom-v2/editorInteraction";
import { computeObjectBox, raycastRealGeometry } from "./canvasGeometryUtils";

/**
 * Keeps editor-only selection, hit disambiguation and focus motion together.
 * It accepts refs from the page rather than writing camera or selection state
 * into Zustand, so frame state remains local to the canvas owner.
 */
export function useShowroomSelectionController({
  activeCanvasTool,
  cancelWaypointPreviewRef,
  ceilingLights,
  clearEditorSelection,
  clickRaycasterRef,
  invalidateCanvas,
  localLights,
  modelRefs,
  modifierState,
  navigation,
  objectRefs,
  orbitRef,
  placingLightOnSurface,
  placements,
  pointerIntentRef,
  selectPlacement,
  selectedPlacementId,
  setLeftPanelTab,
  setLightAimPlacementId,
  setSelectedLightId,
  setSelectedLightKind,
  setSelectedLightObject,
  setSelectedWaypointId,
  visitorPreviewActive,
  waypointPreviewId,
}) {
  const focusWaypoint = useCallback((waypointId) => {
    if (!orbitRef.current) return;
    const waypoint = navigation.waypoints.find((item) => item.id === waypointId);
    if (!waypoint) return;
    const controls = orbitRef.current;
    const target = new Vector3(waypoint.position[0], 0.35, waypoint.position[2]);
    const direction = controls.object.position.clone().sub(controls.target || new Vector3()).normalize();
    if (!Number.isFinite(direction.length()) || direction.length() === 0) direction.set(1, 0.65, 1).normalize();
    controls.target.copy(target);
    controls.object.position.copy(target).add(direction.multiplyScalar(5));
    controls.update();
    invalidateCanvas();
  }, [invalidateCanvas, navigation.waypoints, orbitRef]);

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
  }, [invalidateCanvas, modelRefs, objectRefs, orbitRef]);

  const focusLightById = useCallback((lightId, lightKind = "ceiling") => {
    if (!orbitRef.current) return;
    const lights = lightKind === "local" ? localLights : ceilingLights;
    const light = lights.find((item) => item.id === lightId);
    if (!light) return;
    const controls = orbitRef.current;
    const target = new Vector3(light.position[0], light.position[1], light.position[2]);
    const direction = controls.object.position.clone().sub(controls.target || new Vector3()).normalize();
    if (!Number.isFinite(direction.length()) || direction.length() === 0) direction.set(1, 0.6, 1).normalize();
    controls.target.copy(target);
    controls.object.position.copy(target).add(direction.multiplyScalar(4));
    controls.update();
    invalidateCanvas();
  }, [ceilingLights, invalidateCanvas, localLights, orbitRef]);

  const handleSelectPlacement = useCallback((placementId, event) => {
    if (waypointPreviewId) cancelWaypointPreviewRef.current(false);
    setLeftPanelTab("scene");
    setSelectedWaypointId(null);
    setSelectedLightId(null);
    setSelectedLightKind(null);
    setSelectedLightObject(null);
    if (placementId) setLightAimPlacementId(placementId);
    const additive = Boolean(event?.ctrlKey || event?.metaKey);
    const anchorIndex = placements.findIndex((placement) => placement.id === selectedPlacementId);
    const targetIndex = placements.findIndex((placement) => placement.id === placementId);
    const rangeIds = event?.shiftKey && anchorIndex >= 0 && targetIndex >= 0
      ? placements.slice(Math.min(anchorIndex, targetIndex), Math.max(anchorIndex, targetIndex) + 1).map((placement) => placement.id)
      : null;
    selectPlacement(placementId, { additive, rangeIds });
  }, [cancelWaypointPreviewRef, placements, selectPlacement, selectedPlacementId, setLeftPanelTab, setLightAimPlacementId, setSelectedLightId, setSelectedLightKind, setSelectedLightObject, setSelectedWaypointId, waypointPreviewId]);

  const resolveClickedPlacement = useCallback((placementId, event) => {
    const candidates = getOverlappingPlacementCandidates(event?.intersections);
    if (candidates.length < 2 || !event?.ray) return placementId;
    if (!clickRaycasterRef.current) clickRaycasterRef.current = new Raycaster();
    const raycaster = clickRaycasterRef.current;
    raycaster.ray.copy(event.ray);
    let bestId = null;
    let bestDistance = Infinity;
    for (const candidateId of candidates) {
      const hit = raycastRealGeometry(raycaster, modelRefs.current.get(candidateId));
      if (hit && hit.distance < bestDistance) {
        bestDistance = hit.distance;
        bestId = candidateId;
      }
    }
    return bestId ?? placementId;
  }, [clickRaycasterRef, modelRefs]);

  const handleCanvasPlacementClick = useCallback((placementId, event) => {
    if (visitorPreviewActive || activeCanvasTool === CANVAS_TOOLS.CAMERA || modifierState.dragging || placingLightOnSurface) return;
    handleSelectPlacement(resolveClickedPlacement(placementId, event));
  }, [activeCanvasTool, handleSelectPlacement, modifierState.dragging, placingLightOnSurface, resolveClickedPlacement, visitorPreviewActive]);

  const handlePlacementDoubleClick = useCallback((placementId, event) => {
    if (visitorPreviewActive) return;
    const resolvedId = resolveClickedPlacement(placementId, event);
    handleSelectPlacement(resolvedId);
    focusPlacementById(resolvedId);
  }, [focusPlacementById, handleSelectPlacement, resolveClickedPlacement, visitorPreviewActive]);

  const handleSelectWaypoint = useCallback((waypointId) => {
    if (waypointPreviewId && waypointId !== waypointPreviewId) cancelWaypointPreviewRef.current(false);
    setLeftPanelTab("waypoints");
    selectPlacement(null);
    setSelectedLightId(null);
    setSelectedLightKind(null);
    setSelectedLightObject(null);
    setSelectedWaypointId(waypointId);
    focusWaypoint(waypointId);
  }, [cancelWaypointPreviewRef, focusWaypoint, selectPlacement, setLeftPanelTab, setSelectedLightId, setSelectedLightKind, setSelectedLightObject, setSelectedWaypointId, waypointPreviewId]);

  const handleSelectLight = useCallback((lightId, lightKind = "ceiling") => {
    if (waypointPreviewId) cancelWaypointPreviewRef.current(false);
    setLeftPanelTab("lighting");
    selectPlacement(null);
    setSelectedWaypointId(null);
    setSelectedLightObject(null);
    setSelectedLightId(lightId);
    setSelectedLightKind(lightId ? lightKind : null);
    if (lightId) focusLightById(lightId, lightKind);
  }, [cancelWaypointPreviewRef, focusLightById, selectPlacement, setLeftPanelTab, setSelectedLightId, setSelectedLightKind, setSelectedLightObject, setSelectedWaypointId, waypointPreviewId]);

  const handleSelectLightNoFocus = useCallback((lightId, lightKind = "ceiling") => {
    if (waypointPreviewId) cancelWaypointPreviewRef.current(false);
    setLeftPanelTab("lighting");
    selectPlacement(null);
    setSelectedWaypointId(null);
    setSelectedLightObject(null);
    setSelectedLightId(lightId);
    setSelectedLightKind(lightId ? lightKind : null);
  }, [cancelWaypointPreviewRef, selectPlacement, setLeftPanelTab, setSelectedLightId, setSelectedLightKind, setSelectedLightObject, setSelectedWaypointId, waypointPreviewId]);

  const handleCanvasPointerDown = useCallback((event) => {
    if (visitorPreviewActive) return;
    pointerIntentRef.current = {
      altKey: Boolean(event.altKey || modifierState.altKey), button: event.button,
      cameraTool: activeCanvasTool === CANVAS_TOOLS.CAMERA, clientX: event.clientX, clientY: event.clientY,
      rightMouse: Boolean(modifierState.rightMouse || event.button === 2), spaceKey: Boolean(modifierState.spaceKey), targetType: "background",
    };
  }, [activeCanvasTool, modifierState.altKey, modifierState.rightMouse, modifierState.spaceKey, pointerIntentRef, visitorPreviewActive]);

  const handleCanvasPointerUp = useCallback((event) => {
    if (pointerIntentRef.current) pointerIntentRef.current.lastUp = { clientX: event.clientX, clientY: event.clientY };
  }, [pointerIntentRef]);

  const handlePointerMissed = useCallback((event) => {
    if (visitorPreviewActive) return;
    if (placingLightOnSurface) {
      pointerIntentRef.current = null;
      return;
    }
    const pointerDown = pointerIntentRef.current ?? {
      altKey: Boolean(event.altKey || modifierState.altKey), button: event.button,
      cameraTool: activeCanvasTool === CANVAS_TOOLS.CAMERA, clientX: event.clientX, clientY: event.clientY,
      rightMouse: Boolean(modifierState.rightMouse || event.button === 2), spaceKey: Boolean(modifierState.spaceKey), targetType: "background",
    };
    const pointerUp = pointerDown.lastUp ?? { clientX: event.clientX, clientY: event.clientY };
    if (shouldClearSelectionFromPointer(pointerDown, pointerUp) && !modifierState.dragging) clearEditorSelection();
    pointerIntentRef.current = null;
  }, [activeCanvasTool, clearEditorSelection, modifierState.altKey, modifierState.dragging, modifierState.rightMouse, modifierState.spaceKey, placingLightOnSurface, pointerIntentRef, visitorPreviewActive]);

  return {
    focusLightById,
    focusPlacementById,
    focusWaypoint,
    handleCanvasPlacementClick,
    handleCanvasPointerDown,
    handleCanvasPointerUp,
    handlePlacementDoubleClick,
    handlePointerMissed,
    handleSelectLight,
    handleSelectLightNoFocus,
    handleSelectPlacement,
    handleSelectWaypoint,
  };
}
