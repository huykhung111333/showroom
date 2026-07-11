import { useMemo } from "react";
import { useThree } from "@react-three/fiber";
import { offsetHotspotPosition, resolveHotspotAnchor } from "../canvas/hotspotAnchors";
import { HotspotPin } from "../canvas/HotspotPin";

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
