import { useCallback, useEffect, useRef, useState } from "react";
import { yawPitchToDirection } from "../../showroom-v2/waypointNavigation";
import { CANVAS_TOOLS } from "../../showroom-v2/editorInteraction";
import { recordShowroomEditorEvent } from "../../monitoring";

/** Local-only visitor preview that restores the authoring camera and tool. */
export function useShowroomVisitorPreview({
  cancelWaypointPreviewRef,
  eyeHeight,
  invalidateCanvas,
  navigation,
  orbitRef,
  requestedCanvasTool,
  setCanvasTool,
  spawnPoint,
}) {
  const [visitorPreviewActive, setVisitorPreviewActive] = useState(false);
  const restoreRef = useRef(null);

  const enterVisitorPreview = useCallback(() => {
    if (!orbitRef.current || visitorPreviewActive) return;
    cancelWaypointPreviewRef.current(false);
    const controls = orbitRef.current;
    restoreRef.current = {
      activeTool: requestedCanvasTool,
      position: controls.object.position.toArray(),
      target: controls.target.toArray(),
    };
    const entry = navigation.mode === "guided_waypoints"
      ? navigation.waypoints.find((waypoint) => waypoint.isEntry) ?? navigation.waypoints[0]
      : null;
    const position = entry
      ? [entry.position[0], entry.position[1] + eyeHeight, entry.position[2]]
      : [spawnPoint.position[0], spawnPoint.position[1] + eyeHeight, spawnPoint.position[2]];
    const direction = entry
      ? yawPitchToDirection(entry.facingYaw ?? 0, entry.facingPitch ?? 0)
      : spawnPoint.direction;
    controls.object.position.fromArray(position);
    controls.target.set(position[0] + direction[0], position[1] + direction[1], position[2] + direction[2]);
    controls.update();
    setCanvasTool(CANVAS_TOOLS.CAMERA);
    setVisitorPreviewActive(true);
    recordShowroomEditorEvent("showroom_editor.preview_entered", { source: "in_editor", result: "succeeded" });
    invalidateCanvas();
  }, [cancelWaypointPreviewRef, eyeHeight, invalidateCanvas, navigation.mode, navigation.waypoints, orbitRef, requestedCanvasTool, setCanvasTool, spawnPoint, visitorPreviewActive]);

  const exitVisitorPreview = useCallback(() => {
    const restore = restoreRef.current;
    if (restore && orbitRef.current) {
      orbitRef.current.object.position.fromArray(restore.position);
      orbitRef.current.target.fromArray(restore.target);
      orbitRef.current.update();
      setCanvasTool(restore.activeTool);
    }
    restoreRef.current = null;
    setVisitorPreviewActive(false);
    invalidateCanvas();
  }, [invalidateCanvas, orbitRef, setCanvasTool]);

  useEffect(() => {
    if (!visitorPreviewActive) return undefined;
    const onKeyDown = (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      exitVisitorPreview();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [exitVisitorPreview, visitorPreviewActive]);

  return { enterVisitorPreview, exitVisitorPreview, visitorPreviewActive };
}
