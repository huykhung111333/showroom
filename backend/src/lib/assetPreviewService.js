import prisma from "./prisma.js";
import { randomUUID } from "node:crypto";
import { ApiError } from "../middleware/errors.js";
import { logger } from "./logger.js";
import {
  createAssetPreviewRenderProfile,
  getAssetPreviewCompositionFingerprint,
} from "./assetPreviewComposition.js";

export const PREVIEWABLE_ASSET_KINDS = new Set(["MODEL", "HDR"]);
export const PRIMARY_PREVIEW_PURPOSE = "PRIMARY_PREVIEW";
export const PREVIEW_BACKFILL_LIMIT_MAX = 100;
export const PREVIEW_RENDERER_VERSION = "preview-v3";
export const PREVIEW_QUEUE_INTERACTIVE = "asset-preview-interactive";
export const PREVIEW_QUEUE_BACKFILL = "asset-preview-backfill";

const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const SAFE_ASSET_ID_PATTERN = /^[A-Za-z0-9_-]{1,120}$/;
const SAFE_PREVIEW_ERROR_CODES = new Map([
  ["PREVIEW_TIMEOUT", "Preview rendering timed out"],
  ["PREVIEW_STORAGE_UNAVAILABLE", "Preview storage is temporarily unavailable"],
  ["PREVIEW_SOURCE_CHANGED", "Preview source changed before rendering completed"],
  ["PREVIEW_INVALID_DEPENDENCY", "Preview model has an invalid dependency"],
  ["PREVIEW_OUTPUT_CONFLICT", "Preview output already exists with different content"],
  ["PREVIEW_RENDER_FAILED", "Preview renderer could not render this asset"],
]);

const outputImageAssetSelect = {
  id: true,
  key: true,
  kind: true,
  status: true,
  mimeType: true,
  sizeBytes: true,
  checksum: true,
  metadata: true,
  validationErrors: true,
  lastValidatedAt: true,
  createdAt: true,
  updatedAt: true,
};

export const previewJobInclude = {
  previewSourceJobs: {
    where: { purpose: PRIMARY_PREVIEW_PURPOSE },
    take: 1,
    orderBy: { updatedAt: "desc" },
    include: {
      outputImageAsset: { select: outputImageAssetSelect },
    },
  },
};

export function isPreviewV2Enabled() {
  return process.env.PREVIEW_V2_ENABLED === "true";
}

export function getPreviewQueueName(mode) {
  return mode === "BACKFILL" ? PREVIEW_QUEUE_BACKFILL : PREVIEW_QUEUE_INTERACTIVE;
}

export function getPreviewImageKey(sourceAsset) {
  const id = String(sourceAsset?.id ?? "");
  if (!SAFE_ASSET_ID_PATTERN.test(id)) throw new ApiError(400, "Preview requires a safe asset id");
  const fingerprint = normalizePreviewFingerprint(sourceAsset?.contentSha256);
  const rendererVersion = normalizeRendererVersion(sourceAsset?.rendererVersion ?? PREVIEW_RENDERER_VERSION);
  const compositionFingerprint = getAssetPreviewCompositionFingerprint(sourceAsset?.renderProfile);
  return `public/previews/v3/${id}/${fingerprint}/${rendererVersion}/${compositionFingerprint}.webp`;
}

// Kept only for the V1 consumer while a release has PREVIEW_V2_ENABLED=false.
export function getLegacyPreviewImageKey(sourceAsset) {
  const folder = sourceAsset.kind === "HDR" ? "hdr" : "models";
  return `public/previews/${folder}/${sourceAsset.id}.png`;
}

