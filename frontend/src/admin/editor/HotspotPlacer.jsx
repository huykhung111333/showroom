import { useRef } from "react";
import { useThree } from "@react-three/fiber";
import { useProductEditorStore } from "../../stores/useProductEditorStore";
import { HotspotMarker } from "./HotspotMarker";

export function HotspotPlacer() {
  const editorMode = useProductEditorStore((s) => s.editorMode);
  const hotspots = useProductEditorStore((s) => s.draftConfig.hotspots ?? []);
  const addHotspot = useProductEditorStore((s) => s.addHotspot);
  const { camera } = useThree();

  const isHotspotMode = editorMode === "hotspot";

  function handleClick(e) {
    if (!isHotspotMode) return;
    e.stopPropagation();
    if (!e.point) return;
    const { x, y, z } = e.point;
    // Compute a default camera position slightly back from the model
    const camPos = camera.position.toArray();
    addHotspot({ x, y, z });
  }

  return (
    <>
      {/* Invisible large click plane for placing hotspots in empty space */}
      {isHotspotMode && (
        <mesh
          visible={false}
          onClick={handleClick}
          rotation={[-Math.PI / 2, 0, 0]}
          position={[0, 0, 0]}
        >
          <planeGeometry args={[100, 100]} />
          <meshBasicMaterial />
        </mesh>
      )}

      {/* Hotspot markers */}
      {hotspots.map((hs) => (
        <HotspotMarker key={hs.localId} hotspot={hs} />
      ))}
    </>
  );
}
