import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useFrame, useThree } from "@react-three/fiber";
import { Html, useProgress } from "@react-three/drei";
import { Plane, Raycaster, Vector3 } from "three";
import { directionToYaw } from "../showroomEditorHelpers";
import { createActiveRenderSample, updateActiveRenderSample } from "../../showroom-v2/scenePerformance";
import { WAYPOINT_MARKER_SHAPES } from "../../showroom-v2/waypointNavigation";
import { readRenderer } from "./canvasGeometryUtils";

/**
 * X3 (MAINT-001): the editor canvas's non-visual bridges (performance/
 * resource/raycast) and 3D gizmo/marker components, extracted verbatim out
 * of ShowroomEditorPage.jsx — no behavior change, just moved. Grouped
 * together because they're all render-tree children of the same <Canvas>
 * and only make sense inside it (they call useThree/useFrame/useProgress).
 * See tasks/plan.md Phase 6 for the full X3 sequencing notes.
 */
const UP_AXIS = Object.freeze(new Vector3(0, 1, 0));

export function CanvasPerformanceBridge({ onInvalidateReady, onMetrics, versionKey }) {
  const { gl, invalidate } = useThree();
  const sampleRef = useRef(createActiveRenderSample());
  const idleTimerRef = useRef(null);
  const lastRendererMetricsRef = useRef(null);

  useEffect(() => {
    onInvalidateReady?.(invalidate);
    invalidate();
    return () => onInvalidateReady?.(null);
  }, [invalidate, onInvalidateReady]);

  useEffect(() => {
    invalidate();
  }, [invalidate, versionKey]);

  useEffect(() => {
    const markIdle = () => {
      sampleRef.current = createActiveRenderSample();
      if (lastRendererMetricsRef.current) {
        onMetrics?.({ ...lastRendererMetricsRef.current, fps: null, p95FrameTimeMs: null });
      }
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") markIdle();
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    };
  }, [onMetrics]);

  useFrame(() => {
    const timing = updateActiveRenderSample(sampleRef.current, performance.now());
    sampleRef.current = timing.sample;
    const renderer = readRenderer(gl);
    const rendererMetrics = {
      drawCalls: gl.info.render.calls,
      geometries: gl.info.memory.geometries,
      renderer,
      textures: gl.info.memory.textures,
      triangles: gl.info.render.triangles,
    };
    lastRendererMetricsRef.current = rendererMetrics;

    if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    idleTimerRef.current = window.setTimeout(() => {
      sampleRef.current = createActiveRenderSample();
      onMetrics?.({ ...lastRendererMetricsRef.current, fps: null, p95FrameTimeMs: null });
    }, 750);

    if (timing.metrics) onMetrics?.({ ...rendererMetrics, ...timing.metrics });
  });

  return null;
}

export function CanvasResourceBridge({ onProgress }) {
  const progress = useProgress();
  useEffect(() => {
    onProgress?.({
      active: Boolean(progress.active),
      errors: progress.errors ?? [],
      item: progress.item ?? "",
      loaded: progress.loaded ?? 0,
      progress: progress.progress ?? 100,
      total: progress.total ?? 0,
    });
  }, [onProgress, progress.active, progress.errors, progress.item, progress.loaded, progress.progress, progress.total]);
  return null;
}

export function SpawnPointGizmo({ direction, eyeHeight, onObjectRef, onSelect, position }) {
  const { t } = useTranslation("showroomEditor");
  const ref = useRef(null);
  const yaw = directionToYaw(direction);
  useEffect(() => {
    if (!ref.current) return;
    ref.current.position.set(position[0], 0, position[2]);
  }, [position]);
  return (
    <group
      name="showroom-spawn-point"
      ref={(object) => {
        ref.current = object;
        onObjectRef?.(object);
      }}
      position={[position[0], 0, position[2]]}
      onClick={(event) => {
        event.stopPropagation();
        onSelect?.();
      }}
    >
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.035, 0]}>
        <ringGeometry args={[0.32, 0.42, 40]} />
        <meshBasicMaterial color="#22c55e" transparent opacity={0.9} depthWrite={false} />
      </mesh>
      <group rotation={[0, yaw, 0]} position={[0, 0.08, 0]}>
        <mesh position={[0, 0, -0.42]}>
          <boxGeometry args={[0.08, 0.05, 0.72]} />
          <meshBasicMaterial color="#22c55e" />
        </mesh>
        <mesh position={[0, 0, -0.86]} rotation={[Math.PI / 2, 0, 0]}>
          <coneGeometry args={[0.16, 0.28, 24]} />
          <meshBasicMaterial color="#22c55e" />
        </mesh>
      </group>
      <mesh position={[0, eyeHeight / 2, 0]}>
        <cylinderGeometry args={[0.018, 0.018, eyeHeight, 10]} />
        <meshBasicMaterial color="#16a34a" transparent opacity={0.75} />
      </mesh>
      <mesh position={[0, eyeHeight, 0]}>
        <sphereGeometry args={[0.09, 18, 10]} />
        <meshBasicMaterial color="#22c55e" />
      </mesh>
      <Html center position={[0, eyeHeight + 0.35, 0]} distanceFactor={10}>
        <span className="v2-placement-canvas-badge v2-placement-canvas-badge--spawn">{t("waypoints.spawnBadge")}</span>
      </Html>
    </group>
  );
}

