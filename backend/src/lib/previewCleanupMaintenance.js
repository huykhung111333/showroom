const MIN_INTERVAL_MS = 5 * 60 * 1000;
const MAX_INTERVAL_MS = 24 * 60 * 60 * 1000;
const DEFAULT_INTERVAL_MS = 6 * 60 * 60 * 1000;

export function resolvePreviewCleanupIntervalMs(env = process.env) {
  const parsed = Number(env.PREVIEW_CLEANUP_INTERVAL_MS);
  if (!Number.isFinite(parsed)) return DEFAULT_INTERVAL_MS;
  return Math.max(MIN_INTERVAL_MS, Math.min(MAX_INTERVAL_MS, Math.floor(parsed)));
}

export function createPreviewCleanupMaintenance({
  intervalMs,
  runCleanup,
  setIntervalFn = setInterval,
  clearIntervalFn = clearInterval,
  log = () => {},
}) {
  let running = false;
  async function run() {
    if (running) return;
    running = true;
    try {
      const result = await runCleanup();
      log({
        event: "preview_cleanup_maintenance_completed",
        queued: result.queued,
        deleted: result.deleted,
        pending: result.pending,
      });
    } catch (error) {
      log({ event: "preview_cleanup_maintenance_failed", errorCode: cleanupErrorCode(error) });
    } finally {
      running = false;
    }
  }

  const timer = setIntervalFn(run, intervalMs);
  timer?.unref?.();
  return {
    run,
    stop() {
      clearIntervalFn(timer);
    },
  };
}

function cleanupErrorCode(error) {
  const candidate = error?.details?.code ?? error?.code;
  const code = typeof candidate === "string" ? candidate.trim().toUpperCase() : "";
  return /^[A-Z0-9_]{1,40}$/.test(code) ? code : "STORAGE_DELETE_FAILED";
}
