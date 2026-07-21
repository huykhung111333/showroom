const PROGRAMMATIC_PRIORITY = { intro: 1, hotspotFocus: 2, reset: 3 };

export function createCameraMotionState() {
  return { mode: "idle", requestId: null, track: null, cancelReason: null, inputType: null };
}

export function reduceCameraMotion(state, event) {
  switch (event.type) {
    case "START": {
      if (!(event.kind in PROGRAMMATIC_PRIORITY) || state.mode === "userInteract") return state;
      const currentPriority = PROGRAMMATIC_PRIORITY[state.mode] ?? 0;
      if (PROGRAMMATIC_PRIORITY[event.kind] < currentPriority && event.kind !== state.mode) return state;
      return { mode: event.kind, requestId: event.requestId, track: event.track, cancelReason: null, inputType: null };
    }
    case "USER_START":
      return { mode: "userInteract", requestId: null, track: null, cancelReason: `user:${event.inputType ?? "unknown"}`, inputType: event.inputType ?? "unknown" };
    case "USER_END":
      return state.mode === "userInteract" ? createCameraMotionState() : state;
    case "CANCEL":
      return state.mode === "idle" ? state : { ...createCameraMotionState(), cancelReason: event.reason ?? "cancelled" };
    case "COMPLETE":
      return state.requestId === event.requestId ? createCameraMotionState() : state;
    default:
      return state;
  }
}
