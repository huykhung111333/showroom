import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Vector3 } from "three";
import { normalizeFocus } from "../../canvas/hotspotSchema";
import { resolveTransition } from "../../canvas/hotspotTransitions";
import { useProductEditorStore } from "../../stores/useProductEditorStore";

export function HotspotPreviewCamera({ focusActiveRef } = {}) {
  const { camera, controls } = useThree();
  const request = useProductEditorStore((s) => s.hotspotPreviewRequest);
  const hotspots = useProductEditorStore((s) => s.draftConfig.hotspots ?? []);
  const animRef = useRef(null);

  useEffect(() => {
    if (!request?.localId) return;
    const hotspot = hotspots.find((entry) => entry.localId === request.localId);
    if (!hotspot) return;
    const focus = normalizeFocus(hotspot.focus ?? {}, hotspot);
    if (focus.enabled === false) return;

    const targetPos = new Vector3(...focus.cameraPosition);
    const targetLook = new Vector3(...focus.target);
    if (focus.transitionPreset === "cut") {
      camera.position.copy(targetPos);
      controls?.target?.copy(targetLook);
      controls?.update?.();
      camera.lookAt(targetLook);
      animRef.current = null;
      if (focusActiveRef) focusActiveRef.current = false;
      return;
    }

    if (focusActiveRef) focusActiveRef.current = true;
    animRef.current = {
      elapsed: 0,
      duration: Math.max(0.3, (focus.durationMs ?? 1200) / 1000),
      transition: resolveTransition(focus.transitionPreset, focus.easingId),
      ctx: {
        startPos: camera.position.clone(),
        startLook: controls?.target?.clone?.() ?? new Vector3(0, 0, 0),
        targetPos,
        targetLook,
      },
      lookScratch: new Vector3(),
    };
  }, [request, hotspots, camera, controls, focusActiveRef]);

  useFrame((_, delta) => {
    const anim = animRef.current;
    if (!anim) return;
    anim.elapsed += delta;
    const t = Math.min(anim.elapsed / anim.duration, 1);
    anim.transition.sample(t, anim.ctx, camera.position, anim.lookScratch);
    if (controls?.target) {
      controls.target.copy(anim.lookScratch);
      controls.update?.();
    } else {
      camera.lookAt(anim.lookScratch);
    }

    if (t >= 1) {
      camera.position.copy(anim.ctx.targetPos);
      controls?.target?.copy(anim.ctx.targetLook);
      controls?.update?.();
      camera.lookAt(anim.ctx.targetLook);
      animRef.current = null;
      if (focusActiveRef) focusActiveRef.current = false;
    }
  });

  return null;
}