export async function enqueuePreviewV2Job(
  sourceAsset,
  { requestedBy, queueMode = "INTERACTIVE", renderProfile, client = prisma, enqueue = null } = {},
) {
  assertPreviewableSourceAsset(sourceAsset);
  const sourceFingerprint = normalizePreviewFingerprint(sourceAsset.contentSha256);
  const normalizedRenderProfile = createAssetPreviewRenderProfile(renderProfile);
  const renderFingerprint = getAssetPreviewCompositionFingerprint(normalizedRenderProfile);
  const existing = await client.assetPreviewJob.findUnique({
    where: { sourceAssetId_purpose: { sourceAssetId: sourceAsset.id, purpose: PRIMARY_PREVIEW_PURPOSE } },
  });
  const now = new Date();

  // Automatic validation/upload delivery must never replace a deliberately
  // attached image. A manual regenerate explicitly moves the row back to AUTO.
  if (existing?.mode === "MANUAL" && requestedBy !== "manual-regenerate") return existing;

  const job = await client.assetPreviewJob.upsert({
    where: { sourceAssetId_purpose: { sourceAssetId: sourceAsset.id, purpose: PRIMARY_PREVIEW_PURPOSE } },
    create: {
      sourceAssetId: sourceAsset.id,
      sourceKind: sourceAsset.kind,
      purpose: PRIMARY_PREVIEW_PURPOSE,
      status: "PENDING",
      mode: "AUTO",
      generation: 1,
      sourceFingerprint,
      rendererVersion: PREVIEW_RENDERER_VERSION,
      renderProfile: normalizedRenderProfile,
      renderFingerprint,
      attemptCount: 0,
      lastError: null,
      requestedBy,
      requestedAt: now,
      nextRetryAt: now,
      activeAttemptToken: null,
    },
    update: {
      sourceKind: sourceAsset.kind,
      status: "PENDING",
      mode: "AUTO",
      generation: { increment: 1 },
      sourceFingerprint,
      rendererVersion: PREVIEW_RENDERER_VERSION,
      renderProfile: normalizedRenderProfile,
      renderFingerprint,
      activeAttemptToken: null,
      lastError: null,
      requestedBy,
      requestedAt: now,
      nextRetryAt: now,
      startedAt: null,
      completedAt: null,
    },
    include: { outputImageAsset: { select: outputImageAssetSelect } },
  });
  const enqueueExecution = enqueue ?? (await import("./previewQueue.js")).enqueuePreviewExecution;
  await enqueueExecution({
    jobId: job.id,
    sourceAssetId: sourceAsset.id,
    generation: job.generation,
    sourceFingerprint,
    renderFingerprint,
    queueMode,
  });
  return job;
}

export async function attachPreviewV2Image(sourceAsset, imageAsset, client = prisma) {
  assertPreviewableSourceAsset(sourceAsset);
  const now = new Date();
  const sourceFingerprint = normalizePreviewFingerprint(sourceAsset.contentSha256);
  const renderProfile = createAssetPreviewRenderProfile();
  const renderFingerprint = getAssetPreviewCompositionFingerprint(renderProfile);
  return client.assetPreviewJob.upsert({
    where: { sourceAssetId_purpose: { sourceAssetId: sourceAsset.id, purpose: PRIMARY_PREVIEW_PURPOSE } },
    create: {
      sourceAssetId: sourceAsset.id,
      sourceKind: sourceAsset.kind,
      purpose: PRIMARY_PREVIEW_PURPOSE,
      status: "READY",
      mode: "MANUAL",
      generation: 1,
      sourceFingerprint,
      rendererVersion: PREVIEW_RENDERER_VERSION,
      renderProfile,
      renderFingerprint,
      outputImageAssetId: imageAsset.id,
      requestedBy: "manual-image",
      requestedAt: now,
      completedAt: now,
    },
    update: {
      sourceKind: sourceAsset.kind,
      status: "READY",
      mode: "MANUAL",
      generation: { increment: 1 },
      sourceFingerprint,
      rendererVersion: PREVIEW_RENDERER_VERSION,
      renderProfile,
      renderFingerprint,
      activeAttemptToken: null,
      outputImageAssetId: imageAsset.id,
      lastError: null,
      requestedBy: "manual-image",
      requestedAt: now,
      nextRetryAt: null,
      completedAt: now,
    },
    include: { outputImageAsset: { select: outputImageAssetSelect } },
  });
}

export async function claimPreviewV2Attempt({
  jobId,
  generation,
  sourceFingerprint,
  renderFingerprint,
  client = prisma,
}) {
  const activeAttemptToken = randomUUID();
  const now = new Date();
  const claimed = await client.assetPreviewJob.updateMany({
    where: {
      id: jobId,
      status: "PENDING",
      mode: "AUTO",
      generation,
      sourceFingerprint: normalizePreviewFingerprint(sourceFingerprint),
      rendererVersion: PREVIEW_RENDERER_VERSION,
      renderFingerprint: normalizePreviewFingerprint(renderFingerprint),
    },
    data: {
      status: "PROCESSING",
      activeAttemptToken,
      attemptCount: { increment: 1 },
      startedAt: now,
      lastHeartbeatAt: now,
      nextRetryAt: null,
      completedAt: null,
    },
  });
  if (claimed.count !== 1) return null;
  return client.assetPreviewJob.findUnique({
    where: { id: jobId },
    include: { sourceAsset: true, outputImageAsset: { select: outputImageAssetSelect } },
  });
}

