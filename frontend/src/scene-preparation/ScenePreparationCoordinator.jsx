import { useEffect, useReducer } from "react";
import { useThree } from "@react-three/fiber";
import { createScenePreparationState, reduceScenePreparation } from "./scenePreparationState";
import { prepareRenderer } from "./rendererPreparation";

export function ScenePreparationCoordinator({ generation, manifest, onStateChange, resourceStates, timeoutMs = 4_000 }) {
  const { camera, gl, scene } = useThree();
  const [state, dispatch] = useReducer(
    reduceScenePreparation,
    null,
    () => createScenePreparationState(generation, manifest),
  );

  useEffect(() => {
    for (const entry of manifest) {
      const resource = resourceStates?.[entry.id];
      if (resource?.status === "ready") dispatch({ type: "RESOURCE_READY", generation, id: entry.id });
      if (resource?.status === "failed") {
        dispatch({ type: "RESOURCE_FAILED", generation, id: entry.id, reason: resource.reason });
      }
    }
  }, [generation, manifest, resourceStates]);

  useEffect(() => { onStateChange?.(state); }, [onStateChange, state]);

  useEffect(() => {
    if (state.status !== "assembled") return undefined;
    let stale = false;
    dispatch({ type: "PREPARING", generation });
    prepareRenderer({ gl, scene, camera, timeoutMs }).then((result) => {
      if (!stale) dispatch({ type: "PREPARED", generation, result: result.result });
    });
    return () => { stale = true; };
  }, [camera, generation, gl, scene, state.status, timeoutMs]);

  return null;
}
