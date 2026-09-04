const WORKER_KINDS = new Set(["ASSET_V2", "SHOWROOM"]);

export async function recordPreviewWorkerHeartbeat({ workerKind, instanceId, rendererVersion, now = new Date(), client }) {
  assertWorkerKind(workerKind);
  if (!client?.previewWorkerHeartbeat) throw new Error("Preview worker heartbeat storage is unavailable");
  return client.previewWorkerHeartbeat.upsert({
    where: { workerKind },
    create: { workerKind, instanceId: String(instanceId), rendererVersion: String(rendererVersion), lastSeenAt: now },
    update: { instanceId: String(instanceId), rendererVersion: String(rendererVersion), lastSeenAt: now },
  });
}

export async function getPreviewWorkerHealth({ workerKind, now = new Date(), maxAgeMs, client }) {
  assertWorkerKind(workerKind);
  const ageLimit = Number(maxAgeMs);
  if (!Number.isSafeInteger(ageLimit) || ageLimit < 1) throw new Error("Preview worker health max age is invalid");
  const row = await client?.previewWorkerHeartbeat?.findUnique({ where: { workerKind } });
  if (!row?.lastSeenAt) return { status: "MISSING", ageMs: null };
  const ageMs = Math.max(0, now.getTime() - new Date(row.lastSeenAt).getTime());
  return { status: ageMs <= ageLimit ? "HEALTHY" : "STALE", ageMs };
}

function assertWorkerKind(workerKind) {
  if (!WORKER_KINDS.has(workerKind)) throw new Error("Preview worker kind is invalid");
}