export async function heartbeatPreviewV2Attempt(fence, client = prisma) {
  return client.assetPreviewJob.updateMany({
    where: previewV2FenceWhere(fence),
    data: { lastHeartbeatAt: new Date() },
  });
}

export async function markPreviewV2Ready(fence, outputImageAssetId, client = prisma) {
  const updated = await client.assetPreviewJob.updateMany({
    where: previewV2FenceWhere(fence),
    data: {
      status: "READY",
      outputImageAssetId,
      activeAttemptToken: null,
      lastError: null,
      nextRetryAt: null,
      completedAt: new Date(),
    },
  });
  return updated.count === 1;
}

export async function markPreviewV2Retry(fence, error, nextRetryAt, client = prisma) {
  const updated = await client.assetPreviewJob.updateMany({
    where: previewV2FenceWhere(fence),
    data: {
      status: "PENDING",
      activeAttemptToken: null,
      lastError: sanitizePreviewError(error),
      nextRetryAt,
      completedAt: null,
    },
  });
  return updated.count === 1;
}

export async function markPreviewV2Failed(fence, error, client = prisma) {
  const updated = await client.assetPreviewJob.updateMany({
    where: previewV2FenceWhere(fence),
    data: {
      status: "FAILED",
      activeAttemptToken: null,
      lastError: sanitizePreviewError(error),
      nextRetryAt: null,
      completedAt: new Date(),
    },
  });
  return updated.count === 1;
}

function previewV2FenceWhere({ jobId, generation, sourceFingerprint, renderFingerprint, activeAttemptToken }) {
  return {
    id: jobId,
    status: "PROCESSING",
    mode: "AUTO",
    generation,
    sourceFingerprint: normalizePreviewFingerprint(sourceFingerprint),
    rendererVersion: PREVIEW_RENDERER_VERSION,
    renderFingerprint: normalizePreviewFingerprint(renderFingerprint),
    activeAttemptToken,
  };
}

export async function enqueuePrimaryPreviewJob(
  sourceAsset,
  requestedBy,
  client = prisma,
  { renderProfile } = {},
) {
  if (isPreviewV2Enabled()) {
    return enqueuePreviewV2Job(sourceAsset, { requestedBy, renderProfile, client });
  }
  if (renderProfile !== undefined) {
    throw new ApiError(409, "Preview render profiles require Preview Worker V2");
  }
  assertPreviewableSourceAsset(sourceAsset);
  return client.assetPreviewJob.upsert({
    where: {
      sourceAssetId_purpose: {
        sourceAssetId: sourceAsset.id,
        purpose: PRIMARY_PREVIEW_PURPOSE,
      },
    },
    create: {
      sourceAssetId: sourceAsset.id,
      sourceKind: sourceAsset.kind,
      purpose: PRIMARY_PREVIEW_PURPOSE,
      status: "PENDING",
      attemptCount: 0,
      lastError: null,
      requestedBy,
      requestedAt: new Date(),
      startedAt: null,
      completedAt: null,
      outputImageAssetId: null,
    },
    update: {
      sourceKind: sourceAsset.kind,
      status: "PENDING",
      lastError: null,
      requestedBy,
      requestedAt: new Date(),
      startedAt: null,
      completedAt: null,
      outputImageAssetId: null,
    },
    include: {
      outputImageAsset: { select: outputImageAssetSelect },
    },
  });
}

