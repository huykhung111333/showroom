import { useEffect, useMemo, useSyncExternalStore } from "react";
import { createSceneLifecycleController } from "./sceneLifecycleController.js";
import { recordProduct3dEvent } from "../monitoring.js";

function reportTerminal({ generation, reason, result, retryCount, durationMs }) {
  recordProduct3dEvent("product3d.scene_prepare", { generation, reason, result, retry_count: retryCount }, durationMs);
}

/**
 * React entry point for the shared Product scene lifecycle controller.
 * Call this above <Canvas> (or at least outside any Model/HDR Suspense
 * boundary) — its effects/timers must never live inside a subtree that
 * React can unmount while a resource promise is pending, or a hung
 * resource could never reach a bounded terminal state (A5 in
 * tasks/product-scene-lifecycle-architecture-plan.md).
 *
 * A new controller instance is created whenever `generation` changes,
 * matching the architecture's generation-scoped reset semantics; the
 * previous instance's timers are disposed before the new one starts.
 */
export function useProductSceneLifecycle({ generation, manifest, timeouts = {} }) {
  const controller = useMemo(
    () => createSceneLifecycleController({ generation, manifest, timeouts, onTerminal: reportTerminal }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- generation alone drives recreation; manifest/timeouts are captured at that point by design (A4)
    [generation],
  );

  useEffect(() => {
    controller.start();
    return () => controller.dispose();
  }, [controller]);

  const state = useSyncExternalStore(controller.subscribe, controller.getState, controller.getState);

  // Callers pass these callbacks into Suspense children. Preserve their
  // container identity across parent-only renders; otherwise those children
  // re-run their ready effects, write the same model frame, and trigger the
  // next parent render forever.
  return useMemo(() => ({
    state,
    reportResourceReady: controller.reportResourceReady,
    reportResourceFailed: controller.reportResourceFailed,
    retryResource: controller.retryResource,
    completeRendererPreparation: controller.completeRendererPreparation,
  }), [controller, state]);
}