export function RaycastBridge({ onReady }) {
  const { camera } = useThree();
  useEffect(() => {
    const raycaster = new Raycaster();
    const plane = new Plane();
    const planePoint = new Vector3();
    const api = {
      // Procedural rooms (BlankRoom/InfiniteStudio) have no real ceiling
      // mesh to raycast against, so "click to place on ceiling" intersects
      // the click ray with a virtual horizontal plane at ceiling height
      // instead. This also sidesteps the studio-backdrop skybox sphere,
      // which used to get hit by mistake when no closer geometry existed.
      raycastCeilingPlane(ndcX, ndcY, ceilingY) {
        raycaster.setFromCamera({ x: ndcX, y: ndcY }, camera);
        plane.setFromNormalAndCoplanarPoint(UP_AXIS, planePoint.set(0, ceilingY, 0));
        const point = new Vector3();
        return raycaster.ray.intersectPlane(plane, point) ? { point } : null;
      },
    };
    onReady?.(api);
    return () => onReady?.(null);
  }, [camera, onReady]);
  return null;
}

export function LightGizmoAnchor({ position, onRef }) {
  // Use a stable callback ref (fires during R3F's commit, not useEffect) so the
  // object is already parented in the scene when onRef is called. useEffect-based
  // notification can fire after strict-mode cleanup removes the object from the
  // scene, causing TransformControls to warn "must be part of the scene graph".
  const onRefRef = useRef(onRef);
  useLayoutEffect(() => {
    onRefRef.current = onRef;
  }, [onRef]);
  const handleRef = useCallback((obj) => {
    onRefRef.current?.(obj ?? null);
  }, []);
  return <object3D ref={handleRef} position={[position[0], position[1], position[2]]} />;
}

// Same stable-callback-ref pattern as LightGizmoAnchor. Waypoints are always
// floor-level, so only x/z from `position` are used — the TransformControls
// binding forces y back to 0 on every drag via onObjectChange.
export function WaypointGizmoAnchor({ position, onRef }) {
  const onRefRef = useRef(onRef);
  useLayoutEffect(() => {
    onRefRef.current = onRef;
  }, [onRef]);
  const handleRef = useCallback((obj) => {
    onRefRef.current?.(obj ?? null);
  }, []);
  return <object3D ref={handleRef} position={[position[0], 0, position[2]]} />;
}

export function EditorWaypointConnections({ active, highlightedWaypointId, invalidEdges, unreachableIds, waypoints }) {
  const byId = new Map(waypoints.map((waypoint) => [waypoint.id, waypoint]));
  const invalidKeys = new Set(invalidEdges.map((edge) => `${edge.fromId}:${edge.toId}`));
  const unreachableSet = new Set(unreachableIds);
  const rendered = new Set();
  const segments = [];
  for (const waypoint of waypoints) {
    for (const targetId of waypoint.connectsTo ?? []) {
      const target = byId.get(targetId);
      if (!target) continue;
      const reverseKey = `${targetId}:${waypoint.id}`;
      const forwardKey = `${waypoint.id}:${targetId}`;
      const twoWay = target.connectsTo?.includes(waypoint.id);
      if (twoWay && rendered.has(reverseKey)) continue;
      rendered.add(forwardKey);
      segments.push({
        key: forwardKey,
        from: waypoint,
        target,
        twoWay,
        warning: invalidKeys.has(forwardKey) || unreachableSet.has(waypoint.id) || unreachableSet.has(target.id),
        highlighted: highlightedWaypointId === waypoint.id || highlightedWaypointId === target.id,
      });
    }
  }

  return (
    <>
      {segments.map((segment) => {
        const color = segment.warning ? "#f59e0b" : segment.highlighted ? "#93c5fd" : active ? "#64748b" : "#475569";
        const opacity = segment.highlighted ? 0.95 : active ? 0.55 : 0.28;
        const from = [segment.from.position[0], 0.055, segment.from.position[2]];
        const to = [segment.target.position[0], 0.055, segment.target.position[2]];
        const mid = [(from[0] + to[0]) / 2, 0.09, (from[2] + to[2]) / 2];
        const yaw = Math.atan2(to[0] - from[0], to[2] - from[2]);
        return (
          <group key={segment.key}>
            <line>
              <bufferGeometry>
                <bufferAttribute
                  attach="attributes-position"
                  args={[new Float32Array([...from, ...to]), 3]}
                />
              </bufferGeometry>
              <lineBasicMaterial color={color} transparent opacity={opacity} />
            </line>
            {!segment.twoWay && (
              <mesh position={mid} rotation={[Math.PI / 2, 0, -yaw]}>
                <coneGeometry args={[0.09, 0.18, 18]} />
                <meshBasicMaterial color={color} transparent opacity={opacity} />
              </mesh>
            )}
          </group>
        );
      })}
    </>
  );
}

