#!/usr/bin/env node
import "dotenv/config";
import { createHash, randomUUID } from "node:crypto";
import path from "node:path";
import sharp from "sharp";
import prisma from "../src/lib/prisma.js";
import { storageProvider } from "../src/lib/storageProvider.js";
import { recordAuditEvent } from "../src/lib/audit.js";
import { resolveAssetForKey } from "../src/lib/assetService.js";
import { previewDisplayName } from "../src/lib/assetDisplayName.js";
import {
  claimPreviewV2Attempt,
  getPreviewImageKey,
  markPreviewV2Failed,
  markPreviewV2Ready,
  markPreviewV2Retry,
  PREVIEW_QUEUE_BACKFILL,
  PREVIEW_QUEUE_INTERACTIVE,
  PREVIEW_RENDERER_VERSION,
  sanitizePreviewError,
} from "../src/lib/assetPreviewService.js";
import { getPreviewBoss, stopPreviewBoss } from "../src/lib/previewQueue.js";
import { materializePreviewWorkspace, removePreviewWorkspace } from "../src/lib/previewWorkspace.js";
import { startRestrictedFileServer } from "../vendor/screenshot-glb-v4.1.0/restrictedFileServer.js";
import { renderPreviewPng } from "../src/lib/previewRenderer.js";
import { recordPreviewWorkerHeartbeat } from "../src/lib/previewWorkerHeartbeat.js";
import { runPreviewCleanup } from "../src/lib/previewCleanupQuery.js";
import {
  createPreviewCleanupMaintenance,
  resolvePreviewCleanupIntervalMs,
} from "../src/lib/previewCleanupMaintenance.js";

const TIMEOUT_MS = Math.max(10_000, Number(process.env.PREVIEW_RENDER_TIMEOUT_MS ?? 90_000));
let stopping = false;
const WORKER_INSTANCE_ID = randomUUID();

for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => { stopping = true; });

async function processJob(queueJob) {
  const payload = queueJob.data ?? {};
  const claimed = await claimPreviewV2Attempt(payload);
  if (!claimed) return { skipped: true };
  const fence = {
    jobId: claimed.id,
    generation: claimed.generation,
    sourceFingerprint: claimed.sourceFingerprint,
    renderFingerprint: claimed.renderFingerprint,
    activeAttemptToken: claimed.activeAttemptToken,
  };
  const heartbeat = setInterval(() => {
    // pg-boss and business state have distinct leases; refresh both. A stale
    // token makes this a harmless no-op instead of reviving an old attempt.
    heartbeatPreview(fence, queueJob.name, queueJob.id).catch(() => {});
  }, 15_000);
  const requestId = `preview-v2-${claimed.id}-${claimed.generation}-${queueJob.id}`;
  let workspace;
  let server;
  try {
    workspace = await materializePreviewWorkspace(claimed.sourceAsset, claimed.sourceFingerprint, { signal: queueJob.signal });
    server = await startRestrictedFileServer(workspace.workspace);
    const png = await renderPreviewPng({
      assetKind: claimed.sourceKind,
      assetUrl: new URL(`/${workspace.entryName}`, server.origin).toString(),
      renderProfile: claimed.renderProfile,
      timeoutMs: TIMEOUT_MS,
    });
    const webp = await sharp(png).resize(1024, 1024, { fit: "cover" }).webp({ quality: 90 }).toBuffer();
    const outputKey = getPreviewImageKey({
      ...claimed.sourceAsset,
      rendererVersion: claimed.rendererVersion,
      renderProfile: claimed.renderProfile,
    });
    await putPreviewNoClobber(outputKey, webp);
    const imageAsset = await resolveAssetForKey(outputKey, "IMAGE", prisma, { allowSystemPreviewArtifact: true });
    await prisma.asset.update({ where: { id: imageAsset.id }, data: { metadata: { ...(imageAsset.metadata ?? {}), name: previewDisplayName(claimed.sourceAsset) } } });
    const published = await markPreviewV2Ready(fence, imageAsset.id, prisma);
    await recordAuditEvent({
      action: "asset.preview-v2-state-change", targetType: "Asset", targetId: claimed.sourceAssetId,
      actor: "preview-worker-v2", requestId, success: published,
      metadata: { jobId: claimed.id, generation: claimed.generation, status: published ? "READY" : "STALE_ORPHAN", outputImageAssetId: imageAsset.id },
    });
    return { published };
  } catch (error) {
    console.error(JSON.stringify({
      event: "preview-v2-job-failed",
      jobId: claimed.id,
      sourceKind: claimed.sourceKind,
      errorCode: safeWorkerErrorCode(error),
      errorName: safeWorkerErrorName(error),
      errorMessage: safeWorkerErrorMessage(error),
    }));
    const exhausted = queueJob.retryCount >= queueJob.retryLimit;
    if (exhausted) await markPreviewV2Failed(fence, error, prisma);
    else await markPreviewV2Retry(fence, error, new Date(Date.now() + 15_000), prisma);
    await recordAuditEvent({
      action: "asset.preview-v2-state-change", targetType: "Asset", targetId: claimed.sourceAssetId,
      actor: "preview-worker-v2", requestId, success: false,
      metadata: { jobId: claimed.id, generation: claimed.generation, status: exhausted ? "FAILED" : "RETRYING", error: sanitizePreviewError(error) },
    });
    throw error;
  } finally {
    clearInterval(heartbeat);
    await server?.close();
    await removePreviewWorkspace(workspace?.workspace);
  }
}