export async function backfillPrimaryPreviewJobs(
  { kind = null, limit = 50, onlyMissing = true } = {},
  client = prisma,
  { previewV2Enabled = isPreviewV2Enabled(), enqueue } = {},
) {
  const boundedLimit = Math.max(1, Math.min(Number(limit) || 50, PREVIEW_BACKFILL_LIMIT_MAX));
  const sourceWhere = {
    status: "READY",
    kind: kind ?? { in: [...PREVIEWABLE_ASSET_KINDS] },
    ...(onlyMissing
      ? {
          previewSourceJobs: {
            none: {
              purpose: PRIMARY_PREVIEW_PURPOSE,
              status: { in: ["PENDING", "PROCESSING", "READY"] },
            },
          },
        }
      : {}),
  };
  // V2 preview keys are content-addressed. Legacy READY rows can predate the
  // SHA-256 contract, so they must be reported for repair rather than allowed
  // to abort the entire bounded enqueue request with a 409.
  const candidateWhere = {
    ...sourceWhere,
    ...(previewV2Enabled ? { contentSha256: { not: null } } : {}),
  };
  const [assets, skippedMissingFingerprint] = await Promise.all([
    client.asset.findMany({
      where: candidateWhere,
      orderBy: [{ updatedAt: "asc" }],
      take: boundedLimit,
    }),
    previewV2Enabled
      ? client.asset.count({ where: { ...sourceWhere, contentSha256: null } })
      : Promise.resolve(0),
  ]);
  const enqueueAsset = enqueue ?? (async (asset) => {
    if (previewV2Enabled) {
      return enqueuePreviewV2Job(asset, { requestedBy: "manual-backfill", queueMode: "BACKFILL", client });
    }
    return enqueuePrimaryPreviewJob(asset, "manual-backfill", client);
  });
  let queued = 0;
  for (const asset of assets) {
    await enqueueAsset(asset);
    queued += 1;
  }
  return { queued, skipped: skippedMissingFingerprint, skippedMissingFingerprint, limit: boundedLimit };
}

// Upload and validation are the source-of-truth operations. Preview creation is
// asynchronous enrichment, so a temporarily unavailable queue (or a legacy
// source that has not been fingerprinted for V2 yet) must not turn a valid
// upload into a failed request. Explicit admin regeneration deliberately uses
// enqueuePrimaryPreviewJob directly and therefore still reports failures.
export async function enqueueAutomaticPreviewJob(sourceAsset, requestedBy, client = prisma) {
  if (!PREVIEWABLE_ASSET_KINDS.has(sourceAsset?.kind) || sourceAsset?.status !== "READY") {
    return { queued: false, skippedReason: "SOURCE_NOT_READY" };
  }
  if (isPreviewV2Enabled() && !SHA256_PATTERN.test(String(sourceAsset.contentSha256 ?? "").toLowerCase())) {
    logger.warn({
      event: "asset_preview_enqueue_skipped",
      assetId: sourceAsset.id,
      reason: "PREVIEW_SOURCE_FINGERPRINT_REQUIRED",
    }, "asset preview enqueue skipped for legacy source without a SHA-256 fingerprint");
    return { queued: false, skippedReason: "PREVIEW_SOURCE_FINGERPRINT_REQUIRED" };
  }
  try {
    return { queued: true, job: await enqueuePrimaryPreviewJob(sourceAsset, requestedBy, client) };
  } catch (error) {
    logger.warn({
      event: "asset_preview_enqueue_failed",
      assetId: sourceAsset.id,
      errorCode: error?.details?.code ?? error?.code ?? "PREVIEW_ENQUEUE_FAILED",
    }, "asset preview enqueue failed after a successful source operation");
    return { queued: false, skippedReason: "PREVIEW_ENQUEUE_FAILED" };
  }
}

export async function claimNextPreviewJob(client = prisma) {
  const candidate = await client.assetPreviewJob.findFirst({
    where: { status: "PENDING" },
    orderBy: [{ requestedAt: "asc" }, { createdAt: "asc" }],
    select: { id: true },
  });
  if (!candidate) return null;

  const claimedAt = new Date();
  const claimed = await client.assetPreviewJob.updateMany({
    where: { id: candidate.id, status: "PENDING" },
    data: {
      status: "PROCESSING",
      attemptCount: { increment: 1 },
      startedAt: claimedAt,
      completedAt: null,
      updatedAt: claimedAt,
    },
  });
  if (claimed.count !== 1) return null;

  return client.assetPreviewJob.findUnique({
    where: { id: candidate.id },
    include: {
      sourceAsset: true,
      outputImageAsset: { select: outputImageAssetSelect },
    },
  });
}

export async function loadPreviewJob(jobId, client = prisma) {
  return client.assetPreviewJob.findUnique({
    where: { id: jobId },
    include: {
      sourceAsset: true,
      outputImageAsset: { select: outputImageAssetSelect },
    },
  });
}

