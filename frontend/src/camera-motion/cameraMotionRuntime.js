import { createCameraMotionState, reduceCameraMotion } from "./cameraMotionState.js";

export function createCameraMotionRuntime(onTransition) {
  let state = createCameraMotionState();
  const dispatch = (event) => {
    const next = reduceCameraMotion(state, event);
    if (next !== state) {
      state = next;
      onTransition?.(state, event);
    }
    return state;
  };
  return {
    start(track) {
      return dispatch({ type: "START", kind: track.kind, requestId: track.requestId, track });
    },
    cancel(reason) {
      return dispatch({ type: "CANCEL", reason });
    },
    reset(track) {
      return dispatch({ type: "START", kind: "reset", requestId: track.requestId, track: { ...track, kind: "reset" } });
    },
    beginUserInteraction(inputType) {
      return dispatch({ type: "USER_START", inputType });
    },
    endUserInteraction() {
      return dispatch({ type: "USER_END" });
    },
    complete(requestId) {
      return dispatch({ type: "COMPLETE", requestId });
    },
    getTransitionState() {
      return state;
    },
  };
}

// ExperienceCameraGuard publishes a direction-specific cap here instead of
// mutating OrbitControls.maxDistance (the configured author limit). Motion
// code consumes the smaller value for wheel and programmed dolly movement.
export function resolveCameraMotionMaxDistance(controls) {
  const configured = Number.isFinite(controls?.maxDistance) ? controls.maxDistance : Infinity;
  const collision = Number(controls?.userData?.experienceCameraMaxDistance);
  return Number.isFinite(collision) && collision > 0 ? Math.min(configured, collision) : configured;
}
