import { useMemo } from "react";
import { useThree } from "@react-three/fiber";
import { resolveHotspotAnchor } from "../canvas/hotspotAnchors";
import { HotspotPin } from "../canvas/HotspotPin";

const MARKER_OFFSET = 0.075;

export function ViewerHotspots({ activeHotspotId, hotspots = [], onHotspotClick, visible = true }) {
  if (!visible || hotspots.length === 0) return null;

  return hotspots.map((hotspot) => {
    return (
      <ViewerHotspotMarker
        active={activeHotspotId === hotspot.id || activeHotspotId === hotspot.localId}
        hotspot={hotspot}
        key={hotspot.id ?? hotspot.localId}
        onClick={onHotspotClick}
      />
    );
  });
}

function ViewerHotspotMarker({ active, hotspot, onClick }) {
  const { scene } = useThree();
  const anchorStatus = useMemo(() => resolveHotspotAnchor(hotspot, scene), [hotspot, scene]);
  const markerPosition = offsetHotspotPosition(anchorStatus.position, anchorStatus.normal);
  const label = hotspot.title ? `Open ${hotspot.title}` : "Open hotspot";
  const maxDistance = resolveDistanceFadeMaxDistance(hotspot.visibilityRule);

  return (
    <HotspotPin
      active={active}
      label={label}
      markerStyle={hotspot.marker?.style}
      maxDistance={maxDistance}
      onClick={() => onClick?.(hotspot)}
      position={markerPosition}
      variant="pv"
    />
  );
}

function resolveDistanceFadeMaxDistance(rule) {
  if (!rule || typeof rule !== "object" || rule.mode !== "distance") return 0;
  const maxDistance = Number(rule.maxDistance);
  return Number.isFinite(maxDistance) && maxDistance > 0 ? maxDistance : 0;
}

function offsetHotspotPosition(position, normal) {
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
