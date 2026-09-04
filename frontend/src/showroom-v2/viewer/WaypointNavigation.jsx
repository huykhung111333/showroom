import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import { useShowroomV2ViewerStore } from "../../stores/showroomV2ViewerStore";
import { getEyeHeight } from "../roomGeometry";
import {
  clampPitchDeg,
  computeTransitionDurationMs,
  interpolateFacingYawDeg,
  interpolatePitchDeg,
  normalizeNavigationConfig,
  resolveEasing,
  yawPitchToDirection,
} from "../waypointNavigation";
import { WaypointMarker } from "./WaypointMarker";

const LOOK_SENSITIVITY_DEG_PER_PX = 0.2;

function applyCameraPose(camera, position, yawDeg, pitchDeg = 0) {
  camera.position.set(position[0], position[1], position[2]);
  const direction = yawPitchToDirection(yawDeg, pitchDeg);
  camera.lookAt(position[0] + direction[0], position[1] + direction[1], position[2] + direction[2]);
}

// Lets the visitor freely drag-to-look (yaw + pitch) while stationary at any
// waypoint, without requiring pointer-lock (consistent with "click thường,
// không pointer-lock" for marker navigation). Disabled while transitioning —
// look direction is system-controlled (interpolated facingYaw) during transit.
function useFreeLook(enabled) {
  const { camera, gl } = useThree();
  const yawRef = useRef(0);
  const pitchRef = useRef(0);
  const draggingRef = useRef(false);
  const lastRef = useRef({ x: 0, y: 0 });

  useEffect(() => {
    if (!enabled) return undefined;
    const dom = gl.domElement;
    function onPointerDown(event) {
      draggingRef.current = true;
      lastRef.current = { x: event.clientX, y: event.clientY };
      useShowroomV2ViewerStore.getState().markLookDragged();
    }
    function onPointerMove(event) {
      if (!draggingRef.current) return;
      const dx = event.clientX - lastRef.current.x;
      const dy = event.clientY - lastRef.current.y;
      lastRef.current = { x: event.clientX, y: event.clientY };
      yawRef.current += dx * LOOK_SENSITIVITY_DEG_PER_PX;
      pitchRef.current = clampPitchDeg(pitchRef.current - dy * LOOK_SENSITIVITY_DEG_PER_PX);
    }
    function onPointerUp() {
      draggingRef.current = false;
    }
    dom.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    return () => {
      dom.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      draggingRef.current = false;
    };
  }, [enabled, gl]);

  useFrame(() => {
    if (!enabled) return;
    const direction = yawPitchToDirection(yawRef.current, pitchRef.current);
    camera.lookAt(
      camera.position.x + direction[0],
      camera.position.y + direction[1],
      camera.position.z + direction[2],
    );
  });

  return { yawRef, pitchRef };
}

export function WaypointNavigation({ navigation, pointerIntent, showroom }) {
  const { camera } = useThree();
  const config = normalizeNavigationConfig(navigation);
  const waypointsById = useMemo(() => new Map(config.waypoints.map((w) => [w.id, w])), [config.waypoints]);
  const entryWaypoint = useMemo(
    () => config.waypoints.find((w) => w.isEntry) ?? config.waypoints[0] ?? null,
    [config.waypoints],
  );
  const [currentWaypointId, setCurrentWaypointId] = useState(() => entryWaypoint?.id ?? null);
  const [transitioning, setTransitioning] = useState(false);
  const transitionRef = useRef(null);
  const { yawRef, pitchRef } = useFreeLook(!transitioning);

  useEffect(() => {
    if (!entryWaypoint) return;
    const eyeHeight = getEyeHeight(showroom?.roomConfig);
    const facingYaw = entryWaypoint.facingYaw ?? 0;
    applyCameraPose(
      camera,
      [entryWaypoint.position[0], entryWaypoint.position[1] + eyeHeight, entryWaypoint.position[2]],
      facingYaw,
      entryWaypoint.facingPitch ?? 0,
    );
    yawRef.current = facingYaw;
    pitchRef.current = 0;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entryWaypoint?.id, showroom]);

  function startTransition(targetId) {
    if (transitionRef.current) return;
    const from = waypointsById.get(currentWaypointId);
    const to = waypointsById.get(targetId);
    if (!from || !to || !from.connectsTo.includes(targetId)) return;
    const eyeHeight = getEyeHeight(showroom?.roomConfig);
    const fromPosition = [from.position[0], from.position[1] + eyeHeight, from.position[2]];
    const toPosition = [to.position[0], to.position[1] + eyeHeight, to.position[2]];
    const distance = Math.hypot(toPosition[0] - fromPosition[0], toPosition[2] - fromPosition[2]);
    transitionRef.current = {
      fromPosition,
      toPosition,
      // Start from wherever the visitor was actually looking (yawRef/pitchRef,
      // live-updated by free-look), not the waypoint's authored facingYaw —
      // using the authored value here made the camera snap to that fixed
      // direction the instant a transition started, discarding whatever
      // direction the visitor had freely looked toward.
      fromYaw: yawRef.current ?? (from.facingYaw ?? 0),
      toYaw: to.facingYaw ?? 0,
      fromPitch: pitchRef.current ?? 0,
      toPitch: to.facingPitch ?? 0,
      toId: to.id,
      durationMs: computeTransitionDurationMs(distance, config),
      elapsedMs: 0,
    };
    setTransitioning(true);
  }

  useFrame((_, delta) => {
    const transition = transitionRef.current;
    if (!transition) return;
    transition.elapsedMs += delta * 1000;
    const t = Math.min(1, transition.elapsedMs / transition.durationMs);
    const easing = resolveEasing(config.easingId);
    const easedT = easing(t);
    const position = [
      transition.fromPosition[0] + (transition.toPosition[0] - transition.fromPosition[0]) * easedT,
      transition.fromPosition[1] + (transition.toPosition[1] - transition.fromPosition[1]) * easedT,
      transition.fromPosition[2] + (transition.toPosition[2] - transition.fromPosition[2]) * easedT,
    ];
    const yaw = interpolateFacingYawDeg(transition.fromYaw, transition.toYaw, t, config);
    const pitch = interpolatePitchDeg(transition.fromPitch, transition.toPitch, easedT);
    applyCameraPose(camera, position, yaw, pitch);
    if (t >= 1) {
      transitionRef.current = null;
      yawRef.current = transition.toYaw;
      pitchRef.current = transition.toPitch;
      setCurrentWaypointId(transition.toId);
      setTransitioning(false);
    }
  });

  if (!currentWaypointId || transitioning) return null;
  const currentWaypoint = waypointsById.get(currentWaypointId);
  if (!currentWaypoint) return null;

  return (
    <>
      {currentWaypoint.connectsTo.map((targetId) => {
        const target = waypointsById.get(targetId);
        if (!target) return null;
        return <WaypointMarker key={targetId} navigation={config} pointerIntent={pointerIntent} waypoint={target} onClick={startTransition} />;
      })}
    </>
  );
}
