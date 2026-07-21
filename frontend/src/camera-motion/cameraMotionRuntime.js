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