function safeWorkerErrorCode(error) {
  const value = typeof error?.code === "string" ? error.code.trim().toUpperCase() : "";
  return /^[A-Z0-9_]{1,80}$/.test(value) ? value : "UNCLASSIFIED";
}

function safeWorkerErrorName(error) {
  const value = typeof error?.name === "string" ? error.name.trim() : "";
  return /^[A-Za-z][A-Za-z0-9_-]{0,79}$/.test(value) ? value : "Error";
}

function safeWorkerErrorMessage(error) {
  return String(error?.message ?? "Preview worker failure")
    .replace(/[\r\n\t]+/g, " ")
    .slice(0, 240);
}

async function heartbeatPreview(fence, queueName, queueJobId) {
  const { heartbeatPreviewV2Attempt } = await import("../src/lib/assetPreviewService.js");
  const boss = await getPreviewBoss();
  await Promise.all([heartbeatPreviewV2Attempt(fence, prisma), boss.touch(queueName, queueJobId)]);
}

async function putPreviewNoClobber(key, body) {
  try {
    await storageProvider.putObject(key, body, "image/webp", { ifNoneMatch: true });
  } catch (error) {
    if (error?.code !== "STORAGE_OBJECT_ALREADY_EXISTS") throw error;
    const existing = await storageProvider.hashObject(key, { maxBytes: body.length + 1 });
    const expected = createHash("sha256").update(body).digest("hex");
    if (existing.sha256 !== expected) {
      const conflict = new Error("Preview output key already has different bytes");
      conflict.code = "PREVIEW_OUTPUT_CONFLICT";
      throw conflict;
    }
  }
}

async function main() {
  if (process.env.PREVIEW_V2_ENABLED !== "true") throw new Error("PREVIEW_V2_ENABLED=true is required for V2 consumer");
  const boss = await getPreviewBoss();
  await recordPreviewWorkerHeartbeat({
    workerKind: "ASSET_V2",
    instanceId: WORKER_INSTANCE_ID,
    rendererVersion: PREVIEW_RENDERER_VERSION,
    client: prisma,
  });
  const heartbeat = setInterval(() => {
    recordPreviewWorkerHeartbeat({
      workerKind: "ASSET_V2",
      instanceId: WORKER_INSTANCE_ID,
      rendererVersion: PREVIEW_RENDERER_VERSION,
      client: prisma,
    }).catch((error) => console.error("Preview V2 worker heartbeat failed", error));
  }, 15_000);
  heartbeat.unref();
  const cleanupMaintenance = createPreviewCleanupMaintenance({
    intervalMs: resolvePreviewCleanupIntervalMs(),
    runCleanup: () => runPreviewCleanup({ prisma, storageProvider, dryRun: false }),
    log: (event) => console.log(JSON.stringify(event)),
  });
  // On boot, drain only a bounded cleanup batch. Later runs are periodic and
  // failure-isolated so R2 maintenance cannot interrupt preview rendering.
  await cleanupMaintenance.run();
  // Explicit fetch order enforces the service-level priority invariant: a
  // backfill job is fetched only after interactive returns no runnable job.
  try {
    while (!stopping) {
      let queueName = PREVIEW_QUEUE_INTERACTIVE;
      let [queueJob] = await boss.fetch(queueName, { includeMetadata: true, batchSize: 1 });
      if (!queueJob) {
        queueName = PREVIEW_QUEUE_BACKFILL;
        [queueJob] = await boss.fetch(queueName, { includeMetadata: true, batchSize: 1 });
      }
      if (!queueJob) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        continue;
      }
      try {
        await processJob(queueJob);
        await boss.complete(queueName, queueJob.id);
      } catch (error) {
        await boss.fail(queueName, queueJob.id, { code: sanitizePreviewError(error).code });
      }
    }
  } finally {
    clearInterval(heartbeat);
    cleanupMaintenance.stop();
  }
}

main().catch((error) => {
  console.error("Preview V2 worker crashed", error);
  process.exitCode = 1;
}).finally(async () => {
  await stopPreviewBoss().catch(() => {});
  await prisma.$disconnect().catch(() => {});
});
