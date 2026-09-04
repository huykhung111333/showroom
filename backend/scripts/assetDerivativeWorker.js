#!/usr/bin/env node
import "dotenv/config";
import prisma from "../src/lib/prisma.js";
import { logger } from "../src/lib/logger.js";
import {
  claimNextAssetDerivativeJob,
  markAssetDerivativeJobFailed,
  reclaimExpiredAssetDerivativeJobs,
  sanitizeDerivativeError,
} from "../src/lib/assetDerivativeService.js";
import { processAssetDerivativeJob } from "../src/lib/assetDerivativeWorkerService.js";
import { recordAuditEvent } from "../src/lib/audit.js";

const ENABLED = process.env.ASSET_DERIVATIVE_WORKER_ENABLED === "true";
const RUN_ONCE = process.env.ASSET_DERIVATIVE_WORKER_ONCE === "1";
const POLL_MS = boundedInteger(process.env.ASSET_DERIVATIVE_WORKER_POLL_MS, 3_000, 500, 60_000);
const WATCHDOG_MS = boundedInteger(process.env.ASSET_DERIVATIVE_WATCHDOG_MS, 60_000, 10_000, 10 * 60_000);

let shuttingDown = false;
let lastWatchdogAt = 0;
process.on("SIGTERM", () => { shuttingDown = true; });
process.on("SIGINT", () => { shuttingDown = true; });

async function main() {
  if (!ENABLED) {
    logger.info({ event: "asset_derivative_worker_disabled" }, "asset derivative worker disabled");
    return;
  }
  logger.info({
    event: "asset_derivative_worker_started",
    pollMs: POLL_MS,
    runOnce: RUN_ONCE,
  }, "asset derivative worker started");
  do {
    if (Date.now() - lastWatchdogAt >= WATCHDOG_MS) {
      const reclaimed = await reclaimExpiredAssetDerivativeJobs();
      lastWatchdogAt = Date.now();
      if (reclaimed.reclaimed || reclaimed.failed) {
        logger.warn({ event: "asset_derivative_watchdog", ...reclaimed }, "expired derivative leases processed");
      }
    }
    const handled = await processOneJob();
    if (!handled && !RUN_ONCE && !shuttingDown) await sleep(POLL_MS);
  } while (!RUN_ONCE && !shuttingDown);
}

async function processOneJob() {
  const job = await claimNextAssetDerivativeJob();
  if (!job) return false;
  const startedAt = Date.now();
  try {
    const result = await processAssetDerivativeJob(job);
    logger.info({
      event: "asset_derivative_job_ready",
      jobId: job.id,
      sourceAssetId: job.sourceAssetId,
      outputAssetId: result.outputAssetId,
      tier: job.tier,
      recipeVersion: job.recipeVersion,
      inputBytes: result.inputBytes,
      outputBytes: result.outputBytes,
      durationMs: Date.now() - startedAt,
    }, "asset derivative ready");
    await recordDerivativeAudit(job, "READY", true, { outputAssetId: result.outputAssetId, tier: job.tier });
  } catch (error) {
    const payload = sanitizeDerivativeError(error);
    const retryable = !NON_RETRYABLE_CODES.has(payload.code);
    const failure = await markAssetDerivativeJobFailed({
      jobId: job.id,
      claimToken: job.claimToken,
      error: payload,
      retryable,
    });
    logger.warn({
      event: "asset_derivative_job_failed",
      jobId: job.id,
      sourceAssetId: job.sourceAssetId,
      tier: job.tier,
      recipeVersion: job.recipeVersion,
      attempt: job.attemptCount,
      retryable,
      stateUpdated: failure.updated,
      status: failure.status,
      errorCode: payload.code,
      durationMs: Date.now() - startedAt,
    }, "asset derivative failed");
    if (failure.updated) {
      await recordDerivativeAudit(job, failure.status, false, { errorCode: payload.code, tier: job.tier });
    }
  }
  return true;
}

function recordDerivativeAudit(job, status, success, metadata) {
  return recordAuditEvent({
    action: "asset.derivative-job-state-change",
    targetType: "AssetDerivativeJob",
    targetId: job.id,
    actor: "system:asset-derivative-worker",
    success,
    requestId: `${job.id}:${job.attemptCount ?? 0}:${status}`,
    metadata: { status, recipeVersion: job.recipeVersion, ...metadata },
  });
}

const NON_RETRYABLE_CODES = new Set([
  "DERIVATIVE_STRUCTURAL_IDENTITY_CHANGED",
  "DERIVATIVE_UNSUPPORTED_EXTENSION",
  "DERIVATIVE_INVALID_GLB",
  "DERIVATIVE_GLB_JSON_LIMIT",
  "DERIVATIVE_ARTIFACT_INVALID",
  "INVALID_DERIVATIVE_TIER",
  "INVALID_TEXTURE_BUDGET",
  "DERIVATIVE_SOURCE_FINGERPRINT_CHANGED",
  "DERIVATIVE_ARTIFACT_COLLISION",
  "DERIVATIVE_PUBLISH_METADATA_MISMATCH",
]);

function boundedInteger(value, fallback, minimum, maximum) {
  const parsed = Number(value ?? fallback);
  if (!Number.isInteger(parsed) || parsed < minimum || parsed > maximum) return fallback;
  return parsed;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

main()
  .catch((error) => {
    logger.error({ event: "asset_derivative_worker_crashed", err: error }, "asset derivative worker crashed");
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect().catch(() => {});
  });
