import { useMemo } from "react";
import { useThree } from "@react-three/fiber";
import { offsetHotspotPosition, resolveHotspotAnchor } from "../canvas/hotspotAnchors";
import { HotspotPin } from "../canvas/HotspotPin";

export function ViewerHotspots({ activeHotspotId, frameInterval = 1, hotspots = [], onHotspotClick, onHotspotPointerDown, showNumbers = false, visible = true }) {
  if (!visible || hotspots.length === 0) return null;

  return hotspots.map((hotspot, index) => {
    return (
      <ViewerHotspotMarker
        active={activeHotspotId === hotspot.id || activeHotspotId === hotspot.localId}
        hotspot={hotspot}
        frameInterval={frameInterval}
        number={showNumbers ? index + 1 : null}
        key={hotspot.id ?? hotspot.localId}
        onClick={onHotspotClick}
        onPointerDown={onHotspotPointerDown}
      />
    );
  });
}

function ViewerHotspotMarker({ active, frameInterval, hotspot, number, onClick, onPointerDown }) {
  const { scene } = useThree();
  const anchorStatus = useMemo(() => resolveHotspotAnchor(hotspot, scene), [hotspot, scene]);
  const markerPosition = offsetHotspotPosition(anchorStatus.position, anchorStatus.normal);
  const label = hotspot.title ? `Open ${hotspot.title}` : "Open hotspot";
  const maxDistance = resolveDistanceFadeMaxDistance(hotspot.visibilityRule);

  return (
    <HotspotPin
      active={active}
      content={number}
      frameInterval={frameInterval}
      label={label}
      markerStyle={number ? { ...hotspot.marker?.style, shape: "numbered" } : hotspot.marker?.style}
      maxDistance={maxDistance}
      onClick={() => onClick?.(hotspot)}
      onPointerDown={onPointerDown}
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
