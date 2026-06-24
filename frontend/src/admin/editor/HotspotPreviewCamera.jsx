import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Vector3 } from "three";
import { useProductEditorStore } from "../../stores/useProductEditorStore";

export function HotspotPreviewCamera() {
  const { camera, controls } = useThree();
  const request = useProductEditorStore((s) => s.hotspotPreviewRequest);
  const hotspots = useProductEditorStore((s) => s.draftConfig.hotspots ?? []);
  const animRef = useRef(null);

  useEffect(() => {
    if (!request?.localId) return;
    const hotspot = hotspots.find((entry) => entry.localId === request.localId);
    if (!hotspot) return;
    const focus = normalizeFocus(hotspot);
    if (focus.enabled === false) return;

    const targetPos = new Vector3(...focus.cameraPosition);
    const targetLook = new Vector3(...focus.target);
    if (focus.transitionPreset === "cut") {
      camera.position.copy(targetPos);
      controls?.target?.copy(targetLook);
      controls?.update?.();
      camera.lookAt(targetLook);
      animRef.current = null;
      return;
    }

    animRef.current = {
      elapsed: 0,
      duration: Math.max(0.3, (focus.durationMs ?? 1200) / 1000),
      startPos: camera.position.clone(),
      startLook: controls?.target?.clone?.() ?? new Vector3(0, 0, 0),
      targetPos,
      targetLook,
    };
  }, [request, hotspots, camera, controls]);

  useFrame((_, delta) => {
    const anim = animRef.current;
    if (!anim) return;
    anim.elapsed += delta;
    const t = Math.min(anim.elapsed / anim.duration, 1);
    const ease = 1 - Math.pow(1 - t, 3);

    camera.position.lerpVectors(anim.startPos, anim.targetPos, ease);
    if (controls?.target) {
      controls.target.lerpVectors(anim.startLook, anim.targetLook, ease);
      controls.update?.();
    } else {
      camera.lookAt(anim.targetLook);
    }

    if (t >= 1) {
      camera.position.copy(anim.targetPos);
      controls?.target?.copy(anim.targetLook);
      controls?.update?.();
      camera.lookAt(anim.targetLook);
      animRef.current = null;
    }
  });

  return null;
}

function normalizeFocus(hotspot) {
  return {
    enabled: hotspot.focus?.enabled ?? true,
    cameraPosition: hotspot.focus?.cameraPosition ?? hotspot.cameraPosition ?? [0, 1, 3],
    target: hotspot.focus?.target ?? hotspot.target ?? hotspot.marker?.position ?? hotspot.markerPosition ?? [0, 0, 0],
    transitionPreset: hotspot.focus?.transitionPreset ?? "smooth_orbit",
    durationMs: hotspot.focus?.durationMs ?? 1200,
  };
}
