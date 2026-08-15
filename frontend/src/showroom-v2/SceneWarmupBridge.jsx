import { useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import { warmUpScene } from "./sceneWarmupRunner.js";

// Warm-up runs inside <Canvas> because it needs the active renderer, scene and
// camera. It is intentionally best-effort: resource readiness must not remain
// blocked if a GPU driver rejects a hidden warm-up render.
export function SceneWarmupBridge({ active, extraPoses, homePose, invalidate, onReady, qualityTier = "balanced" }) {
  const { gl, scene, camera } = useThree();
  const startedRef = useRef(false);

  useEffect(() => {
    if (active) {
      startedRef.current = false;
      return undefined;
    }
    if (startedRef.current) return undefined;
    startedRef.current = true;
    const signal = { aborted: false };

    void warmUpScene({ gl, scene, camera, extraPoses, homePose, invalidate, onReady, qualityTier, signal });
    return () => { signal.aborted = true; };
  }, [active, gl, scene, camera, extraPoses, homePose, invalidate, onReady, qualityTier]);

  return null;
}
