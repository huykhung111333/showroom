import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import { createShowroomStreamingScheduler } from "./showroomStreamingScheduler.js";

export function useShowroomStreaming({ enabled, plan, priorityUrls = [] }) {
  const scheduler = useMemo(
    () => enabled ? createShowroomStreamingScheduler(plan) : null,
    [enabled, plan],
  );
  const subscribe = useCallback((listener) => scheduler ? scheduler.subscribe(listener) : () => {}, [scheduler]);
  const getSnapshot = useCallback(() => scheduler?.getSnapshot() ?? null, [scheduler]);
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  useEffect(() => {
    if (!enabled || !scheduler || priorityUrls.length === 0) return;
    scheduler.prioritize(priorityUrls);
  }, [enabled, priorityUrls, scheduler]);

  const markSettled = useCallback((url) => {
    if (!enabled || !scheduler || !url) return;
    scheduler.markSettled(url);
  }, [enabled, scheduler]);

  const requestedUrls = snapshot
    ? snapshot.requestedUrls
    : enabled ? plan.criticalUrls : [...plan.criticalUrls, ...plan.deferredUrls];

  return {
    markSettled,
    requestedUrls,
    snapshot,
  };
}
