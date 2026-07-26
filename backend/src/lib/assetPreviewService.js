import prisma from "./prisma.js";
import { ApiError } from "../middleware/errors.js";

export const PREVIEWABLE_ASSET_KINDS = new Set(["MODEL", "HDR"]);
export const PRIMARY_PREVIEW_PURPOSE = "PRIMARY_PREVIEW";
export const PREVIEW_BACKFILL_LIMIT_MAX = 100;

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

export async function enqueuePrimaryPreviewJob(sourceAsset, requestedBy, client = prisma) {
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
) {
  const boundedLimit = Math.max(1, Math.min(Number(limit) || 50, PREVIEW_BACKFILL_LIMIT_MAX));
  const where = {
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
  const assets = await client.asset.findMany({
    where,
    orderBy: [{ updatedAt: "asc" }],
    take: boundedLimit,
  });
  let queued = 0;
  for (const asset of assets) {
    await enqueuePrimaryPreviewJob(asset, "manual-backfill", client);
    queued += 1;
  }
  return { queued, skipped: boundedLimit - queued, limit: boundedLimit };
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

export function getPreviewImageKey(sourceAsset) {
  const folder = sourceAsset.kind === "HDR" ? "hdr" : "models";
  return `public/previews/${folder}/${sourceAsset.id}.png`;
}

export function sanitizePreviewError(error) {
  if (!error) {
    return { code: "UNKNOWN", message: "Preview generation failed" };
  }
  const code =
    typeof error.code === "string" && error.code.trim()
      ? error.code.trim().slice(0, 100)
      : "PREVIEW_GENERATION_FAILED";
  const message =
    typeof error.message === "string" && error.message.trim()
      ? error.message.trim().slice(0, 300)
      : "Preview generation failed";
  return { code, message };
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
