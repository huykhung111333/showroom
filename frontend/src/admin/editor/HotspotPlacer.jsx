import { useProductEditorStore } from "../../stores/useProductEditorStore";
import { HotspotMarker } from "./HotspotMarker";

export function HotspotPlacer({ frameInterval = 1 }) {
  const editorMode = useProductEditorStore((s) => s.editorMode);
  const placementMode = useProductEditorStore((s) => s.hotspotPlacementMode);
  const hotspots = useProductEditorStore((s) => s.draftConfig.hotspots ?? []);
  const addHotspot = useProductEditorStore((s) => s.addHotspot);

  const isFloorPlacement = editorMode === "hotspot" && placementMode === "floor";

  function handleClick(e) {
    if (!isFloorPlacement) return;
    e.stopPropagation();
    if (!e.point) return;
    const { x, y, z } = e.point;
    addHotspot({ x, y, z, normal: [0, 1, 0], anchorMode: "floor" });
  }

  return (
    <>
      {/* Invisible large click plane only while explicit floor placement is active. */}
      {isFloorPlacement && (
        <mesh
          key="floor-placement-plane"
          visible={false}
          onClick={handleClick}
          rotation={[-Math.PI / 2, 0, 0]}
          position={[0, 0, 0]}
        >
          <planeGeometry args={[100, 100]} />
          <meshBasicMaterial />
        </mesh>
      )}

      <group key="hotspot-markers">
        {hotspots.map((hs) => (
          <HotspotMarker key={hs.localId ?? hs.id} hotspot={hs} frameInterval={frameInterval} />
        ))}
      </group>
    </>
  );
}
