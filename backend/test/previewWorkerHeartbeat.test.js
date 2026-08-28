import assert from "node:assert/strict";
import test from "node:test";
import {
  getPreviewWorkerHealth,
  recordPreviewWorkerHeartbeat,
} from "../src/lib/previewWorkerHeartbeat.js";

test("preview worker heartbeat records a stable worker identity", async () => {
  let upsertInput = null;
  const now = new Date("2026-08-28T08:00:00.000Z");
  await recordPreviewWorkerHeartbeat({
    workerKind: "ASSET_V2",
    instanceId: "worker-a",
    rendererVersion: "preview-v3",
    now,
    client: {
      previewWorkerHeartbeat: {
        upsert: async (input) => { upsertInput = input; },
      },
    },
  });

  assert.deepEqual(upsertInput, {
    where: { workerKind: "ASSET_V2" },
    create: { workerKind: "ASSET_V2", instanceId: "worker-a", rendererVersion: "preview-v3", lastSeenAt: now },
    update: { instanceId: "worker-a", rendererVersion: "preview-v3", lastSeenAt: now },
  });
});

test("preview worker health distinguishes healthy, stale, and absent heartbeats", async () => {
  const now = new Date("2026-08-28T08:00:00.000Z");
  const healthy = await getPreviewWorkerHealth({
    workerKind: "ASSET_V2",
    now,
    maxAgeMs: 30_000,
    client: { previewWorkerHeartbeat: { findUnique: async () => ({ lastSeenAt: new Date("2026-08-28T07:59:45.000Z") }) } },
  });
  const stale = await getPreviewWorkerHealth({
    workerKind: "ASSET_V2",
    now,
    maxAgeMs: 30_000,
    client: { previewWorkerHeartbeat: { findUnique: async () => ({ lastSeenAt: new Date("2026-08-28T07:59:00.000Z") }) } },
  });
  const absent = await getPreviewWorkerHealth({
    workerKind: "ASSET_V2",
    now,
    maxAgeMs: 30_000,
    client: { previewWorkerHeartbeat: { findUnique: async () => null } },
  });

  assert.deepEqual(healthy, { status: "HEALTHY", ageMs: 15_000 });
  assert.deepEqual(stale, { status: "STALE", ageMs: 60_000 });
  assert.deepEqual(absent, { status: "MISSING", ageMs: null });
});
