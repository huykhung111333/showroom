import { HotspotPin3D } from "../canvas/HotspotPin3D";
import { getHotspotPosition } from "./viewerConfig";

const MARKER_OFFSET = 0.075;

export function ViewerHotspots({ activeHotspotId, hotspots = [], onHotspotClick, visible = true }) {
  if (!visible || hotspots.length === 0) return null;

  return hotspots.map((hotspot) => {
    const position = getHotspotPosition(hotspot);
    if (!position) return null;
    return (
      <ViewerHotspotMarker
        active={activeHotspotId === hotspot.id || activeHotspotId === hotspot.localId}
        hotspot={hotspot}
        key={hotspot.id ?? hotspot.localId}
        onClick={onHotspotClick}
        position={position}
      />
    );
  });
}

function ViewerHotspotMarker({ active, hotspot, onClick, position }) {
  const markerPosition = offsetHotspotPosition(position, hotspot);
  const label = hotspot.title ? `Open ${hotspot.title}` : "Open hotspot";

  return (
    <HotspotPin3D
      active={active}
      label={label}
      onClick={() => onClick?.(hotspot)}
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
