import { useEffect, useReducer, useRef } from "react";
import { useThree } from "@react-three/fiber";
import { createScenePreparationState, reduceScenePreparation } from "./scenePreparationState";
import { prepareRenderer } from "./rendererPreparation";
import { recordProduct3dEvent } from "../monitoring";

export function ScenePreparationCoordinator({ generation, manifest, onStateChange, resourceStates, timeoutMs = 4_000 }) {
  const { camera, gl, scene } = useThree();
  const [state, dispatch] = useReducer(
    reduceScenePreparation,
    null,
    () => createScenePreparationState(generation, manifest),
  );
  const startedAtRef = useRef(null);
  const reportedRef = useRef(false);
  const activePreparationRef = useRef(null);

  useEffect(() => { startedAtRef.current = performance.now(); }, []);
  useEffect(() => () => { activePreparationRef.current = null; }, [generation]);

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
    if (reportedRef.current || !["ready", "degraded", "failed"].includes(state.status)) return;
    reportedRef.current = true;
    recordProduct3dEvent("product3d.scene_prepare", {
      generation,
      reason: Object.values(state.degradedReasons ?? {}).join(",") || state.result,
      result: state.status,
    }, startedAtRef.current == null ? null : performance.now() - startedAtRef.current);
  }, [generation, state]);

  useEffect(() => {
    if (state.status !== "assembled") return undefined;
    const preparation = Symbol(generation);
    activePreparationRef.current = preparation;
    dispatch({ type: "PREPARING", generation });
    prepareRenderer({ gl, scene, camera, timeoutMs }).then((result) => {
      if (activePreparationRef.current === preparation) {
        activePreparationRef.current = null;
        dispatch({ type: "PREPARED", generation, result: result.result });
      }
    });
    return undefined;
  }, [camera, generation, gl, scene, state.status, timeoutMs]);

  return null;
}
