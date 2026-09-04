export function createScenePreparationState(generation, manifest = []) {
  return {
    generation,
    manifest: manifest.map((item) => ({ ...item })),
    resources: {},
    attempts: {},
    degradedReasons: {},
    status: "loading",
    result: null,
  };
}

function currentAttempt(state, id) {
  return state.attempts[id] ?? 0;
}

function computeStatus(manifest, resources) {
  const failedFatal = manifest.some((item) => {
    const status = resources[item.id];
    return item.required && !item.canDegrade && (status === "failed" || status === "timed_out");
  });
  if (failedFatal) return "failed";

  const settled = manifest
    .filter((item) => item.required)
    .every((item) => {
      const status = resources[item.id];
      return status === "ready" || (item.canDegrade && (status === "failed" || status === "timed_out"));
    });
  return settled ? "assembled" : "loading";
}

export function reduceScenePreparation(state, event) {
  if (event.type === "RESET") {
    return createScenePreparationState(event.generation, event.manifest);
  }
  if (event.generation !== state.generation) return state;

  if (event.type === "RESOURCE_READY" || event.type === "RESOURCE_FAILED" || event.type === "RESOURCE_TIMEOUT") {
    const entry = state.manifest.find((item) => item.id === event.id);
    if (!entry) return state;

    const eventAttempt = event.attemptId ?? 0;
    if (eventAttempt !== currentAttempt(state, entry.id)) return state;

    const resourceStatus = event.type === "RESOURCE_READY"
      ? "ready"
      : event.type === "RESOURCE_TIMEOUT" ? "timed_out" : "failed";
    const currentStatus = state.resources[entry.id];
    if (["ready", "failed", "timed_out"].includes(currentStatus) && currentStatus !== resourceStatus) {
      return state;
    }
    const reason = resourceStatus === "ready" ? undefined : (event.reason
      ?? `${entry.id}_${event.type === "RESOURCE_TIMEOUT" ? "timeout" : "failed"}`);

    // Idempotency guard: a resource that already reports this exact outcome
    // for this attempt must return the *same* state reference, not just an
    // equal-looking one. A callback re-firing on every parent render (e.g. a
    // non-memoized onModelReady) would otherwise dispatch the identical
    // RESOURCE_READY event repeatedly; without this guard the reducer always
    // built a fresh object, dispatch()'s `next === state` short-circuit never
    // tripped, and every repeat event triggered another notify -> re-render
    // -> effect refire -> dispatch, an infinite loop (found via a real E2E
    // failure, not the fake-timer unit tests, which never repeat an event).
    if (state.resources[entry.id] === resourceStatus && state.degradedReasons[entry.id] === reason) {
      return state;
    }

    const resources = { ...state.resources, [entry.id]: resourceStatus };
    const degradedReasons = { ...state.degradedReasons };
    if (resourceStatus === "ready") {
      delete degradedReasons[entry.id];
    } else {
      degradedReasons[entry.id] = reason;
    }

    const status = computeStatus(state.manifest, resources);
    const result = status === "failed" ? degradedReasons[entry.id] : state.result;
    return { ...state, resources, degradedReasons, status, result };
  }

  if (event.type === "PREPARING") {
    if (state.status !== "assembled") return state;
    return { ...state, status: "preparing" };
  }

  if (event.type === "PREPARED") {
    if (state.status !== "preparing") return state;
    const degraded = Object.keys(state.degradedReasons).length > 0 || event.result !== "ready";
    return { ...state, status: degraded ? "degraded" : "ready", result: event.result };
  }

  if (event.type === "PREPARATION_TIMEOUT") {
    if (state.status !== "preparing") return state;
    return {
      ...state,
      status: "failed",
      result: event.reason ?? "renderer_preparation_timeout",
      degradedReasons: {
        ...state.degradedReasons,
        renderer: event.reason ?? "renderer_preparation_timeout",
      },
    };
  }

  if (event.type === "RETRY") {
    const entry = state.manifest.find((item) => item.id === event.id);
    if (!entry) return state;

    const attempts = { ...state.attempts, [entry.id]: currentAttempt(state, entry.id) + 1 };
    const resources = { ...state.resources };
    delete resources[entry.id];
    const degradedReasons = { ...state.degradedReasons };
    delete degradedReasons[entry.id];

    const status = computeStatus(state.manifest, resources);
    return { ...state, attempts, resources, degradedReasons, status, result: null };
  }

  return state;
}
