import { Html } from "@react-three/drei";
import { useState } from "react";
import { useShowroomStore } from "../../stores/showroomStore";

export function Hotspot({ hotspot }) {
  const [isHovered, setIsHovered] = useState(false);
  const selectedHotspot = useShowroomStore((state) => state.selectedHotspot);
  const setSelectedHotspot = useShowroomStore((state) => state.setSelectedHotspot);
  const setFocusedHotspot = useShowroomStore((state) => state.setFocusedHotspot);
  const isTourActive = useShowroomStore((state) => state.isTourActive);

  const isSelected = selectedHotspot === hotspot.id;
  const showTooltip = isHovered || isSelected;
  const markerScale = isHovered || isSelected ? 1.25 : 1;

  function handleClick(event) {
    event.stopPropagation();

    if (isTourActive) {
      return;
    }

    setSelectedHotspot(hotspot.id);
    setFocusedHotspot(hotspot.id);
  }

  return (
    <group position={hotspot.position}>
      <mesh
        scale={markerScale}
        onClick={handleClick}
        onPointerOver={(event) => {
          event.stopPropagation();
          setIsHovered(true);
        }}
        onPointerOut={() => setIsHovered(false)}
      >
        <sphereGeometry args={[0.08, 24, 24]} />
        <meshStandardMaterial
          color={isSelected ? "#ffb000" : "#22d3ee"}
          emissive={isSelected ? "#ff7a00" : "#0891b2"}
          emissiveIntensity={isHovered || isSelected ? 1.4 : 0.7}
          roughness={0.35}
        />
      </mesh>
      {showTooltip && (
        /* Html occlusion raycasts every frame and severely reduces Product View FPS. */
        <Html center position={[0, 0.18, 0]}>
          <div className="hotspot-label" role="tooltip">
            {hotspot.title}
          </div>
        </Html>
      )}
    </group>
  );
}
