import { HotspotPin3D } from "../../canvas/HotspotPin3D";
import { useProductEditorStore } from "../../stores/useProductEditorStore";

const MARKER_OFFSET = 0.075;

export function HotspotMarker({ hotspot }) {
  const selectedId = useProductEditorStore((s) => s.selectedHotspotLocalId);
  const selectHotspot = useProductEditorStore((s) => s.selectHotspot);

  const isSelected = selectedId === hotspot.localId;
  const [px, py, pz] = hotspot.marker?.position ?? hotspot.markerPosition;
  const markerPosition = offsetHotspotPosition([px, py, pz], hotspot);
  const label = hotspot.title ? `Select ${hotspot.title}` : "Select hotspot";

  return (
    <HotspotPin3D
      active={isSelected}
      label={label}
      onClick={() => selectHotspot(hotspot.localId)}
      position={markerPosition}
    />
  );
}

function offsetHotspotPosition(position, hotspot) {
  const normal = hotspot?.marker?.normal;
  if (!Array.isArray(normal) || normal.length !== 3) return position;
  const [nx, ny, nz] = normal.map(Number);
  const length = Math.hypot(nx, ny, nz);
  if (!Number.isFinite(length) || length <= 0.0001) return position;
  return [
    position[0] + (nx / length) * MARKER_OFFSET,
    position[1] + (ny / length) * MARKER_OFFSET,
    position[2] + (nz / length) * MARKER_OFFSET,
  ];
}
