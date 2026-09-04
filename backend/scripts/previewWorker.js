#!/usr/bin/env node
import "dotenv/config";
import prisma from "../src/lib/prisma.js";
import { storageProvider } from "../src/lib/storageProvider.js";
import { recordAuditEvent } from "../src/lib/audit.js";
import { resolveAssetForKey } from "../src/lib/assetService.js";
import { previewDisplayName } from "../src/lib/assetDisplayName.js";
import {
  claimNextPreviewJob,
  getLegacyPreviewImageKey,
  loadPreviewJob,
  markPreviewJobFailed,
  markPreviewJobReady,
  sanitizePreviewError,
} from "../src/lib/assetPreviewService.js";
import { renderPreviewPng } from "../src/lib/previewRenderer.js";

const POLL_INTERVAL_MS = Math.max(500, Number(process.env.PREVIEW_WORKER_POLL_MS ?? 3000));
const JOB_TIMEOUT_MS = Math.max(10_000, Number(process.env.PREVIEW_RENDER_TIMEOUT_MS ?? 45_000));
const STALE_THRESHOLD_MS = Math.max(
  JOB_TIMEOUT_MS * 2,
  Number(process.env.PREVIEW_STALE_THRESHOLD_MS ?? JOB_TIMEOUT_MS * 2),
);
const RUN_ONCE = process.env.PREVIEW_WORKER_ONCE === "1";

let shuttingDown = false;

process.on("SIGTERM", () => {
  console.log("SIGTERM received — finishing current job then shutting down...");
  shuttingDown = true;
});
process.on("SIGINT", () => {
  console.log("SIGINT received — finishing current job then shutting down...");
  shuttingDown = true;
});

async function resetStaleProcessingJobs(client = prisma) {
  const cutoff = new Date(Date.now() - STALE_THRESHOLD_MS);
  const result = await client.assetPreviewJob.updateMany({
    where: { status: "PROCESSING", startedAt: { lt: cutoff } },
    data: {
      status: "PENDING",
      startedAt: null,
      lastError: {
        code: "STALE_RESET",
        message: `Job exceeded stale threshold (${STALE_THRESHOLD_MS}ms) and was reset by watchdog`,
      },
    },
  });
  if (result.count > 0) {
    console.warn(`[watchdog] Reset ${result.count} stale PROCESSING job(s)`);
  }
  return result.count;
}

async function main() {
  console.log(`Preview worker starting (poll=${POLL_INTERVAL_MS}ms timeout=${JOB_TIMEOUT_MS}ms staleThreshold=${STALE_THRESHOLD_MS}ms)`);
  try {
    do {
      await resetStaleProcessingJobs();
      const handled = await processOneJob();
      if (!handled) await sleep(POLL_INTERVAL_MS);
    } while (!RUN_ONCE && !shuttingDown);
  } finally {
    console.log("Preview worker stopped.");
    await prisma.$disconnect();
  }
}

async function processOneJob() {
  const job = await claimNextPreviewJob();
  if (!job) return false;

  const requestId = `preview-job-${job.id}-${Date.now()}`;
  try {
    const assetUrl = resolveAssetPublicUrl(job.sourceAsset.key);
    const imageBuffer = await renderPreviewPng({
      assetKind: job.sourceAsset.kind,
      assetUrl,
      timeoutMs: JOB_TIMEOUT_MS,
    });
    const previewKey = getLegacyPreviewImageKey(job.sourceAsset);
    if (typeof storageProvider.putObject !== "function") {
      throw withCode(new Error(`Storage provider "${storageProvider.name}" does not support worker preview uploads`), "PREVIEW_STORAGE_UNSUPPORTED");
    }
    await storageProvider.putObject(previewKey, imageBuffer, "image/png");
    const imageAsset = await resolveAssetForKey(previewKey, "IMAGE", prisma, { allowSystemPreviewArtifact: true });
    await prisma.asset.update({ where: { id: imageAsset.id }, data: { metadata: { ...(imageAsset.metadata ?? {}), name: previewDisplayName(job.sourceAsset) } } });
    await markPreviewJobReady(job.id, imageAsset.id, prisma);
    await recordAuditEvent({
      action: "asset.preview-job-state-change",
      targetType: "Asset",
      targetId: job.sourceAssetId,
      actor: "preview-worker",
      requestId,
      success: true,
      metadata: {
        jobId: job.id,
        status: "READY",
        outputImageAssetId: imageAsset.id,
      },
    });
    console.log(`Preview ready for ${job.sourceAsset.key} -> ${previewKey}`);
  } catch (error) {
    const payload = sanitizePreviewError(error);
    await markPreviewJobFailed(job.id, payload, prisma);
    await recordAuditEvent({
      action: "asset.preview-job-state-change",
      targetType: "Asset",
      targetId: job.sourceAssetId,
      actor: "preview-worker",
      requestId,
      success: false,
      metadata: {
        jobId: job.id,
        status: "FAILED",
        error: payload,
      },
    });
    console.error(`Preview failed for ${job.sourceAsset.key}: ${payload.message}`);
  }
  return true;
}

function resolveAssetPublicUrl(key) {
  // PREVIEW_STORAGE_ORIGIN takes priority over everything — this lets local dev
  // workers render from http://localhost:4000 even when PUBLIC_STORAGE_BASE_URL
  // is set to a production CDN (where locally uploaded files don't exist yet).
  const previewOrigin = (process.env.PREVIEW_STORAGE_ORIGIN ?? "").trim();
  if (previewOrigin) return storageProvider.resolvePublicUrl(key, createRequestLike(previewOrigin));

  const configuredBase = (process.env.PUBLIC_STORAGE_BASE_URL ?? "").trim();
  if (configuredBase) return storageProvider.resolvePublicUrl(key, createRequestLike(configuredBase));

  if (storageProvider.name === "r2") {
    return storageProvider.resolvePublicUrl(key, createRequestLike("http://127.0.0.1"));
  }

  const fallbackOrigin = (process.env.BACKEND_PUBLIC_ORIGIN ?? "http://127.0.0.1:4000").trim();
  return storageProvider.resolvePublicUrl(key, createRequestLike(fallbackOrigin));
}

function createRequestLike(origin) {
  const parsed = new URL(origin);
  return {
    protocol: parsed.protocol.replace(":", ""),
    get(name) {
      return name.toLowerCase() === "host" ? parsed.host : null;
    },
  };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function withCode(error, code) {
  error.code = code;
  return error;
}

main().then(() => {
  // The renderer's internal HTTP server (previewRenderer.js) is intentionally
  // cached and reused across jobs within one run, but that means it's never
  // closed — its open listening socket keeps the event loop alive forever.
  // That's harmless for the normal continuous-worker mode (this process is
  // meant to run indefinitely), but with PREVIEW_WORKER_ONCE it means the
  // process would hang after finishing instead of exiting, which schedulers
  // (cron, CI) rely on. Force the exit explicitly, mirroring the crash path
  // below.
  process.exit(0);
}).catch(async (error) => {
  console.error("Preview worker crashed:", error);
  try {
    const pendingJobId = process.env.PREVIEW_WORKER_JOB_ID;
    if (pendingJobId) {
      const job = await loadPreviewJob(pendingJobId, prisma);
      if (job) await markPreviewJobFailed(job.id, sanitizePreviewError(error), prisma);
    }
  } finally {
    await prisma.$disconnect().catch(() => {});
    process.exit(1);
  }
});
