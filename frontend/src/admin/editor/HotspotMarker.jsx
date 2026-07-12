import { useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useThree } from "@react-three/fiber";
import { offsetHotspotPosition, resolveHotspotAnchor } from "../../canvas/hotspotAnchors";
import { HotspotPin } from "../../canvas/HotspotPin";
import { useProductEditorStore } from "../../stores/useProductEditorStore";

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
