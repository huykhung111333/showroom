/**
 * One source of truth for whether leaving/changing status can discard work.
 * Keep this pure so browser guards, in-app dialogs, and destructive actions
 * all make the same decision instead of drifting over time.
 */
export function derivePendingWorkState({
  autosaveStatus = "idle",
  conflict = false,
  hasPendingCapture = false,
  isDirty = false,
  sessionExpired = false,
} = {}) {
  const saving = autosaveStatus === "saving";
  const conflicted = conflict || autosaveStatus === "conflict";
  const failed = autosaveStatus === "error";
  const atRisk = Boolean(isDirty || saving || conflicted || failed || hasPendingCapture || sessionExpired);
  const state = sessionExpired
    ? "session_expired"
    : conflicted
      ? "conflicted"
      : hasPendingCapture
        ? "pending_capture"
        : saving
          ? "saving"
          : isDirty
            ? "dirty"
            : failed
              ? "save_failed"
              : "saved";
  return {
    atRisk,
    canLeaveSafely: !atRisk,
    hasPendingCapture: Boolean(hasPendingCapture),
    isDirty: Boolean(isDirty),
    saving,
    conflicted,
    sessionExpired: Boolean(sessionExpired),
    state,
  };
}
