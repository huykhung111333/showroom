export function createScenePreparationState(generation, manifest = []) {
  return {
    generation,
    manifest: manifest.map((item) => ({ ...item })),
    resources: {},
    degradedReasons: [],
    status: "loading",
    result: null,
  };
}

export function reduceScenePreparation(state, event) {
  if (event.generation !== state.generation) return state;
  if (event.type === "RESOURCE_READY" || event.type === "RESOURCE_FAILED") {
    const entry = state.manifest.find((item) => item.id === event.id);
    if (!entry) return state;
    const failed = event.type === "RESOURCE_FAILED";
    if (failed && entry.required && !entry.canDegrade) {
      return {
        ...state,
        resources: { ...state.resources, [entry.id]: "failed" },
        status: "failed",
        result: event.reason ?? "resource_failed",
      };
    }
    const resources = { ...state.resources, [entry.id]: failed ? "failed" : "ready" };
    const degradedReasons = failed
      ? [...new Set([...state.degradedReasons, event.reason ?? `${entry.id}_failed`])]
      : state.degradedReasons;
    const settled = state.manifest
      .filter((item) => item.required)
      .every((item) => resources[item.id] === "ready" || (item.canDegrade && resources[item.id] === "failed"));
    return { ...state, resources, degradedReasons, status: settled ? "assembled" : "loading" };
  }
  if (event.type === "PREPARING" && state.status === "assembled") {
    return { ...state, status: "preparing" };
  }
  if (event.type === "PREPARED" && state.status === "preparing") {
    const degraded = state.degradedReasons.length > 0 || event.result !== "ready";
    return { ...state, status: degraded ? "degraded" : "ready", result: event.result };
  }
  return state;
}
