import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createPreviewCleanupMaintenance,
  resolvePreviewCleanupIntervalMs,
} from "../src/lib/previewCleanupMaintenance.js";

test("preview cleanup maintenance uses a bounded six-hour default interval", () => {
  assert.equal(resolvePreviewCleanupIntervalMs({}), 6 * 60 * 60 * 1000);
  assert.equal(resolvePreviewCleanupIntervalMs({ PREVIEW_CLEANUP_INTERVAL_MS: "60000" }), 5 * 60 * 1000);
  assert.equal(resolvePreviewCleanupIntervalMs({ PREVIEW_CLEANUP_INTERVAL_MS: "999999999" }), 24 * 60 * 60 * 1000);
});

test("preview cleanup maintenance serializes runs and keeps the render worker alive after failure", async () => {
  let scheduled;
  let calls = 0;
  const logs = [];
  const maintenance = createPreviewCleanupMaintenance({
    intervalMs: 5 * 60 * 1000,
    runCleanup: async () => {
      calls += 1;
      if (calls === 1) throw new Error("R2 unavailable");
      return { queued: 2, deleted: 1, pending: 1 };
    },
    setIntervalFn: (callback, interval) => {
      scheduled = { callback, interval, unref: () => {} };
      return scheduled;
    },
    clearIntervalFn: (timer) => { timer.cleared = true; },
    log: (event) => logs.push(event),
  });

  await maintenance.run();
  await scheduled.callback();
  maintenance.stop();

  assert.equal(scheduled.interval, 5 * 60 * 1000);
  assert.equal(scheduled.cleared, true);
  assert.equal(calls, 2);
  assert.deepEqual(logs, [
    { event: "preview_cleanup_maintenance_failed", errorCode: "STORAGE_DELETE_FAILED" },
    { event: "preview_cleanup_maintenance_completed", queued: 2, deleted: 1, pending: 1 },
  ]);
});

test("preview cleanup maintenance logs a safe application error code", async () => {
  const logs = [];
  const maintenance = createPreviewCleanupMaintenance({
    intervalMs: 5 * 60 * 1000,
    runCleanup: async () => { throw Object.assign(new Error("scan incomplete"), { details: { code: "ASSET_REFERENCE_SCAN_INCOMPLETE" } }); },
    setIntervalFn: () => ({ unref: () => {} }),
    clearIntervalFn: () => {},
    log: (event) => logs.push(event),
  });

  await maintenance.run();

  assert.deepEqual(logs, [{ event: "preview_cleanup_maintenance_failed", errorCode: "ASSET_REFERENCE_SCAN_INCOMPLETE" }]);
});
