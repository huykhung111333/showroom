import { useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useThree } from "@react-three/fiber";
import { offsetHotspotPosition, resolveHotspotAnchor } from "../../canvas/hotspotAnchors";
import { HotspotPin } from "../../canvas/HotspotPin";
import { useProductEditorStore } from "../../stores/useProductEditorStore";

export function HotspotMarker({ hotspot, frameInterval = 1 }) {
  const { t } = useTranslation("editor");
  const { scene } = useThree();
  const selectedId = useProductEditorStore((s) => s.selectedHotspotLocalId);
  const selectHotspot = useProductEditorStore((s) => s.selectHotspot);
  const setHotspotAnchorStatus = useProductEditorStore((s) => s.setHotspotAnchorStatus);
  const modelLoadPhase = useProductEditorStore((s) => s.activeModelStatus.status);
  const modelLoadUrl = useProductEditorStore((s) => s.activeModelStatus.modelUrl);

  const hotspotId = hotspot.localId ?? hotspot.id;
  const isSelected = selectedId === hotspotId;
  // `scene` (from useThree()) keeps the same identity for the Canvas's whole
  // lifetime — it does NOT change when the async GLTF mesh is later added as
  // a child. Without modelLoadPhase/modelLoadUrl in the deps, a hotspot's
  // anchor is resolved once against a model-less scene (mesh_surface anchors
  // come back "object_not_found") and never re-resolved once the real mesh
  // is actually in the tree, even though the mesh eventually loads.
  const anchorStatus = useMemo(
    () => resolveHotspotAnchor(hotspot, scene),
    // modelLoadPhase/modelLoadUrl are intentional extra deps: resolveHotspotAnchor
    // reads the live scene graph, which mutates in place (new child added)
    // without `scene` itself changing identity, so these force the
    // necessary recompute once the model is actually ready.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hotspot, scene, modelLoadPhase, modelLoadUrl],
  );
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
      frameInterval={frameInterval}
      label={label}
      markerStyle={hotspot.marker?.style}
      onClick={() => selectHotspot(hotspotId)}
      position={markerPosition}
      variant="pe"
    />
  );
}
