import { Html } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useMemo, useRef, useState } from "react";
import { Raycaster, Vector3 } from "three";
import { computeMarkerOpacity, normalizeNavigationConfig, shouldHideForOcclusion } from "../waypointNavigation";

export function WaypointMarker({ navigation, onClick, waypoint }) {
  const config = normalizeNavigationConfig(navigation);
  const { camera, scene } = useThree();
  const groupRef = useRef(null);
  const ringMaterialRef = useRef(null);
  const sphereMaterialRef = useRef(null);
  const raycaster = useMemo(() => new Raycaster(), []);
  const direction = useMemo(() => new Vector3(), []);
  const [visible, setVisible] = useState(true);
  const [showLabel, setShowLabel] = useState(true);

  useFrame(() => {
    const position = groupRef.current?.position;
    if (!position) return;
    const distance = camera.position.distanceTo(position);
    const opacity = computeMarkerOpacity(distance, config);

    let occluded = false;
    if (config.markerOcclusionBehavior === "hide_when_occluded" && opacity > 0) {
      direction.copy(position).sub(camera.position).normalize();
      raycaster.set(camera.position, direction);
      const hit = raycaster.intersectObjects(scene.children, true)[0];
      occluded = shouldHideForOcclusion(distance, hit?.distance ?? null, config.markerOcclusionBehavior);
    }

    const nextVisible = opacity > 0 && !occluded;
    setVisible((current) => (current === nextVisible ? current : nextVisible));
    setShowLabel(config.markerLabelsEnabled && opacity >= 1);
    if (ringMaterialRef.current) ringMaterialRef.current.opacity = opacity * 0.95;
    if (sphereMaterialRef.current) sphereMaterialRef.current.opacity = opacity;
  });

  return (
    <group
      ref={groupRef}
      name={`viewer-waypoint-${waypoint.id}`}
      position={[waypoint.position[0], waypoint.position[1], waypoint.position[2]]}
      visible={visible}
      onClick={(event) => {
        event.stopPropagation();
        onClick(waypoint.id);
      }}
    >
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
        <ringGeometry args={[0.16, 0.24, 32]} />
        <meshBasicMaterial ref={ringMaterialRef} color="#facc15" transparent opacity={0.95} depthWrite={false} />
      </mesh>
      <mesh position={[0, 0.22, 0]}>
        <sphereGeometry args={[0.07, 16, 10]} />
        <meshBasicMaterial ref={sphereMaterialRef} color="#facc15" transparent />
      </mesh>
      <pointLight color="#facc15" intensity={0.6} distance={1.5} position={[0, 0.3, 0]} />
      {showLabel && waypoint.label && (
        <Html center position={[0, 0.45, 0]} distanceFactor={10}>
          <span className="v2-placement-canvas-badge">{waypoint.label}</span>
        </Html>
      )}
    </group>
  );
}
