import { useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useThree } from "@react-three/fiber";
import { resolveHotspotAnchor } from "../../canvas/hotspotAnchors";
import { HotspotPin } from "../../canvas/HotspotPin";
import { useProductEditorStore } from "../../stores/useProductEditorStore";

const MARKER_OFFSET = 0.075;

export function HotspotMarker({ hotspot }) {
  const { t } = useTranslation("editor");
  const { scene } = useThree();
  const selectedId = useProductEditorStore((s) => s.selectedHotspotLocalId);
  const selectHotspot = useProductEditorStore((s) => s.selectHotspot);
  const setHotspotAnchorStatus = useProductEditorStore((s) => s.setHotspotAnchorStatus);

  const hotspotId = hotspot.localId ?? hotspot.id;
  const isSelected = selectedId === hotspotId;
  const anchorStatus = useMemo(() => resolveHotspotAnchor(hotspot, scene), [hotspot, scene]);
  const markerPosition = offsetHotspotPosition(anchorStatus.position, anchorStatus.normal);
  const label = hotspot.title ? t("hotspotMarker.selectNamed", { title: hotspot.title }) : t("hotspotMarker.selectHotspot");

  useEffect(() => {
    setHotspotAnchorStatus(hotspotId, {
      reason: anchorStatus.reason,
      resolved: anchorStatus.resolved,
      type: anchorStatus.type,
    });
  }, [anchorStatus.reason, anchorStatus.resolved, anchorStatus.type, hotspotId, setHotspotAnchorStatus]);

  return (
    <HotspotPin
      active={isSelected}
      label={label}
      markerStyle={hotspot.marker?.style}
      onClick={() => selectHotspot(hotspotId)}
      position={markerPosition}
      variant="pe"
    />
  );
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
