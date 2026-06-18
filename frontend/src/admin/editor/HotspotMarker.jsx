import { useRef, useState } from "react";
import { Html } from "@react-three/drei";
import { useProductEditorStore } from "../../stores/useProductEditorStore";

const MARKER_RADIUS = 0.04;
const SELECTED_COLOR = "#3b82f6";
const DEFAULT_COLOR = "#f59e0b";
const HOVER_COLOR = "#60a5fa";

export function HotspotMarker({ hotspot }) {
  const [hovered, setHovered] = useState(false);
  const selectedId = useProductEditorStore((s) => s.selectedHotspotLocalId);
  const selectHotspot = useProductEditorStore((s) => s.selectHotspot);
  const meshRef = useRef();

  const isSelected = selectedId === hotspot.localId;
  const [px, py, pz] = hotspot.markerPosition;
  const color = isSelected ? SELECTED_COLOR : hovered ? HOVER_COLOR : DEFAULT_COLOR;

  return (
    <group position={[px, py, pz]}>
      <mesh
        ref={meshRef}
        onClick={(e) => { e.stopPropagation(); selectHotspot(hotspot.localId); }}
        onPointerOver={(e) => { e.stopPropagation(); setHovered(true); document.body.style.cursor = "pointer"; }}
        onPointerOut={() => { setHovered(false); document.body.style.cursor = ""; }}
      >
        <sphereGeometry args={[MARKER_RADIUS, 16, 16]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={isSelected ? 0.6 : 0.2} />
      </mesh>

      {/* Outer ring */}
      <mesh>
        <torusGeometry args={[MARKER_RADIUS * 1.4, MARKER_RADIUS * 0.15, 8, 32]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.3} />
      </mesh>

      {/* Label on hover or when selected */}
      {(hovered || isSelected) && hotspot.title && (
        <Html distanceFactor={10} position={[0, MARKER_RADIUS * 3, 0]} center>
          <div className="pe-hotspot-label">{hotspot.title}</div>
        </Html>
      )}
    </group>
  );
}