// Both completion writes are conditioned on the job still being PROCESSING —
// mirroring claimNextPreviewJob's compare-and-swap. Without this, a worker
// whose job was reset to PENDING by the stale-job watchdog (and then
// re-claimed and completed by someone else) could still land its own late
// completion afterward and silently clobber the fresher result. Guarding on
// PROCESSING makes a late/duplicate write a no-op instead — the row already
// reflects whichever attempt actually finished first (P3: idempotent output
// writes).
export async function markPreviewJobReady(jobId, outputImageAssetId, client = prisma) {
  await client.assetPreviewJob.updateMany({
    where: { id: jobId, status: "PROCESSING" },
    data: {
      status: "READY",
      outputImageAssetId,
      lastError: null,
      completedAt: new Date(),
    },
  });
  return client.assetPreviewJob.findUnique({
    where: { id: jobId },
    include: {
      sourceAsset: true,
      outputImageAsset: { select: outputImageAssetSelect },
    },
  });
}

export async function markPreviewJobFailed(jobId, error, client = prisma) {
  const payload = sanitizePreviewError(error);
  await client.assetPreviewJob.updateMany({
    where: { id: jobId, status: "PROCESSING" },
    data: {
      status: "FAILED",
      lastError: payload,
      completedAt: new Date(),
    },
  });
  return client.assetPreviewJob.findUnique({
    where: { id: jobId },
    include: {
      sourceAsset: true,
      outputImageAsset: { select: outputImageAssetSelect },
    },
  });
}

export async function attachPrimaryPreviewImage(sourceAsset, imageAsset, client = prisma) {
  if (isPreviewV2Enabled()) return attachPreviewV2Image(sourceAsset, imageAsset, client);
  const existingJob = await client.assetPreviewJob.findUnique({
    where: {
      sourceAssetId_purpose: {
        sourceAssetId: sourceAsset.id,
        purpose: PRIMARY_PREVIEW_PURPOSE,
      },
    },
  });
  if (existingJob && ["PENDING", "PROCESSING"].includes(existingJob.status)) {
    throw new ApiError(409, "Preview image cannot be changed while a preview job is in queue");
  }

  const timestamp = new Date();
  return client.assetPreviewJob.upsert({
    where: {
      sourceAssetId_purpose: {
        sourceAssetId: sourceAsset.id,
        purpose: PRIMARY_PREVIEW_PURPOSE,
      },
    },
    create: {
      sourceAssetId: sourceAsset.id,
      sourceKind: sourceAsset.kind,
      purpose: PRIMARY_PREVIEW_PURPOSE,
      status: "READY",
      attemptCount: existingJob?.attemptCount ?? 0,
      lastError: null,
      requestedBy: "manual-image",
      requestedAt: timestamp,
      startedAt: existingJob?.startedAt ?? null,
      completedAt: timestamp,
      outputImageAssetId: imageAsset.id,
    },
    update: {
      sourceKind: sourceAsset.kind,
      status: "READY",
      lastError: null,
      requestedBy: "manual-image",
      requestedAt: timestamp,
      completedAt: timestamp,
      outputImageAssetId: imageAsset.id,
    },
    include: {
      outputImageAsset: { select: outputImageAssetSelect },
    },
  });
}

export function sanitizePreviewError(error) {
  const requested = typeof error?.code === "string" ? error.code.trim().toUpperCase() : "";
  const message = SAFE_PREVIEW_ERROR_CODES.get(requested);
  return message
    ? { code: requested, message }
    : { code: "PREVIEW_GENERATION_FAILED", message: "Preview generation failed" };
}

export function assertPreviewableSourceAsset(asset) {
  if (!asset) throw new ApiError(404, "Asset not found");
  if (!PREVIEWABLE_ASSET_KINDS.has(asset.kind)) {
    throw new ApiError(400, "Preview generation is supported only for MODEL and HDR assets");
  }
  if (asset.status !== "READY") {
    throw new ApiError(409, `Preview generation requires a READY asset (currently ${asset.status})`);
  }
}

export function normalizePreviewFingerprint(value) {
  const normalized = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!SHA256_PATTERN.test(normalized)) {
    throw new ApiError(409, "Preview generation requires a validated SHA-256 source fingerprint", {
      code: "PREVIEW_SOURCE_FINGERPRINT_REQUIRED",
    });
  }
  return normalized;
}

function normalizeRendererVersion(value) {
  const normalized = typeof value === "string" ? value.trim() : "";
  if (!/^[a-z0-9][a-z0-9._-]{0,80}$/i.test(normalized)) {
    throw new ApiError(400, "Preview renderer version is invalid");
  }
  return normalized;
}
