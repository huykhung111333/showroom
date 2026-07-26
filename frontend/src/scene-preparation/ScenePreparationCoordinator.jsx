import { useEffect, useRef } from "react";
import { useThree } from "@react-three/fiber";
import { prepareRenderer } from "./rendererPreparation";

/**
 * Renderer-preparation bridge: the only piece of the Product scene lifecycle
 * that must live inside <Canvas> (it needs gl/scene/camera from useThree).
 * It owns no lifecycle state itself — the shared controller
 * (useProductSceneLifecycle, mounted above Canvas) decides *when* to prepare
 * by passing `active`, and this component only reports the outcome back via
 * `onPrepared`. It intentionally does not sit inside any Model/HDR Suspense
 * boundary, so a stuck resource elsewhere in the tree cannot prevent it from
 * running once the controller marks the generation assembled.
 */
export function ScenePreparationCoordinator({ generation, active, onPrepared, timeoutMs = 4_000 }) {
  const { camera, gl, scene } = useThree();
  const activePreparationRef = useRef(null);

  useEffect(() => {
    if (!active) return undefined;
    const preparation = Symbol(generation);
    activePreparationRef.current = preparation;
    prepareRenderer({ gl, scene, camera, timeoutMs }).then((result) => {
      if (activePreparationRef.current === preparation) {
        activePreparationRef.current = null;
        onPrepared?.(result.result);
      }
    });
    return () => {
      if (activePreparationRef.current === preparation) activePreparationRef.current = null;
    };
  }, [active, camera, generation, gl, onPrepared, scene, timeoutMs]);

  return null;
}
