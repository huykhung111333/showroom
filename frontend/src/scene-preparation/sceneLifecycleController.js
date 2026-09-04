import { createScenePreparationState, reduceScenePreparation } from "./scenePreparationState.js";

const DEFAULT_RESOURCE_TIMEOUT_MS = 8_000;
const DEFAULT_RENDERER_TIMEOUT_MS = 12_000;

function performanceNow() {
  return globalThis.performance?.now?.() ?? Date.now();
}

/**
 * Pure (React-free, monitoring-free) core of the Product scene lifecycle
 * controller. Kept separate from useProductSceneLifecycle.js so the
 * timer/attempt/terminal behavior can be unit tested directly with
 * node:test's fake timers, without a React renderer or a Vite/Sentry
 * environment. Construction itself must stay side-effect-free (no timers
 * armed) so the React wrapper can build one inside useMemo without
 * violating render purity; call `start()` from an effect to actually arm
 * the initial timers. Observability (T6) subscribes via `onTerminal`
 * rather than this module reaching into monitoring.js directly.
 */
export function createSceneLifecycleController({ generation, manifest, timeouts = {}, onTerminal }) {
  let state = createScenePreparationState(generation, manifest);
  const listeners = new Set();
  const timers = new Map();
  const startedAt = performanceNow();
  let reported = false;
  let disposed = false;

  function clearResourceTimer(id, attemptId) {
    const key = `${id}:${attemptId}`;
    const timer = timers.get(key);
    if (!timer) return;
    clearTimeout(timer);
    timers.delete(key);
  }

  function notify() {
    for (const listener of listeners) listener(state);
  }

  function armTimers() {
    if (disposed) return;
    for (const item of manifest) {
      const attemptId = state.attempts[item.id] ?? 0;
      const key = `${item.id}:${attemptId}`;
      const settled = state.resources[item.id] !== undefined;
      if (settled || timers.has(key)) continue;
      const budgetMs = timeouts[item.id] ?? DEFAULT_RESOURCE_TIMEOUT_MS;
      const timer = setTimeout(() => {
        timers.delete(key);
        dispatch({ type: "RESOURCE_TIMEOUT", generation, id: item.id, attemptId, reason: "timeout" });
      }, budgetMs);
      timers.set(key, timer);
    }
    if (state.status === "preparing" && !timers.has("renderer")) {
      const timer = setTimeout(() => {
        timers.delete("renderer");
        dispatch({ type: "PREPARATION_TIMEOUT", generation, reason: "renderer_preparation_timeout" });
      }, timeouts.renderer ?? DEFAULT_RENDERER_TIMEOUT_MS);
      timers.set("renderer", timer);
    }
  }

  function reportIfTerminal() {
    if (reported || !["ready", "degraded", "failed"].includes(state.status)) return;
    reported = true;
    const retryCount = Object.values(state.attempts).reduce((sum, count) => sum + count, 0);
    onTerminal?.({
      generation,
      reason: Object.values(state.degradedReasons ?? {}).join(",") || state.result,
      result: state.status,
      retryCount,
      durationMs: performanceNow() - startedAt,
    });
  }

  const TERMINAL_STATUSES = ["ready", "degraded", "failed"];

  function dispatch(event) {
    if (disposed) return;
    if (event.type === "RESOURCE_READY" || event.type === "RESOURCE_FAILED") {
      clearResourceTimer(event.id, event.attemptId ?? 0);
    }
    const wasTerminal = TERMINAL_STATUSES.includes(state.status);
    const next = reduceScenePreparation(state, event);
    if (next === state) return;
    state = next;
    if (["ready", "degraded", "failed"].includes(state.status)) {
      const rendererTimer = timers.get("renderer");
      if (rendererTimer) clearTimeout(rendererTimer);
      timers.delete("renderer");
    }
    // A retry can reopen an already-reported generation (e.g. failed -> loading
    // -> ready again); its own eventual outcome deserves its own report rather
    // than being silently swallowed by the one-shot `reported` latch.
    if (wasTerminal && !TERMINAL_STATUSES.includes(state.status)) reported = false;
    armTimers();
    reportIfTerminal();
    notify();
    if (state.status === "assembled") dispatch({ type: "PREPARING", generation });
  }

  return {
    generation,
    start() {
      // React StrictMode dev double-invokes effects (mount -> cleanup ->
      // mount) to catch missing cleanup; dispose() runs in between and must
      // not permanently wedge a controller that is about to be restarted, or
      // every real RESOURCE_READY/FAILED event silently no-ops for the rest
      // of the component's life (nothing yields a terminal state; caught by
      // the E2E fault-matrix run, not by the fake-timer unit tests, which
      // never exercise a real mount/cleanup/remount cycle).
      disposed = false;
      armTimers();
    },
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    reportResourceReady: (id) => dispatch({ type: "RESOURCE_READY", generation, id, attemptId: state.attempts[id] ?? 0 }),
    reportResourceFailed: (id, reason) => dispatch({
      type: "RESOURCE_FAILED", generation, id, reason, attemptId: state.attempts[id] ?? 0,
    }),
    retryResource: (id) => dispatch({ type: "RETRY", generation, id }),
    completeRendererPreparation: (result) => dispatch({ type: "PREPARED", generation, result }),
    dispose() {
      disposed = true;
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
      listeners.clear();
    },
  };
}
