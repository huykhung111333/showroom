import { useEffect, useMemo, useSyncExternalStore } from "react";
import { createSceneLifecycleController } from "../scene-preparation/sceneLifecycleController.js";
import { recordShowroom3dEvent } from "../monitoring.js";

export function useShowroomSceneLifecycle({ generation, manifest, timeouts = {} }) {
  const controller = useMemo(() => createSceneLifecycleController({
    generation,
    manifest,
    timeouts,
    onTerminal(result) {
      recordShowroom3dEvent("showroom3d.scene_prepare", {
        generation: result.generation,
        reason: result.reason,
        result: result.result,
        retry_count: result.retryCount,
      }, result.durationMs);
    },
  // A generation is an immutable URL snapshot; retry creates a new one.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [generation]);

  useEffect(() => {
    controller.start();
    return () => controller.dispose();
  }, [controller]);

  const state = useSyncExternalStore(controller.subscribe, controller.getState, controller.getState);
  return {
    state,
    reportResourceReady: controller.reportResourceReady,
    reportResourceFailed: controller.reportResourceFailed,
    retryResource: controller.retryResource,
    completeRendererPreparation: controller.completeRendererPreparation,
  };
}
