import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import { getEyeHeight, yawDegreesToDirection } from "../roomGeometry";
import {
  computeTransitionDurationMs,
  interpolateFacingYawDeg,
  normalizeNavigationConfig,
  resolveEasing,
} from "../waypointNavigation";
import { WaypointMarker } from "./WaypointMarker";

function applyCameraPose(camera, position, yawDeg) {
  camera.position.set(position[0], position[1], position[2]);
  const direction = yawDegreesToDirection(yawDeg);
  camera.lookAt(position[0] + direction[0], position[1] + direction[1], position[2] + direction[2]);
}

// When first entering the showroom, face toward the first connected waypoint so
// the visitor immediately sees a navigation marker. The stored facingYaw is used
// as the arrival direction when *transitioning to* a waypoint, not for entry.
function computeEntryFacingYaw(entryWaypoint, waypointsById) {
  const firstConnectedId = entryWaypoint?.connectsTo?.[0];
  const firstConnected = firstConnectedId ? waypointsById.get(firstConnectedId) : null;
  if (!firstConnected) return entryWaypoint?.facingYaw ?? 0;
  const dx = firstConnected.position[0] - entryWaypoint.position[0];
  const dz = firstConnected.position[2] - entryWaypoint.position[2];
  // matches directionToYawDegrees: yaw = atan2(dx, -dz) in degrees
  return Math.round(Math.atan2(dx, -dz) * (180 / Math.PI));
}

export function WaypointNavigation({ navigation, showroom }) {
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

  useEffect(() => {
    if (!entryWaypoint) return;
    const eyeHeight = getEyeHeight(showroom?.roomConfig);
    const entryFacingYaw = computeEntryFacingYaw(entryWaypoint, waypointsById);
    applyCameraPose(
      camera,
      [entryWaypoint.position[0], entryWaypoint.position[1] + eyeHeight, entryWaypoint.position[2]],
      entryFacingYaw,
    );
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
      fromYaw: from.facingYaw ?? 0,
      toYaw: to.facingYaw ?? 0,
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
    applyCameraPose(camera, position, yaw);
    if (t >= 1) {
      transitionRef.current = null;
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
        return <WaypointMarker key={targetId} navigation={config} waypoint={target} onClick={startTransition} />;
      })}
    </>
  );
}
