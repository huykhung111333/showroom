import { useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useRef } from "react";
import { warmUpScene } from "./sceneWarmupRunner.js";

// Warm-up runs inside <Canvas> because it needs the active renderer, scene and
// camera. It is intentionally best-effort: resource readiness must not remain
// blocked if a GPU driver rejects a hidden warm-up render.
export function SceneWarmupBridge({ active, extraPoses, homePose, invalidate, onReady, qualityTier = "balanced" }) {
  const { gl, scene, camera } = useThree();
  const startedRef = useRef(false);
  const latestOptionsRef = useRef({ extraPoses, homePose, invalidate, onReady, qualityTier });

  // The editor updates callbacks as metrics/progress state changes while a
  // driver may still be compiling shaders. Keep that parent re-render from
  // aborting a generation's one-shot warm-up; completion must use the latest
  // callbacks so it still releases the current lifecycle state.
  useLayoutEffect(() => {
    latestOptionsRef.current = { extraPoses, homePose, invalidate, onReady, qualityTier };
  }, [extraPoses, homePose, invalidate, onReady, qualityTier]);

  useEffect(() => {
    if (active) {
      startedRef.current = false;
      return undefined;
    }
    if (startedRef.current) return undefined;
    startedRef.current = true;
    const signal = { aborted: false };
    const options = latestOptionsRef.current;

    void warmUpScene({
      gl,
      scene,
      camera,
      extraPoses: options.extraPoses,
      homePose: options.homePose,
      invalidate: () => latestOptionsRef.current.invalidate?.(),
      onReady: () => latestOptionsRef.current.onReady?.(),
      qualityTier: options.qualityTier,
      signal,
    });
    return () => {
      signal.aborted = true;
      startedRef.current = false;
    };
  }, [active, gl, scene, camera]);

  return null;
}
