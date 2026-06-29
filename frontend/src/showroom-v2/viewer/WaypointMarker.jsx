import { Html } from "@react-three/drei";

export function WaypointMarker({ onClick, waypoint }) {
  return (
    <group
      name={`viewer-waypoint-${waypoint.id}`}
      position={[waypoint.position[0], waypoint.position[1], waypoint.position[2]]}
      onClick={(event) => {
        event.stopPropagation();
        onClick(waypoint.id);
      }}
    >
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
        <ringGeometry args={[0.16, 0.24, 32]} />
        <meshBasicMaterial color="#facc15" transparent opacity={0.95} depthWrite={false} />
      </mesh>
      <mesh position={[0, 0.22, 0]}>
        <sphereGeometry args={[0.07, 16, 10]} />
        <meshBasicMaterial color="#facc15" />
      </mesh>
      <pointLight color="#facc15" intensity={0.6} distance={1.5} position={[0, 0.3, 0]} />
      {waypoint.label && (
        <Html center position={[0, 0.45, 0]} distanceFactor={10}>
          <span className="v2-placement-canvas-badge">{waypoint.label}</span>
        </Html>
      )}
    </group>
  );
}