export function EditorWaypointMarker({ active, highlighted, navigation, onSelect, selected, warning, waypoint }) {
  const { t } = useTranslation("showroomEditor");
  // Selected/highlighted/warning are editor UI states, not decorative choices,
  // so they always override the admin's chosen marker color — only the
  // resting color reflects navigation.markerColor.
  const color = warning ? "#f59e0b" : selected || highlighted ? "#93c5fd" : navigation?.markerColor || "#facc15";
  const shape = navigation?.markerShape || WAYPOINT_MARKER_SHAPES.ORB;
  const opacity = selected || highlighted ? 1 : active ? 0.75 : 0.4;
  return (
    <group
      name={`showroom-waypoint-${waypoint.id}`}
      position={[waypoint.position[0], 0, waypoint.position[2]]}
      onClick={(event) => {
        event.stopPropagation();
        onSelect?.(event);
      }}
    >
      {/* Invisible, generously-sized click target — the visible ring/sphere below
          are too small to hit reliably once the camera is more than a couple
          meters away, and unlike placements a waypoint has no model bounds to
          pad, so this is just a fixed radius rather than createPaddedBounds. */}
      <mesh visible={false} position={[0, 0.18, 0]}>
        <sphereGeometry args={[0.42, 8, 6]} />
        <meshBasicMaterial visible={false} />
      </mesh>
      {/* Entry accent — always this fixed white ring regardless of the chosen
          marker color/shape, so the tour's start point stays identifiable no
          matter how the rest of the markers are customized. */}
      {waypoint.isEntry && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.012, 0]}>
          <ringGeometry args={[0.4, 0.46, 40]} />
          <meshBasicMaterial color="#ffffff" transparent opacity={0.85} depthWrite={false} />
        </mesh>
      )}
      {(selected || highlighted) && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
          <ringGeometry args={[0.3, 0.34, 40]} />
          <meshBasicMaterial color="#93c5fd" transparent opacity={0.7} depthWrite={false} />
        </mesh>
      )}
      {/* Facing-direction indicator — without this there is no way to tell which
          way a waypoint looks except reading the raw Facing yaw number or hitting
          Preview, unlike the spawn point which has an always-visible arrow. This
          is a functional readout, not the customizable "shape", so it always
          renders as a cone regardless of navigation.markerShape. */}
      <group rotation={[0, ((waypoint.facingYaw ?? 0) * Math.PI) / 180, 0]}>
        <mesh position={[0, 0.03, -0.45]} rotation={[Math.PI / 2, 0, 0]}>
          <coneGeometry args={[0.09, 0.22, 20]} />
          <meshBasicMaterial color={color} transparent opacity={opacity} depthWrite={false} />
        </mesh>
      </group>
      {shape === WAYPOINT_MARKER_SHAPES.RING ? (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]}>
          <ringGeometry args={[0.16, 0.22, 32]} />
          <meshBasicMaterial color={color} transparent opacity={opacity} depthWrite={false} />
        </mesh>
      ) : shape === WAYPOINT_MARKER_SHAPES.DIAMOND ? (
        <mesh position={[0, 0.3, 0]}>
          <octahedronGeometry args={[0.13, 0]} />
          <meshBasicMaterial color={color} transparent opacity={opacity} />
        </mesh>
      ) : (
        <mesh position={[0, 0.3, 0]}>
          <sphereGeometry args={[0.09, 18, 12]} />
          <meshBasicMaterial color={color} transparent opacity={opacity} />
        </mesh>
      )}
      <Html center position={[0, 0.55, 0]} distanceFactor={10}>
        <span className={`v2-placement-canvas-badge${warning ? " v2-placement-canvas-badge--warning" : ""}`}>
          {waypoint.label || t("waypoints.waypointLabel")}{waypoint.isEntry ? t("waypointInspector.entrySuffix") : ""}
        </span>
      </Html>
    </group>
  );
}
